import 'dotenv/config';
import type { GoogleGenAI, Part } from '@google/genai';
import {
  AUDIO_ANALYSIS_MAX_BYTES,
  buildAudioAnalysisPrompt,
  validateAudioAnalysisFile,
} from '../src/utils/audioAnalysis.ts';
import {
  SYSTEM_INSTRUCTION,
  buildGenerateContentHistory,
  formatGeminiError,
  generateTextWithRetryAndFallback,
  getAiClient,
  type GenerateContentTurn,
  type IncomingHistoryMessage,
} from '../serverUtils.ts';
import {
  enforceDeviceAndFeaturePolicy,
  extractDeviceIdFromHeaders,
} from './supabaseAdmin.ts';

export const AUDIO_ANALYSIS_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-helium',
  'gemini-4-hydrogen',
] as const;

export const SERVER_INLINE_AUDIO_MAX_BYTES = Math.floor(3.5 * 1024 * 1024);

const GEMINI_FILES_UPLOAD_URL = 'https://generativelanguage.googleapis.com/upload/v1beta/files';
const GEMINI_FILE_URI_REGEX = /^https:\/\/generativelanguage\.googleapis\.com\/v\d+(?:alpha|beta)?\/(files\/[a-zA-Z0-9_-]+)(?:\?.*)?$/;

export function extractGeminiFileName(fileUri: unknown): string | null {
  if (typeof fileUri !== 'string') return null;
  const match = fileUri.trim().match(GEMINI_FILE_URI_REGEX);
  return match ? match[1] : null;
}

export async function initiateGeminiResumableUpload({
  apiKey,
  fileName,
  mimeType,
  size,
  language = 'ar',
  fetchFn = fetch,
}: {
  apiKey: string;
  fileName: string;
  mimeType: string;
  size: number;
  language?: 'ar' | 'en';
  fetchFn?: typeof fetch;
}): Promise<{ uploadUrl: string; mimeType: string; maxDirectBytes: number }> {
  const cleanKey = apiKey.trim();
  if (!cleanKey || cleanKey === 'MY_GEMINI_API_KEY') {
    throw Object.assign(new Error('MISSING_API_KEY'), { status: 503, code: 'MISSING_API_KEY' });
  }

  const validation = validateAudioAnalysisFile({ name: fileName, type: mimeType, size }, language);
  if (!validation.valid) {
    throw Object.assign(new Error(validation.error || 'INVALID_AUDIO_FILE'), {
      status: 400,
      code: size > AUDIO_ANALYSIS_MAX_BYTES ? 'AUDIO_TOO_LARGE' : 'UNSUPPORTED_AUDIO_TYPE',
    });
  }

  const startRes = await fetchFn(GEMINI_FILES_UPLOAD_URL, {
    method: 'POST',
    headers: {
      'x-goog-api-key': cleanKey,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(Math.floor(size)),
      'X-Goog-Upload-Header-Content-Type': validation.mimeType,
      'Content-Type': 'application/json',
      'User-Agent': 'aistudio-build',
    },
    body: JSON.stringify({
      file: {
        display_name: String(fileName || 'audio').slice(0, 120),
      },
    }),
  });

  if (!startRes.ok) {
    const bodyText = await startRes.text().catch(() => '');
    throw Object.assign(
      new Error(`GEMINI_UPLOAD_START_FAILED_${startRes.status}: ${bodyText.slice(0, 180)}`),
      { status: startRes.status >= 400 && startRes.status < 500 ? startRes.status : 502 }
    );
  }

  const uploadUrl = startRes.headers.get('x-goog-upload-url')?.trim() || '';
  if (!uploadUrl || !uploadUrl.startsWith('https://generativelanguage.googleapis.com/')) {
    throw Object.assign(new Error('GEMINI_UPLOAD_URL_MISSING'), { status: 502 });
  }

  return {
    uploadUrl,
    mimeType: validation.mimeType,
    maxDirectBytes: AUDIO_ANALYSIS_MAX_BYTES,
  };
}

export async function waitForGeminiFileActive({
  ai,
  fileName,
  maxWaitMs = 15000,
  pollIntervalMs = 700,
  delayFn = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}: {
  ai: GoogleGenAI;
  fileName: string;
  maxWaitMs?: number;
  pollIntervalMs?: number;
  delayFn?: (ms: number) => Promise<void>;
}): Promise<{ uri: string; mimeType?: string; name?: string; state?: string }> {
  const deadline = Date.now() + maxWaitMs;
  while (true) {
    const meta = await ai.files.get({ name: fileName });
    const state = String(meta?.state || '').toUpperCase();
    if (!state || state === 'ACTIVE') {
      return {
        uri: meta.uri || `https://generativelanguage.googleapis.com/v1beta/${fileName}`,
        mimeType: meta.mimeType,
        name: meta.name || fileName,
        state: meta.state,
      };
    }
    if (state === 'FAILED') {
      throw new Error('GEMINI_FILE_PROCESSING_FAILED');
    }
    if (Date.now() >= deadline) {
      return {
        uri: meta.uri || `https://generativelanguage.googleapis.com/v1beta/${fileName}`,
        mimeType: meta.mimeType,
        name: meta.name || fileName,
        state: meta.state,
      };
    }
    await delayFn(pollIntervalMs);
  }
}

export async function analyzeAudioWithGemini({
  ai,
  fileUri,
  audioBase64,
  mimeType,
  fileName,
  prompt = '',
  trimmedPartial = false,
  analyzedDurationSec,
  totalDurationSec,
  history = [],
  language = 'ar',
  customInstruction = '',
  memoryContext = '',
  personality = 'friendly',
}: {
  ai: GoogleGenAI;
  fileUri?: string;
  audioBase64?: string;
  mimeType?: string;
  fileName: string;
  prompt?: string;
  trimmedPartial?: boolean;
  analyzedDurationSec?: number;
  totalDurationSec?: number;
  history?: IncomingHistoryMessage[];
  language?: 'ar' | 'en';
  customInstruction?: string;
  memoryContext?: string;
  personality?: string;
}): Promise<{
  ok: true;
  text: string;
  fileUri?: string;
  fileExpiresAt?: number;
  mimeType: string;
  modelUsed: string;
  trimmedPartial: boolean;
}> {
  const safeName = String(fileName || 'audio.mp3').slice(0, 140);
  const cleanMime = (mimeType || 'audio/mpeg').split(';')[0].trim() || 'audio/mpeg';

  let resolvedFileUri = extractGeminiFileName(fileUri) ? String(fileUri).trim() : undefined;
  let resolvedMime = cleanMime;
  let resolvedFileExpiresAt: number | undefined = resolvedFileUri
    ? Date.now() + 47 * 60 * 60 * 1000
    : undefined;
  let audioPart: Part | null = null;

  if (resolvedFileUri) {
    const geminiFileName = extractGeminiFileName(resolvedFileUri)!;
    const active = await waitForGeminiFileActive({ ai, fileName: geminiFileName });
    resolvedFileUri = active.uri || resolvedFileUri;
    resolvedMime = active.mimeType || resolvedMime;
    audioPart = {
      fileData: {
        fileUri: resolvedFileUri,
        mimeType: resolvedMime,
      },
    };
  } else if (typeof audioBase64 === 'string' && audioBase64.trim().length > 0) {
    const cleanBase64 = audioBase64.includes(',')
      ? audioBase64.slice(audioBase64.indexOf(',') + 1).trim()
      : audioBase64.trim();
    const byteLength = Buffer.from(cleanBase64, 'base64').length;
    if (byteLength === 0) {
      throw Object.assign(new Error('EMPTY_AUDIO_DATA'), { status: 400, code: 'EMPTY_AUDIO_DATA' });
    }
    if (byteLength > SERVER_INLINE_AUDIO_MAX_BYTES) {
      throw Object.assign(new Error('AUDIO_PAYLOAD_TOO_LARGE_FOR_SERVER'), {
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
      });
    }

    // Best-effort promote small compressed fallback to Gemini Files API so follow-up messages stay lightweight
    try {
      const audioBuffer = Buffer.from(cleanBase64, 'base64');
      const uploaded = await ai.files.upload({
        file: new Blob([audioBuffer], { type: cleanMime }),
        config: { mimeType: cleanMime, displayName: safeName },
      });
      if (uploaded?.name) {
        const active = await waitForGeminiFileActive({ ai, fileName: uploaded.name, maxWaitMs: 8000 });
        if (active?.uri) {
          resolvedFileUri = active.uri;
          resolvedMime = active.mimeType || cleanMime;
          resolvedFileExpiresAt = Date.now() + 47 * 60 * 60 * 1000;
          audioPart = {
            fileData: {
              fileUri: resolvedFileUri,
              mimeType: resolvedMime,
            },
          };
        }
      }
    } catch {
      // Inline audio fallback works seamlessly when Files upload is skipped/unavailable
    }

    if (!audioPart) {
      audioPart = {
        inlineData: {
          mimeType: cleanMime,
          data: cleanBase64,
        },
      };
    }
  } else {
    throw Object.assign(new Error('MISSING_AUDIO_SOURCE'), {
      status: 400,
      code: 'MISSING_AUDIO_SOURCE',
    });
  }

  const recentHistory = Array.isArray(history) ? history.slice(-12) : [];
  const baseContents = buildGenerateContentHistory(recentHistory);
  const analysisPrompt = buildAudioAnalysisPrompt({
    userPrompt: prompt,
    language,
    fileName: safeName,
    trimmedPartial: Boolean(trimmedPartial),
    analyzedDurationSec,
    totalDurationSec,
  });

  const userTurn: GenerateContentTurn = {
    role: 'user',
    parts: [audioPart, { text: analysisPrompt }],
  };

  const contents: GenerateContentTurn[] = [...baseContents, userTurn];

  const safeMemory =
    typeof memoryContext === 'string' && memoryContext.trim().length > 0
      ? `\n\n${memoryContext.trim().slice(0, 800)}`
      : '';

  const personalityNote =
    personality === 'formal'
      ? language === 'ar'
        ? '\n\nأسلوب الشخصية المختار: رسمي ومهني ومنظم.'
        : '\n\nSelected personality: Formal and structured.'
      : personality === 'concise'
        ? language === 'ar'
          ? '\n\nأسلوب الشخصية المختار: مختصر ومباشر.'
          : '\n\nSelected personality: Concise.'
        : personality === 'creative'
          ? language === 'ar'
            ? '\n\nأسلوب الشخصية المختار: إبداعي وملهم.'
            : '\n\nSelected personality: Creative.'
          : '';

  const safeCustom =
    typeof customInstruction === 'string' && customInstruction.trim().length > 0
      ? `\n\nملاحظة أسلوبية اختيارية من المستخدم: ${customInstruction.trim().slice(0, 500)}`
      : '';

  const combinedInstruction = `${SYSTEM_INSTRUCTION}${safeMemory}${personalityNote}${safeCustom}`;

  const { text, modelUsed } = await generateTextWithRetryAndFallback({
    ai,
    contents,
    systemInstruction: combinedInstruction,
    modelList: AUDIO_ANALYSIS_MODELS,
    primaryRetries: 2,
  });

  return {
    ok: true,
    text,
    fileUri: resolvedFileUri,
    fileExpiresAt: resolvedFileExpiresAt,
    mimeType: resolvedMime,
    modelUsed,
    trimmedPartial: Boolean(trimmedPartial),
  };
}

export async function handleAudioAnalyzeRequest(req: any, res: any): Promise<void> {
  if (String(req?.method || 'GET').toUpperCase() !== 'POST') {
    res.status(405).json({ error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED' });
    return;
  }

  const body = (req?.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const lang: 'ar' | 'en' = body.language === 'en' ? 'en' : 'ar';

  const deviceId = extractDeviceIdFromHeaders(req?.headers);
  const policy = await enforceDeviceAndFeaturePolicy({
    deviceId,
    feature: 'audioAnalysis',
    language: lang,
  });
  if (!policy.allowed) {
    res.status(policy.status).json({ error: policy.error, code: policy.code });
    return;
  }

  const action =
    typeof req?.query?.action === 'string'
      ? req.query.action
      : typeof body.action === 'string'
        ? body.action
        : 'analyze';

  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    res.status(503).json({
      error:
        lang === 'ar'
          ? 'في ضغط دلوقتي، جرّب تاني بعد شوية'
          : 'Service is unavailable right now. Please try again later.',
      code: 'MISSING_API_KEY',
    });
    return;
  }

  if (action === 'upload-session') {
    const fileName = typeof body.fileName === 'string' ? body.fileName : 'audio.mp3';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType : '';
    const size = Number(body.size);

    try {
      const session = await initiateGeminiResumableUpload({
        apiKey,
        fileName,
        mimeType,
        size,
        language: lang,
      });
      res.status(200).json({
        ok: true,
        ...session,
      });
      return;
    } catch (err: unknown) {
      const errObj = err as { status?: number; code?: string; message?: string };
      const status = typeof errObj?.status === 'number' ? errObj.status : 502;
      const code = errObj?.code || 'UPLOAD_SESSION_ERROR';
      if (status === 400) {
        res.status(400).json({ error: errObj.message, code });
        return;
      }
      const formatted = formatGeminiError(err, lang);
      res.status(status).json({ error: formatted.message, code: formatted.code });
      return;
    }
  }

  const ai = getAiClient();
  if (!ai) {
    res.status(503).json({
      error:
        lang === 'ar'
          ? 'في ضغط دلوقتي، جرّب تاني بعد شوية'
          : 'Service is unavailable right now.',
      code: 'MISSING_API_KEY',
    });
    return;
  }

  try {
    const result = await analyzeAudioWithGemini({
      ai,
      fileUri: typeof body.fileUri === 'string' ? body.fileUri : undefined,
      audioBase64: typeof body.audioBase64 === 'string' ? body.audioBase64 : undefined,
      mimeType: typeof body.mimeType === 'string' ? body.mimeType : 'audio/mpeg',
      fileName: typeof body.fileName === 'string' ? body.fileName : 'audio.mp3',
      prompt: typeof body.prompt === 'string' ? body.prompt : '',
      trimmedPartial: Boolean(body.trimmedPartial),
      analyzedDurationSec:
        typeof body.analyzedDurationSec === 'number' ? body.analyzedDurationSec : undefined,
      totalDurationSec:
        typeof body.totalDurationSec === 'number' ? body.totalDurationSec : undefined,
      history: Array.isArray(body.history) ? (body.history as IncomingHistoryMessage[]) : [],
      language: lang,
      customInstruction:
        typeof body.customInstruction === 'string' ? body.customInstruction : '',
      memoryContext: typeof body.memoryContext === 'string' ? body.memoryContext : '',
      personality: typeof body.personality === 'string' ? body.personality : 'friendly',
    });

    res.status(200).json(result);
  } catch (err: unknown) {
    console.error('[audio/analyze] error:', err);
    const errObj = err as { status?: number; code?: string; message?: string };
    if (errObj?.status === 400 || errObj?.status === 413) {
      res.status(errObj.status).json({
        error:
          lang === 'ar'
            ? errObj.status === 413
              ? 'حجم الملف المضغوط لا يزال أكبر من الحد المسموح للرفع البديل.'
              : 'بيانات الملف الصوتي غير مكتملة أو غير صالحة.'
            : errObj.message || 'Invalid audio payload',
        code: errObj.code || 'INVALID_AUDIO_REQUEST',
      });
      return;
    }
    const formatted = formatGeminiError(err, lang);
    res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
  }
}

import 'dotenv/config';
import {
  DEFAULT_GEMINI_VOICE,
  resolveVoiceProfile,
} from '../../src/utils/voiceProfile.ts';
import {
  synthesizeSpeech,
  transcribeAudioWithGemini,
} from '../../server/voiceService.ts';
import {
  getAiClient,
  getAudioAiClient,
  CORE_IDENTITY_INSTRUCTION,
  buildGenerateContentHistory,
  generateTextWithRetryAndFallback,
  formatGeminiError,
  type IncomingHistoryMessage,
} from '../../serverUtils.ts';
import {
  enforceDeviceAndFeaturePolicy,
  extractDeviceIdFromHeaders,
} from '../../server/supabaseAdmin.ts';

export const maxDuration = 60;

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED' });
    return;
  }

  let parsedBody: Record<string, any> = {};
  if (typeof req.body === 'string') {
    try {
      parsedBody = JSON.parse(req.body) || {};
    } catch {
      res.status(400).json({ error: 'Invalid JSON body', code: 'INVALID_JSON' });
      return;
    }
  } else if (req.body && typeof req.body === 'object') {
    parsedBody = req.body;
  }

  const {
    audioBase64,
    mimeType = 'audio/webm',
    text,
    language = 'ar',
    voice = DEFAULT_GEMINI_VOICE,
    voiceProfile,
    personality = 'friendly',
    customInstruction = '',
    memoryContext = '',
    history = [],
  } = parsedBody;
  const lang: 'ar' | 'en' = language === 'en' ? 'en' : 'ar';

  const policy = await enforceDeviceAndFeaturePolicy({
    deviceId: extractDeviceIdFromHeaders(req.headers),
    feature: 'voice',
    language: lang,
  });
  if (!policy.allowed) {
    res.status(policy.status).json({ error: policy.error, code: policy.code });
    return;
  }

  const ai = getAiClient();
  const audioAi = getAudioAiClient();
  if (!ai || !audioAi) {
    res.status(503).json({
      error:
        lang === 'ar'
          ? 'في ضغط دلوقتي أو مفتاح Gemini API غير مضبوط.'
          : 'Gemini API is unavailable or busy right now.',
      code: 'MISSING_API_KEY',
    });
    return;
  }

  try {
    let userTranscript = typeof text === 'string' ? text.trim() : '';
    if (!userTranscript && typeof audioBase64 === 'string' && audioBase64.trim()) {
      userTranscript = await transcribeAudioWithGemini({
        audioAi,
        audioBase64: audioBase64.trim(),
        mimeType: typeof mimeType === 'string' ? mimeType : 'audio/webm',
        language: lang,
      });
    }

    if (!userTranscript) {
      res.status(200).json({
        userTranscript: '',
        assistantText: '',
        audioDataUrl: null,
        silent: true,
      });
      return;
    }

    const recentHistory = Array.isArray(history)
      ? (history.slice(-12) as IncomingHistoryMessage[])
      : [];
    const contents = buildGenerateContentHistory([
      ...recentHistory,
      { role: 'user', content: userTranscript, type: 'text' },
    ]);

    const safeMemory =
      typeof memoryContext === 'string' && memoryContext.trim().length > 0
        ? `\n\n${memoryContext.trim().slice(0, 800)}`
        : '';
    const safeCustom =
      typeof customInstruction === 'string' && customInstruction.trim().length > 0
        ? `\n\nملاحظة المستخدم: ${customInstruction.trim().slice(0, 400)}`
        : '';
    const safePersonality =
      personality === 'formal'
        ? '\n\nأسلوب الشخصية: رسمي ومهني.'
        : personality === 'concise'
          ? '\n\nأسلوب الشخصية: مختصر ومباشر جداً.'
          : personality === 'creative'
            ? '\n\nأسلوب الشخصية: إبداعي وملهم.'
            : '';

    const voiceSystemInstruction =
      lang === 'ar'
        ? `${CORE_IDENTITY_INSTRUCTION}${safeMemory}${safePersonality}${safeCustom}\n\nملاحظة للمحادثة الصوتية المباشرة: رد بإيجاز طبيعي وواضح باللهجة المصرية العامية كأنك تتحدث وجهاً لوجه مع المستخدم، وبدون رموز أو تنسيق Markdown أو قوائم طويلة.`
        : `${CORE_IDENTITY_INSTRUCTION}${safeMemory}${safePersonality}${safeCustom}\n\nLive voice note: Reply naturally, warmly, and concisely for spoken conversation without Markdown symbols.`;

    const { text: assistantText } = await generateTextWithRetryAndFallback({
      ai,
      contents,
      systemInstruction: voiceSystemInstruction,
    });

    const resolvedTurnVoice = resolveVoiceProfile(voice, voiceProfile);

    try {
      const tts = await Promise.race([
        synthesizeSpeech({
          requestedVoice: voice,
          voiceProfile,
          text: assistantText.slice(0, 2500),
          language: lang,
          audioAi,
        }),
        new Promise<never>((_resolve, reject) =>
          setTimeout(() => reject(new Error('TTS_TIMEOUT')), 8000)
        ),
      ]);

      res.status(200).json({
        userTranscript,
        assistantText,
        audioDataUrl: tts.audioDataUrl,
        voiceUsed: tts.voiceUsed,
        voiceMode: tts.voiceMode,
        provider: tts.provider,
        presetId: tts.presetId,
      });
    } catch {
      // Return assistant text cleanly so client can speak it via browser fallback without stalling
      res.status(200).json({
        userTranscript,
        assistantText,
        audioDataUrl: null,
        voiceUsed: resolvedTurnVoice.voiceId,
        voiceMode: 'prebuilt',
        provider: 'browser-fallback',
        presetId: resolvedTurnVoice.presetId,
      });
    }
  } catch (err: unknown) {
    console.error('[voice/turn] error:', err);
    const formatted = formatGeminiError(err, lang);
    res.status(formatted.status).json({
      error: formatted.message,
      code: formatted.code,
    });
  }
}

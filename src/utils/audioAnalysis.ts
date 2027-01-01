import { Mp3Encoder } from '@breezystack/lamejs';
import type { Language } from '../types.ts';
import { getFullServerUrl } from './apiConfig.ts';
import { getDeviceHeaders } from './deviceId.ts';

export const AUDIO_ANALYSIS_MAX_BYTES = 20 * 1024 * 1024; // 20 MB
export const VERCEL_SAFE_AUDIO_BINARY_BYTES = 2_900_000; // < 3 MB binary (~3.9 MB base64 JSON payload < Vercel 4.5 MB limit)

export const ALLOWED_AUDIO_EXTENSIONS = ['mp3', 'm4a', 'wav', 'aac', 'ogg', 'flac'] as const;

export const AUDIO_ACCEPT_ATTRIBUTE =
  '.mp3,.m4a,.wav,.aac,.ogg,.flac,audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/m4a,audio/wav,audio/x-wav,audio/wave,audio/aac,audio/x-aac,audio/ogg,application/ogg,audio/flac,audio/x-flac';

const EXTENSION_MIME_MAP: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
};

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/aac',
  'audio/x-aac',
  'audio/ogg',
  'application/ogg',
  'audio/flac',
  'audio/x-flac',
]);

export function getAudioFileExtension(fileName: string): string {
  const clean = fileName.trim().toLowerCase();
  const idx = clean.lastIndexOf('.');
  if (idx < 0 || idx === clean.length - 1) return '';
  return clean.slice(idx + 1);
}

export function isSupportedAudioFile(file: { name: string; type?: string }): boolean {
  const ext = getAudioFileExtension(file.name || '');
  const cleanType = (file.type || '').split(';')[0].trim().toLowerCase();
  if (cleanType && ALLOWED_AUDIO_MIMES.has(cleanType)) {
    return true;
  }
  return Boolean(ext && ext in EXTENSION_MIME_MAP);
}

export function resolveAudioMimeType(file: { name: string; type?: string }): string {
  const ext = getAudioFileExtension(file.name || '');
  const cleanType = (file.type || '').split(';')[0].trim().toLowerCase();
  if (cleanType && ALLOWED_AUDIO_MIMES.has(cleanType)) {
    if (cleanType === 'audio/mp3') return 'audio/mpeg';
    if (cleanType === 'audio/m4a' || cleanType === 'audio/x-m4a') return 'audio/mp4';
    if (cleanType === 'audio/x-wav' || cleanType === 'audio/wave') return 'audio/wav';
    if (cleanType === 'audio/x-flac') return 'audio/flac';
    if (cleanType === 'audio/x-aac') return 'audio/aac';
    return cleanType;
  }
  return EXTENSION_MIME_MAP[ext] || 'audio/mpeg';
}

export interface AudioValidationResult {
  valid: boolean;
  mimeType: string;
  error?: string;
}

export function validateAudioAnalysisFile(
  file: { name: string; type?: string; size: number },
  language: Language = 'ar'
): AudioValidationResult {
  const isAr = language === 'ar';
  if (!isSupportedAudioFile(file)) {
    return {
      valid: false,
      mimeType: '',
      error: isAr
        ? 'نوع الملف غير مدعوم. الصيغ المدعومة فقط: mp3, m4a, wav, aac, ogg, flac.'
        : 'Unsupported audio format. Supported formats: mp3, m4a, wav, aac, ogg, flac.',
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      valid: false,
      mimeType: '',
      error: isAr ? 'الملف الصوتي فارغ أو تالف.' : 'Audio file is empty or unreadable.',
    };
  }
  if (file.size > AUDIO_ANALYSIS_MAX_BYTES) {
    return {
      valid: false,
      mimeType: '',
      error: isAr
        ? 'حجم الملف أكبر من 20 ميجابايت. الحد الأقصى لتحليل الصوت هو 20 ميجابايت.'
        : 'Audio file exceeds the 20 MB maximum limit.',
    };
  }
  return {
    valid: true,
    mimeType: resolveAudioMimeType(file),
  };
}

export interface MonoCompressionPlan {
  targetKbps: 64 | 48 | 32;
  targetSampleRate: number;
  maxDurationSec: number;
  willTrim: boolean;
  analyzedDurationSec: number;
}

export function computeMonoResampleAndBitratePlan({
  durationSec,
  maxTargetBytes = VERCEL_SAFE_AUDIO_BINARY_BYTES,
}: {
  durationSec: number;
  maxTargetBytes?: number;
}): MonoCompressionPlan {
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 1;
  // Choose highest quality mono bitrate that avoids trimming if possible
  const candidates: Array<{ kbps: 64 | 48 | 32; sampleRate: number }> = [
    { kbps: 64, sampleRate: 22050 },
    { kbps: 48, sampleRate: 22050 },
    { kbps: 32, sampleRate: 16000 },
  ];

  for (const candidate of candidates) {
    const bytesPerSec = (candidate.kbps * 1000) / 8;
    const maxSec = Math.max(1, Math.floor((maxTargetBytes / bytesPerSec) * 0.93));
    if (safeDuration <= maxSec) {
      return {
        targetKbps: candidate.kbps,
        targetSampleRate: candidate.sampleRate,
        maxDurationSec: maxSec,
        willTrim: false,
        analyzedDurationSec: Math.round(safeDuration),
      };
    }
  }

  // Longer than ~11 minutes even at 32 kbps mono -> trim cleanly to fit under maxTargetBytes
  const bytesPerSec32 = (32 * 1000) / 8;
  const maxDuration32 = Math.max(5, Math.floor((maxTargetBytes / bytesPerSec32) * 0.92));
  return {
    targetKbps: 32,
    targetSampleRate: 16000,
    maxDurationSec: maxDuration32,
    willTrim: true,
    analyzedDurationSec: maxDuration32,
  };
}

export function downmixToMonoFloat32(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0];
  const length = channels[0].length;
  const mono = new Float32Array(length);
  const scale = 1 / channels.length;
  for (let i = 0; i < length; i += 1) {
    let sum = 0;
    for (let c = 0; c < channels.length; c += 1) {
      sum += channels[c][i] || 0;
    }
    mono[i] = sum * scale;
  }
  return mono;
}

export function resampleMonoLinear(
  samples: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (samples.length === 0 || fromRate <= 0 || toRate <= 0 || fromRate === toRate) {
    return samples;
  }
  const ratio = fromRate / toRate;
  const targetLength = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(targetLength);
  for (let i = 0; i < targetLength; i += 1) {
    const srcIdx = i * ratio;
    const low = Math.floor(srcIdx);
    const high = Math.min(samples.length - 1, low + 1);
    const frac = srcIdx - low;
    out[i] = samples[low] * (1 - frac) + samples[high] * frac;
  }
  return out;
}

export function encodeMonoFloat32ToMp3({
  samples,
  sampleRate,
  kbps = 48,
  maxBytes = VERCEL_SAFE_AUDIO_BINARY_BYTES,
}: {
  samples: Float32Array;
  sampleRate: number;
  kbps?: 64 | 48 | 32;
  maxBytes?: number;
}): { mp3Bytes: Uint8Array; trimmedByEncoder: boolean; keptSampleRatio: number } {
  const encodeOnce = (inputSamples: Float32Array): Uint8Array => {
    const encoder = new Mp3Encoder(1, sampleRate, kbps);
    const pcm16 = new Int16Array(inputSamples.length);
    for (let i = 0; i < inputSamples.length; i += 1) {
      const clamped = Math.max(-1, Math.min(1, inputSamples[i]));
      pcm16[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    }

    const chunks: Uint8Array[] = [];
    const blockSize = 1152;
    for (let i = 0; i < pcm16.length; i += blockSize) {
      const slice = pcm16.subarray(i, i + blockSize);
      const encoded = encoder.encodeBuffer(slice);
      if (encoded && encoded.length > 0) {
        chunks.push(new Uint8Array(encoded));
      }
    }
    const flushed = encoder.flush();
    if (flushed && flushed.length > 0) {
      chunks.push(new Uint8Array(flushed));
    }

    const totalLen = chunks.reduce((sum, arr) => sum + arr.length, 0);
    const out = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  };

  let mp3Bytes = encodeOnce(samples);
  if (mp3Bytes.length <= maxBytes) {
    return { mp3Bytes, trimmedByEncoder: false, keptSampleRatio: 1 };
  }

  // Strictly guarantee under maxBytes by proportional sample trimming + re-encode
  const keepRatio = Math.max(0.02, Math.min(0.95, (maxBytes / mp3Bytes.length) * 0.92));
  const trimmedCount = Math.max(1152, Math.floor(samples.length * keepRatio));
  mp3Bytes = encodeOnce(samples.subarray(0, trimmedCount));
  return {
    mp3Bytes,
    trimmedByEncoder: true,
    keptSampleRatio: trimmedCount / Math.max(1, samples.length),
  };
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function fileToBase64(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer();
  return uint8ArrayToBase64(new Uint8Array(buf));
}

export interface CompressedAudioPayload {
  base64: string;
  mimeType: 'audio/mpeg';
  sizeBytes: number;
  compressed: boolean;
  trimmedPartial: boolean;
  analyzedDurationSec: number;
  totalDurationSec: number;
}

export async function compressOrTrimAudioFileInBrowser(
  file: File,
  onProgress?: (percent: number) => void
): Promise<CompressedAudioPayload> {
  onProgress?.(18);
  const arrayBuffer = await file.arrayBuffer();
  onProgress?.(34);

  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  if (!AudioCtx) {
    throw new Error('AUDIO_CONTEXT_UNAVAILABLE');
  }

  const audioCtx = new AudioCtx();
  try {
    const decoded = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
    onProgress?.(55);

    const totalDurationSec = Math.max(1, Math.round(decoded.duration));
    const channels: Float32Array[] = [];
    for (let c = 0; c < decoded.numberOfChannels; c += 1) {
      channels.push(decoded.getChannelData(c));
    }

    const monoRaw = downmixToMonoFloat32(channels);
    const plan = computeMonoResampleAndBitratePlan({
      durationSec: decoded.duration,
      maxTargetBytes: VERCEL_SAFE_AUDIO_BINARY_BYTES,
    });

    const maxSourceSamples = plan.willTrim
      ? Math.min(monoRaw.length, Math.floor(plan.maxDurationSec * decoded.sampleRate))
      : monoRaw.length;
    const monoClipped = maxSourceSamples < monoRaw.length ? monoRaw.subarray(0, maxSourceSamples) : monoRaw;
    const resampled = resampleMonoLinear(monoClipped, decoded.sampleRate, plan.targetSampleRate);
    onProgress?.(72);

    const { mp3Bytes, trimmedByEncoder, keptSampleRatio } = encodeMonoFloat32ToMp3({
      samples: resampled,
      sampleRate: plan.targetSampleRate,
      kbps: plan.targetKbps,
      maxBytes: VERCEL_SAFE_AUDIO_BINARY_BYTES,
    });
    onProgress?.(90);

    const trimmedPartial = plan.willTrim || trimmedByEncoder;
    const analyzedDurationSec = trimmedByEncoder
      ? Math.max(1, Math.round((maxSourceSamples / decoded.sampleRate) * keptSampleRatio))
      : plan.analyzedDurationSec;

    return {
      base64: uint8ArrayToBase64(mp3Bytes),
      mimeType: 'audio/mpeg',
      sizeBytes: mp3Bytes.length,
      compressed: true,
      trimmedPartial,
      analyzedDurationSec,
      totalDurationSec,
    };
  } finally {
    await audioCtx.close().catch(() => {});
  }
}

export interface AudioUploadPreparedResult {
  mode: 'file_uri' | 'fallback_inline';
  fileName: string;
  mimeType: string;
  size: number;
  fileUri?: string;
  geminiFileName?: string;
  fallbackBase64?: string;
  compressed: boolean;
  trimmedPartial: boolean;
  analyzedDurationSec?: number;
  totalDurationSec?: number;
}

class PolicyUploadError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function putFileWithProgressXhr(
  uploadUrl: string,
  file: File,
  mimeType: string,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal
): Promise<{ file?: { name?: string; uri?: string; mimeType?: string; state?: string } }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('X-Goog-Upload-Offset', '0');
    xhr.setRequestHeader('X-Goog-Upload-Command', 'upload, finalize');
    if (mimeType) {
      xhr.setRequestHeader('Content-Type', mimeType);
    }

    const abortHandler = () => {
      try {
        xhr.abort();
      } catch {
        // ignore
      }
      reject(new DOMException('Aborted', 'AbortError'));
    };

    if (signal) {
      if (signal.aborted) {
        abortHandler();
        return;
      }
      signal.addEventListener('abort', abortHandler, { once: true });
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const pct = Math.min(96, Math.max(8, Math.round((ev.loaded / ev.total) * 90) + 6));
        onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      signal?.removeEventListener('abort', abortHandler);
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText || '{}');
          resolve(parsed);
        } catch {
          reject(new Error('INVALID_UPLOAD_RESPONSE'));
        }
      } else {
        reject(new Error(`DIRECT_UPLOAD_HTTP_${xhr.status}`));
      }
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', abortHandler);
      reject(new Error('DIRECT_UPLOAD_CORS_OR_NETWORK'));
    };

    xhr.onabort = () => {
      signal?.removeEventListener('abort', abortHandler);
      reject(new DOMException('Aborted', 'AbortError'));
    };

    xhr.send(file);
  });
}

export function formatServerErrorWithStatus(message: string, status?: number): string {
  const clean = message.trim();
  if (typeof status !== 'number' || !Number.isFinite(status) || status < 400) {
    return clean;
  }
  const statusTag = `(HTTP ${status})`;
  if (clean.includes(statusTag) || clean.includes(`(${status})`)) {
    return clean;
  }
  return clean ? `${clean} ${statusTag}` : statusTag;
}

export async function uploadAudioForAnalysis({
  file,
  language = 'ar',
  onProgress,
  onStatusText,
  signal,
}: {
  file: File;
  language?: Language;
  onProgress?: (percent: number) => void;
  onStatusText?: (status: string) => void;
  signal?: AbortSignal;
}): Promise<AudioUploadPreparedResult> {
  const isAr = language === 'ar';
  const validation = validateAudioAnalysisFile(file, language);
  if (!validation.valid) {
    throw new Error(validation.error || 'INVALID_AUDIO_FILE');
  }

  onProgress?.(5);
  onStatusText?.(isAr ? 'جاري تجهيز رابط الرفع المباشر...' : 'Preparing direct upload...');

  const sessionRes = await fetch(getFullServerUrl('/api/audio/analyze'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getDeviceHeaders() },
    signal,
    body: JSON.stringify({
      action: 'upload-session',
      fileName: file.name,
      mimeType: validation.mimeType,
      size: file.size,
      language,
    }),
  });

  const sessionData = (await sessionRes.json().catch(() => ({}))) as {
    ok?: boolean;
    uploadUrl?: string;
    error?: string;
    code?: string;
  };

  if (!sessionRes.ok) {
    if (sessionRes.status === 403 || sessionData?.code === 'DEVICE_BLOCKED' || sessionData?.code === 'FEATURE_DISABLED') {
      throw new PolicyUploadError(
        formatServerErrorWithStatus(
          sessionData.error ||
            (isAr ? 'ميزة تحليل الصوت غير متاحة حالياً.' : 'Audio analysis is disabled.'),
          sessionRes.status
        ),
        sessionRes.status,
        sessionData.code || 'FEATURE_DISABLED'
      );
    }
    throw new Error(
      formatServerErrorWithStatus(
        sessionData.error ||
          (isAr
            ? 'تعذّر بدء جلسة رفع الملف الصوتي. حاول مرة أخرى.'
            : 'Failed to start audio upload session.'),
        sessionRes.status
      )
    );
  }

  if (sessionData.uploadUrl) {
    try {
      onStatusText?.(isAr ? 'جاري رفع الملف الصوتي...' : 'Uploading audio file...');
      const uploaded = await putFileWithProgressXhr(
        sessionData.uploadUrl,
        file,
        validation.mimeType,
        onProgress,
        signal
      );
      if (uploaded?.file?.uri) {
        onProgress?.(100);
        return {
          mode: 'file_uri',
          fileName: file.name,
          mimeType: uploaded.file.mimeType || validation.mimeType,
          size: file.size,
          fileUri: uploaded.file.uri,
          geminiFileName: uploaded.file.name,
          compressed: false,
          trimmedPartial: false,
        };
      }
    } catch (directErr) {
      if ((directErr as Error)?.name === 'AbortError') {
        throw directErr;
      }
      // Browser blocked direct CORS PUT or network failed -> fall back to browser mono MP3 compression/trim < 3 MB
    }
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  onStatusText?.(
    isAr
      ? 'الرفع المباشر متعذّر من المتصفح، جاري ضغط الصوت للرفع...'
      : 'Direct upload blocked; compressing audio to mono MP3...'
  );

  try {
    const compressed = await compressOrTrimAudioFileInBrowser(file, onProgress);
    onProgress?.(100);
    return {
      mode: 'fallback_inline',
      fileName: file.name,
      mimeType: compressed.mimeType,
      size: compressed.sizeBytes,
      fallbackBase64: compressed.base64,
      compressed: true,
      trimmedPartial: compressed.trimmedPartial,
      analyzedDurationSec: compressed.analyzedDurationSec,
      totalDurationSec: compressed.totalDurationSec,
    };
  } catch (compressErr) {
    if (file.size <= VERCEL_SAFE_AUDIO_BINARY_BYTES) {
      onProgress?.(75);
      const rawBase64 = await fileToBase64(file);
      onProgress?.(100);
      return {
        mode: 'fallback_inline',
        fileName: file.name,
        mimeType: validation.mimeType,
        size: file.size,
        fallbackBase64: rawBase64,
        compressed: false,
        trimmedPartial: false,
      };
    }
    const reason = compressErr instanceof Error ? compressErr.message : '';
    throw new Error(
      reason && reason !== 'AUDIO_CONTEXT_UNAVAILABLE'
        ? isAr
          ? 'تعذّر رفع الملف مباشرة أو ضغطه إلى MP3 تحت 3 ميجا. جرّب ملف MP3 أو WAV أصغر أو أعد المحاولة.'
          : 'Failed direct upload and browser MP3 compression. Please retry or try MP3/WAV.'
        : isAr
          ? 'تعذّر رفع الملف الصوتي الآن. اضغط إعادة المحاولة.'
          : 'Audio upload failed. Please retry.'
    );
  }
}

export function buildAudioAnalysisPrompt({
  userPrompt,
  language = 'ar',
  fileName,
  trimmedPartial = false,
  analyzedDurationSec,
  totalDurationSec,
}: {
  userPrompt?: string;
  language?: Language;
  fileName: string;
  trimmedPartial?: boolean;
  analyzedDurationSec?: number;
  totalDurationSec?: number;
}): string {
  const cleanQuestion = (userPrompt || '').trim();
  const partialBanner = trimmedPartial
    ? language === 'ar'
      ? `\n\nتنبيه إلزامي للمستخدم: الملف الأصلي (${fileName}) كان أكبر من الحد المسموح بعد الضغط، فتم ضغطه إلى MP3 أحادي (Mono) وقصّه لتحليل أول ${analyzedDurationSec || 'جزء'} ثانية تقريباً فقط${totalDurationSec ? ` من أصل ${totalDurationSec} ثانية` : ''}. اذكر هذه المعلومة بوضوح للمستخدم في بداية ردك.`
      : `\n\nMandatory note: "${fileName}" exceeded the compressed payload limit, so only the first ~${analyzedDurationSec || 'part'} seconds${totalDurationSec ? ` out of ${totalDurationSec} seconds` : ''} were analyzed. State this clearly at the start of your reply.`
    : '';

  if (cleanQuestion) {
    return language === 'ar'
      ? `الملف الصوتي المرفق اسمه "${fileName}". أجب عن سؤال المستخدم التالي بدقة وموضوعية بناءً على ما تسمعه في الملف الصوتي، دون تأليف أي اسم أغنية أو مغني أو ملحن إذا لم تكن متأكداً (قل "مش متأكد" واقترح Shazam عند السؤال عن الهوية)، ولا تكتب كلمات الأغنية كاملة أبداً.${partialBanner}\n\nسؤال المستخدم: ${cleanQuestion}`
      : `The attached audio file is named "${fileName}". Answer the user's question accurately based on the audio. Never fabricate song title/artist/composer if uncertain (say "not sure" and suggest Shazam), and never print full lyrics.${partialBanner}\n\nUser question: ${cleanQuestion}`;
  }

  return `حلّل الملف الصوتي المرفق ("${fileName}") تحليلاً احترافياً ودقيقاً وفق القواعد الصارمة التالية:${partialBanner}

- **لو الملف كلام فقط (بودكاست، تسجيل صوتي، محاضرة، مكالمة، حديث) وليس مزيكا أو غناء**: لخّصه بوضوح في نقاط مرتبة واذكر موضوعه ونبرته وأهم ما جاء فيه بدون إقحام بنود المزيكا.
- **لو الملف أغنية أو مقطوعة موسيقية**: قدّم التقرير المنظم التالي بجميع البنود الثمانية واضحة ومرقمة:
  1. **الاسم والمغني والملحن**: اذكرهم فقط لو متأكد فعلاً مع ذكر درجة الثقة (مثلاً: ثقة عالية / متوسطة). لو مش متأكد، اكتب صراحةً **"مش متأكد"** واقترح على المستخدم استخدام تطبيق **Shazam** للتعرف على الأغنية. **ممنوع تماماً التأليف أو اختراع أسماء.**
  2. **النوع والطابع** (الستايل الموسيقي والجو العام).
  3. **المقام (تقديري) مع السبب** (المقام أو السلم التقديري وسبب التقدير من الإحساس اللحني والقرار والربع تون إن وُجد).
  4. **الإيقاع والسرعة التقريبية BPM** (تقدير الإيقاع والسرعة بالـ BPM).
  5. **الآلات** (الآلات الموسيقية والإلكترونية المسموعة).
  6. **الصوت والأداء لو فيه غناء** (وصف طبقة الصوت، العرب، الإحساس، والتقنية لو في غناء؛ أو وضّح أنها موسيقى صامتة بدون غناء).
  7. **التركيب بالتوقيت (مقدمة، كوبليه، مذهب...)** (قسّم البناء الزمني التقريبي بالدقائق والثواني).
  8. **ملاحظات على صعوبة العزف** (مستوى الصعوبة والتفاصيل الفنية للعازفين).

**قيود صارمة:**
- **ممنوع تماماً كتابة كلمات الأغنية كاملة.**
- التزم بالصدق التام فيما تسمعه فعلاً ولا تخترع أي تفاصيل غير مسموعة.`;
}

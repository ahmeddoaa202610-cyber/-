import fs from 'fs';
import path from 'path';
import type { GoogleGenAI } from '@google/genai';
import type { Language } from '../src/types.ts';
import {
  PERSONAL_VOICE_SAMPLE_REL_PATH,
  formatPersonalVoiceMissingMessage,
  resolveServerVoice,
  type ServerVoiceEnv,
} from '../src/utils/voiceProfile.ts';

const CACHE_FILE_NAME = '.ahmed-voice-cache.json';

interface VoiceCacheFile {
  voiceId: string;
  sampleSize: number;
  clonedAt: string;
}

export class PersonalVoiceNotConfiguredError extends Error {
  status: number;
  code: string;

  constructor(language: Language) {
    super(formatPersonalVoiceMissingMessage(language));
    this.name = 'PersonalVoiceNotConfiguredError';
    this.status = 503;
    this.code = 'PERSONAL_VOICE_NOT_CONFIGURED';
  }
}

export function getServerVoiceEnv(): ServerVoiceEnv {
  return {
    elevenLabsApiKey: process.env.ELEVENLABS_API_KEY?.trim() || '',
    elevenLabsVoiceId: process.env.ELEVENLABS_VOICE_ID?.trim() || '',
    geminiReplicatedVoiceId: process.env.AHMED_REPLICATED_VOICE_ID?.trim() || '',
  };
}

let memoryVoiceIdCache: string | null = null;
let pendingClonePromise: Promise<string> | null = null;

function readCachedVoiceId(rootDir: string, sampleSize: number): string | null {
  if (memoryVoiceIdCache) return memoryVoiceIdCache;
  try {
    const cachePath = path.resolve(rootDir, CACHE_FILE_NAME);
    if (!fs.existsSync(cachePath)) return null;
    const raw = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as Partial<VoiceCacheFile>;
    if (raw.voiceId && raw.sampleSize === sampleSize) {
      memoryVoiceIdCache = raw.voiceId;
      return raw.voiceId;
    }
  } catch {
    // Ignore corrupt cache file
  }
  return null;
}

function writeCachedVoiceId(rootDir: string, voiceId: string, sampleSize: number): void {
  memoryVoiceIdCache = voiceId;
  try {
    const cachePath = path.resolve(rootDir, CACHE_FILE_NAME);
    const payload: VoiceCacheFile = {
      voiceId,
      sampleSize,
      clonedAt: new Date().toISOString(),
    };
    fs.writeFileSync(cachePath, JSON.stringify(payload, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only filesystems; in-memory cache still holds voiceId
  }
}

function clearCachedVoiceId(rootDir: string): void {
  memoryVoiceIdCache = null;
  try {
    const cachePath = path.resolve(rootDir, CACHE_FILE_NAME);
    if (fs.existsSync(cachePath)) {
      fs.unlinkSync(cachePath);
    }
  } catch {
    // ignore
  }
}

export async function getOrCreateElevenLabsClonedVoiceId(
  apiKey: string,
  rootDir: string
): Promise<string> {
  const envVoiceId = process.env.ELEVENLABS_VOICE_ID?.trim();
  if (envVoiceId) return envVoiceId;

  const samplePath = path.resolve(rootDir, PERSONAL_VOICE_SAMPLE_REL_PATH);
  if (!fs.existsSync(samplePath)) {
    throw new Error(`Personal voice sample file not found at ${PERSONAL_VOICE_SAMPLE_REL_PATH}`);
  }

  const audioBuffer = fs.readFileSync(samplePath);
  const cached = readCachedVoiceId(rootDir, audioBuffer.byteLength);
  if (cached) return cached;

  if (pendingClonePromise) {
    return pendingClonePromise;
  }

  pendingClonePromise = (async () => {
    try {
      const form = new FormData();
      form.append('name', 'Ahmed Abou El Nile Personal Voice');
      form.append(
        'description',
        'Personal cloned Egyptian Arabic male voice of Ahmed Abou El Nile'
      );
      form.append('remove_background_noise', 'true');
      form.append(
        'files',
        new Blob([audioBuffer], { type: 'audio/mpeg' }),
        'ahmed-abou-el-nile-sample.mp3'
      );

      const res = await fetch('https://api.elevenlabs.io/v1/voices/add', {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
        },
        body: form,
      });

      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`ElevenLabs voice clone error (${res.status}): ${errBody.slice(0, 300)}`);
      }

      const data = (await res.json()) as { voice_id?: string };
      if (!data.voice_id) {
        throw new Error('ElevenLabs did not return a voice_id after cloning.');
      }

      writeCachedVoiceId(rootDir, data.voice_id, audioBuffer.byteLength);
      return data.voice_id;
    } finally {
      pendingClonePromise = null;
    }
  })();

  return pendingClonePromise;
}

async function synthesizeWithElevenLabs(params: {
  apiKey: string;
  initialVoiceId: string;
  text: string;
  language: Language;
  rootDir: string;
}): Promise<{ audioDataUrl: string; voiceUsed: string; provider: string }> {
  const { apiKey, initialVoiceId, text, language, rootDir } = params;
  let voiceId = initialVoiceId || (await getOrCreateElevenLabsClonedVoiceId(apiKey, rootDir));

  const callElevenLabsTts = async (targetVoiceId: string) => {
    return fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(targetVoiceId)}?output_format=mp3_44100_128`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text,
          model_id: 'eleven_multilingual_v2',
          language_code: language === 'ar' ? 'ar' : 'en',
          voice_settings: {
            stability: 0.5,
            similarity_boost: 0.85,
            style: 0.25,
            use_speaker_boost: true,
          },
        }),
      }
    );
  };

  let res = await callElevenLabsTts(voiceId);

  // If cached voice ID was deleted in ElevenLabs dashboard, re-clone automatically once
  if (res.status === 404 && !process.env.ELEVENLABS_VOICE_ID?.trim()) {
    clearCachedVoiceId(rootDir);
    voiceId = await getOrCreateElevenLabsClonedVoiceId(apiKey, rootDir);
    res = await callElevenLabsTts(voiceId);
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`ElevenLabs TTS failed (${res.status}): ${errText.slice(0, 300)}`);
  }

  const arrayBuf = await res.arrayBuffer();
  const base64Audio = Buffer.from(arrayBuf).toString('base64');
  if (!base64Audio) {
    throw new Error('ElevenLabs returned an empty audio stream.');
  }

  return {
    audioDataUrl: `data:audio/mpeg;base64,${base64Audio}`,
    voiceUsed: voiceId,
    provider: 'elevenlabs',
  };
}

export async function synthesizeSpeech(params: {
  requestedVoice: unknown;
  text: string;
  language: Language;
  audioAi: GoogleGenAI | null;
  rootDir: string;
}): Promise<{ audioDataUrl: string; voiceUsed: string; voiceMode: string; provider: string }> {
  const { requestedVoice, text, language, audioAi, rootDir } = params;
  const env = getServerVoiceEnv();
  const resolved = resolveServerVoice(requestedVoice, env);

  if (resolved.mode === 'unconfigured') {
    throw new PersonalVoiceNotConfiguredError(language);
  }

  if (resolved.mode === 'elevenlabs') {
    const result = await synthesizeWithElevenLabs({
      apiKey: env.elevenLabsApiKey || '',
      initialVoiceId: resolved.voiceId,
      text,
      language,
      rootDir,
    });
    return {
      ...result,
      voiceMode: 'elevenlabs',
    };
  }

  if (!audioAi) {
    throw new Error(
      language === 'ar'
        ? 'GEMINI_API_KEY غير مضبوط على الخادم.'
        : 'GEMINI_API_KEY is not configured on the server.'
    );
  }

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text,
        annotations: [
          {
            type: 'speech_metadata',
            style:
              language === 'ar'
                ? 'Warm, friendly, relaxed young Egyptian male speaking natural Cairo Egyptian Arabic at a clear comfortable conversational pace'
                : 'Warm, friendly, relaxed young Egyptian male speaking clearly and naturally at a comfortable conversational pace',
          },
        ],
      },
    ] as never,
    response_format: { type: 'audio' } as never,
    generation_config: {
      speech_config: [
        {
          language: language === 'ar' ? 'ar-EG' : 'en-US',
          voice: resolved.voiceId,
        },
      ],
    } as never,
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error(
      language === 'ar' ? 'تعذّر توليد الصوت من الخادم.' : 'Could not generate audio from server.'
    );
  }

  return {
    audioDataUrl: `data:${audio.mime_type || 'audio/wav'};base64,${audio.data}`,
    voiceUsed: resolved.voiceId,
    voiceMode: resolved.mode,
    provider: 'gemini',
  };
}

export async function transcribeAudioWithGemini(params: {
  audioAi: GoogleGenAI;
  audioBase64: string;
  mimeType: string;
  language: Language;
}): Promise<string> {
  const { audioAi, audioBase64, mimeType, language } = params;
  const cleanMime = mimeType.split(';')[0].trim() || 'audio/webm';

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.5-transcribe',
    input: [
      {
        type: 'audio',
        data: audioBase64,
        mime_type: cleanMime,
      },
      {
        type: 'text',
        text:
          language === 'ar'
            ? 'فرّغ الكلام المسموع في هذا التسجيل بدقة (لهجة مصرية أو عربية أو إنجليزية) بدون أي إضافات أو شرح. إذا كان التسجيل صامتاً أو لا يحتوي على كلام واضح فأرجع نصاً فارغاً.'
            : 'Transcribe the spoken speech in this audio accurately with no extra commentary. If silent or unclear, return empty text.',
      },
    ] as never,
    store: false,
  });

  return (interaction.output_text || '').trim();
}

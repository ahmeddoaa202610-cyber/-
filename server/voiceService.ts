import type { GoogleGenAI } from '@google/genai';
import type { Language } from '../src/types.ts';
import {
  isSupportedVoicePreset,
  resolveVoiceProfile,
} from '../src/utils/voiceProfile.ts';
import { isRetryableBusyError } from '../serverUtils.ts';
import { applyRobotEffectToWavBuffer } from './robotAudio.ts';

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function synthesizeSpeech(params: {
  requestedVoice: unknown;
  voiceProfile?: unknown;
  text: string;
  language: Language;
  audioAi: GoogleGenAI | null;
  rootDir?: string;
}): Promise<{
  audioDataUrl: string;
  voiceUsed: string;
  voiceMode: string;
  provider: string;
  presetId: string;
}> {
  const { requestedVoice, voiceProfile, text, language, audioAi } = params;

  if (
    voiceProfile !== undefined &&
    voiceProfile !== null &&
    String(voiceProfile).trim() !== '' &&
    !isSupportedVoicePreset(voiceProfile)
  ) {
    const err = new Error('VOICE_UNAVAILABLE') as Error & { code?: string };
    err.code = 'VOICE_UNAVAILABLE';
    throw err;
  }

  const resolved = resolveVoiceProfile(requestedVoice, voiceProfile);

  if (!audioAi) {
    throw new Error('AUDIO_AI_UNAVAILABLE');
  }

  const ttsModels = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'] as const;
  let lastError: unknown = null;

  for (let m = 0; m < ttsModels.length; m += 1) {
    const model = ttsModels[m];
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const interaction = await audioAi.interactions.create({
          model,
          input: [
            {
              type: 'text',
              text,
              annotations: [
                {
                  type: 'speech_metadata',
                  style: language === 'ar' ? resolved.speechStyleAr : resolved.speechStyleEn,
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
        if (audio?.data) {
          const mimeType = audio.mime_type || 'audio/wav';
          let finalBase64 = audio.data;
          if (resolved.audioEffect === 'robot' && mimeType.toLowerCase().includes('wav')) {
            try {
              const modulated = applyRobotEffectToWavBuffer(Buffer.from(audio.data, 'base64'));
              finalBase64 = modulated.toString('base64');
            } catch {
              finalBase64 = audio.data;
            }
          }
          return {
            audioDataUrl: `data:${mimeType};base64,${finalBase64}`,
            voiceUsed: resolved.voiceId,
            voiceMode: resolved.mode,
            provider: 'gemini',
            presetId: resolved.presetId,
          };
        }
        throw new Error('EMPTY_TTS_AUDIO');
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const isDailyQuota = /rate limit exceeded|requests per day/i.test(msg);
        if (!isDailyQuota && isRetryableBusyError(err) && attempt < 2) {
          await delay(attempt * 400);
          continue;
        }
        break;
      }
    }
  }

  throw lastError ?? new Error('TTS_FAILED');
}

export async function transcribeAudioWithGemini(params: {
  audioAi: GoogleGenAI;
  audioBase64: string;
  mimeType: string;
  language: Language;
}): Promise<string> {
  const { audioAi, audioBase64, mimeType, language } = params;
  if (!audioBase64 || audioBase64.trim().length < 1500) {
    return '';
  }
  const cleanMime = mimeType.split(';')[0].trim() || 'audio/webm';
  const langCode = language === 'ar' ? 'ar-EG' : 'en-US';

  let lastError: unknown = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: audioBase64,
            mime_type: cleanMime,
          },
        ],
        generation_config: {
          transcription_config: {
            language_codes: [langCode],
          },
        },
        store: false,
      });

      return (interaction.output_text || '').trim();
    } catch (err) {
      lastError = err;
      if (isRetryableBusyError(err) && attempt < 2) {
        await delay(attempt * 400);
        continue;
      }
      throw err;
    }
  }

  throw lastError ?? new Error('STT_FAILED');
}

export async function createLiveEphemeralToken(params: {
  apiKey: string;
}): Promise<{ token: string; wsUrl: string }> {
  const { apiKey } = params;
  const { GoogleGenAI } = await import('@google/genai');
  const liveAi = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1alpha',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const authToken = await liveAi.authTokens.create({
    config: {
      uses: 3,
      newSessionExpireTime: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      expireTime: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    },
  });

  const token = authToken.name || '';
  return {
    token,
    wsUrl: `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${token}`,
  };
}

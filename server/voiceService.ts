import type { GoogleGenAI } from '@google/genai';
import type { Language } from '../src/types.ts';
import { resolveServerVoice } from '../src/utils/voiceProfile.ts';
import { isRetryableBusyError } from '../serverUtils.ts';

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function synthesizeSpeech(params: {
  requestedVoice: unknown;
  text: string;
  language: Language;
  audioAi: GoogleGenAI | null;
  rootDir?: string;
}): Promise<{ audioDataUrl: string; voiceUsed: string; voiceMode: string; provider: string }> {
  const { requestedVoice, text, language, audioAi } = params;
  const resolved = resolveServerVoice(requestedVoice);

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
        if (audio?.data) {
          return {
            audioDataUrl: `data:${audio.mime_type || 'audio/wav'};base64,${audio.data}`,
            voiceUsed: resolved.voiceId,
            voiceMode: resolved.mode,
            provider: 'gemini',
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
  const cleanMime = mimeType.split(';')[0].trim() || 'audio/webm';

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

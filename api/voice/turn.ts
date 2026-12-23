import 'dotenv/config';
import { DEFAULT_GEMINI_VOICE } from '../../src/utils/voiceProfile.ts';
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

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const {
    audioBase64,
    mimeType = 'audio/webm',
    text,
    language = 'ar',
    voice = DEFAULT_GEMINI_VOICE,
    memoryContext = '',
    history = [],
  } = req.body ?? {};
  const lang: 'ar' | 'en' = language === 'en' ? 'en' : 'ar';

  const ai = getAiClient();
  const audioAi = getAudioAiClient();
  if (!ai || !audioAi) {
    res.status(503).json({
      error:
        lang === 'ar'
          ? 'في ضغط دلوقتي، جرّب تاني بعد شوية'
          : 'Things are busy right now, please try again in a moment.',
      code: 'BUSY',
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

    const voiceSystemInstruction =
      lang === 'ar'
        ? `${CORE_IDENTITY_INSTRUCTION}${safeMemory}\n\nملاحظة للمحادثة الصوتية المباشرة: رد بإيجاز طبيعي وواضح باللهجة المصرية العامية كأنك تتحدث وجهاً لوجه مع المستخدم، وبدون رموز أو تنسيق Markdown أو قوائم طويلة.`
        : `${CORE_IDENTITY_INSTRUCTION}${safeMemory}\n\nLive voice note: Reply naturally, warmly, and concisely for spoken conversation without Markdown symbols.`;

    const { text: assistantText } = await generateTextWithRetryAndFallback({
      ai,
      contents,
      systemInstruction: voiceSystemInstruction,
    });

    try {
      const tts = await synthesizeSpeech({
        requestedVoice: voice,
        text: assistantText.slice(0, 2500),
        language: lang,
        audioAi,
      });

      res.status(200).json({
        userTranscript,
        assistantText,
        audioDataUrl: tts.audioDataUrl,
        voiceUsed: tts.voiceUsed,
        voiceMode: tts.voiceMode,
        provider: tts.provider,
      });
    } catch {
      // Return assistant text cleanly so client can speak it via fallback without showing any voice error
      res.status(200).json({
        userTranscript,
        assistantText,
        audioDataUrl: null,
        voiceUsed: DEFAULT_GEMINI_VOICE,
        voiceMode: 'prebuilt',
        provider: 'browser-fallback',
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

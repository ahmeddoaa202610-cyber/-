import 'dotenv/config';
import {
  UNIFIED_VOICE_ID,
} from '../../src/utils/voiceProfile.ts';
import {
  synthesizeSpeech,
  getServerVoiceEnv,
  PersonalVoiceNotConfiguredError,
  transcribeAudioWithGemini,
} from '../../server/voiceService.ts';
import {
  getAiClient,
  getAudioAiClient,
  CORE_IDENTITY_INSTRUCTION,
  buildInputSteps,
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
    voice = UNIFIED_VOICE_ID,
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
          ? 'GEMINI_API_KEY غير مضبوط على الخادم.'
          : 'GEMINI_API_KEY is not configured on the server.',
      code: 'MISSING_API_KEY',
    });
    return;
  }

  const rootDir = process.cwd();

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
    const inputSteps = buildInputSteps([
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

    const chatInteraction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: inputSteps as never,
      system_instruction: voiceSystemInstruction,
      store: false,
    });

    const assistantText = (chatInteraction.output_text || '').trim();
    if (!assistantText) {
      res.status(502).json({
        error:
          lang === 'ar' ? 'لم يرد الذكاء الاصطناعي بنص.' : 'Gemini did not return a text response.',
      });
      return;
    }

    try {
      const tts = await synthesizeSpeech({
        requestedVoice: voice,
        text: assistantText.slice(0, 2500),
        language: lang,
        audioAi,
        rootDir,
      });

      res.status(200).json({
        userTranscript,
        assistantText,
        audioDataUrl: tts.audioDataUrl,
        voiceUsed: tts.voiceUsed,
        voiceMode: tts.voiceMode,
        provider: tts.provider,
      });
    } catch (ttsErr: unknown) {
      if (ttsErr instanceof PersonalVoiceNotConfiguredError) {
        res.status(ttsErr.status).json({
          userTranscript,
          assistantText,
          audioDataUrl: null,
          error: ttsErr.message,
          code: ttsErr.code,
        });
        return;
      }
      throw ttsErr;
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

import 'dotenv/config';
import {
  DEFAULT_GEMINI_VOICE,
  resolveVoiceProfile,
} from '../../src/utils/voiceProfile.ts';
import {
  createLiveEphemeralToken,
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
  if (req.method !== 'POST' && req.method !== 'GET') {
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

  const queryAction = req.query?.action;
  const bodyAction = parsedBody?.action;
  const isTokenRequest = queryAction === 'token' || bodyAction === 'token';

  const rawLanguage = parsedBody?.language || req.query?.lang || req.query?.language || 'ar';
  const lang: 'ar' | 'en' = rawLanguage === 'en' ? 'en' : 'ar';

  const policy = await enforceDeviceAndFeaturePolicy({
    deviceId: extractDeviceIdFromHeaders(req.headers),
    feature: 'voice',
    language: lang,
  });
  if (!policy.allowed) {
    res.status(policy.status).json({ error: policy.error, code: policy.code });
    return;
  }

  if (isTokenRequest) {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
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
      const { token, wsUrl } = await createLiveEphemeralToken({ apiKey });
      res.status(200).json({
        ok: true,
        token,
        model: 'gemini-4-live',
        wsUrl,
      });
      return;
    } catch (err: unknown) {
      console.error('[voice/turn] ephemeral token error:', err);
      const formatted = formatGeminiError(err, lang);
      res.status(formatted.status).json({
        error: formatted.message,
        code: formatted.code,
      });
      return;
    }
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
        ? `${CORE_IDENTITY_INSTRUCTION}${safeMemory}${safePersonality}${safeCustom}\n\nملاحظة للمحادثة الصوتية المباشرة: افهم كلام المستخدم باللهجة المصرية العامية (ar-EG)، ورد بإيجاز طبيعي وواضح باللهجة المصرية العامية كأنك تتحدث وجهاً لوجه مع المستخدم. اكتب كل الكلام العربي بحروف عربية واضحة فقط (ممنوع تماماً الفرانكو أو كتابة العربي بحروف إنجليزية)، واحتفظ بأسماء الأغاني والمغنيين والفرق الأجنبية كما هي بلغتها وحروفها الأصلية من غير ترجمة (مثل Taylor Swift أو Shape of You)، وبدون رموز أو تنسيق Markdown أو قوائم طويلة. بالنسبة للأغاني والمهرجانات: ممنوع تسأل المستخدم عن اسم الأغنية أو الفنان — لو طلب مثلًا "هات مهرجان" أو "شغل أي حاجة" أو "أغنية حزينة" تعامل على أنه سيتم تشغيل أول نتيجة بحث مباشرة.`
        : `${CORE_IDENTITY_INSTRUCTION}${safeMemory}${safePersonality}${safeCustom}\n\nLive voice note: Reply naturally, warmly, and concisely for spoken conversation without Markdown symbols. Keep foreign song titles and artist names in their original script without translation. For music requests, never ask the user for a specific song title or artist — broad requests like "play something", "mahragan", or "sad song" play the first search result immediately.`;

    const { text: assistantText } = await generateTextWithRetryAndFallback({
      ai,
      contents,
      systemInstruction: voiceSystemInstruction,
    });

    res.status(200).json({
      userTranscript,
      assistantText,
      audioDataUrl: null,
    });
  } catch (err: unknown) {
    console.error('[voice/turn] error:', err);
    const formatted = formatGeminiError(err, lang);
    res.status(formatted.status).json({
      error: formatted.message,
      code: formatted.code,
    });
  }
}

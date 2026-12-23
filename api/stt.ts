import 'dotenv/config';
import { getAudioAiClient, formatGeminiError } from '../serverUtils.ts';
import { transcribeAudioWithGemini } from '../server/voiceService.ts';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const { audioBase64, mimeType = 'audio/webm', language = 'ar' } = req.body ?? {};
  const lang: 'ar' | 'en' = language === 'en' ? 'en' : 'ar';

  if (typeof audioBase64 !== 'string' || !audioBase64.trim()) {
    res.status(400).json({
      error: lang === 'ar' ? 'لم يتم استلام تسجيل صوتي.' : 'No audio recording received.',
    });
    return;
  }

  const audioAi = getAudioAiClient();
  if (!audioAi) {
    res.status(503).json({
      error:
        lang === 'ar'
          ? 'GEMINI_API_KEY غير مضبوط على الخادم.'
          : 'GEMINI_API_KEY is not configured on the server.',
      code: 'MISSING_API_KEY',
    });
    return;
  }

  try {
    const transcript = await transcribeAudioWithGemini({
      audioAi,
      audioBase64: audioBase64.trim(),
      mimeType: typeof mimeType === 'string' ? mimeType : 'audio/webm',
      language: lang,
    });
    res.status(200).json({ transcript });
  } catch (err) {
    console.error('[stt] error:', err);
    const formatted = formatGeminiError(err, lang);
    res.status(formatted.status).json({
      error: formatted.message,
      code: formatted.code,
    });
  }
}

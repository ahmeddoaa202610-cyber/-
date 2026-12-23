import 'dotenv/config';
import {
  UNIFIED_VOICE_ID,
} from '../src/utils/voiceProfile.ts';
import {
  synthesizeSpeech,
  getServerVoiceEnv,
  PersonalVoiceNotConfiguredError,
} from '../server/voiceService.ts';
import {
  getAudioAiClient,
  formatGeminiError,
} from '../serverUtils.ts';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const { text, language = 'ar', voice = UNIFIED_VOICE_ID } = req.body ?? {};
  const lang: 'ar' | 'en' = language === 'en' ? 'en' : 'ar';

  if (typeof text !== 'string' || !text.trim()) {
    res.status(400).json({
      error: lang === 'ar' ? 'لا يوجد نص لقراءته.' : 'No text provided to speak.',
    });
    return;
  }

  const audioAi = getAudioAiClient();
  const cleanedText = text.trim().slice(0, 3000);
  const rootDir = process.cwd();

  try {
    const result = await synthesizeSpeech({
      requestedVoice: voice,
      text: cleanedText,
      language: lang,
      audioAi,
      rootDir,
    });

    res.status(200).json(result);
  } catch (err: unknown) {
    if (err instanceof PersonalVoiceNotConfiguredError) {
      res.status(err.status).json({
        error: err.message,
        code: err.code,
      });
      return;
    }
    console.error('[tts] error:', err);
    const formatted = formatGeminiError(err, lang);
    res.status(formatted.status).json({
      error: formatted.message,
      code: formatted.code,
    });
  }
}

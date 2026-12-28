import 'dotenv/config';
import {
  DEFAULT_GEMINI_VOICE,
  isSupportedVoicePreset,
  resolveVoiceProfile,
} from '../src/utils/voiceProfile.ts';
import { synthesizeSpeech } from '../server/voiceService.ts';
import { getAudioAiClient } from '../serverUtils.ts';
import {
  enforceDeviceAndFeaturePolicy,
  extractDeviceIdFromHeaders,
} from '../server/supabaseAdmin.ts';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const {
    text,
    language = 'ar',
    voice = DEFAULT_GEMINI_VOICE,
    voiceProfile,
  } = req.body ?? {};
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

  if (
    voiceProfile !== undefined &&
    voiceProfile !== null &&
    String(voiceProfile).trim() !== '' &&
    !isSupportedVoicePreset(voiceProfile)
  ) {
    res.status(400).json({
      error: lang === 'ar' ? 'هذا الصوت غير متاح حالياً.' : 'This voice is currently unavailable.',
      code: 'VOICE_UNAVAILABLE',
      unavailable: true,
    });
    return;
  }

  if (typeof text !== 'string' || !text.trim()) {
    res.status(400).json({
      error: lang === 'ar' ? 'لا يوجد نص لقراءته.' : 'No text provided to speak.',
    });
    return;
  }

  const audioAi = getAudioAiClient();
  const cleanedText = text.trim().slice(0, 3000);
  const resolved = resolveVoiceProfile(voice, voiceProfile);

  try {
    const result = await synthesizeSpeech({
      requestedVoice: voice,
      voiceProfile,
      text: cleanedText,
      language: lang,
      audioAi,
    });

    res.status(200).json(result);
  } catch (err) {
    if ((err as { code?: string })?.code === 'VOICE_UNAVAILABLE') {
      res.status(400).json({
        error: lang === 'ar' ? 'هذا الصوت غير متاح حالياً.' : 'This voice is currently unavailable.',
        code: 'VOICE_UNAVAILABLE',
        unavailable: true,
      });
      return;
    }
    res.status(200).json({
      audioDataUrl: null,
      voiceUsed: resolved.voiceId,
      voiceMode: 'prebuilt',
      provider: 'browser-fallback',
      presetId: resolved.presetId,
    });
  }
}

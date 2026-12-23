import 'dotenv/config';
import { DEFAULT_GEMINI_VOICE, resolveServerVoice } from '../src/utils/voiceProfile.ts';

export default function handler(_req: any, res: any) {
  const configured = Boolean(
    process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY'
  );
  const resolvedDefaultVoice = resolveServerVoice(DEFAULT_GEMINI_VOICE);

  res.setHeader('Content-Type', 'application/json');
  res.status(200).json({
    ok: true,
    geminiConfigured: configured,
    textModel: 'gemini-3.5-flash-lite',
    imageModel: 'gemini-3.1-flash-lite-image',
    ttsModel: 'gemini-3.8-flash-lite-tts',
    sttModel: 'gemini-3.5-transcribe',
    defaultVoice: DEFAULT_GEMINI_VOICE,
    resolvedDefaultVoice: resolvedDefaultVoice.voiceId,
    voiceMode: resolvedDefaultVoice.mode,
    sttReady: configured,
  });
}

import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import {
  PERSONAL_VOICE_SAMPLE_REL_PATH,
  UNIFIED_VOICE_ID,
  resolveServerVoice,
} from '../src/utils/voiceProfile.ts';
import { getServerVoiceEnv } from '../server/voiceService.ts';

export default function handler(req: any, res: any) {
  const configured = Boolean(
    process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY'
  );
  const voiceEnv = getServerVoiceEnv();
  const resolvedDefaultVoice = resolveServerVoice(UNIFIED_VOICE_ID, voiceEnv);
  const personalSampleAvailable = fs.existsSync(
    path.resolve(process.cwd(), PERSONAL_VOICE_SAMPLE_REL_PATH)
  );

  res.setHeader('Content-Type', 'application/json');
  res.status(200).json({
    ok: true,
    geminiConfigured: configured,
    textModel: 'gemini-3.5-flash-lite',
    imageModel: 'gemini-3.1-flash-lite-image',
    ttsModel: 'gemini-3.8-flash-lite-tts',
    sttModel: 'gemini-3.5-transcribe',
    liveModel: 'gemini-4-live',
    defaultVoice: UNIFIED_VOICE_ID,
    resolvedDefaultVoice: resolvedDefaultVoice.voiceId || null,
    voiceMode: resolvedDefaultVoice.mode,
    personalVoiceReady: resolvedDefaultVoice.mode !== 'unconfigured',
    personalVoiceProvider:
      resolvedDefaultVoice.mode === 'elevenlabs'
        ? 'elevenlabs'
        : resolvedDefaultVoice.mode === 'gemini-replicated'
          ? 'gemini-replicated'
          : 'none',
    sttReady: configured,
    personalSampleAvailable,
  });
}

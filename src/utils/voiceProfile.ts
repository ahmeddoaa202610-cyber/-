import type { AppSettings, GeminiVoiceId, Language } from '../types.ts';

export const DEFAULT_GEMINI_VOICE: GeminiVoiceId = 'ar-eg-concierge-1';
export const UNIFIED_VOICE_ID: GeminiVoiceId = DEFAULT_GEMINI_VOICE;

// Tiny valid silent PCM WAV (44 bytes header + 8 bytes silence) for unlocking HTML5 <audio> on first tap
export const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export interface VoiceOption {
  id: GeminiVoiceId;
  labelAr: string;
  labelEn: string;
}

export const VOICE_OPTIONS: VoiceOption[] = [
  {
    id: 'ar-eg-concierge-1',
    labelAr: 'الصوت المصري الافتراضي',
    labelEn: 'Default Egyptian Voice',
  },
  {
    id: 'ar-eg-techagent-12',
    labelAr: 'مصري هادي ومحاوري',
    labelEn: 'Warm Conversational Egyptian',
  },
  {
    id: 'ar-eg-concierge-4',
    labelAr: 'مصري دافئ وواضح',
    labelEn: 'Warm Clear Egyptian',
  },
  {
    id: 'ar-eg-storyteller-3',
    labelAr: 'حكواتي مصري',
    labelEn: 'Egyptian Storyteller',
  },
  {
    id: 'Zephyr',
    labelAr: 'Zephyr (هادئ)',
    labelEn: 'Zephyr (Calm)',
  },
  {
    id: 'Kore',
    labelAr: 'Kore (ناعم)',
    labelEn: 'Kore (Soft)',
  },
  {
    id: 'Puck',
    labelAr: 'Puck (حيوي)',
    labelEn: 'Puck (Bright)',
  },
  {
    id: 'Charon',
    labelAr: 'Charon (عميق)',
    labelEn: 'Charon (Deep)',
  },
  {
    id: 'Fenrir',
    labelAr: 'Fenrir (قوي)',
    labelEn: 'Fenrir (Bold)',
  },
];

const ALLOWED_VOICE_SET = new Set<string>(VOICE_OPTIONS.map((v) => v.id));

export function isSupportedVoiceId(value: unknown): value is GeminiVoiceId {
  return typeof value === 'string' && ALLOWED_VOICE_SET.has(value);
}

export interface ServerVoiceEnv {
  elevenLabsApiKey?: string | null;
  elevenLabsVoiceId?: string | null;
  geminiReplicatedVoiceId?: string | null;
}

export interface ResolvedServerVoice {
  requestedId: GeminiVoiceId;
  mode: 'prebuilt';
  voiceId: GeminiVoiceId;
}

/**
 * Always resolves to the standard Gemini AI voice (never cloned/missing-key errors).
 */
export function resolveServerVoice(
  requested: unknown,
  _env: ServerVoiceEnv | string | null = {}
): ResolvedServerVoice {
  const safeRequested: GeminiVoiceId = isSupportedVoiceId(requested)
    ? requested
    : DEFAULT_GEMINI_VOICE;

  return {
    requestedId: safeRequested,
    mode: 'prebuilt',
    voiceId: safeRequested,
  };
}

export function getVoiceLabel(id: GeminiVoiceId, language: Language): string {
  const found = VOICE_OPTIONS.find((v) => v.id === id);
  if (!found) return id;
  return language === 'en' ? found.labelEn : found.labelAr;
}

/**
 * Migrates previously saved settings (including legacy 'ahmed-personal') onto the standard Gemini AI voice.
 */
export function migrateVoiceSettings(
  parsed: Partial<AppSettings> & { voiceProfileV2?: boolean; voiceProfileV3?: boolean },
  defaults: AppSettings
): AppSettings {
  const merged: AppSettings = { ...defaults, ...parsed };

  if (!isSupportedVoiceId(merged.geminiVoice)) {
    merged.geminiVoice = DEFAULT_GEMINI_VOICE;
  }

  if (!parsed.voiceProfileV3) {
    if (!parsed.voiceEngine || parsed.voiceEngine === 'browser') {
      merged.voiceEngine = 'gemini';
    }
    merged.voiceProfileV3 = true;
  }

  return merged;
}

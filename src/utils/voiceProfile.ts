import type { AppSettings, GeminiVoiceId, Language } from '../types.ts';

export const PERSONAL_VOICE_SAMPLE_URL = '/assets/aistudio/_______________71f47a5b.mp3';
export const PERSONAL_VOICE_SAMPLE_REL_PATH = 'public/assets/aistudio/_______________71f47a5b.mp3';

export const UNIFIED_VOICE_ID: GeminiVoiceId = 'ahmed-personal';

// Tiny valid silent PCM WAV (44 bytes header + 8 bytes silence) for unlocking HTML5 <audio> on iOS/Android tap
export const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export interface VoiceOption {
  id: GeminiVoiceId;
  labelAr: string;
  labelEn: string;
}

export const VOICE_OPTIONS: VoiceOption[] = [
  {
    id: 'ahmed-personal',
    labelAr: 'صوت أحمد الشخصي (مستنسخ)',
    labelEn: 'Ahmed Personal Cloned Voice',
  },
  {
    id: 'ar-eg-concierge-1',
    labelAr: 'شاب مصري ودود (مصري 1)',
    labelEn: 'Youthful Egyptian Male 1',
  },
  {
    id: 'ar-eg-techagent-12',
    labelAr: 'مصري هادي ومحاوري (مصري 2)',
    labelEn: 'Warm Conversational Egyptian 2',
  },
  {
    id: 'ar-eg-concierge-4',
    labelAr: 'مصري دافئ وواضح (مصري 3)',
    labelEn: 'Warm Clear Egyptian 3',
  },
  {
    id: 'ar-eg-storyteller-3',
    labelAr: 'حكواتي مصري (مصري 4)',
    labelEn: 'Egyptian Storyteller 4',
  },
  {
    id: 'Zephyr',
    labelAr: 'Zephyr (كلاسيكي هادئ)',
    labelEn: 'Zephyr (Classic Calm)',
  },
  {
    id: 'Kore',
    labelAr: 'Kore (كلاسيكي ناعم)',
    labelEn: 'Kore (Classic Soft)',
  },
  {
    id: 'Puck',
    labelAr: 'Puck (كلاسيكي حيوي)',
    labelEn: 'Puck (Classic Bright)',
  },
  {
    id: 'Charon',
    labelAr: 'Charon (كلاسيكي عميق)',
    labelEn: 'Charon (Classic Deep)',
  },
  {
    id: 'Fenrir',
    labelAr: 'Fenrir (كلاسيكي قوي)',
    labelEn: 'Fenrir (Classic Bold)',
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
  mode: 'elevenlabs' | 'gemini-replicated' | 'prebuilt' | 'unconfigured';
  voiceId: string;
}

/**
 * Resolves the requested voice ID strictly without ever substituting a default/prebuilt voice
 * when the personal cloned voice ('ahmed-personal') is selected and cloning credentials are missing.
 */
export function resolveServerVoice(
  requested: unknown,
  env: ServerVoiceEnv | string | null = {}
): ResolvedServerVoice {
  const safeRequested: GeminiVoiceId = isSupportedVoiceId(requested) ? requested : UNIFIED_VOICE_ID;
  const normalizedEnv: ServerVoiceEnv =
    typeof env === 'string' || env === null ? { geminiReplicatedVoiceId: env } : env;

  const elevenKey = normalizedEnv.elevenLabsApiKey?.trim() || '';
  const elevenVoice = normalizedEnv.elevenLabsVoiceId?.trim() || '';
  const geminiReplicated = normalizedEnv.geminiReplicatedVoiceId?.trim() || '';

  if (safeRequested === UNIFIED_VOICE_ID) {
    if (elevenKey) {
      return {
        requestedId: safeRequested,
        mode: 'elevenlabs',
        voiceId: elevenVoice,
      };
    }
    if (geminiReplicated) {
      return {
        requestedId: safeRequested,
        mode: 'gemini-replicated',
        voiceId: geminiReplicated,
      };
    }
    return {
      requestedId: safeRequested,
      mode: 'unconfigured',
      voiceId: '',
    };
  }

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
 * Migrates previously saved settings that defaulted to legacy `'Zephyr'` / `'browser'`
 * onto the unified personal cloned voice once, while respecting subsequent user choices.
 */
export function migrateVoiceSettings(
  parsed: Partial<AppSettings> & { voiceProfileV2?: boolean },
  defaults: AppSettings
): AppSettings {
  const merged: AppSettings = { ...defaults, ...parsed };

  if (!parsed.voiceProfileV2) {
    if (!parsed.geminiVoice || parsed.geminiVoice === 'Zephyr') {
      merged.geminiVoice = UNIFIED_VOICE_ID;
    }
    if (!parsed.voiceEngine || parsed.voiceEngine === 'browser') {
      merged.voiceEngine = 'gemini';
    }
    merged.voiceProfileV2 = true;
  } else if (!isSupportedVoiceId(merged.geminiVoice)) {
    merged.geminiVoice = UNIFIED_VOICE_ID;
  }

  return merged;
}

export function formatPersonalVoiceMissingMessage(language: Language): string {
  return language === 'ar'
    ? 'تعذّر توليد صوتك الشخصي لأن مفتاح استنساخ الصوت غير مضبوط بعد: أضف ELEVENLABS_API_KEY في Settings > Secrets (للاستنساخ الفوري من تسجيلك المرفق)، أو فعّل الفوترة على Gemini Tier 1+/3 وأضف AHMED_REPLICATED_VOICE_ID. لن يتم استخدام أي صوت افتراضي بديل.'
    : 'Personal cloned voice is not configured yet: add ELEVENLABS_API_KEY in Settings > Secrets (for instant cloning from your uploaded recording), or configure a Paid Tier Gemini AHMED_REPLICATED_VOICE_ID. No default fallback voice was substituted.';
}

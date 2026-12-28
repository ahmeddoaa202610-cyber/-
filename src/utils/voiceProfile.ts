import type { AppSettings, GeminiVoiceId, Language, VoicePresetId } from '../types.ts';

export const DEFAULT_GEMINI_VOICE: GeminiVoiceId = 'ar-eg-concierge-1';
export const DEFAULT_VOICE_PRESET: VoicePresetId = 'natural';
export const UNIFIED_VOICE_ID: GeminiVoiceId = DEFAULT_GEMINI_VOICE;
export const VOICE_PREFERENCE_STORAGE_KEY = 'ahmed_voice_preference';

// Tiny valid silent PCM WAV (44 bytes header + 8 bytes silence) for unlocking HTML5 <audio> on first tap
export const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export interface VoiceOption {
  id: GeminiVoiceId;
  labelAr: string;
  labelEn: string;
}

export interface VoicePresetProfile {
  id: VoicePresetId;
  name: string;
  nameEn: string;
  description: string;
  descriptionEn: string;
  icon: 'female' | 'robot' | 'person' | 'child' | 'woman';
  geminiVoice: GeminiVoiceId;
  speechStyleAr: string;
  speechStyleEn: string;
  audioEffect: 'none' | 'robot';
  playbackRateMultiplier: number;
  browserPitch: number;
  browserRateMultiplier: number;
  browserGender: 'female' | 'male' | 'child';
}

export const VOICE_PRESETS: VoicePresetProfile[] = [
  {
    id: 'female',
    name: 'صوت بنت',
    nameEn: 'Girl Voice',
    description: 'صوت أنثوي ناعم وواضح',
    descriptionEn: 'Soft, clear female voice',
    icon: 'female',
    geminiVoice: 'Kore',
    speechStyleAr:
      'Soft, clear, friendly young Egyptian woman speaking natural Cairo Egyptian Arabic at a comfortable conversational pace',
    speechStyleEn: 'Soft, clear, warm young woman speaking naturally',
    audioEffect: 'none',
    playbackRateMultiplier: 1.0,
    browserPitch: 1.18,
    browserRateMultiplier: 1.0,
    browserGender: 'female',
  },
  {
    id: 'robot',
    name: 'صوت روبوت',
    nameEn: 'Robot Voice',
    description: 'صوت إلكتروني بتأثير آلي',
    descriptionEn: 'Electronic voice with robotic effect',
    icon: 'robot',
    geminiVoice: 'Charon',
    speechStyleAr:
      'Steady, precise, calm robotic electronic assistant speaking clear Cairo Egyptian Arabic with clean enunciation',
    speechStyleEn: 'Steady, precise synthetic electronic voice speaking clearly',
    audioEffect: 'robot',
    playbackRateMultiplier: 0.97,
    browserPitch: 0.68,
    browserRateMultiplier: 0.93,
    browserGender: 'male',
  },
  {
    id: 'natural',
    name: 'صوت إنسان عادي',
    nameEn: 'Natural Human Voice',
    description: 'صوت طبيعي وهادئ',
    descriptionEn: 'Calm, natural human voice',
    icon: 'person',
    geminiVoice: 'ar-eg-concierge-1',
    speechStyleAr:
      'Warm, friendly, relaxed young Egyptian male speaking natural Cairo Egyptian Arabic at a clear comfortable conversational pace',
    speechStyleEn: 'Warm, friendly, relaxed speaker at a comfortable conversational pace',
    audioEffect: 'none',
    playbackRateMultiplier: 1.0,
    browserPitch: 1.0,
    browserRateMultiplier: 1.0,
    browserGender: 'male',
  },
  {
    id: 'child',
    name: 'صوت طفل',
    nameEn: 'Child Voice',
    description: 'صوت طفولي لطيف وواضح',
    descriptionEn: 'Cheerful, clear childlike voice',
    icon: 'child',
    geminiVoice: 'Puck',
    speechStyleAr:
      'Cheerful, bright, cute childlike Egyptian Arabic voice speaking warmly and clearly at a lively pace',
    speechStyleEn: 'Cheerful, bright, gentle childlike voice speaking clearly',
    audioEffect: 'none',
    playbackRateMultiplier: 1.08,
    browserPitch: 1.48,
    browserRateMultiplier: 1.06,
    browserGender: 'child',
  },
  {
    id: 'mature',
    name: 'صوت امرأة كبيرة',
    nameEn: 'Mature Woman Voice',
    description: 'صوت نسائي ناضج وهادئ',
    descriptionEn: 'Warm, calm mature woman voice',
    icon: 'woman',
    geminiVoice: 'Kore',
    speechStyleAr:
      'Calm, warm, dignified mature Egyptian woman speaking gently and clearly in Cairo Egyptian Arabic',
    speechStyleEn: 'Calm, warm, dignified mature woman speaking gently and clearly',
    audioEffect: 'none',
    playbackRateMultiplier: 0.93,
    browserPitch: 0.88,
    browserRateMultiplier: 0.92,
    browserGender: 'female',
  },
];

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
const ALLOWED_PRESET_SET = new Set<string>(VOICE_PRESETS.map((v) => v.id));

export function isSupportedVoiceId(value: unknown): value is GeminiVoiceId {
  return typeof value === 'string' && ALLOWED_VOICE_SET.has(value);
}

export function isSupportedVoicePreset(value: unknown): value is VoicePresetId {
  return typeof value === 'string' && ALLOWED_PRESET_SET.has(value);
}

export function getVoicePreset(id: unknown): VoicePresetProfile {
  if (isSupportedVoicePreset(id)) {
    const found = VOICE_PRESETS.find((v) => v.id === id);
    if (found) return found;
  }
  return VOICE_PRESETS.find((v) => v.id === DEFAULT_VOICE_PRESET) ?? VOICE_PRESETS[2];
}

export function inferVoicePresetFromGeminiVoice(geminiVoice: unknown): VoicePresetId {
  if (geminiVoice === 'Kore') return 'female';
  if (geminiVoice === 'Charon') return 'robot';
  if (geminiVoice === 'Puck') return 'child';
  return DEFAULT_VOICE_PRESET;
}

export function loadSavedVoicePreference(): VoicePresetId {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_VOICE_PRESET;
    const saved = localStorage.getItem(VOICE_PREFERENCE_STORAGE_KEY);
    return isSupportedVoicePreset(saved) ? saved : DEFAULT_VOICE_PRESET;
  } catch {
    return DEFAULT_VOICE_PRESET;
  }
}

export function saveVoicePreference(presetId: VoicePresetId): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (isSupportedVoicePreset(presetId)) {
      localStorage.setItem(VOICE_PREFERENCE_STORAGE_KEY, presetId);
    }
  } catch {
    // ignore storage failures
  }
}

export interface ResolvedServerVoice {
  requestedId: GeminiVoiceId;
  presetId: VoicePresetId;
  mode: 'prebuilt';
  voiceId: GeminiVoiceId;
  speechStyleAr: string;
  speechStyleEn: string;
  audioEffect: 'none' | 'robot';
}

/**
 * Always resolves to a valid supported Gemini voice (never fails with unconfigured voice).
 */
export function resolveServerVoice(requested: unknown): {
  requestedId: GeminiVoiceId;
  mode: 'prebuilt';
  voiceId: GeminiVoiceId;
} {
  const safeRequested: GeminiVoiceId = isSupportedVoiceId(requested)
    ? requested
    : DEFAULT_GEMINI_VOICE;

  return {
    requestedId: safeRequested,
    mode: 'prebuilt',
    voiceId: safeRequested,
  };
}

/**
 * Resolves a requested Gemini voice and/or VoicePresetId into full TTS style & DSP metadata.
 */
export function resolveVoiceProfile(
  requested: unknown,
  voiceProfile?: unknown
): ResolvedServerVoice {
  if (isSupportedVoicePreset(voiceProfile)) {
    const preset = getVoicePreset(voiceProfile);
    return {
      requestedId: preset.geminiVoice,
      presetId: preset.id,
      mode: 'prebuilt',
      voiceId: preset.geminiVoice,
      speechStyleAr: preset.speechStyleAr,
      speechStyleEn: preset.speechStyleEn,
      audioEffect: preset.audioEffect,
    };
  }

  const base = resolveServerVoice(requested);
  const inferredPreset = getVoicePreset(inferVoicePresetFromGeminiVoice(base.voiceId));

  return {
    requestedId: base.requestedId,
    presetId: inferredPreset.id,
    mode: base.mode,
    voiceId: base.voiceId,
    speechStyleAr: inferredPreset.speechStyleAr,
    speechStyleEn: inferredPreset.speechStyleEn,
    audioEffect: inferredPreset.audioEffect,
  };
}

export function getVoiceLabel(id: GeminiVoiceId, language: Language): string {
  const found = VOICE_OPTIONS.find((v) => v.id === id);
  if (!found) return id;
  return language === 'en' ? found.labelEn : found.labelAr;
}

/**
 * Migrates previously saved settings (including legacy 'ahmed-personal') and syncs saved ahmed_voice_preference.
 */
export function migrateVoiceSettings(
  parsed: Partial<AppSettings> & { voiceProfileV2?: boolean; voiceProfileV3?: boolean },
  defaults: AppSettings
): AppSettings {
  const merged: AppSettings = { ...defaults, ...parsed };

  if (!isSupportedVoiceId(merged.geminiVoice)) {
    merged.geminiVoice = DEFAULT_GEMINI_VOICE;
  }

  if (isSupportedVoicePreset(parsed.voicePreset)) {
    merged.voicePreset = parsed.voicePreset;
  } else {
    merged.voicePreset = inferVoicePresetFromGeminiVoice(merged.geminiVoice);
  }

  if (!parsed.voiceProfileV3) {
    if (!parsed.voiceEngine || parsed.voiceEngine === 'browser') {
      merged.voiceEngine = 'gemini';
    }
    merged.voiceProfileV3 = true;
  }

  return merged;
}

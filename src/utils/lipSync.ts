export interface LipSyncStepInput {
  currentOpenness: number;
  targetOpenness: number;
  dtMs: number;
  isSpeaking: boolean;
}

export interface MouthRenderState {
  openness: number;
  jawDropRatio: number; // fraction of face height (0..0.025)
  cavityAlpha: number;
  headScale: number;
}

/**
 * Computes normalized speech amplitude [0..1] from Web Audio AnalyserNode time-domain bytes (0..255).
 */
export function computeAudioAmplitudeFromBytes(samples: Uint8Array): number {
  if (!samples || samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const centered = (samples[i] - 128) / 128;
    sumSq += centered * centered;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  // Suppress faint background floor (< 0.015) and map normal speech RMS (~0.02..0.28) smoothly into [0..1]
  if (rms < 0.015) return 0;
  const scaled = (rms - 0.015) / 0.22;
  return Math.min(1, Math.max(0, scaled));
}

/**
 * Smoothly steps mouth openness toward target amplitude, snapping cleanly to 0 when silent.
 */
export function stepLipOpenness(input: LipSyncStepInput): number {
  const { currentOpenness, targetOpenness, dtMs, isSpeaking } = input;
  const clampedTarget = isSpeaking ? Math.min(1, Math.max(0, targetOpenness)) : 0;
  const dt = Math.min(100, Math.max(1, dtMs));

  const attackRate = 1 - Math.exp(-dt / 38);
  const releaseRate = 1 - Math.exp(-dt / 85);
  const alpha = clampedTarget > currentOpenness ? attackRate : releaseRate;

  const next = currentOpenness + (clampedTarget - currentOpenness) * alpha;
  if (!isSpeaking && next < 0.015) return 0;
  if (clampedTarget === 0 && next < 0.012) return 0;
  return Math.min(1, Math.max(0, next));
}

export function computeSpeakingMouthState(openness: number): MouthRenderState {
  const clamped = Math.min(1, Math.max(0, openness));
  if (clamped <= 0.01) {
    return {
      openness: 0,
      jawDropRatio: 0,
      cavityAlpha: 0,
      headScale: 1,
    };
  }
  return {
    openness: clamped,
    jawDropRatio: clamped * 0.021,
    cavityAlpha: Math.min(0.85, clamped * 0.85),
    headScale: 1 + clamped * 0.008,
  };
}

export interface BlinkState {
  isBlinking: boolean;
  blinkProgress: number; // 0 (open) -> 1 (closed) -> 0
}

/**
 * Calculates smooth eyelid blink progress [0..1] over a given duration.
 */
export function computeBlinkProgress(timeMs: number, lastBlinkMs: number, durationMs = 160): BlinkState {
  const elapsed = timeMs - lastBlinkMs;
  if (elapsed < 0 || elapsed > durationMs) {
    return { isBlinking: false, blinkProgress: 0 };
  }
  const progress = Math.sin((elapsed / durationMs) * Math.PI);
  return {
    isBlinking: true,
    blinkProgress: Math.min(1, Math.max(0, progress)),
  };
}

export interface ListeningPose {
  headTiltRad: number;
  nodOffsetPx: number;
  breathingOffsetPx: number;
}

/**
 * Calculates attentive listening posture (slight head tilt, slow micro-nods, breathing).
 */
export function computeListeningPose(timeSec: number, isListening: boolean): ListeningPose {
  const breathingOffsetPx = Math.sin(timeSec * 1.5) * 2.2;
  if (!isListening) {
    return {
      headTiltRad: Math.sin(timeSec * 0.8) * 0.005,
      nodOffsetPx: 0,
      breathingOffsetPx,
    };
  }
  const headTiltRad = 0.016 + Math.sin(timeSec * 0.9) * 0.006;
  const nodCycle = Math.sin(timeSec * 2.1);
  const nodOffsetPx = nodCycle > 0.4 ? (nodCycle - 0.4) * 2.5 : 0;
  return {
    headTiltRad,
    nodOffsetPx,
    breathingOffsetPx,
  };
}

export interface SpeechGesture {
  speechNodPx: number;
  handOffsetPx: number;
  handRotationRad: number;
  headScale: number;
}

/**
 * Calculates conversational cadence nods, hand gesture emphasis, and subtle head scale.
 */
export function computeSpeechGesture(timeSec: number, openness: number): SpeechGesture {
  const clampedOpen = Math.min(1, Math.max(0, openness));
  if (clampedOpen <= 0.01) {
    return {
      speechNodPx: 0,
      handOffsetPx: 0,
      handRotationRad: 0,
      headScale: 1,
    };
  }
  const speechNodPx = Math.sin(timeSec * 8.2) * (clampedOpen * 3.8);
  const handOffsetPx = Math.sin(timeSec * 4.4) * (clampedOpen * 5.2);
  const handRotationRad = Math.sin(timeSec * 3.6) * (clampedOpen * 0.018);
  const headScale = 1 + clampedOpen * 0.009;

  return {
    speechNodPx,
    handOffsetPx,
    handRotationRad,
    headScale,
  };
}

export const AHMED_PORTRAIT_LANDMARKS = {
  originalWidth: 1086,
  originalHeight: 1448,
  eyeLeft: { x: 0.459, y: 0.292, w: 0.072, h: 0.020, tiltRad: 0.14 },
  eyeRight: { x: 0.617, y: 0.317, w: 0.072, h: 0.020, tiltRad: 0.14 },
  mouth: {
    leftX: 0.449,
    leftY: 0.409,
    rightX: 0.585,
    rightY: 0.426,
    centerX: 0.517,
    partingY: 0.415,
    lowerLipY: 0.440,
    chinY: 0.495,
    tiltRad: 0.165,
  },
  handBox: {
    minX: 0.02,
    maxX: 0.43,
    minY: 0.60,
    maxY: 0.96,
  },
  headPivot: { x: 0.518, y: 0.50 },
} as const;

export type VisemeId = 'rest' | 'mbp' | 'aa' | 'oo' | 'ee' | 'ss';

export interface VisemeTarget {
  viseme: VisemeId;
  openness: number;
  widthScale: number; // 0.78 (puckered oo) .. 1.12 (spread ee)
  jawDropRatio: number;
  cavityAlpha: number;
  teethAlpha: number;
  lipSeal: number; // 0..1 bilabial lip closure for m/b/p
  headScale: number;
}

export const REST_VISEME_STATE: VisemeTarget = {
  viseme: 'rest',
  openness: 0,
  widthScale: 1,
  jawDropRatio: 0,
  cavityAlpha: 0,
  teethAlpha: 0,
  lipSeal: 0,
  headScale: 1,
};

/**
 * Maps a VisemeId + normalized loudness [0..1] into concrete mouth articulation parameters.
 */
export function visemeIdToTarget(viseme: VisemeId, rawOpenness: number): VisemeTarget {
  const openness = Math.min(1, Math.max(0, rawOpenness));
  if (viseme === 'rest' || openness <= 0.015) {
    return { ...REST_VISEME_STATE };
  }

  switch (viseme) {
    case 'mbp':
      return {
        viseme: 'mbp',
        openness: Math.min(0.25, openness),
        widthScale: 0.96,
        jawDropRatio: 0.001,
        cavityAlpha: 0,
        teethAlpha: 0,
        lipSeal: Math.min(1, 0.55 + openness * 0.45),
        headScale: 1 + openness * 0.004,
      };
    case 'oo':
      return {
        viseme: 'oo',
        openness,
        widthScale: 0.80 - openness * 0.06,
        jawDropRatio: openness * 0.021,
        cavityAlpha: Math.min(0.9, 0.35 + openness * 0.55),
        teethAlpha: openness * 0.25,
        lipSeal: 0,
        headScale: 1 + openness * 0.008,
      };
    case 'ee':
      return {
        viseme: 'ee',
        openness,
        widthScale: 1.04 + openness * 0.08,
        jawDropRatio: openness * 0.014,
        cavityAlpha: Math.min(0.82, 0.28 + openness * 0.54),
        teethAlpha: Math.min(0.9, 0.45 + openness * 0.45),
        lipSeal: 0,
        headScale: 1 + openness * 0.007,
      };
    case 'ss':
      return {
        viseme: 'ss',
        openness,
        widthScale: 1.02,
        jawDropRatio: openness * 0.009,
        cavityAlpha: Math.min(0.65, openness * 0.65),
        teethAlpha: Math.min(0.92, 0.5 + openness * 0.42),
        lipSeal: 0,
        headScale: 1 + openness * 0.005,
      };
    case 'aa':
    default:
      return {
        viseme: 'aa',
        openness,
        widthScale: 0.98 + openness * 0.04,
        jawDropRatio: openness * 0.024,
        cavityAlpha: Math.min(0.9, 0.35 + openness * 0.55),
        teethAlpha: Math.min(0.88, 0.32 + openness * 0.52),
        lipSeal: 0,
        headScale: 1 + openness * 0.009,
      };
  }
}

/**
 * Classifies real-time Web Audio AnalyserNode spectrum & time-domain waveform into speech visemes.
 */
export function computeVisemeFromSpectrum(
  freqBytes: Uint8Array,
  timeBytes: Uint8Array,
  sampleRate = 48000
): VisemeTarget {
  const amp = computeAudioAmplitudeFromBytes(timeBytes);
  if (amp <= 0.02 || !freqBytes || freqBytes.length === 0) {
    return { ...REST_VISEME_STATE };
  }

  // Compute bin frequencies: nyquist = sampleRate / 2 across freqBytes.length bins
  const nyquist = Math.max(8000, sampleRate / 2);
  const hzPerBin = nyquist / freqBytes.length;

  let f1Sum = 0;
  let f1Count = 0;
  let f2Sum = 0;
  let f2Count = 0;
  let sibSum = 0;
  let sibCount = 0;

  for (let i = 0; i < freqBytes.length; i += 1) {
    const hz = i * hzPerBin;
    const v = freqBytes[i] / 255;
    if (hz >= 220 && hz <= 900) {
      f1Sum += v;
      f1Count += 1;
    } else if (hz > 900 && hz <= 2500) {
      f2Sum += v;
      f2Count += 1;
    } else if (hz > 2500 && hz <= 6800) {
      sibSum += v;
      sibCount += 1;
    }
  }

  const f1 = f1Count > 0 ? f1Sum / f1Count : 0;
  const f2 = f2Count > 0 ? f2Sum / f2Count : 0;
  const sib = sibCount > 0 ? sibSum / sibCount : 0;

  let viseme: VisemeId = 'aa';
  if (amp < 0.13 && f1 > sib * 1.2 && f1 > f2 * 1.1) {
    viseme = 'mbp';
  } else if (sib > f1 * 0.85 && sib > f2 * 0.92) {
    viseme = 'ss';
  } else if (f2 > f1 * 0.88) {
    viseme = 'ee';
  } else if (f1 > f2 * 1.55 && amp > 0.22) {
    viseme = 'oo';
  } else {
    viseme = 'aa';
  }

  return visemeIdToTarget(viseme, amp);
}

/**
 * Maps Arabic & English characters to natural speech visemes for text-timed fallback alignment.
 */
export function charToArabicViseme(ch: string): VisemeId {
  if (!ch || /\s/.test(ch)) return 'rest';
  if ('بمpmbp'.includes(ch.toLowerCase())) return 'mbp';
  if ('وؤou'.includes(ch.toLowerCase())) return 'oo';
  if ('يئىei'.includes(ch.toLowerCase())) return 'ee';
  if ('سشصضتثظذزفدجطكszfvt'.includes(ch.toLowerCase())) return 'ss';
  if ('اأإآعحهةغخقرلنa'.includes(ch.toLowerCase())) return 'aa';
  return 'aa';
}

/**
 * Smoothly steps full VisemeTarget state at 60fps and snaps cleanly back to rest on silence.
 */
export function stepVisemeState(
  current: VisemeTarget,
  target: VisemeTarget,
  dtMs: number,
  isSpeaking: boolean
): VisemeTarget {
  const effectiveTarget = isSpeaking ? target : REST_VISEME_STATE;
  const dt = Math.min(100, Math.max(1, dtMs));

  const attack = 1 - Math.exp(-dt / 32);
  const release = 1 - Math.exp(-dt / 78);
  const alpha = effectiveTarget.openness > current.openness ? attack : release;

  const nextOpen = current.openness + (effectiveTarget.openness - current.openness) * alpha;
  const nextSeal = current.lipSeal + (effectiveTarget.lipSeal - current.lipSeal) * alpha;

  if (!isSpeaking && nextOpen < 0.015 && nextSeal < 0.02) {
    return { ...REST_VISEME_STATE };
  }
  if (effectiveTarget.viseme === 'rest' && nextOpen < 0.012 && nextSeal < 0.02) {
    return { ...REST_VISEME_STATE };
  }

  const lerp = (a: number, b: number) => a + (b - a) * alpha;

  return {
    viseme: effectiveTarget.viseme !== 'rest' ? effectiveTarget.viseme : current.viseme,
    openness: Math.min(1, Math.max(0, nextOpen)),
    widthScale: lerp(current.widthScale, effectiveTarget.widthScale),
    jawDropRatio: lerp(current.jawDropRatio, effectiveTarget.jawDropRatio),
    cavityAlpha: lerp(current.cavityAlpha, effectiveTarget.cavityAlpha),
    teethAlpha: lerp(current.teethAlpha, effectiveTarget.teethAlpha),
    lipSeal: Math.min(1, Math.max(0, nextSeal)),
    headScale: lerp(current.headScale, effectiveTarget.headScale),
  };
}



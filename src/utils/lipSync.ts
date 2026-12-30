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
  eyeLeft: { x: 0.442, y: 0.204, w: 0.052, h: 0.016 },
  eyeRight: { x: 0.569, y: 0.220, w: 0.054, h: 0.016 },
  mouth: {
    leftX: 0.444,
    leftY: 0.285,
    rightX: 0.540,
    rightY: 0.293,
    centerX: 0.490,
    partingY: 0.287,
    lowerLipY: 0.305,
    chinY: 0.356,
  },
  handBox: {
    minX: 0.08,
    maxX: 0.40,
    minY: 0.46,
    maxY: 0.79,
  },
  headPivot: { x: 0.492, y: 0.39 },
} as const;


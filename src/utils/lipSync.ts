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

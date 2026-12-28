export function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '0:00';
  }
  const totalSeconds = Math.max(0, Math.round(seconds));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function estimateSpeechDurationSeconds(text: string, speechRate = 1): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  const safeRate = Number.isFinite(speechRate) && speechRate > 0 ? speechRate : 1;
  // Natural spoken pace ~12.5 characters/sec at 1x rate, minimum 1s for non-empty speech
  const estimated = cleaned.length / (12.5 * safeRate);
  return Math.max(1, Math.round(estimated));
}

export function computePlaybackDisplayState({
  currentTimeSec,
  durationSec,
}: {
  currentTimeSec: number;
  durationSec: number;
}): {
  progress: number;
  displayedSeconds: number;
  formattedDuration: string;
} {
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  const safeCurrent =
    Number.isFinite(currentTimeSec) && currentTimeSec > 0
      ? Math.min(currentTimeSec, safeDuration > 0 ? safeDuration : currentTimeSec)
      : 0;

  if (safeDuration <= 0) {
    return {
      progress: 0,
      displayedSeconds: safeCurrent,
      formattedDuration: formatAudioTime(safeCurrent),
    };
  }

  const progress = Math.max(0, Math.min(1, safeCurrent / safeDuration));
  const remaining = Math.max(0, safeDuration - safeCurrent);
  return {
    progress,
    displayedSeconds: remaining,
    formattedDuration: formatAudioTime(remaining),
  };
}

export const WAVEFORM_BAR_HEIGHTS = [
  24, 34, 42, 56, 68, 48, 34, 62, 86, 70,
  54, 78, 96, 66, 48, 64, 76, 52, 38, 68,
  92, 74, 60, 50, 44, 62, 78, 56, 36, 64,
  88, 70, 52, 60, 66, 46, 32, 54, 74, 58,
  46, 52, 58, 40, 28, 36, 44, 32, 22, 28,
] as const;

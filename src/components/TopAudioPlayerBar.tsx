import { useEffect, useState } from 'react';
import { Loader2, Pause, Play, X } from 'lucide-react';
import { computePlaybackDisplayState, WAVEFORM_BAR_HEIGHTS } from '../utils/audioPlayerState';
import type { SpeechStatus } from './MessageItem';
import type { UiStrings } from '../utils/i18n';

interface TopAudioPlayerBarProps {
  status: SpeechStatus;
  currentTimeSec: number;
  durationSec: number;
  onTogglePlayPause: () => void;
  onClose: () => void;
  strings: UiStrings;
}

export function TopAudioPlayerBar({
  status,
  currentTimeSec,
  durationSec,
  onTogglePlayPause,
  onClose,
  strings,
}: TopAudioPlayerBarProps) {
  const [animTick, setAnimTick] = useState(0);

  useEffect(() => {
    if (status !== 'playing' && status !== 'loading') {
      setAnimTick(0);
      return;
    }
    const timer = window.setInterval(() => {
      setAnimTick((prev) => (prev + 1) % 360);
    }, 110);
    return () => window.clearInterval(timer);
  }, [status]);

  if (status === 'idle') {
    return null;
  }

  const { progress, formattedDuration } = computePlaybackDisplayState({
    currentTimeSec,
    durationSec,
  });

  const activeCutoffIndex =
    progress > 0
      ? Math.max(1, Math.round(progress * WAVEFORM_BAR_HEIGHTS.length))
      : status === 'playing'
        ? 1
        : Math.round(WAVEFORM_BAR_HEIGHTS.length * 0.48);

  return (
    <div
      data-testid="top-audio-player"
      className="pointer-events-none absolute top-2 inset-x-0 z-20 mx-auto w-full max-w-3xl px-3 sm:px-4"
    >
      <div
        dir="ltr"
        role="region"
        aria-label={
          status === 'loading'
            ? strings.preparingAudio
            : status === 'paused'
              ? strings.speechPaused
              : strings.readingAloud
        }
        className="pointer-events-auto flex min-h-[56px] w-full items-center gap-3 rounded-[28px] bg-[#303030]/95 px-3 py-2 text-white shadow-[0_8px_28px_rgba(0,0,0,0.45)] ring-1 ring-white/10 backdrop-blur-md"
      >
        {/* LEFT: Close button (stops playback & dismisses bar) */}
        <button
          type="button"
          data-testid="audio-player-close"
          onClick={onClose}
          aria-label={strings.stopSpeech}
          title={strings.stopSpeech}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/10 hover:text-white active:scale-95"
        >
          <X className="h-5 w-5" strokeWidth={2.25} />
        </button>

        {/* CENTER: Animated white waveform bars */}
        <div
          aria-hidden="true"
          data-testid="audio-player-waveform"
          className="flex h-8 min-w-0 flex-1 items-center justify-between gap-[3px] px-1"
        >
          {WAVEFORM_BAR_HEIGHTS.map((baseHeight, idx) => {
            const isPlayedOrLit =
              status === 'loading'
                ? (idx + animTick) % 5 === 0
                : idx < activeCutoffIndex;

            const waveOffset =
              status === 'playing'
                ? Math.sin(animTick * 0.65 + idx * 0.75) * 18
                : status === 'loading'
                  ? Math.sin(animTick * 0.45 + idx * 0.5) * 12
                  : 0;

            const barHeightPct = Math.max(16, Math.min(100, Math.round(baseHeight + waveOffset)));

            return (
              <span
                key={idx}
                className={`${idx % 2 === 1 ? 'hidden sm:block' : 'block'} w-[2.5px] shrink-0 rounded-full transition-[height,opacity] duration-150 ${
                  isPlayedOrLit ? 'bg-white' : 'bg-white/35'
                }`}
                style={{ height: `${barHeightPct}%` }}
              />
            );
          })}
        </div>

        {/* RIGHT-CENTER: Duration label */}
        <span
          data-testid="audio-player-duration"
          className="shrink-0 font-mono text-[13px] font-medium tracking-tight text-white tabular-nums"
        >
          {formattedDuration}
        </span>

        {/* FAR RIGHT: Circular Play / Pause button */}
        <button
          type="button"
          data-testid="audio-player-toggle"
          onClick={onTogglePlayPause}
          disabled={status === 'loading'}
          aria-label={
            status === 'playing'
              ? strings.pauseSpeech
              : status === 'paused'
                ? strings.resumeSpeech
                : strings.preparingAudio
          }
          title={
            status === 'playing'
              ? strings.pauseSpeech
              : status === 'paused'
                ? strings.resumeSpeech
                : strings.preparingAudio
          }
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-zinc-900 shadow-sm transition-transform hover:scale-[1.03] active:scale-95 disabled:opacity-85"
        >
          {status === 'loading' ? (
            <Loader2 className="h-5 w-5 animate-spin text-zinc-900" />
          ) : status === 'playing' ? (
            <Pause className="h-5 w-5 fill-zinc-900 text-zinc-900" />
          ) : (
            <Play className="h-5 w-5 translate-x-[1px] fill-zinc-900 text-zinc-900" />
          )}
        </button>
      </div>
    </div>
  );
}

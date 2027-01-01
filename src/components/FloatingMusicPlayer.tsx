import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Language, MusicTrack } from '../types';
import { formatAudioTime } from '../utils/audioPlayerState';

interface FloatingMusicPlayerProps {
  track: MusicTrack | null;
  tracksCount: number;
  currentIndex: number;
  isPlaying: boolean;
  isLoading: boolean;
  autoplayBlocked?: boolean;
  currentTimeSec: number;
  durationSec: number;
  volume: number;
  isMuted: boolean;
  language: Language;
  onPlayPause: () => void;
  onSeek: (timeSec: number) => void;
  onNext: () => void;
  onPrevious: () => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onClose: () => void;
}

/**
 * Compact persistent Floating Music Player inside the chat shell.
 * Stays visible across scrolling and messages without blocking chat or showing album covers/video.
 */
export function FloatingMusicPlayer({
  track,
  tracksCount,
  currentIndex,
  isPlaying,
  isLoading,
  autoplayBlocked = false,
  currentTimeSec,
  durationSec,
  volume,
  isMuted,
  language,
  onPlayPause,
  onSeek,
  onNext,
  onPrevious,
  onVolumeChange,
  onToggleMute,
  onClose,
}: FloatingMusicPlayerProps) {
  const [expanded, setExpanded] = useState(false);

  if (!track && !isLoading) return null;

  const effectiveDuration = durationSec > 0 ? durationSec : track?.durationSec ?? 0;
  const progressPct =
    effectiveDuration > 0
      ? Math.max(0, Math.min(100, (currentTimeSec / effectiveDuration) * 100))
      : 0;
  const hasPrev = (tracksCount > 1 && currentIndex > 0) || (tracksCount > 0 && currentTimeSec > 3);
  const hasNext = tracksCount > 1 && currentIndex < tracksCount - 1;
  const effectiveVolume = isMuted ? 0 : volume;

  return (
    <div
      data-testid="floating-music-player"
      dir={language === 'ar' ? 'rtl' : 'ltr'}
      className="relative z-20 mx-auto w-full max-w-3xl px-3 pb-1.5 sm:px-4"
    >
      <div className="overflow-hidden rounded-2xl border border-zinc-200/85 bg-white/95 text-zinc-900 shadow-lg backdrop-blur-md dark:border-zinc-700/80 dark:bg-[#1C1C22]/95 dark:text-zinc-100">
        {/* Ultra-thin top progress indicator */}
        <div className="h-0.5 w-full bg-zinc-200 dark:bg-zinc-800">
          <div
            className="h-full bg-sky-600 transition-[width] duration-150 dark:bg-sky-400"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Main Compact Bar: Play/Pause + Track Info + Previous + Next + Expand + Close */}
        <div className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 sm:gap-2 sm:px-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              data-testid="floating-music-play-btn"
              onClick={onPlayPause}
              aria-label={
                isPlaying
                  ? language === 'ar'
                    ? 'إيقاف مؤقت'
                    : 'Pause'
                  : language === 'ar'
                    ? 'تشغيل'
                    : 'Play'
              }
              title={
                isPlaying
                  ? language === 'ar'
                    ? 'إيقاف مؤقت'
                    : 'Pause'
                  : language === 'ar'
                    ? 'تشغيل'
                    : 'Play'
              }
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-white shadow-xs transition-transform hover:scale-[1.03] active:scale-95 dark:bg-white dark:text-zinc-900"
            >
              {isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 translate-x-[1px] fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              className="min-w-0 flex-1 text-start"
            >
              <p className="truncate text-xs font-bold leading-tight">
                {isLoading && !track
                  ? language === 'ar'
                    ? 'جاري البحث عن الأغنية...'
                    : 'Searching for song...'
                  : track?.title}
              </p>
              <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                {track?.artist}
                {effectiveDuration > 0
                  ? ` · ${formatAudioTime(currentTimeSec)} / ${formatAudioTime(effectiveDuration)}`
                  : ''}
              </p>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              data-testid="floating-music-prev-btn"
              onClick={onPrevious}
              disabled={!hasPrev}
              aria-label={language === 'ar' ? 'الأغنية السابقة' : 'Previous song'}
              title={language === 'ar' ? 'السابق' : 'Previous'}
              className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-35 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <SkipBack className="h-4 w-4" />
            </button>

            <button
              type="button"
              data-testid="floating-music-next-btn"
              onClick={onNext}
              disabled={!hasNext}
              aria-label={language === 'ar' ? 'الأغنية التالية' : 'Next song'}
              title={language === 'ar' ? 'التالي' : 'Next'}
              className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-35 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <SkipForward className="h-4 w-4" />
            </button>

            <button
              type="button"
              data-testid="floating-music-expand-btn"
              onClick={() => setExpanded((prev) => !prev)}
              aria-label={
                expanded
                  ? language === 'ar'
                    ? 'تصغير المشغل'
                    : 'Collapse player'
                  : language === 'ar'
                    ? 'توسيع المشغل'
                    : 'Expand player'
              }
              className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-700 transition-colors hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
            </button>

            <button
              type="button"
              data-testid="floating-music-close-btn"
              onClick={onClose}
              aria-label={language === 'ar' ? 'قفل المشغل' : 'Close music player'}
              title={language === 'ar' ? 'قفل' : 'Close'}
              className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-700 transition-colors hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Prominent BIG Play Button when browser blocks autoplay */}
        {autoplayBlocked && !isPlaying && (
          <div className="border-t border-zinc-200/70 px-3 py-2 dark:border-zinc-800">
            <button
              type="button"
              data-testid="floating-autoplay-big-btn"
              onClick={onPlayPause}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-bold text-white shadow-md transition-transform hover:bg-sky-700 active:scale-[0.98]"
            >
              <Play className="h-5 w-5 fill-current" />
              <span>
                {language === 'ar' ? 'اضغط هنا لتشغيل الأغنية' : 'Tap Here to Play Song'}
              </span>
            </button>
          </div>
        )}

        {/* Expanded Controls Drawer (Seek + Prev/Next + Volume — zero images/video) */}
        {expanded && (
          <div className="border-t border-zinc-200/70 px-3 py-2 space-y-2 dark:border-zinc-800">
            <div className="flex items-center gap-2" dir="ltr">
              <span className="w-9 font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                {formatAudioTime(currentTimeSec)}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(1, Math.round(effectiveDuration))}
                step={1}
                value={Math.min(Math.round(currentTimeSec), Math.max(1, Math.round(effectiveDuration)))}
                onChange={(e) => onSeek(Number(e.target.value))}
                disabled={effectiveDuration <= 0}
                aria-label={language === 'ar' ? 'تقديم أو ترجيع الأغنية' : 'Seek track'}
                className="h-1.5 flex-1 cursor-pointer accent-sky-600 dark:accent-sky-400"
              />
              <span className="w-9 text-end font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                {formatAudioTime(effectiveDuration)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onPrevious}
                  disabled={!hasPrev}
                  aria-label={language === 'ar' ? 'الأغنية السابقة' : 'Previous song'}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-700 hover:bg-zinc-100 disabled:opacity-35 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <SkipBack className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  disabled={!hasNext}
                  aria-label={language === 'ar' ? 'الأغنية التالية' : 'Next song'}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-700 hover:bg-zinc-100 disabled:opacity-35 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-2" dir="ltr">
                <button
                  type="button"
                  onClick={onToggleMute}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="h-4 w-4" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={effectiveVolume}
                  onChange={(e) => onVolumeChange(Number(e.target.value))}
                  aria-label={language === 'ar' ? 'مستوى الصوت' : 'Volume'}
                  className="h-1.5 w-24 cursor-pointer accent-sky-600 dark:accent-sky-400"
                />
                <span className="w-7 text-end font-mono text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                  {effectiveVolume}%
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

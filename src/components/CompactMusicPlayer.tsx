import {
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

interface CompactMusicPlayerProps {
  track: MusicTrack | null;
  tracksCount: number;
  currentIndex: number;
  playlistTitle?: string;
  isActiveMessage: boolean;
  isPlaying: boolean;
  isLoading: boolean;
  autoplayBlocked: boolean;
  currentTimeSec: number;
  durationSec: number;
  volume: number;
  isMuted: boolean;
  error?: string | null;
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
 * Compact Voice-Note Style In-Chat Audio Player.
 * Strictly NO images, NO album covers, NO thumbnails, and NO video frames.
 */
export function CompactMusicPlayer({
  track,
  tracksCount,
  currentIndex,
  playlistTitle,
  isActiveMessage,
  isPlaying,
  isLoading,
  autoplayBlocked,
  currentTimeSec,
  durationSec,
  volume,
  isMuted,
  error,
  language,
  onPlayPause,
  onSeek,
  onNext,
  onPrevious,
  onVolumeChange,
  onToggleMute,
  onClose,
}: CompactMusicPlayerProps) {
  if (!track && !isLoading) return null;

  const effectiveDuration =
    isActiveMessage && durationSec > 0 ? durationSec : track?.durationSec ?? 0;
  const effectiveCurrent = isActiveMessage ? Math.min(currentTimeSec, effectiveDuration || currentTimeSec) : 0;
  const progressPct =
    effectiveDuration > 0 ? Math.max(0, Math.min(100, (effectiveCurrent / effectiveDuration) * 100)) : 0;

  const hasPrev = isActiveMessage && tracksCount > 1 && currentIndex > 0;
  const hasNext = isActiveMessage && tracksCount > 1 && currentIndex < tracksCount - 1;
  const displayPlaying = isActiveMessage && isPlaying;
  const displayLoading = isActiveMessage && isLoading;
  const effectiveVolume = isMuted ? 0 : volume;

  return (
    <div
      data-testid="compact-music-player"
      dir={language === 'ar' ? 'rtl' : 'ltr'}
      className="w-full max-w-md rounded-2xl border border-zinc-200/85 bg-white/95 px-3.5 py-3 text-zinc-900 shadow-sm backdrop-blur-md dark:border-zinc-700/80 dark:bg-zinc-900/95 dark:text-zinc-100"
    >
      {/* Top Row: Play/Pause + Track Info + Close */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          data-testid="compact-music-play-btn"
          onClick={onPlayPause}
          aria-label={
            displayPlaying
              ? language === 'ar'
                ? 'إيقاف مؤقت'
                : 'Pause'
              : language === 'ar'
                ? 'تشغيل'
                : 'Play'
          }
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-white shadow-xs transition-transform hover:scale-[1.03] active:scale-95 dark:bg-white dark:text-zinc-900"
        >
          {displayLoading ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : displayPlaying ? (
            <Pause className="h-5 w-5 fill-current" />
          ) : (
            <Play className="h-5 w-5 translate-x-[1px] fill-current" />
          )}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-bold leading-snug">
              {displayLoading && !track
                ? language === 'ar'
                  ? 'جاري تجهيز المقطع الصوتي...'
                  : 'Loading audio...'
                : track?.title}
            </p>
            {playlistTitle && (
              <span className="shrink-0 text-[11px] font-medium text-sky-700 dark:text-sky-300">
                {playlistTitle}
              </span>
            )}
          </div>
          <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
            {track?.artist}
            {tracksCount > 1 && isActiveMessage ? ` · ${currentIndex + 1}/${tracksCount}` : ''}
            {track?.isPreview
              ? language === 'ar'
                ? ' · مقطع معاينة'
                : ' · Preview'
              : ''}
          </p>
        </div>

        <button
          type="button"
          data-testid="compact-music-close-btn"
          onClick={onClose}
          aria-label={language === 'ar' ? 'إغلاق المشغل' : 'Close player'}
          title={language === 'ar' ? 'إغلاق' : 'Close'}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-900 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Progress / Seek Bar (Voice-note style) */}
      <div className="mt-2.5 flex items-center gap-2.5" dir="ltr">
        <span
          data-testid="compact-music-current-time"
          className="w-9 shrink-0 font-mono text-[11px] text-zinc-600 tabular-nums dark:text-zinc-400"
        >
          {formatAudioTime(effectiveCurrent)}
        </span>

        <div className="relative flex h-6 flex-1 items-center">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700">
            <div
              className="h-full rounded-full bg-sky-600 transition-[width] duration-150 dark:bg-sky-400"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(1, Math.round(effectiveDuration))}
            step={1}
            value={Math.min(Math.round(effectiveCurrent), Math.max(1, Math.round(effectiveDuration)))}
            onChange={(e) => onSeek(Number(e.target.value))}
            disabled={!isActiveMessage || effectiveDuration <= 0}
            aria-label={language === 'ar' ? 'شريط تقدم الأغنية' : 'Song progress'}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
          />
        </div>

        <span
          data-testid="compact-music-duration"
          className="w-9 shrink-0 text-end font-mono text-[11px] text-zinc-600 tabular-nums dark:text-zinc-400"
        >
          {formatAudioTime(effectiveDuration)}
        </span>
      </div>

      {/* Bottom Controls: Prev / Next + Volume Control */}
      <div className="mt-2 flex items-center justify-between gap-2 pt-1 border-t border-zinc-200/70 dark:border-zinc-800">
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="compact-music-prev-btn"
            onClick={onPrevious}
            disabled={!hasPrev}
            aria-label={language === 'ar' ? 'الأغنية السابقة' : 'Previous song'}
            className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-35 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <SkipBack className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-testid="compact-music-next-btn"
            onClick={onNext}
            disabled={!hasNext}
            aria-label={language === 'ar' ? 'الأغنية التالية' : 'Next song'}
            className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-35 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <SkipForward className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2" dir="ltr">
          <button
            type="button"
            data-testid="compact-music-mute-btn"
            onClick={onToggleMute}
            aria-label={
              isMuted || volume === 0
                ? language === 'ar'
                  ? 'إلغاء كتم الصوت'
                  : 'Unmute'
                : language === 'ar'
                  ? 'كتم الصوت'
                  : 'Mute'
            }
            className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-700 transition-colors hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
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
            className="h-1.5 w-20 cursor-pointer accent-sky-600 dark:accent-sky-400"
          />
          <span className="w-7 text-end font-mono text-[11px] text-zinc-600 tabular-nums dark:text-zinc-400">
            {effectiveVolume}%
          </span>
        </div>
      </div>

      {/* Prominent BIG Play Button when browser blocks autoplay */}
      {isActiveMessage && autoplayBlocked && !displayPlaying && (
        <button
          type="button"
          data-testid="music-autoplay-big-btn"
          onClick={onPlayPause}
          className="mt-2.5 flex w-full items-center justify-center gap-2.5 rounded-xl bg-sky-600 px-4 py-3 text-sm font-bold text-white shadow-md transition-transform hover:bg-sky-700 active:scale-[0.98]"
        >
          <Play className="h-5 w-5 fill-current" />
          <span>
            {language === 'ar' ? 'اضغط هنا لتشغيل الأغنية' : 'Tap Here to Play Song'}
          </span>
        </button>
      )}
      {isActiveMessage && error && (
        <p className="mt-1.5 text-[11px] font-medium text-red-600 dark:text-red-400">{error}</p>
      )}
      {track?.externalUrl && !track.audioUrl && !track.youtubeVideoId && (
        <a
          href={track.externalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1.5 inline-block text-xs font-semibold text-sky-700 underline dark:text-sky-300"
        >
          {language === 'ar' ? 'تشغيل المصدر الخارجي' : 'Open external audio link'}
        </a>
      )}
    </div>
  );
}

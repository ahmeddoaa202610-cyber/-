import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Music, Pause, Play, SkipForward, Volume2, X } from 'lucide-react';
import type { Language } from '../types';

export interface YouTubeTrackItem {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
}

interface YTPlayerInstance {
  playVideo?: () => void;
  pauseVideo?: () => void;
  stopVideo?: () => void;
  loadVideoById?: (videoId: string) => void;
  setVolume?: (volume: number) => void;
  unMute?: () => void;
  getPlayerState?: () => number;
  destroy?: () => void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string;
      host?: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onError?: (event: { data: number; target: YTPlayerInstance }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState?: {
    UNSTARTED?: number;
    ENDED?: number;
    PLAYING?: number;
    PAUSED?: number;
    BUFFERING?: number;
    CUED?: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) {
    return ytApiPromise;
  }

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const existingReady = window.onYouTubeIframeAPIReady;
    const timeout = window.setTimeout(() => {
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        ytApiPromise = null;
        reject(new Error('Timed out loading YouTube IFrame API'));
      }
    }, 10000);

    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      if (typeof existingReady === 'function') {
        try {
          existingReady();
        } catch {
          // ignore
        }
      }
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        ytApiPromise = null;
        reject(new Error('YouTube IFrame API unavailable'));
      }
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src*="youtube.com/iframe_api"]'
    );
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        ytApiPromise = null;
        reject(new Error('Failed to load YouTube IFrame API'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

interface YouTubePlayerCardProps {
  track: YouTubeTrackItem | null;
  trackIndex: number;
  totalTracks: number;
  isLoadingSearch: boolean;
  desiredPlayback: 'play' | 'pause';
  isPlaying: boolean;
  talkModeActive: boolean;
  desiredVolume: number;
  language: Language;
  isOverlayDocked?: boolean;
  onPlayingStateChange: (playing: boolean) => void;
  onRequestPlay: () => void;
  onRequestPause: () => void;
  onToggleTalkMode: () => void;
  onNextTrack: () => void;
  onTrackError: () => void;
  onClose: () => void;
}

export function YouTubePlayerCard({
  track,
  trackIndex,
  totalTracks,
  isLoadingSearch,
  desiredPlayback,
  isPlaying,
  talkModeActive,
  desiredVolume,
  language,
  isOverlayDocked = false,
  onPlayingStateChange,
  onRequestPlay,
  onRequestPause,
  onToggleTalkMode,
  onNextTrack,
  onTrackError,
  onClose,
}: YouTubePlayerCardProps) {
  const playerHostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const loadedVideoIdRef = useRef<string | null>(null);
  const autoplayCheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [playerReady, setPlayerReady] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [apiFailed, setApiFailed] = useState(false);

  const desiredPlaybackRef = useRef(desiredPlayback);
  const desiredVolumeRef = useRef(desiredVolume);
  const onPlayingChangeRef = useRef(onPlayingStateChange);
  const onTrackErrorRef = useRef(onTrackError);
  const onNextTrackRef = useRef(onNextTrack);

  desiredPlaybackRef.current = desiredPlayback;
  desiredVolumeRef.current = desiredVolume;
  onPlayingChangeRef.current = onPlayingStateChange;
  onTrackErrorRef.current = onTrackError;
  onNextTrackRef.current = onNextTrack;

  const clearAutoplayTimer = useCallback(() => {
    if (autoplayCheckTimerRef.current) {
      clearTimeout(autoplayCheckTimerRef.current);
      autoplayCheckTimerRef.current = null;
    }
  }, []);

  const armAutoplayBlockedDetector = useCallback(() => {
    clearAutoplayTimer();
    autoplayCheckTimerRef.current = setTimeout(() => {
      if (desiredPlaybackRef.current !== 'play') return;
      const state = playerRef.current?.getPlayerState?.();
      // 1 = PLAYING, 3 = BUFFERING
      if (state !== 1 && state !== 3) {
        setAutoplayBlocked(true);
        onPlayingChangeRef.current(false);
      }
    }, 1400);
  }, [clearAutoplayTimer]);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Initialize YouTube IFrame Player whenever a track becomes active and player doesn't exist yet
  useEffect(() => {
    if (!track) {
      clearAutoplayTimer();
      if (playerRef.current) {
        try {
          playerRef.current.destroy?.();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
      loadedVideoIdRef.current = null;
      setPlayerReady(false);
      setAutoplayBlocked(false);
      setApiFailed(false);
      return;
    }

    let cancelled = false;

    const setupOrLoad = async () => {
      try {
        const YT = await loadYouTubeIframeApi();
        if (cancelled || !playerHostRef.current) return;
        setApiFailed(false);

        if (playerRef.current) {
          if (loadedVideoIdRef.current !== track.videoId) {
            loadedVideoIdRef.current = track.videoId;
            setAutoplayBlocked(false);
            playerRef.current.loadVideoById?.(track.videoId);
            playerRef.current.setVolume?.(desiredVolumeRef.current);
            if (desiredPlaybackRef.current === 'play') {
              playerRef.current.playVideo?.();
              armAutoplayBlockedDetector();
            }
          }
          return;
        }

        // Create dedicated mount node inside host so YT replaces only that inner node
        playerHostRef.current.innerHTML = '';
        const mountEl = document.createElement('div');
        playerHostRef.current.appendChild(mountEl);

        loadedVideoIdRef.current = track.videoId;
        setAutoplayBlocked(false);

        playerRef.current = new YT.Player(mountEl, {
          videoId: track.videoId,
          host: 'https://www.youtube.com',
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            playsinline: 1,
            enablejsapi: 1,
            rel: 0,
            modestbranding: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: ({ target }) => {
              if (!isMountedRef.current) return;
              setPlayerReady(true);
              target.setVolume?.(desiredVolumeRef.current);
              if (desiredPlaybackRef.current === 'play') {
                target.playVideo?.();
                armAutoplayBlockedDetector();
              }
            },
            onStateChange: ({ data }) => {
              if (!isMountedRef.current) return;
              const PLAYING = YT.PlayerState?.PLAYING ?? 1;
              const PAUSED = YT.PlayerState?.PAUSED ?? 2;
              const ENDED = YT.PlayerState?.ENDED ?? 0;
              const BUFFERING = YT.PlayerState?.BUFFERING ?? 3;

              if (data === PLAYING) {
                clearAutoplayTimer();
                setAutoplayBlocked(false);
                onPlayingChangeRef.current(true);
              } else if (data === BUFFERING) {
                clearAutoplayTimer();
              } else if (data === PAUSED) {
                onPlayingChangeRef.current(false);
              } else if (data === ENDED) {
                onPlayingChangeRef.current(false);
                onNextTrackRef.current();
              }
            },
            onError: () => {
              if (!isMountedRef.current) return;
              clearAutoplayTimer();
              onPlayingChangeRef.current(false);
              onTrackErrorRef.current();
            },
          },
        });
      } catch {
        if (!cancelled && isMountedRef.current) {
          setApiFailed(true);
          setAutoplayBlocked(true);
          onPlayingChangeRef.current(false);
        }
      }
    };

    setupOrLoad();

    return () => {
      cancelled = true;
    };
  }, [armAutoplayBlockedDetector, clearAutoplayTimer, track]);

  // Cleanup player when card unmounts completely
  useEffect(() => {
    return () => {
      clearAutoplayTimer();
      if (playerRef.current) {
        try {
          playerRef.current.destroy?.();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
    };
  }, [clearAutoplayTimer]);

  // Sync desiredPlayback changes ("وقف" / Play button)
  useEffect(() => {
    if (!playerRef.current || !playerReady) return;
    if (desiredPlayback === 'play') {
      playerRef.current.setVolume?.(desiredVolumeRef.current);
      playerRef.current.playVideo?.();
      armAutoplayBlockedDetector();
    } else {
      clearAutoplayTimer();
      playerRef.current.pauseVideo?.();
      onPlayingChangeRef.current(false);
    }
  }, [armAutoplayBlockedDetector, clearAutoplayTimer, desiredPlayback, playerReady]);

  // Sync volume ducking smoothly when "اتكلم" toggles
  useEffect(() => {
    if (!playerRef.current || !playerReady) return;
    playerRef.current.setVolume?.(desiredVolume);
  }, [desiredVolume, playerReady]);

  const handleManualPlayClick = () => {
    setAutoplayBlocked(false);
    onRequestPlay();
    if (playerRef.current) {
      playerRef.current.unMute?.();
      playerRef.current.setVolume?.(desiredVolume);
      playerRef.current.playVideo?.();
    }
  };

  if (!track && !isLoadingSearch) return null;

  const hasNext = totalTracks > 1 && trackIndex < totalTracks - 1;

  return (
    <div
      data-testid="youtube-player-card"
      className={`${
        isOverlayDocked
          ? 'fixed top-14 left-1/2 z-[60] w-[min(94vw,430px)] -translate-x-1/2'
          : 'mx-auto w-full max-w-3xl px-3 sm:px-4'
      }`}
    >
      <div className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white/95 text-zinc-900 shadow-xl backdrop-blur-md dark:border-zinc-700/80 dark:bg-zinc-900/95 dark:text-zinc-100">
        {/* Header Row */}
        <div className="flex items-center justify-between gap-2 border-b border-zinc-200/70 px-3 py-2 dark:border-zinc-800">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-white dark:bg-white dark:text-zinc-900">
              <Music className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold leading-tight">
                {isLoadingSearch && !track
                  ? language === 'ar'
                    ? 'جاري البحث في يوتيوب...'
                    : 'Searching YouTube...'
                  : track?.title}
              </p>
              {track?.channelTitle && (
                <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                  {track.channelTitle}
                  {totalTracks > 1 ? ` · ${trackIndex + 1}/${totalTracks}` : ''}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={language === 'ar' ? 'إغلاق مشغل يوتيوب' : 'Close player'}
            title={language === 'ar' ? 'إغلاق' : 'Close'}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Official YouTube IFrame Embed Container */}
        {track && (
          <div className="relative w-full bg-black">
            <div
              ref={playerHostRef}
              className={`${isOverlayDocked ? 'h-36 sm:h-40' : 'h-44 sm:h-52'} w-full [&>iframe]:h-full [&>iframe]:w-full`}
            />

            {autoplayBlocked && !isPlaying && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 px-4 text-center backdrop-blur-xs">
                <p className="text-xs font-medium text-zinc-100">
                  {apiFailed
                    ? language === 'ar'
                      ? 'تعذّر تحميل مشغل يوتيوب التلقائي. اضغط تشغيل للمحاولة.'
                      : 'YouTube player paused. Tap Play to retry.'
                    : language === 'ar'
                      ? 'المتصفح منع التشغيل التلقائي للصوت'
                      : 'Browser blocked autoplay'}
                </p>
                <button
                  type="button"
                  data-testid="youtube-autoplay-play-btn"
                  onClick={handleManualPlayClick}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-zinc-900 shadow-md transition-transform hover:bg-zinc-100 active:scale-95"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>{language === 'ar' ? 'تشغيل' : 'Play'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Status & Controls Bar (All White Buttons with Dark Icons/Text) */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
            <Volume2 className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
            <span className="truncate">
              {talkModeActive
                ? language === 'ar'
                  ? 'وطّينا الصوت — اتكلم دلوقتي (قول «وقف» أو «اللي بعده»)'
                  : 'Ducked volume — speak now (say "stop" or "next")'
                : isPlaying
                  ? language === 'ar'
                    ? 'شغّال والمايك متوقف عشان ما يسمعش الأغنية'
                    : 'Playing — mic paused so it ignores song audio'
                  : language === 'ar'
                    ? 'متوقف مؤقتاً'
                    : 'Paused'}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {track && (
              <button
                type="button"
                data-testid="youtube-play-pause-btn"
                onClick={() => {
                  if (isPlaying) {
                    onRequestPause();
                  } else {
                    handleManualPlayClick();
                  }
                }}
                className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
              >
                {isPlaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>{language === 'ar' ? 'وقف' : 'Pause'}</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>{language === 'ar' ? 'تشغيل' : 'Play'}</span>
                  </>
                )}
              </button>
            )}

            {track && (
              <button
                type="button"
                data-testid="youtube-talk-btn"
                onClick={onToggleTalkMode}
                aria-pressed={talkModeActive}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold shadow-xs transition-colors ${
                  talkModeActive
                    ? 'border-sky-500 bg-white text-zinc-900 ring-2 ring-sky-400'
                    : 'border-zinc-200 bg-white text-zinc-900 hover:bg-zinc-100'
                }`}
              >
                <Mic className={`h-3.5 w-3.5 ${talkModeActive ? 'animate-pulse text-sky-600' : ''}`} />
                <span>{language === 'ar' ? 'اتكلم' : 'Talk'}</span>
              </button>
            )}

            {track && (
              <button
                type="button"
                data-testid="youtube-next-btn"
                onClick={onNextTrack}
                disabled={!hasNext}
                className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <SkipForward className="h-3.5 w-3.5" />
                <span>{language === 'ar' ? 'اللي بعده' : 'Next'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

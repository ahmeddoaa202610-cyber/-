import { useCallback, useEffect, useRef, useState } from 'react';
import type { Language, MusicTrack } from '../types';
import { getFullServerUrl } from '../utils/apiConfig';
import { getDeviceHeaders } from '../utils/deviceId';
import {
  clampVolume,
  formatPlayerStatusReply,
  MusicCommandDeduplicator,
  type AlexaMusicCommand,
  type MusicPlayerSnapshot,
} from '../utils/musicController';
import { loadYouTubeIframeApi, type YTPlayerInstance } from '../utils/youtubeIframe';

export interface MusicExecutionOutcome {
  ok: boolean;
  replyAr: string;
  replyEn: string;
  tracks?: MusicTrack[];
  playlistTitle?: string;
  state: MusicPlayerSnapshot;
}

export function useMusicEngine(language: Language) {
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [desiredPlayback, setDesiredPlayback] = useState<'play' | 'pause'>('play');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [volume, setVolumeState] = useState(85);
  const [isMuted, setIsMuted] = useState(false);
  const [playlistTitle, setPlaylistTitle] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const [hasSavedQueue, setHasSavedQueue] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const ytLoadedVideoIdRef = useRef<string | null>(null);
  const ytFailedVideoIdsRef = useRef<Set<string>>(new Set());
  const autoSkipCountRef = useRef<number>(0);
  const searchSeqRef = useRef<number>(0);
  const autoplayCheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ytProgressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadedTrackIdRef = useRef<string | null>(null);
  const lastQueueRef = useRef<{
    tracks: MusicTrack[];
    playlistTitle?: string;
    messageId?: string | null;
    lastIndex?: number;
  }>({
    tracks: [],
  });
  const dedupRef = useRef(new MusicCommandDeduplicator(1200));
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (tracks.length > 0) {
      lastQueueRef.current.lastIndex = currentIndex;
    }
  }, [currentIndex, tracks.length]);

  const currentTrack = tracks[currentIndex] ?? null;
  const hasSavedHistory = hasSavedQueue || tracks.length > 0 || lastQueueRef.current.tracks.length > 0;

  const stateRef = useRef<MusicPlayerSnapshot>({
    tracks: [],
    currentIndex: 0,
    currentTrack: null,
    desiredPlayback: 'play',
    isPlaying: false,
    isLoading: false,
    currentTimeSec: 0,
    durationSec: 0,
    volume: 85,
    isMuted: false,
    playlistTitle: undefined,
    error: null,
    hasSavedHistory: false,
  });

  stateRef.current = {
    tracks,
    currentIndex,
    currentTrack,
    desiredPlayback,
    isPlaying,
    isLoading,
    currentTimeSec,
    durationSec,
    volume,
    isMuted,
    playlistTitle,
    error,
    hasSavedHistory,
  };

  const clearAutoplayTimer = useCallback(() => {
    if (autoplayCheckTimerRef.current) {
      clearTimeout(autoplayCheckTimerRef.current);
      autoplayCheckTimerRef.current = null;
    }
  }, []);

  const armYouTubeAutoplayDetector = useCallback(() => {
    clearAutoplayTimer();
    autoplayCheckTimerRef.current = setTimeout(() => {
      if (!isMountedRef.current) return;
      if (stateRef.current.desiredPlayback !== 'play') return;
      if (!stateRef.current.currentTrack?.youtubeVideoId) return;
      const st = ytPlayerRef.current?.getPlayerState?.();
      // 1 = PLAYING
      if (st !== 1) {
        setAutoplayBlocked(true);
        setIsPlaying(false);
      }
    }, 1800);
  }, [clearAutoplayTimer]);

  const applyYouTubeVolume = useCallback((vol: number, muted: boolean) => {
    const yt = ytPlayerRef.current;
    if (!yt || !ytReadyRef.current) return;
    try {
      if (muted || vol <= 0) {
        yt.mute?.();
        yt.setVolume?.(0);
      } else {
        yt.unMute?.();
        yt.setVolume?.(clampVolume(vol));
      }
    } catch {
      // ignore transient YT player error
    }
  }, []);

  const destroyYouTubePlayer = useCallback(() => {
    clearAutoplayTimer();
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.stopVideo?.();
        ytPlayerRef.current.destroy?.();
      } catch {
        // ignore
      }
      ytPlayerRef.current = null;
    }
    ytReadyRef.current = false;
    ytLoadedVideoIdRef.current = null;
  }, [clearAutoplayTimer]);

  // Lazily instantiate shared persistent HTMLAudioElement (used only if direct audioUrl exists)
  const ensureAudioElement = useCallback((): HTMLAudioElement | null => {
    if (typeof Audio === 'undefined') return null;
    if (!audioRef.current) {
      const audio = new Audio();
      audio.preload = 'auto';
      audioRef.current = audio;
    }
    return audioRef.current;
  }, []);

  // Wire persistent HTMLAudioElement listeners once
  useEffect(() => {
    const audio = ensureAudioElement();
    if (!audio) return;

    const handleTimeUpdate = () => {
      if (stateRef.current.currentTrack?.youtubeVideoId) return;
      if (Number.isFinite(audio.currentTime)) {
        setCurrentTimeSec(audio.currentTime);
      }
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDurationSec(audio.duration);
      }
    };

    const handleMetadata = () => {
      if (stateRef.current.currentTrack?.youtubeVideoId) return;
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDurationSec(audio.duration);
      }
    };

    const handlePlay = () => {
      if (stateRef.current.currentTrack?.youtubeVideoId) return;
      setIsPlaying(true);
      setAutoplayBlocked(false);
      setError(null);
    };

    const handlePause = () => {
      if (stateRef.current.currentTrack?.youtubeVideoId) return;
      if (!audio.ended) {
        setIsPlaying(false);
      }
    };

    const handleEnded = () => {
      if (stateRef.current.currentTrack?.youtubeVideoId) return;
      const snap = stateRef.current;
      if (snap.currentIndex + 1 < snap.tracks.length) {
        setCurrentIndex(snap.currentIndex + 1);
        setCurrentTimeSec(0);
        setDesiredPlayback('play');
      } else {
        setIsPlaying(false);
        setDesiredPlayback('pause');
      }
    };

    const handleError = () => {
      if (stateRef.current.currentTrack?.youtubeVideoId) return;
      setIsPlaying(false);
      const snap = stateRef.current;
      if (snap.currentIndex + 1 < snap.tracks.length) {
        setCurrentIndex(snap.currentIndex + 1);
        setCurrentTimeSec(0);
        setDesiredPlayback('play');
      } else {
        setError(
          language === 'ar'
            ? 'تعذّر تشغيل هذا المقطع الصوتي.'
            : 'Unable to play this audio track.'
        );
      }
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('loadedmetadata', handleMetadata);
    audio.addEventListener('durationchange', handleMetadata);
    audio.addEventListener('play', handlePlay);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);

    return () => {
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('loadedmetadata', handleMetadata);
      audio.removeEventListener('durationchange', handleMetadata);
      audio.removeEventListener('play', handlePlay);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
    };
  }, [ensureAudioElement, language]);

  // Cleanup audio & YT player on unmount
  useEffect(() => {
    return () => {
      if (ytProgressTimerRef.current) {
        clearInterval(ytProgressTimerRef.current);
        ytProgressTimerRef.current = null;
      }
      destroyYouTubePlayer();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, [destroyYouTubePlayer]);

  // Poll YouTube playback time every 250ms while a YouTube track is active & playing
  useEffect(() => {
    if (!currentTrack?.youtubeVideoId || !isPlaying) {
      if (ytProgressTimerRef.current) {
        clearInterval(ytProgressTimerRef.current);
        ytProgressTimerRef.current = null;
      }
      return;
    }

    ytProgressTimerRef.current = setInterval(() => {
      const yt = ytPlayerRef.current;
      if (!yt || !ytReadyRef.current) return;
      try {
        const t = yt.getCurrentTime?.();
        const d = yt.getDuration?.();
        if (typeof t === 'number' && Number.isFinite(t) && t >= 0) {
          setCurrentTimeSec(t);
        }
        if (typeof d === 'number' && Number.isFinite(d) && d > 0) {
          setDurationSec(d);
        }
      } catch {
        // ignore
      }
    }, 250);

    return () => {
      if (ytProgressTimerRef.current) {
        clearInterval(ytProgressTimerRef.current);
        ytProgressTimerRef.current = null;
      }
    };
  }, [currentTrack?.youtubeVideoId, isPlaying]);

  // Load & sync current track + playback state into YouTube IFrame Player OR HTMLAudioElement
  useEffect(() => {
    const audio = ensureAudioElement();

    if (!currentTrack) {
      if (audio) {
        audio.pause();
      }
      destroyYouTubePlayer();
      loadedTrackIdRef.current = null;
      setIsPlaying(false);
      setCurrentTimeSec(0);
      setDurationSec(0);
      return;
    }

    // Primary path: YouTube full-song playback via IFrame API
    if (currentTrack.youtubeVideoId) {
      if (audio && !audio.paused) {
        audio.pause();
      }
      const videoId = currentTrack.youtubeVideoId;
      let cancelled = false;

      if (loadedTrackIdRef.current !== currentTrack.id) {
        loadedTrackIdRef.current = currentTrack.id;
        setCurrentTimeSec(0);
        setDurationSec(currentTrack.durationSec ?? 0);
        setAutoplayBlocked(ytFailedVideoIdsRef.current.has(videoId));
        setError(null);
      }

      const setupOrSyncYouTube = async () => {
        try {
          if (ytFailedVideoIdsRef.current.has(videoId)) {
            clearAutoplayTimer();
            setIsPlaying(false);
            setAutoplayBlocked(true);
            return;
          }

          const YT = await loadYouTubeIframeApi();
          if (cancelled || !isMountedRef.current || !ytHostRef.current) return;

          if (ytPlayerRef.current && ytReadyRef.current) {
            if (ytLoadedVideoIdRef.current !== videoId) {
              ytLoadedVideoIdRef.current = videoId;
              setAutoplayBlocked(false);
              if (stateRef.current.desiredPlayback === 'play') {
                ytPlayerRef.current.loadVideoById?.(videoId);
                applyYouTubeVolume(stateRef.current.volume, stateRef.current.isMuted);
                ytPlayerRef.current.playVideo?.();
                armYouTubeAutoplayDetector();
              } else {
                ytPlayerRef.current.loadVideoById?.(videoId);
                ytPlayerRef.current.pauseVideo?.();
              }
              return;
            }

            applyYouTubeVolume(stateRef.current.volume, stateRef.current.isMuted);
            if (stateRef.current.desiredPlayback === 'play') {
              const st = ytPlayerRef.current.getPlayerState?.();
              if (st !== 1 && st !== 3) {
                ytPlayerRef.current.playVideo?.();
                armYouTubeAutoplayDetector();
              }
            } else {
              clearAutoplayTimer();
              ytPlayerRef.current.pauseVideo?.();
              setIsPlaying(false);
            }
            return;
          }

          if (ytPlayerRef.current) {
            // Player instance is currently initializing; onReady will apply latest desiredPlayback
            return;
          }

          ytHostRef.current.innerHTML = '';
          const mountNode = document.createElement('div');
          ytHostRef.current.appendChild(mountNode);
          ytLoadedVideoIdRef.current = videoId;
          ytReadyRef.current = false;

          ytPlayerRef.current = new YT.Player(mountNode, {
            videoId,
            host: 'https://www.youtube.com',
            width: '200',
            height: '200',
            playerVars: {
              autoplay: stateRef.current.desiredPlayback === 'play' ? 1 : 0,
              playsinline: 1,
              enablejsapi: 1,
              rel: 0,
              modestbranding: 1,
              origin: window.location.origin,
            },
            events: {
              onReady: ({ target }) => {
                if (!isMountedRef.current) return;
                ytReadyRef.current = true;
                applyYouTubeVolume(stateRef.current.volume, stateRef.current.isMuted);
                const d = target.getDuration?.();
                if (typeof d === 'number' && Number.isFinite(d) && d > 0) {
                  setDurationSec(d);
                }
                if (stateRef.current.desiredPlayback === 'play') {
                  target.playVideo?.();
                  armYouTubeAutoplayDetector();
                } else {
                  target.pauseVideo?.();
                  setIsPlaying(false);
                }
              },
              onStateChange: ({ data, target }) => {
                if (!isMountedRef.current) return;
                const PLAYING = YT.PlayerState?.PLAYING ?? 1;
                const PAUSED = YT.PlayerState?.PAUSED ?? 2;
                const ENDED = YT.PlayerState?.ENDED ?? 0;

                if (data === PLAYING) {
                  clearAutoplayTimer();
                  setAutoplayBlocked(false);
                  setIsPlaying(true);
                  setError(null);
                  const d = target.getDuration?.();
                  if (typeof d === 'number' && Number.isFinite(d) && d > 0) {
                    setDurationSec(d);
                  }
                } else if (data === PAUSED) {
                  clearAutoplayTimer();
                  setIsPlaying(false);
                } else if (data === ENDED) {
                  clearAutoplayTimer();
                  const snap = stateRef.current;
                  if (snap.currentIndex + 1 < snap.tracks.length) {
                    setCurrentIndex(snap.currentIndex + 1);
                    setCurrentTimeSec(0);
                    setDesiredPlayback('play');
                  } else {
                    setIsPlaying(false);
                    setDesiredPlayback('pause');
                  }
                }
              },
              onError: ({ data }) => {
                if (!isMountedRef.current) return;
                clearAutoplayTimer();
                setIsPlaying(false);
                const snap = stateRef.current;
                const currentVid = snap.currentTrack?.youtubeVideoId;
                if (ytLoadedVideoIdRef.current && currentVid && ytLoadedVideoIdRef.current !== currentVid) {
                  return;
                }
                if (currentVid) {
                  ytFailedVideoIdsRef.current.add(currentVid);
                }
                const isEmbedRestricted = data === 100 || data === 101 || data === 150;
                const nextCandidate = snap.tracks[snap.currentIndex + 1];
                const nextVid = nextCandidate?.youtubeVideoId;
                if (
                  isEmbedRestricted &&
                  autoSkipCountRef.current < 2 &&
                  nextCandidate &&
                  (!nextVid || !ytFailedVideoIdsRef.current.has(nextVid))
                ) {
                  autoSkipCountRef.current += 1;
                  setCurrentIndex(snap.currentIndex + 1);
                  setCurrentTimeSec(0);
                  setDesiredPlayback('play');
                  return;
                }
                setAutoplayBlocked(true);
              },
            },
          });
        } catch {
          if (!cancelled && isMountedRef.current) {
            setAutoplayBlocked(true);
            setIsPlaying(false);
          }
        }
      };

      void setupOrSyncYouTube();

      return () => {
        cancelled = true;
      };
    }

    // Direct audio stream fallback path (if track has audioUrl)
    destroyYouTubePlayer();
    if (!audio) return;
    audio.volume = stateRef.current.isMuted ? 0 : clampVolume(stateRef.current.volume) / 100;

    if (loadedTrackIdRef.current !== currentTrack.id) {
      loadedTrackIdRef.current = currentTrack.id;
      setCurrentTimeSec(0);
      setDurationSec(currentTrack.durationSec ?? 0);
      setAutoplayBlocked(false);
      setError(null);

      if (!currentTrack.audioUrl) {
        audio.pause();
        audio.removeAttribute('src');
        setIsPlaying(false);
        setError(
          language === 'ar'
            ? 'لا يتوفر بث صوتي مباشر لهذا المقطع.'
            : 'No direct audio stream for this track.'
        );
        return;
      }

      audio.src = currentTrack.audioUrl;
      audio.load();
    }

    if (!currentTrack.audioUrl) return;

    if (desiredPlayback === 'play') {
      if (audio.paused) {
        audio
          .play()
          .then(() => {
            setIsPlaying(true);
            setAutoplayBlocked(false);
          })
          .catch((err: unknown) => {
            setIsPlaying(false);
            const name = err instanceof Error ? err.name : '';
            if (name === 'NotAllowedError') {
              setAutoplayBlocked(true);
            } else {
              setError(
                language === 'ar'
                  ? 'تعذّر بدء تشغيل المقطع الصوتي.'
                  : 'Could not start audio playback.'
              );
            }
          });
      }
    } else {
      if (!audio.paused) {
        audio.pause();
      }
      setIsPlaying(false);
    }
  }, [
    applyYouTubeVolume,
    armYouTubeAutoplayDetector,
    clearAutoplayTimer,
    currentTrack,
    desiredPlayback,
    destroyYouTubePlayer,
    ensureAudioElement,
    language,
  ]);

  // Fast direct volume & mute synchronization without reloading track
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = isMuted ? 0 : clampVolume(volume) / 100;
    }
    applyYouTubeVolume(volume, isMuted);
  }, [applyYouTubeVolume, isMuted, volume]);

  const pause = useCallback(() => {
    clearAutoplayTimer();
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        ytPlayerRef.current.pauseVideo?.();
      } catch {
        // ignore
      }
    }
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    setDesiredPlayback('pause');
    setIsPlaying(false);
  }, [clearAutoplayTimer]);

  const resume = useCallback((): boolean => {
    if (stateRef.current.tracks.length === 0 && lastQueueRef.current.tracks.length > 0) {
      const saved = lastQueueRef.current;
      const restoreIdx = Math.max(0, Math.min(saved.lastIndex ?? 0, saved.tracks.length - 1));
      const restoreVid = saved.tracks[restoreIdx]?.youtubeVideoId;
      if (restoreVid) {
        ytFailedVideoIdsRef.current.delete(restoreVid);
      }
      autoSkipCountRef.current = 0;
      setTracks(saved.tracks);
      setPlaylistTitle(saved.playlistTitle);
      setActiveMessageId(saved.messageId ?? null);
      setCurrentIndex(restoreIdx);
      setDesiredPlayback('play');
      setAutoplayBlocked(false);
      return true;
    }
    const track = stateRef.current.currentTrack;
    if (!track) return false;
    if (track.youtubeVideoId) {
      ytFailedVideoIdsRef.current.delete(track.youtubeVideoId);
    }
    autoSkipCountRef.current = 0;
    setDesiredPlayback('play');
    setAutoplayBlocked(false);

    // Trigger playback synchronously inside user click gesture when available
    if (track.youtubeVideoId && ytPlayerRef.current && ytReadyRef.current) {
      try {
        if (ytLoadedVideoIdRef.current !== track.youtubeVideoId) {
          ytLoadedVideoIdRef.current = track.youtubeVideoId;
          ytPlayerRef.current.loadVideoById?.(track.youtubeVideoId);
        }
        applyYouTubeVolume(stateRef.current.volume, stateRef.current.isMuted);
        ytPlayerRef.current.playVideo?.();
        armYouTubeAutoplayDetector();
      } catch {
        // ignore
      }
    } else if (audioRef.current && track.audioUrl) {
      audioRef.current
        .play()
        .then(() => {
          setIsPlaying(true);
          setAutoplayBlocked(false);
        })
        .catch((err: unknown) => {
          if (err instanceof Error && err.name === 'NotAllowedError') {
            setAutoplayBlocked(true);
          }
        });
    }
    return true;
  }, [applyYouTubeVolume, armYouTubeAutoplayDetector]);

  const togglePlayPause = useCallback(() => {
    if (stateRef.current.isPlaying) {
      pause();
    } else {
      resume();
    }
  }, [pause, resume]);

  const stopAndClose = useCallback(() => {
    searchSeqRef.current += 1;
    if (stateRef.current.tracks.length > 0) {
      lastQueueRef.current = {
        ...lastQueueRef.current,
        lastIndex: stateRef.current.currentIndex,
      };
    }
    destroyYouTubePlayer();
    if (audioRef.current) {
      audioRef.current.pause();
      try {
        audioRef.current.currentTime = 0;
      } catch {
        // ignore
      }
    }
    loadedTrackIdRef.current = null;
    setTracks([]);
    setCurrentIndex(0);
    setPlaylistTitle(undefined);
    setActiveMessageId(null);
    setDesiredPlayback('pause');
    setIsPlaying(false);
    setIsLoading(false);
    setCurrentTimeSec(0);
    setDurationSec(0);
    setAutoplayBlocked(false);
    setError(null);
  }, [destroyYouTubePlayer]);

  const nextTrack = useCallback((): boolean => {
    const snap = stateRef.current;
    if (snap.tracks.length === 0 || snap.currentIndex + 1 >= snap.tracks.length) {
      return false;
    }
    const nextIdx = snap.currentIndex + 1;
    const nextVid = snap.tracks[nextIdx]?.youtubeVideoId;
    if (nextVid) {
      ytFailedVideoIdsRef.current.delete(nextVid);
    }
    autoSkipCountRef.current = 2;
    setCurrentIndex(nextIdx);
    setCurrentTimeSec(0);
    setDesiredPlayback('play');
    setAutoplayBlocked(false);
    return true;
  }, []);

  const previousTrack = useCallback((): boolean => {
    const snap = stateRef.current;
    if (snap.tracks.length === 0 || snap.currentIndex <= 0) {
      if (snap.tracks.length > 0 && snap.currentTimeSec > 3) {
        if (snap.currentTrack?.youtubeVideoId && ytPlayerRef.current && ytReadyRef.current) {
          ytPlayerRef.current.seekTo?.(0, true);
        } else if (audioRef.current) {
          audioRef.current.currentTime = 0;
        }
        setCurrentTimeSec(0);
        setDesiredPlayback('play');
        return true;
      }
      return false;
    }
    const prevIdx = snap.currentIndex - 1;
    const prevVid = snap.tracks[prevIdx]?.youtubeVideoId;
    if (prevVid) {
      ytFailedVideoIdsRef.current.delete(prevVid);
    }
    autoSkipCountRef.current = 2;
    setCurrentIndex(prevIdx);
    setCurrentTimeSec(0);
    setDesiredPlayback('play');
    setAutoplayBlocked(false);
    return true;
  }, []);

  const seekTo = useCallback((sec: number) => {
    if (!Number.isFinite(sec)) return;
    if (stateRef.current.currentTrack?.youtubeVideoId && ytPlayerRef.current && ytReadyRef.current) {
      const dur = ytPlayerRef.current.getDuration?.() ?? stateRef.current.durationSec;
      const clamped = Math.max(0, Math.min(sec, Number.isFinite(dur) && dur > 0 ? dur : sec));
      try {
        ytPlayerRef.current.seekTo?.(clamped, true);
        setCurrentTimeSec(clamped);
      } catch {
        // ignore
      }
      return;
    }

    const audio = audioRef.current;
    if (!audio) return;
    const clamped = Math.max(0, Math.min(sec, Number.isFinite(audio.duration) ? audio.duration : sec));
    try {
      audio.currentTime = clamped;
      setCurrentTimeSec(clamped);
    } catch {
      // ignore
    }
  }, []);

  const setVolume = useCallback(
    (nextVol: number, muted?: boolean) => {
      const clamped = clampVolume(nextVol);
      setVolumeState(clamped);
      const shouldMute = muted !== undefined ? muted : clamped === 0;
      setIsMuted(shouldMute);
      if (audioRef.current) {
        audioRef.current.volume = shouldMute ? 0 : clamped / 100;
      }
      applyYouTubeVolume(clamped, shouldMute);
    },
    [applyYouTubeVolume]
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      const currentVol = clampVolume(stateRef.current.volume);
      if (audioRef.current) {
        audioRef.current.volume = next ? 0 : currentVol / 100;
      }
      applyYouTubeVolume(currentVol, next);
      return next;
    });
  }, [applyYouTubeVolume]);

  const playQueue = useCallback(
    (
      newTracks: MusicTrack[],
      options?: { playlistTitle?: string; messageId?: string | null; startIndex?: number }
    ) => {
      if (newTracks.length === 0) return;
      loadedTrackIdRef.current = null;
      ytFailedVideoIdsRef.current.clear();
      autoSkipCountRef.current = 0;
      const idx = Math.max(0, Math.min(options?.startIndex ?? 0, newTracks.length - 1));
      setTracks(newTracks);
      setCurrentIndex(idx);
      setPlaylistTitle(options?.playlistTitle);
      setActiveMessageId(options?.messageId ?? null);
      setDesiredPlayback('play');
      setError(null);
      setAutoplayBlocked(false);
      setHasSavedQueue(true);
      lastQueueRef.current = {
        tracks: newTracks,
        playlistTitle: options?.playlistTitle,
        messageId: options?.messageId ?? null,
        lastIndex: idx,
      };
    },
    []
  );

  const searchAndPlay = useCallback(
    async (
      query: string,
      options?: { messageId?: string | null }
    ): Promise<{ ok: boolean; tracks: MusicTrack[]; playlistTitle?: string; error?: string }> => {
      const reqId = ++searchSeqRef.current;
      setIsLoading(true);
      setError(null);
      setAutoplayBlocked(false);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12_000);
      try {
        const res = await fetch(getFullServerUrl('/api/youtube/search'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getDeviceHeaders() },
          signal: controller.signal,
          body: JSON.stringify({ query, language, mode: 'audio' }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          tracks?: MusicTrack[];
          playlistTitle?: string;
          error?: string;
        };

        if (reqId !== searchSeqRef.current || !isMountedRef.current) {
          return { ok: false, tracks: [] };
        }

        if (!res.ok || !Array.isArray(data.tracks) || data.tracks.length === 0) {
          const msg =
            data.error ||
            (language === 'ar'
              ? `لم أجد مقطعاً صوتياً متاحاً لـ "${query}".`
              : `No playable audio tracks found for "${query}".`);
          setError(msg);
          return { ok: false, tracks: [], error: msg };
        }

        playQueue(data.tracks, {
          playlistTitle: data.playlistTitle,
          messageId: options?.messageId ?? null,
          startIndex: 0,
        });

        return {
          ok: true,
          tracks: data.tracks,
          playlistTitle: data.playlistTitle,
        };
      } catch (err) {
        if (reqId !== searchSeqRef.current || !isMountedRef.current) {
          return { ok: false, tracks: [] };
        }
        const isAbort = err instanceof Error && err.name === 'AbortError';
        const msg =
          !isAbort && err instanceof Error && err.message
            ? err.message
            : language === 'ar'
              ? 'تعذّر الاتصال بخدمة البحث الصوتي.'
              : 'Failed to reach music search service.';
        setError(msg);
        return { ok: false, tracks: [], error: msg };
      } finally {
        clearTimeout(timeoutId);
        if (reqId === searchSeqRef.current && isMountedRef.current) {
          setIsLoading(false);
        }
      }
    },
    [language, playQueue]
  );

  const executeAlexaCommand = useCallback(
    async (
      cmd: AlexaMusicCommand,
      options?: { messageId?: string | null; skipDedup?: boolean; baseVolume?: number }
    ): Promise<MusicExecutionOutcome> => {
      if (!options?.skipDedup && dedupRef.current.shouldSkip(cmd)) {
        return {
          ok: true,
          replyAr: '',
          replyEn: '',
          state: stateRef.current,
        };
      }

      switch (cmd.type) {
        case 'pause': {
          if (!stateRef.current.currentTrack) {
            return {
              ok: false,
              replyAr: 'مفيش أغنية شغالة دلوقتي عشان أوقفها.',
              replyEn: 'There is no song playing to pause.',
              state: stateRef.current,
            };
          }
          pause();
          return {
            ok: true,
            replyAr: `وقّفت "${stateRef.current.currentTrack.title}" مؤقتاً.`,
            replyEn: `Paused "${stateRef.current.currentTrack.title}".`,
            state: stateRef.current,
          };
        }

        case 'stop': {
          const hadTrack = Boolean(stateRef.current.currentTrack || stateRef.current.isLoading);
          stopAndClose();
          return {
            ok: hadTrack,
            replyAr: hadTrack ? 'قفلت مشغل الموسيقى.' : 'مشغل الموسيقى مقفول بالفعل.',
            replyEn: hadTrack ? 'Stopped and closed music player.' : 'Music player is already closed.',
            state: stateRef.current,
          };
        }

        case 'resume': {
          const resumed = resume();
          if (!resumed) {
            return {
              ok: false,
              replyAr: 'مفيش أغنية سابقة أكمّل تشغيلها. قولي "شغّل" واسم الأغنية.',
              replyEn: 'No previous song to resume. Say "play" and a song name.',
              state: stateRef.current,
            };
          }
          const savedIdx = Math.max(
            0,
            Math.min(
              lastQueueRef.current.lastIndex ?? 0,
              Math.max(0, lastQueueRef.current.tracks.length - 1)
            )
          );
          const track = stateRef.current.currentTrack ?? lastQueueRef.current.tracks[savedIdx];
          return {
            ok: true,
            replyAr: track ? `كمّلت تشغيل: ${track.title}` : 'تم استئناف التشغيل.',
            replyEn: track ? `Resumed: ${track.title}` : 'Resumed playback.',
            state: stateRef.current,
          };
        }

        case 'next': {
          const moved = nextTrack();
          if (!moved) {
            return {
              ok: false,
              replyAr: 'دي آخر أغنية في القائمة الحالية.',
              replyEn: 'No more tracks in the current queue.',
              state: stateRef.current,
            };
          }
          const nextItem = stateRef.current.tracks[stateRef.current.currentIndex + 1];
          return {
            ok: true,
            replyAr: nextItem ? `شغّلت الأغنية التالية: ${nextItem.title}` : 'تم الانتقال للأغنية التالية.',
            replyEn: nextItem ? `Playing next: ${nextItem.title}` : 'Skipped to next track.',
            state: stateRef.current,
          };
        }

        case 'previous': {
          const movedBack = previousTrack();
          if (!movedBack) {
            return {
              ok: false,
              replyAr: 'أنت بالفعل في أول أغنية في القائمة.',
              replyEn: 'You are already at the first track.',
              state: stateRef.current,
            };
          }
          const prevIdx = Math.max(0, stateRef.current.currentIndex - 1);
          const prevItem = stateRef.current.tracks[prevIdx];
          return {
            ok: true,
            replyAr: prevItem ? `رجعت للأغنية السابقة: ${prevItem.title}` : 'تم الرجوع للأغنية السابقة.',
            replyEn: prevItem ? `Returned to previous: ${prevItem.title}` : 'Returned to previous track.',
            state: stateRef.current,
          };
        }

        case 'volume_up': {
          const fallbackBase = stateRef.current.isMuted ? 0 : stateRef.current.volume;
          const base =
            typeof options?.baseVolume === 'number' && Number.isFinite(options.baseVolume)
              ? clampVolume(options.baseVolume)
              : fallbackBase;
          const next = clampVolume(base + cmd.delta);
          setVolume(next, false);
          return {
            ok: true,
            replyAr: `رفعت الصوت إلى ${next}%.`,
            replyEn: `Volume increased to ${next}%.`,
            state: { ...stateRef.current, volume: next, isMuted: false },
          };
        }

        case 'volume_down': {
          const base =
            typeof options?.baseVolume === 'number' && Number.isFinite(options.baseVolume)
              ? clampVolume(options.baseVolume)
              : stateRef.current.volume;
          const next = clampVolume(base - cmd.delta);
          setVolume(next, next === 0);
          return {
            ok: true,
            replyAr: next === 0 ? 'تم كتم الصوت.' : `وطّيت الصوت إلى ${next}%.`,
            replyEn: next === 0 ? 'Audio muted.' : `Volume lowered to ${next}%.`,
            state: { ...stateRef.current, volume: next, isMuted: next === 0 },
          };
        }

        case 'set_volume': {
          const clamped = clampVolume(cmd.volume);
          const muted = cmd.muted ?? clamped === 0;
          setVolume(clamped, muted);
          return {
            ok: true,
            replyAr: muted ? 'تم كتم الصوت.' : `خليت الصوت على ${clamped}%.`,
            replyEn: muted ? 'Music muted.' : `Volume set to ${clamped}%.`,
            state: { ...stateRef.current, volume: clamped, isMuted: muted },
          };
        }

        case 'status': {
          return {
            ok: true,
            replyAr: formatPlayerStatusReply(stateRef.current, 'ar'),
            replyEn: formatPlayerStatusReply(stateRef.current, 'en'),
            state: stateRef.current,
          };
        }

        case 'playlist':
        case 'play': {
          const res = await searchAndPlay(cmd.query, { messageId: options?.messageId });
          if (!res.ok || res.tracks.length === 0) {
            return {
              ok: false,
              replyAr: res.error || 'تعذّر العثور على أغنية متاحة للتشغيل حالياً.',
              replyEn: res.error || 'Could not find playable audio right now.',
              state: stateRef.current,
            };
          }
          const first = res.tracks[0];
          const label = res.playlistTitle || (cmd.type === 'playlist' ? cmd.playlistName : '');
          return {
            ok: true,
            tracks: res.tracks,
            playlistTitle: res.playlistTitle,
            replyAr: label
              ? `جاري تشغيل ${label}: ${first.title} — ${first.artist}`
              : `جاري تشغيل: ${first.title} — ${first.artist}`,
            replyEn: label
              ? `Playing ${label}: ${first.title} — ${first.artist}`
              : `Now playing: ${first.title} — ${first.artist}`,
            state: stateRef.current,
          };
        }

        default:
          return { ok: false, replyAr: '', replyEn: '', state: stateRef.current };
      }
    },
    [nextTrack, pause, previousTrack, resume, searchAndPlay, setVolume, stopAndClose]
  );

  return {
    ytHostRef,
    tracks,
    currentIndex,
    currentTrack,
    desiredPlayback,
    isPlaying,
    isLoading,
    autoplayBlocked,
    currentTimeSec,
    durationSec,
    volume,
    isMuted,
    playlistTitle,
    error,
    activeMessageId,
    hasSavedHistory,
    stateRef,
    pause,
    resume,
    togglePlayPause,
    stopAndClose,
    nextTrack,
    previousTrack,
    seekTo,
    setVolume,
    toggleMute,
    playQueue,
    setActiveMessageId,
    executeAlexaCommand,
  };
}

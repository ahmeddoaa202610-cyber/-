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

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadedTrackIdRef = useRef<string | null>(null);
  const lastQueueRef = useRef<{ tracks: MusicTrack[]; playlistTitle?: string; messageId?: string | null }>({
    tracks: [],
  });
  const dedupRef = useRef(new MusicCommandDeduplicator(1200));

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
  });

  const currentTrack = tracks[currentIndex] ?? null;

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
  };

  // Lazily instantiate shared persistent HTMLAudioElement
  const ensureAudioElement = useCallback((): HTMLAudioElement | null => {
    if (typeof Audio === 'undefined') return null;
    if (!audioRef.current) {
      const audio = new Audio();
      audio.preload = 'auto';
      audioRef.current = audio;
    }
    return audioRef.current;
  }, []);

  // Wire persistent audio listeners once
  useEffect(() => {
    const audio = ensureAudioElement();
    if (!audio) return;

    const handleTimeUpdate = () => {
      if (Number.isFinite(audio.currentTime)) {
        setCurrentTimeSec(audio.currentTime);
      }
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDurationSec(audio.duration);
      }
    };

    const handleMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDurationSec(audio.duration);
      }
    };

    const handlePlay = () => {
      setIsPlaying(true);
      setAutoplayBlocked(false);
      setError(null);
    };

    const handlePause = () => {
      if (!audio.ended) {
        setIsPlaying(false);
      }
    };

    const handleEnded = () => {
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

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  // Load & sync current track + playback state into HTMLAudioElement
  useEffect(() => {
    const audio = ensureAudioElement();
    if (!audio) return;

    if (!currentTrack) {
      audio.pause();
      loadedTrackIdRef.current = null;
      setIsPlaying(false);
      setCurrentTimeSec(0);
      setDurationSec(0);
      return;
    }

    audio.volume = isMuted ? 0 : clampVolume(volume) / 100;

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
            ? 'لا يتوفر بث صوتي مباشر لهذا المقطع — يمكنك فتح المصدر الخارجي.'
            : 'No direct audio stream for this track — use the external link.'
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
  }, [currentTrack, desiredPlayback, ensureAudioElement, isMuted, language, volume]);

  // Fast direct volume & mute synchronization without reloading src
  useEffect(() => {
    if (!audioRef.current) return;
    audioRef.current.volume = isMuted ? 0 : clampVolume(volume) / 100;
  }, [isMuted, volume]);

  const pause = useCallback(() => {
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    setDesiredPlayback('pause');
    setIsPlaying(false);
  }, []);

  const resume = useCallback((): boolean => {
    if (stateRef.current.tracks.length === 0 && lastQueueRef.current.tracks.length > 0) {
      setTracks(lastQueueRef.current.tracks);
      setPlaylistTitle(lastQueueRef.current.playlistTitle);
      setActiveMessageId(lastQueueRef.current.messageId ?? null);
      setCurrentIndex(0);
      setDesiredPlayback('play');
      return true;
    }
    if (!stateRef.current.currentTrack) return false;
    setDesiredPlayback('play');
    const audio = audioRef.current;
    if (audio && stateRef.current.currentTrack.audioUrl) {
      audio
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
  }, []);

  const togglePlayPause = useCallback(() => {
    if (stateRef.current.isPlaying) {
      pause();
    } else {
      resume();
    }
  }, [pause, resume]);

  const stopAndClose = useCallback(() => {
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
    setCurrentTimeSec(0);
    setDurationSec(0);
    setAutoplayBlocked(false);
    setError(null);
  }, []);

  const nextTrack = useCallback((): boolean => {
    const snap = stateRef.current;
    if (snap.tracks.length === 0 || snap.currentIndex + 1 >= snap.tracks.length) {
      return false;
    }
    setCurrentIndex(snap.currentIndex + 1);
    setCurrentTimeSec(0);
    setDesiredPlayback('play');
    return true;
  }, []);

  const previousTrack = useCallback((): boolean => {
    const snap = stateRef.current;
    if (snap.tracks.length === 0 || snap.currentIndex <= 0) {
      if (snap.tracks.length > 0 && audioRef.current && audioRef.current.currentTime > 3) {
        audioRef.current.currentTime = 0;
        setCurrentTimeSec(0);
        setDesiredPlayback('play');
        return true;
      }
      return false;
    }
    setCurrentIndex(snap.currentIndex - 1);
    setCurrentTimeSec(0);
    setDesiredPlayback('play');
    return true;
  }, []);

  const seekTo = useCallback((sec: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(sec)) return;
    const clamped = Math.max(0, Math.min(sec, Number.isFinite(audio.duration) ? audio.duration : sec));
    try {
      audio.currentTime = clamped;
      setCurrentTimeSec(clamped);
    } catch {
      // ignore
    }
  }, []);

  const setVolume = useCallback((nextVol: number, muted?: boolean) => {
    const clamped = clampVolume(nextVol);
    setVolumeState(clamped);
    const shouldMute = muted !== undefined ? muted : clamped === 0;
    setIsMuted(shouldMute);
    if (audioRef.current) {
      audioRef.current.volume = shouldMute ? 0 : clamped / 100;
    }
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (audioRef.current) {
        audioRef.current.volume = next ? 0 : clampVolume(stateRef.current.volume) / 100;
      }
      return next;
    });
  }, []);

  const playQueue = useCallback(
    (
      newTracks: MusicTrack[],
      options?: { playlistTitle?: string; messageId?: string | null; startIndex?: number }
    ) => {
      if (newTracks.length === 0) return;
      loadedTrackIdRef.current = null;
      const idx = Math.max(0, Math.min(options?.startIndex ?? 0, newTracks.length - 1));
      setTracks(newTracks);
      setCurrentIndex(idx);
      setPlaylistTitle(options?.playlistTitle);
      setActiveMessageId(options?.messageId ?? null);
      setDesiredPlayback('play');
      setError(null);
      setAutoplayBlocked(false);
      lastQueueRef.current = {
        tracks: newTracks,
        playlistTitle: options?.playlistTitle,
        messageId: options?.messageId ?? null,
      };
    },
    []
  );

  const searchAndPlay = useCallback(
    async (
      query: string,
      options?: { messageId?: string | null }
    ): Promise<{ ok: boolean; tracks: MusicTrack[]; playlistTitle?: string; error?: string }> => {
      setIsLoading(true);
      setError(null);
      setAutoplayBlocked(false);
      try {
        const res = await fetch(getFullServerUrl('/api/youtube/search'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getDeviceHeaders() },
          body: JSON.stringify({ query, language, mode: 'audio' }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          tracks?: MusicTrack[];
          playlistTitle?: string;
          error?: string;
        };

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
        const msg =
          err instanceof Error && err.message
            ? err.message
            : language === 'ar'
              ? 'تعذّر الاتصال بخدمة البحث الصوتي.'
              : 'Failed to reach music search service.';
        setError(msg);
        return { ok: false, tracks: [], error: msg };
      } finally {
        setIsLoading(false);
      }
    },
    [language, playQueue]
  );

  const executeAlexaCommand = useCallback(
    async (
      cmd: AlexaMusicCommand,
      options?: { messageId?: string | null; skipDedup?: boolean }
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
            replyAr: `وقّفت "${stateRef.current.currentTrack.title}".`,
            replyEn: `Paused "${stateRef.current.currentTrack.title}".`,
            state: stateRef.current,
          };
        }

        case 'stop': {
          const hadTrack = Boolean(stateRef.current.currentTrack);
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
          const track = stateRef.current.currentTrack ?? lastQueueRef.current.tracks[0];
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
          const base = stateRef.current.isMuted ? 0 : stateRef.current.volume;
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
          const next = clampVolume(stateRef.current.volume - cmd.delta);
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

  const hasSavedHistory = tracks.length > 0 || lastQueueRef.current.tracks.length > 0;

  return {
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

import { useCallback, useEffect, useRef, useState, type FormEvent, type MutableRefObject } from 'react';
import {
  ArrowUp,
  MessageSquareText,
  Mic,
  MicOff,
  Plus,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AppSettings, ChatMessage, Language, VoicePresetId } from '../types';
import { getVoicePreset } from '../utils/voiceProfile';
import { getFullServerUrl, getFullWebSocketUrl, getServerOrigin } from '../utils/apiConfig';
import { getDeviceHeaders, getOrCreateDeviceId } from '../utils/deviceId';
import {
  base64Int16ToFloat32,
  calculateRms,
  encodeFloat32ChunksAsWavBase64,
  float32ToInt16Base64,
  resampleTo16k,
} from '../utils/audioPcm';
import { stripMarkdownForSpeech } from '../utils/chatLogic';
import {
  charToArabicViseme,
  computeAudioAmplitudeFromBytes,
  type VisemeId,
} from '../utils/lipSync';
import {
  buildGeminiLiveAudioPayload,
  buildGeminiLiveSetupPayload,
  buildGeminiLiveTextTurnPayload,
  decodeWsMessageData,
} from '../utils/geminiLiveProtocol';
import {
  evaluateForegroundRecovery,
  extractGoAwayDelayMs,
  extractSessionResumptionUpdate,
  isLiveTurnStalled,
  shouldReconnectOnWsClose,
} from '../utils/liveSessionRecovery';
import {
  classifyServerErrorString,
  diagnoseWsFailure,
  formatVoiceRequestError,
  getNextWsRetryDelayMs,
  type DiagnosedWsFailure,
  type HealthProbeResult,
  type WsFailureCategory,
} from '../utils/wsDiagnostics';
import type { AssistantPersonality } from '../types';
import {
  buildMusicContextForGemini,
  mapToolCallToAlexaCommand,
  MUSIC_LIVE_TOOLS,
  parseAlexaMusicCommand,
  type AlexaMusicCommand,
  type MusicPlayerSnapshot,
} from '../utils/musicController';
import type { MusicExecutionOutcome } from '../hooks/useMusicEngine';
import { SpeakingAvatar } from './SpeakingAvatar';

async function fetchVoiceEndpoint(path: string, init?: RequestInit): Promise<Response> {
  const primaryUrl = getFullServerUrl(path);
  try {
    return await fetch(primaryUrl, init);
  } catch (err) {
    const canRetrySameOrigin =
      typeof window !== 'undefined' &&
      (window.location.protocol === 'http:' || window.location.protocol === 'https:') &&
      primaryUrl !== path &&
      !primaryUrl.startsWith(window.location.origin);
    if (canRetrySameOrigin) {
      return await fetch(path, init);
    }
    throw err;
  }
}

type LiveStatus = 'connecting' | 'listening' | 'thinking' | 'speaking' | 'muted';
type TransportMode = 'live-ws' | 'http-fallback';

interface WsDiagnosticInfo {
  url: string;
  closeCode?: number;
  closeReason?: string;
  errorDetail: string;
  diagnosis: DiagnosedWsFailure;
  attempts: number;
  fallbackActive: boolean;
}

interface VoiceModeOverlayProps {
  /** Whether a live voice session is active (kept alive when minimized) */
  isActive: boolean;
  /** Whether the full-screen overlay is currently visible */
  isVisible: boolean;
  /** Switch back to the text chat while preserving the same conversation & voice session */
  onBackToChat: () => void;
  /** Fully end and tear down the voice call and return to the same chat */
  onEndCall: () => void;
  /** Sync voice-mode spoken turns back into the active conversation */
  onSyncVoiceTurn: (userText: string, assistantText: string) => void;
  /** Trigger attaching a file/image into the same active conversation */
  onPickAttachment: () => void;
  language: Language;
  voice: AppSettings['geminiVoice'];
  voiceProfile?: VoicePresetId;
  speechRate: number;
  personality?: AssistantPersonality;
  customInstruction?: string;
  memoryContext?: string;
  history: ChatMessage[];
  /** Shared audio element unlocked synchronously on first tap */
  sharedAudioElRef: MutableRefObject<HTMLAudioElement | null>;
  /** Real-time snapshot of the unified music player */
  musicSnapshot: MusicPlayerSnapshot;
  /** Execute a structured Alexa music command and return factual execution outcome */
  onExecuteMusicCommand?: (
    cmd: AlexaMusicCommand,
    options?: { source?: 'voice' | 'typed' | 'tool'; skipDedup?: boolean }
  ) => Promise<MusicExecutionOutcome>;
  /** Handle spoken/typed music/video text commands; returns true if handled */
  onMusicCommandText?: (text: string, source: 'voice' | 'typed') => Promise<boolean> | boolean;
  /** Notify parent when live voice user/assistant speech is active so music ducks smoothly */
  onVoiceDuckChange?: (ducking: boolean) => void;
}

const MAX_SILENT_WS_RETRIES = 3;

export function VoiceModeOverlay({
  isActive,
  isVisible,
  onBackToChat,
  onEndCall,
  onSyncVoiceTurn,
  onPickAttachment,
  language,
  voice,
  voiceProfile = 'natural',
  speechRate,
  personality = 'friendly',
  customInstruction = '',
  memoryContext = '',
  history,
  sharedAudioElRef,
  musicSnapshot,
  onExecuteMusicCommand,
  onMusicCommandText,
  onVoiceDuckChange,
}: VoiceModeOverlayProps) {
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const [transportMode, setTransportMode] = useState<TransportMode>('live-ws');
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [level, setLevel] = useState(0);
  const [userTranscript, setUserTranscript] = useState('');
  const [assistantTranscript, setAssistantTranscript] = useState('');
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [wsDiagnostic, setWsDiagnostic] = useState<WsDiagnosticInfo | null>(null);
  const [typedInput, setTypedInput] = useState('');
  const [reconnectCount, setReconnectCount] = useState(0);
  const [allLiveAttemptsFailed, setAllLiveAttemptsFailed] = useState(false);

  // WebSocket & Transport Mode refs
  const wsRef = useRef<WebSocket | null>(null);
  const wsReadyRef = useRef(false);
  const transportModeRef = useRef<TransportMode>('live-ws');
  const activeWsUrlRef = useRef<string>('');
  const wsConnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wsRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const goAwayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingGoAwayReconnectRef = useRef(false);
  const sessionResumptionHandleRef = useRef<string | null>(null);
  const userEndedCallRef = useRef(false);
  const wsAttemptRef = useRef<number>(0);
  const lastWsCategoryRef = useRef<WsFailureCategory>('unknown');
  const healthProbeRef = useRef<HealthProbeResult | null>(null);
  const lastServerActivityAtRef = useRef<number>(Date.now());
  const micInitFnRef = useRef<(() => Promise<void>) | null>(null);

  // Web Audio Contexts + Real-Time Output Analyser for lip-sync
  const micCtxRef = useRef<AudioContext | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const playbackGainRef = useRef<GainNode | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const voiceAudioElRef = useRef<HTMLAudioElement | null>(null);
  const mediaElementSourcesRef = useRef<WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>>(
    new WeakMap()
  );

  // Playback queue & scheduling
  const nextPlayTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const turnEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 10-second HTTP/Live stall watchdog timer
  const watchdogTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveNoResponseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveReconnectTriggerRef = useRef<((reason: string) => void) | null>(null);
  const httpAbortRef = useRef<AbortController | null>(null);
  const httpTurnBusyRef = useRef(false);
  const lastServerErrorRef = useRef<string | null>(null);

  // Client-side VAD & WAV fallback buffers
  const userSpeakingRef = useRef(false);
  const lastVoiceAtRef = useRef(0);
  const liveSpeechDetectedRef = useRef(false);
  const lastLiveVoiceAtRef = useRef(0);
  const fallbackPcmChunksRef = useRef<Float32Array[]>([]);

  // Turn transcripts accumulation
  const currentUserTurnRef = useRef('');
  const currentAssistantTurnRef = useRef('');

  // Status & settings refs for callbacks
  const micMutedRef = useRef(false);
  const effectiveMicMuted = isMicMuted;
  const effectiveMicMutedRef = useRef(false);
  const speakerMutedRef = useRef(false);
  const statusRef = useRef<LiveStatus>('connecting');
  const historyRef = useRef<ChatMessage[]>(history);
  const onSyncVoiceTurnRef = useRef(onSyncVoiceTurn);
  const musicSnapshotRef = useRef(musicSnapshot);
  const onExecuteMusicCommandRef = useRef(onExecuteMusicCommand);
  const onMusicCommandTextRef = useRef(onMusicCommandText);
  const musicCommandConsumedTurnRef = useRef(false);
  const wsMusicDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pulseRafRef = useRef<number | null>(null);
  const textVisemeRef = useRef<VisemeId | null>(null);
  const textVisemeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const synthEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onVoiceDuckChangeRef = useRef(onVoiceDuckChange);
  const voiceDuckNotifiedRef = useRef(false);

  historyRef.current = history;
  onSyncVoiceTurnRef.current = onSyncVoiceTurn;
  musicSnapshotRef.current = musicSnapshot;
  onExecuteMusicCommandRef.current = onExecuteMusicCommand;
  onMusicCommandTextRef.current = onMusicCommandText;
  onVoiceDuckChangeRef.current = onVoiceDuckChange;
  effectiveMicMutedRef.current = effectiveMicMuted;

  const syncVoiceDuck = useCallback(() => {
    const speechActive =
      !effectiveMicMutedRef.current && (userSpeakingRef.current || liveSpeechDetectedRef.current);
    const shouldDuck = Boolean(
      isActive &&
        isVisible &&
        (speechActive ||
          statusRef.current === 'thinking' ||
          statusRef.current === 'speaking' ||
          httpTurnBusyRef.current)
    );
    if (voiceDuckNotifiedRef.current !== shouldDuck) {
      voiceDuckNotifiedRef.current = shouldDuck;
      onVoiceDuckChangeRef.current?.(shouldDuck);
    }
  }, [isActive, isVisible]);

  useEffect(() => {
    micMutedRef.current = isMicMuted;
  }, [isMicMuted]);

  const musicStateKey = `${musicSnapshot.currentTrack?.id ?? 'none'}|${musicSnapshot.isPlaying ? '1' : '0'}|${musicSnapshot.isMuted ? 'm' : musicSnapshot.volume}`;
  useEffect(() => {
    if (!isActive || !wsReadyRef.current || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      return;
    }
    try {
      wsRef.current.send(
        JSON.stringify({
          clientContent: {
            turns: [
              {
                role: 'user',
                parts: [
                  {
                    text: `[System Music Player Update] ${buildMusicContextForGemini(
                      musicSnapshotRef.current,
                      language
                    )}`,
                  },
                ],
              },
            ],
            turnComplete: false,
          },
        })
      );
    } catch {
      // ignore non-critical context update failure
    }
  }, [isActive, language, musicStateKey]);

  useEffect(() => {
    speakerMutedRef.current = isSpeakerMuted;
    if (playbackGainRef.current) {
      playbackGainRef.current.gain.value = isSpeakerMuted ? 0 : 1;
    }
    if (sharedAudioElRef.current) {
      sharedAudioElRef.current.muted = isSpeakerMuted;
    }
    if (voiceAudioElRef.current) {
      voiceAudioElRef.current.muted = isSpeakerMuted;
    }
    if (isSpeakerMuted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, [isSpeakerMuted, sharedAudioElRef]);

  useEffect(() => {
    statusRef.current = status;
    if (status === 'connecting' || status === 'thinking' || status === 'speaking') {
      lastServerActivityAtRef.current = Date.now();
    }
    syncVoiceDuck();
  }, [effectiveMicMuted, isActive, isVisible, status, syncVoiceDuck]);

  const ensurePlaybackGraph = useCallback((): AudioContext | null => {
    try {
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

      if (!playbackCtxRef.current || playbackCtxRef.current.state === 'closed') {
        const ctx = new AudioContextClass();
        playbackCtxRef.current = ctx;

        const gain = ctx.createGain();
        gain.gain.value = speakerMutedRef.current ? 0 : 1;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.4;

        gain.connect(analyser);
        analyser.connect(ctx.destination);

        playbackGainRef.current = gain;
        outputAnalyserRef.current = analyser;
        nextPlayTimeRef.current = ctx.currentTime;
      }

      if (playbackCtxRef.current.state === 'suspended') {
        playbackCtxRef.current.resume().catch(() => {});
      }

      return playbackCtxRef.current;
    } catch {
      return null;
    }
  }, []);

  // Mobile Web Audio Unlocker: synchronous execution on touch / pointer / click
  const unlockAudioContexts = useCallback(() => {
    try {
      const ctx = ensurePlaybackGraph();
      if (ctx) {
        try {
          const silentBuf = ctx.createBuffer(1, 1, 22050);
          const src = ctx.createBufferSource();
          src.buffer = silentBuf;
          src.connect(ctx.destination);
          src.start(0);
        } catch {
          // ignore
        }
      }

      if (micCtxRef.current && micCtxRef.current.state === 'suspended') {
        micCtxRef.current.resume().catch(() => {});
      }

      if (!voiceAudioElRef.current && typeof Audio !== 'undefined') {
        voiceAudioElRef.current = new Audio();
        voiceAudioElRef.current.preload = 'auto';
      }
      if (voiceAudioElRef.current) {
        voiceAudioElRef.current
          .play()
          .then(() => voiceAudioElRef.current?.pause())
          .catch(() => {});
      }

      if (sharedAudioElRef.current) {
        sharedAudioElRef.current
          .play()
          .then(() => sharedAudioElRef.current?.pause())
          .catch(() => {});
      }
    } catch {
      // ignore
    }
  }, [ensurePlaybackGraph, sharedAudioElRef]);

  const clearLiveNoResponseTimer = useCallback(() => {
    if (liveNoResponseTimerRef.current) {
      clearTimeout(liveNoResponseTimerRef.current);
      liveNoResponseTimerRef.current = null;
    }
  }, []);

  const clearWatchdog = useCallback(() => {
    if (watchdogTimerRef.current) {
      clearTimeout(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }
  }, []);

  const armWatchdog = useCallback(
    (_reasonLabel: string) => {
      clearWatchdog();
      watchdogTimerRef.current = setTimeout(() => {
        if (statusRef.current === 'thinking' || statusRef.current === 'connecting') {
          httpAbortRef.current?.abort();
          httpTurnBusyRef.current = false;
          const detail =
            lastServerErrorRef.current ||
            (language === 'ar'
              ? 'انتهت مهلة انتظار رد السيرفر (10 ثواني)'
              : 'Server response timed out (10 seconds)');
          setNoticeMessage(
            formatVoiceRequestError({
              status: 408,
              code: 'TIMEOUT',
              message: detail,
              language,
            })
          );
          setStatus(micMutedRef.current ? 'muted' : 'listening');
          setLevel(0);
        }
      }, 10_000);
    },
    [clearWatchdog, language]
  );

  const stopAllPlayback = useCallback(() => {
    clearWatchdog();
    if (turnEndTimerRef.current) {
      clearTimeout(turnEndTimerRef.current);
      turnEndTimerRef.current = null;
    }
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    activeSourcesRef.current = [];
    if (playbackCtxRef.current) {
      nextPlayTimeRef.current = playbackCtxRef.current.currentTime;
    }
    if (pulseRafRef.current !== null) {
      cancelAnimationFrame(pulseRafRef.current);
      pulseRafRef.current = null;
    }
    if (textVisemeTimerRef.current) {
      clearInterval(textVisemeTimerRef.current);
      textVisemeTimerRef.current = null;
    }
    if (synthEndTimerRef.current) {
      clearTimeout(synthEndTimerRef.current);
      synthEndTimerRef.current = null;
    }
    textVisemeRef.current = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    const audio = voiceAudioElRef.current;
    if (audio) {
      audio.onplay = null;
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
    }
  }, [clearWatchdog]);

  const startSpeakingPulse = useCallback((useSynthEnvelope = false) => {
    if (pulseRafRef.current !== null) {
      cancelAnimationFrame(pulseRafRef.current);
    }
    const timeDomainBuf = new Uint8Array(128);
    const tick = () => {
      if (statusRef.current !== 'speaking') {
        setLevel(0);
        return;
      }
      let amp = 0;
      if (!useSynthEnvelope && outputAnalyserRef.current) {
        outputAnalyserRef.current.getByteTimeDomainData(timeDomainBuf);
        amp = computeAudioAmplitudeFromBytes(timeDomainBuf);
      }
      if (useSynthEnvelope) {
        // Natural cadence modulation when browser SpeechSynthesis is active
        const t = performance.now();
        amp = 0.25 + Math.abs(Math.sin(t / 115) * Math.cos(t / 210)) * 0.6;
      }
      setLevel(amp);
      pulseRafRef.current = requestAnimationFrame(tick);
    };
    pulseRafRef.current = requestAnimationFrame(tick);
  }, []);

  const speakFallbackWithBrowser = useCallback(
    (text: string): boolean => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return false;
      }
      const cleaned = stripMarkdownForSpeech(text);
      if (!cleaned) return false;

      if (textVisemeTimerRef.current) {
        clearInterval(textVisemeTimerRef.current);
        textVisemeTimerRef.current = null;
      }

      const activeVoicePreset = getVoicePreset(voiceProfile);
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleaned);
      const hasArabic = /[\u0600-\u06FF]/.test(cleaned);
      const targetLang = hasArabic ? 'ar' : 'en';
      utterance.lang = hasArabic ? 'ar-EG' : 'en-US';
      utterance.rate = Math.min(2, Math.max(0.5, speechRate * activeVoicePreset.browserRateMultiplier));
      utterance.pitch = activeVoicePreset.browserPitch;
      utterance.volume = speakerMutedRef.current ? 0 : 1;

      const voices = window.speechSynthesis.getVoices();
      const preferred =
        hasArabic || targetLang === 'ar'
          ? voices.find((v) => v.lang.toLowerCase() === 'ar-eg') ||
            voices.find((v) => v.lang.toLowerCase().startsWith('ar')) ||
            voices.find((v) => v.default)
          : voices.find((v) => v.lang.toLowerCase().startsWith(targetLang)) ||
            voices.find((v) => v.default);
      if (preferred) utterance.voice = preferred;

      let charCursor = 0;
      const startTextVisemeCycle = (fromIndex: number) => {
        charCursor = Math.max(0, fromIndex);
        if (textVisemeTimerRef.current) {
          clearInterval(textVisemeTimerRef.current);
        }
        textVisemeTimerRef.current = setInterval(() => {
          if (statusRef.current !== 'speaking') return;
          const ch = cleaned[charCursor % cleaned.length] || 'ا';
          textVisemeRef.current = charToArabicViseme(ch);
          charCursor += 1;
        }, 75);
      };

      utterance.onboundary = (ev) => {
        if (typeof ev.charIndex === 'number') {
          const ch = cleaned[ev.charIndex] || 'ا';
          textVisemeRef.current = charToArabicViseme(ch);
          charCursor = ev.charIndex;
        }
      };

      const finishSpeech = () => {
        if (synthEndTimerRef.current) {
          clearTimeout(synthEndTimerRef.current);
          synthEndTimerRef.current = null;
        }
        if (pulseRafRef.current !== null) {
          cancelAnimationFrame(pulseRafRef.current);
          pulseRafRef.current = null;
        }
        if (textVisemeTimerRef.current) {
          clearInterval(textVisemeTimerRef.current);
          textVisemeTimerRef.current = null;
        }
        textVisemeRef.current = null;
        setLevel(0);
        setStatus(micMutedRef.current ? 'muted' : 'listening');
      };

      utterance.onstart = () => {
        setStatus('speaking');
        startSpeakingPulse(true);
        startTextVisemeCycle(0);
      };
      utterance.onend = finishSpeech;
      utterance.onerror = finishSpeech;

      if (synthEndTimerRef.current) {
        clearTimeout(synthEndTimerRef.current);
      }
      const fallbackWordCount = Math.max(1, cleaned.split(/\s+/).length);
      const fallbackMs = Math.max(6000, Math.ceil((fallbackWordCount / 2.2) * 1000) + 4000);
      synthEndTimerRef.current = setTimeout(finishSpeech, fallbackMs);

      setStatus('speaking');
      startSpeakingPulse(true);
      startTextVisemeCycle(0);
      window.speechSynthesis.speak(utterance);
      return true;
    },
    [speechRate, startSpeakingPulse, voiceProfile]
  );

  // Automatic HTTP fallback using POST /api/voice/turn (generateContent + TTS on server)
  const submitHttpVoiceTurn = useCallback(
    async (payload: { audioBase64?: string; mimeType?: string; text?: string }) => {
      if (httpTurnBusyRef.current) return;
      if (payload.audioBase64 && payload.audioBase64.length < 8000) {
        setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
        setLevel(0);
        return;
      }
      httpTurnBusyRef.current = true;
      setStatus('thinking');
      armWatchdog('http-fallback turn');

      const controller = new AbortController();
      httpAbortRef.current = controller;

      try {
        const recentHistory = historyRef.current
          .filter((m) => !m.error && m.type === 'text' && m.content.trim().length > 0)
          .slice(-10)
          .map((m) => ({
            role: m.role,
            type: m.type,
            content: m.content,
          }));

        const res = await fetchVoiceEndpoint('/api/voice/turn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getDeviceHeaders() },
          signal: controller.signal,
          body: JSON.stringify({
            ...payload,
            language,
            voice,
            voiceProfile,
            personality,
            customInstruction,
            memoryContext,
            history: recentHistory,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          userTranscript?: string;
          assistantText?: string;
          audioDataUrl?: string | null;
          silent?: boolean;
          error?: string;
          code?: string;
        };

        clearWatchdog();

        if (!res.ok) {
          const formattedErr = formatVoiceRequestError({
            status: res.status,
            code: data.code,
            message: data.error || res.statusText,
            language,
          });
          lastServerErrorRef.current = formattedErr;
          setNoticeMessage(formattedErr);
          setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
          setLevel(0);
          return;
        }

        if (data.silent) {
          setStatus(micMutedRef.current ? 'muted' : 'listening');
          setLevel(0);
          return;
        }

        if (data.userTranscript) setUserTranscript(data.userTranscript);

        // Intercept music/video voice commands before speaking assistant TTS
        if (data.userTranscript) {
          const snap = musicSnapshotRef.current;
          const cmd = parseAlexaMusicCommand(data.userTranscript, {
            hasActiveTrack: Boolean(snap.currentTrack || snap.isLoading),
            isPlaying: snap.isPlaying,
            hasLastPlayed: Boolean(snap.hasSavedHistory || snap.tracks.length > 0),
          });
          if (cmd.type !== 'none' && onExecuteMusicCommandRef.current) {
            const outcome = await onExecuteMusicCommandRef.current(cmd, { source: 'voice' });
            const replyText = language === 'ar' ? outcome.replyAr : outcome.replyEn;
            setNoticeMessage(null);
            setAssistantTranscript(replyText);
            onSyncVoiceTurnRef.current(data.userTranscript, replyText);
            if (cmd.type === 'status' || cmd.type === 'pause' || cmd.type === 'stop' || cmd.type === 'volume_up' || cmd.type === 'volume_down' || cmd.type === 'set_volume' || !outcome.ok) {
              if (!speakerMutedRef.current && replyText) {
                speakFallbackWithBrowser(replyText);
                return;
              }
            }
            setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
            setLevel(0);
            return;
          }
          if (onMusicCommandTextRef.current) {
            const handledMusic = await onMusicCommandTextRef.current(data.userTranscript, 'voice');
            if (handledMusic) {
              setAssistantTranscript('');
              setNoticeMessage(null);
              setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
              setLevel(0);
              return;
            }
          }
        }

        if (!data.assistantText) {
          const formattedErr = formatVoiceRequestError({
            status: res.status,
            code: data.code || 'EMPTY_RESPONSE',
            message:
              data.error ||
              (language === 'ar' ? 'لم يصل رد نصي من السيرفر.' : 'Empty assistant response.'),
            language,
          });
          lastServerErrorRef.current = formattedErr;
          setNoticeMessage(formattedErr);
          setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
          setLevel(0);
          return;
        }

        setNoticeMessage(null);
        setAssistantTranscript(data.assistantText);
        if (data.userTranscript && data.assistantText) {
          onSyncVoiceTurnRef.current(data.userTranscript, data.assistantText);
        }

        if (speakerMutedRef.current) {
          setStatus(micMutedRef.current ? 'muted' : 'listening');
          setLevel(0);
          return;
        }

        // Request audio from /api/tts. If audio is delayed over 5 seconds, fallback to Arabic browser voice
        let audioDataUrl: string | null = data.audioDataUrl || null;
        if (!audioDataUrl && !speakerMutedRef.current) {
          try {
            const ttsController = new AbortController();
            const ttsTimeoutId = setTimeout(() => {
              ttsController.abort();
            }, 5000);

            const ttsRes = await fetchVoiceEndpoint('/api/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...getDeviceHeaders() },
              signal: ttsController.signal,
              body: JSON.stringify({
                text: data.assistantText,
                language,
                voice,
                voiceProfile,
              }),
            });
            clearTimeout(ttsTimeoutId);

            if (ttsRes.ok) {
              const ttsData = (await ttsRes.json().catch(() => ({}))) as {
                audioDataUrl?: string | null;
              };
              if (ttsData.audioDataUrl) {
                audioDataUrl = ttsData.audioDataUrl;
              }
            }
          } catch {
            // Delayed > 5s or failed; will fallback to browser voice below
          }
        }

        if (audioDataUrl && !speakerMutedRef.current) {
          const audio = voiceAudioElRef.current || new Audio();
          voiceAudioElRef.current = audio;
          audio.muted = speakerMutedRef.current;
          const activeVoicePreset = getVoicePreset(voiceProfile);
          audio.playbackRate = Math.min(
            1.9,
            Math.max(0.5, speechRate * activeVoicePreset.playbackRateMultiplier)
          );
          audio.src = audioDataUrl;

          // Connect HTML5 Audio element into AnalyserNode so real lip-sync follows voice amplitude
          let analyserConnected = false;
          const ctx = ensurePlaybackGraph();
          if (ctx && playbackGainRef.current) {
            try {
              let mediaNode = mediaElementSourcesRef.current.get(audio);
              if (!mediaNode) {
                mediaNode = ctx.createMediaElementSource(audio);
                mediaElementSourcesRef.current.set(audio, mediaNode);
              }
              mediaNode.connect(playbackGainRef.current);
              analyserConnected = true;
            } catch {
              analyserConnected = false;
            }
          }

          audio.onplay = () => {
            setStatus('speaking');
            startSpeakingPulse(!analyserConnected);
          };
          audio.onended = () => {
            if (pulseRafRef.current !== null) {
              cancelAnimationFrame(pulseRafRef.current);
              pulseRafRef.current = null;
            }
            setLevel(0);
            setStatus(micMutedRef.current ? 'muted' : 'listening');
          };
          audio.onerror = () => {
            if (!speakFallbackWithBrowser(data.assistantText || '')) {
              setStatus(micMutedRef.current ? 'muted' : 'listening');
              setLevel(0);
            }
          };

          try {
            setStatus('speaking');
            startSpeakingPulse(!analyserConnected);
            await audio.play();
            return;
          } catch {
            if (speakFallbackWithBrowser(data.assistantText)) {
              return;
            }
            setStatus(micMutedRef.current ? 'muted' : 'listening');
            setLevel(0);
            return;
          }
        }

        if (speakerMutedRef.current || !speakFallbackWithBrowser(data.assistantText)) {
          setStatus(micMutedRef.current ? 'muted' : 'listening');
          setLevel(0);
        }
      } catch (err) {
        clearWatchdog();
        if ((err as Error).name !== 'AbortError') {
          const msg = err instanceof Error ? err.message : String(err);
          const errCode = (err as { name?: string })?.name || 'NETWORK_ERROR';
          const formattedErr = formatVoiceRequestError({
            code: errCode,
            message: msg,
            language,
          });
          lastServerErrorRef.current = formattedErr;
          setNoticeMessage(formattedErr);
        }
        setStatus(micMutedRef.current ? 'muted' : 'listening');
        setLevel(0);
      } finally {
        httpTurnBusyRef.current = false;
        if (httpAbortRef.current === controller) {
          httpAbortRef.current = null;
        }
      }
    },
    [
      armWatchdog,
      clearWatchdog,
      customInstruction,
      ensurePlaybackGraph,
      language,
      memoryContext,
      personality,
      speakFallbackWithBrowser,
      speechRate,
      startSpeakingPulse,
      voice,
      voiceProfile,
    ]
  );

  // Switch seamlessly into HTTP fallback when WebSocket fails repeatedly — and immediately clear "ثواني بفكر..."
  const activateHttpFallback = useCallback(
    (info: {
      closeCode?: number;
      closeReason?: string;
      errorDetail: string;
      serverCategory?: WsFailureCategory;
      attempts?: number;
    }) => {
      if (wsConnectTimerRef.current) {
        clearTimeout(wsConnectTimerRef.current);
        wsConnectTimerRef.current = null;
      }
      if (wsRetryTimerRef.current) {
        clearTimeout(wsRetryTimerRef.current);
        wsRetryTimerRef.current = null;
      }
      transportModeRef.current = 'http-fallback';
      setTransportMode('http-fallback');
      wsReadyRef.current = false;

      const diagnosis = diagnoseWsFailure({
        serverCategory: info.serverCategory ?? lastWsCategoryRef.current,
        closeCode: info.closeCode,
        closeReason: info.closeReason,
        errorDetail: info.errorDetail,
        isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
        health: healthProbeRef.current,
      });

      const cleanDisplayUrl = activeWsUrlRef.current.split('?')[0] || activeWsUrlRef.current;
      setWsDiagnostic({
        url: cleanDisplayUrl,
        closeCode: info.closeCode,
        closeReason: info.closeReason,
        errorDetail: info.errorDetail,
        diagnosis,
        attempts: info.attempts ?? MAX_SILENT_WS_RETRIES + 1,
        fallbackActive: true,
      });

      // All retries exhausted: surface diagnostic & show "إعادة الاتصال" button
      setAllLiveAttemptsFailed(true);

      // Clear stuck "thinking" or "connecting" immediately if no HTTP turn is active
      if (!httpTurnBusyRef.current && (statusRef.current === 'thinking' || statusRef.current === 'connecting')) {
        clearWatchdog();
        setStatus(micMutedRef.current ? 'muted' : 'listening');
        setLevel(0);
      }
    },
    [clearWatchdog]
  );

  const playLiveAudioChunk = useCallback(
    (base64Chunk: string) => {
      clearWatchdog();
      if (speakerMutedRef.current) return;

      try {
        const float32Samples = base64Int16ToFloat32(base64Chunk);
        if (float32Samples.length === 0) return;

        const ctx = ensurePlaybackGraph();
        if (!ctx || !playbackGainRef.current) return;

        const buffer = ctx.createBuffer(1, float32Samples.length, 24000);
        buffer.getChannelData(0).set(float32Samples);

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(playbackGainRef.current);

        const now = ctx.currentTime;
        const startTime = Math.max(now + 0.015, nextPlayTimeRef.current);
        source.start(startTime);
        nextPlayTimeRef.current = startTime + buffer.duration;

        activeSourcesRef.current.push(source);
        source.onended = () => {
          activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
        };

        if (statusRef.current !== 'speaking') {
          setStatus('speaking');
          startSpeakingPulse(false);
        }

        if (turnEndTimerRef.current) {
          clearTimeout(turnEndTimerRef.current);
        }
        const remainingDelayMs = Math.max(150, (nextPlayTimeRef.current - now) * 1000 + 100);
        turnEndTimerRef.current = setTimeout(() => {
          if (statusRef.current === 'speaking') {
            if (pulseRafRef.current !== null) {
              cancelAnimationFrame(pulseRafRef.current);
              pulseRafRef.current = null;
            }
            setLevel(0);
            setStatus(micMutedRef.current ? 'muted' : 'listening');
            if (pendingGoAwayReconnectRef.current && !userEndedCallRef.current) {
              pendingGoAwayReconnectRef.current = false;
              liveReconnectTriggerRef.current?.('post-speech goAway reconnect');
            }
          }
        }, remainingDelayMs);
      } catch (err) {
        console.warn('[playLiveAudioChunk] error:', err);
      }
    },
    [clearWatchdog, ensurePlaybackGraph, startSpeakingPulse]
  );

  const teardown = useCallback(() => {
    clearLiveNoResponseTimer();
    liveReconnectTriggerRef.current = null;
    micInitFnRef.current = null;
    pendingGoAwayReconnectRef.current = false;
    if (goAwayTimerRef.current) {
      clearTimeout(goAwayTimerRef.current);
      goAwayTimerRef.current = null;
    }
    if (wsConnectTimerRef.current) {
      clearTimeout(wsConnectTimerRef.current);
      wsConnectTimerRef.current = null;
    }
    if (wsRetryTimerRef.current) {
      clearTimeout(wsRetryTimerRef.current);
      wsRetryTimerRef.current = null;
    }
    httpAbortRef.current?.abort();
    httpAbortRef.current = null;
    httpTurnBusyRef.current = false;
    stopAllPlayback();

    if (wsRef.current) {
      wsRef.current.onopen = null;
      wsRef.current.onmessage = null;
      wsRef.current.onerror = null;
      wsRef.current.onclose = null;
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    wsReadyRef.current = false;

    if (scriptProcessorRef.current) {
      try {
        scriptProcessorRef.current.disconnect();
      } catch {
        // ignore
      }
      scriptProcessorRef.current = null;
    }

    if (silentGainRef.current) {
      try {
        silentGainRef.current.disconnect();
      } catch {
        // ignore
      }
      silentGainRef.current = null;
    }

    if (micCtxRef.current) {
      micCtxRef.current.close().catch(() => {});
      micCtxRef.current = null;
    }

    if (playbackCtxRef.current) {
      playbackCtxRef.current.close().catch(() => {});
      playbackCtxRef.current = null;
    }

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }

    if (wsMusicDebounceTimerRef.current) {
      clearTimeout(wsMusicDebounceTimerRef.current);
      wsMusicDebounceTimerRef.current = null;
    }
    musicCommandConsumedTurnRef.current = false;
    userSpeakingRef.current = false;
    lastVoiceAtRef.current = 0;
    liveSpeechDetectedRef.current = false;
    lastLiveVoiceAtRef.current = 0;
    fallbackPcmChunksRef.current = [];
    syncVoiceDuck();
  }, [clearLiveNoResponseTimer, stopAllPlayback, syncVoiceDuck]);

  // Connect live session and microphone
  useEffect(() => {
    if (!isActive) {
      userEndedCallRef.current = true;
      sessionResumptionHandleRef.current = null;
      teardown();
      return;
    }

    let isCancelled = false;
    userEndedCallRef.current = false;
    transportModeRef.current = 'live-ws';
    setTransportMode('live-ws');
    setAllLiveAttemptsFailed(false);
    setStatus(effectiveMicMutedRef.current ? 'muted' : 'connecting');
    setNoticeMessage(null);
    setWsDiagnostic(null);
    setUserTranscript('');
    setAssistantTranscript('');
    currentUserTurnRef.current = '';
    currentAssistantTurnRef.current = '';
    setLevel(0);
    lastServerErrorRef.current = null;
    lastServerActivityAtRef.current = Date.now();
    wsAttemptRef.current = 0;
    lastWsCategoryRef.current = 'unknown';
    healthProbeRef.current = null;

    // Probe server health & API key state silently in background for accurate root-cause diagnosis
    const runHealthProbe = async (): Promise<HealthProbeResult> => {
      try {
        const res = await fetchVoiceEndpoint('/api/health');
        const health = await res.json();
        const probe: HealthProbeResult = {
          reachable: res.ok && Boolean(health?.ok),
          geminiConfigured: Boolean(health?.geminiConfigured),
          liveModel: health?.liveModel,
        };
        healthProbeRef.current = probe;
        return probe;
      } catch {
        const probe: HealthProbeResult = { reachable: false };
        healthProbeRef.current = probe;
        return probe;
      }
    };
    runHealthProbe().catch(() => {});

    const recentChatSlice = historyRef.current
      .filter((m) => !m.error && m.type === 'text' && m.content.trim().length > 0)
      .slice(-6)
      .map((m) => `${m.role === 'user' ? 'المستخدم' : 'أحمد'}: ${m.content.trim().slice(0, 150)}`)
      .join('\n');

    // Keep WS handshake URL compact (never bloat query string with long context/memory)
    const wsUrl = getFullWebSocketUrl('/api/live', {
      voice,
      voiceProfile,
      lang: language,
      deviceId: getOrCreateDeviceId(),
    });
    activeWsUrlRef.current = wsUrl;

    const armLiveNoResponseTimer = (_reasonLabel: string) => {
      clearLiveNoResponseTimer();
      liveNoResponseTimerRef.current = setTimeout(() => {
        if (isCancelled || transportModeRef.current !== 'live-ws') return;
        if (statusRef.current === 'speaking') return;
        liveReconnectTriggerRef.current?.(_reasonLabel);
      }, 10000);
    };

    const connectWebSocketAttempt = async (attemptIndex: number) => {
      if (isCancelled) return;
      wsAttemptRef.current = attemptIndex;
      wsReadyRef.current = false;

      let wsOpened = false;
      let wsReadyReceived = false;
      let attemptSettled = false;

      const handleAttemptFailure = async (failure: {
        closeCode?: number;
        closeReason?: string;
        errorDetail: string;
        serverCategory?: WsFailureCategory;
      }) => {
        if (isCancelled || userEndedCallRef.current || attemptSettled) return;
        attemptSettled = true;

        if (!wsReadyReceived && sessionResumptionHandleRef.current) {
          // Clear potentially expired resumption handle before retrying
          sessionResumptionHandleRef.current = null;
        }

        if (wsConnectTimerRef.current) {
          clearTimeout(wsConnectTimerRef.current);
          wsConnectTimerRef.current = null;
        }
        if (wsRef.current) {
          wsRef.current.onopen = null;
          wsRef.current.onmessage = null;
          wsRef.current.onerror = null;
          wsRef.current.onclose = null;
          try {
            wsRef.current.close();
          } catch {
            // ignore
          }
        }

        if (failure.serverCategory && failure.serverCategory !== 'unknown') {
          lastWsCategoryRef.current = failure.serverCategory;
        }

        // Probe server health before deciding or showing anything
        await runHealthProbe().catch(() => {});

        if (isCancelled) return;

        // Retry silently without displaying any error banner until MAX_SILENT_WS_RETRIES exhausted
        if (attemptIndex < MAX_SILENT_WS_RETRIES) {
          const waitMs = getNextWsRetryDelayMs(attemptIndex);
          wsRetryTimerRef.current = setTimeout(() => {
            if (!isCancelled) {
              void connectWebSocketAttempt(attemptIndex + 1);
            }
          }, waitMs);
          return;
        }

        // All silent retries exhausted: show diagnosed root cause and run seamlessly via HTTP fallback
        activateHttpFallback({
          ...failure,
          serverCategory: failure.serverCategory ?? lastWsCategoryRef.current,
          attempts: attemptIndex + 1,
        });
      };

      // Step 1: Request ephemeral live token from /api/voice/turn?action=token
      let liveWsUrl = '';
      try {
        const tokenRes = await fetchVoiceEndpoint('/api/voice/turn?action=token', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getDeviceHeaders(),
          },
          body: JSON.stringify({ action: 'token', language }),
        });

        const tokenData = await tokenRes.json().catch(() => ({}));
        if (!tokenRes.ok) {
          // Device blocked or voice feature disabled from admin dashboard
          if (
            tokenRes.status === 403 ||
            tokenData.code === 'DEVICE_BLOCKED' ||
            tokenData.code === 'FEATURE_DISABLED'
          ) {
            setNoticeMessage(
              formatVoiceRequestError({
                status: tokenRes.status,
                code: tokenData.code,
                message: tokenData.error,
                language,
              })
            );
            setStatus('muted');
            return;
          }

          handleAttemptFailure({
            errorDetail: tokenData.error || 'Failed to acquire Gemini Live ephemeral token',
            closeReason: tokenData.error || 'Token error',
            serverCategory: tokenData.code === 'MISSING_API_KEY' ? 'api_key' : 'network',
          });
          return;
        }

        liveWsUrl =
          tokenData.wsUrl ||
          `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${tokenData.token}`;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Network error getting token';
        handleAttemptFailure({
          errorDetail: msg,
          closeReason: 'Network error',
          serverCategory: 'network',
        });
        return;
      }

      if (isCancelled) return;
      activeWsUrlRef.current = liveWsUrl;

      // Step 2: Connect directly to Gemini Live over WebSocket
      let ws: WebSocket;
      try {
        ws = new WebSocket(liveWsUrl);
        wsRef.current = ws;
      } catch (err: unknown) {
        handleAttemptFailure({
          errorDetail: err instanceof Error ? err.message : 'Failed to instantiate WebSocket',
          closeReason: 'WebSocket constructor error',
          serverCategory: 'network',
        });
        return;
      }

      // 8.5-second handshake timeout per attempt
      wsConnectTimerRef.current = setTimeout(() => {
        if (!isCancelled && !wsReadyReceived) {
          handleAttemptFailure({
            closeCode: 1006,
            closeReason:
              language === 'ar'
                ? 'انتهت مهلة مصافحة اتصال Gemini Live المباشر'
                : 'Direct Gemini Live handshake timed out',
            errorDetail: 'Direct WebSocket connection timeout',
          });
        }
      }, 8500);

      ws.onopen = () => {
        if (isCancelled) return;
        wsOpened = true;

        const resolvePrebuiltVoice = (geminiVoice: string, profile: string) => {
          if (profile === 'female' || profile === 'mature') return 'Kore';
          if (profile === 'robot') return 'Charon';
          if (profile === 'child') return 'Puck';
          if (['Kore', 'Charon', 'Puck', 'Fenrir', 'Aoede', 'Zephyr'].includes(geminiVoice)) {
            return geminiVoice;
          }
          return 'Zephyr';
        };
        const liveVoiceName = resolvePrebuiltVoice(voice, voiceProfile);

        const safeLiveMemory = memoryContext?.trim() ? `\n\n${memoryContext.trim().slice(0, 600)}` : '';
        const safeLiveContext = recentChatSlice ? `\n\nسياق آخر رسائل من المحادثة الحالية:\n${recentChatSlice}` : '';
        const safePersonality =
          personality === 'formal'
            ? '\n\nأسلوب الشخصية: رسمي ومهني.'
            : personality === 'concise'
              ? '\n\nأسلوب الشخصية: مختصر ومباشر جداً.'
              : personality === 'creative'
                ? '\n\nأسلوب الشخصية: إبداعي وملهم.'
                : '';
        const safeCustom = customInstruction?.trim()
          ? `\n\nملاحظة المستخدم: ${customInstruction.trim().slice(0, 400)}`
          : '';

        const musicCtx = buildMusicContextForGemini(musicSnapshotRef.current, language);
        const systemInstructionText =
          language === 'ar'
            ? `أنت أحمد أبو النيل (عمرك 18 سنة)، صاحب ومطور ومساعد هذا التطبيق الذكي. افهم كلام المستخدم باللهجة المصرية العامية (ar-EG) بوضوح، ورد دايماً باللهجة المصرية العامية البسيطة والودودة، واكتب أي نصوص أو نسخ كلامية عربية بحروف عربية واضحة فقط (ممنوع تماماً الفرانكو أو كتابة العربي بحروف إنجليزية)، مع إبقاء أسماء الأغاني والمغنيين والفرق الأجنبية كما هي بلغتها وحروفها الأصلية من غير ترجمة (مثل Taylor Swift أو Shape of You). اجعل ردودك طبيعية ودافئة وموجزة ومناسبة للمحادثة الصوتية بدون أي رموز أو تنسيق Markdown أو قوائم ثقيلة. للتحكم في الموسيقى والأغاني (play_music, play_playlist, pause_music, resume_music, stop_music, next_song, previous_song, set_volume, get_player_status): ممنوع تماماً تسأل المستخدم عن اسم الأغنية أو الفنان — لو قال مثلاً "هات مهرجان" أو "شغل أي حاجة" أو "أغنية حزينة" أو "سمعني حاجة" أو "شغلنا أي أغنية" أو "عايز مهرجان"، استدعِ play_music فوراً بالكلام نفسه في query لتشغيل أول نتيجة، ولا تدّعِ أبداً أن أغنية تعمل إذا أعادت الأداة ok: false.\n\n${musicCtx}${safeLiveMemory}${safeLiveContext}${safePersonality}${safeCustom}`
            : `You are Ahmed Abo Elneil, a helpful, warm, concise, and natural voice assistant speaking naturally without Markdown formatting. Keep foreign song titles and artist names in their original script without translation. For music playback and controls (play_music, play_playlist, pause_music, resume_music, stop_music, next_song, previous_song, set_volume, get_player_status): NEVER ask the user for a specific song title or artist — even for broad requests like "play something", "mahragan", or "sad song", immediately call play_music with that query so the first result plays right away, and never claim playback succeeded if ok is false.\n\n${musicCtx}${safeLiveMemory}${safeLiveContext}${safePersonality}${safeCustom}`;

        try {
          ws.send(
            JSON.stringify(
              buildGeminiLiveSetupPayload({
                voiceName: liveVoiceName,
                systemInstructionText,
                tools: MUSIC_LIVE_TOOLS,
                model: 'models/gemini-4-live',
                sessionResumptionHandle: sessionResumptionHandleRef.current,
                enableContextWindowCompression: true,
              })
            )
          );
        } catch {
          // ignore
        }
      };

      ws.onmessage = async (event) => {
        if (isCancelled || userEndedCallRef.current) return;
        try {
          const { data } = await decodeWsMessageData(event.data);
          if (!data) return;
          lastServerActivityAtRef.current = Date.now();

          // Handle sessionResumptionUpdate so reconnects keep exact session context
          const resUpdate = extractSessionResumptionUpdate(data);
          if (resUpdate.hasUpdate && resUpdate.newHandle) {
            sessionResumptionHandleRef.current = resUpdate.newHandle;
          }

          // Handle server goAway warning -> schedule proactive reconnect with fresh token before disconnect
          const goAwayDelayMs = extractGoAwayDelayMs(data);
          if (goAwayDelayMs !== null) {
            pendingGoAwayReconnectRef.current = true;
            if (goAwayTimerRef.current) {
              clearTimeout(goAwayTimerRef.current);
            }
            goAwayTimerRef.current = setTimeout(() => {
              if (!isCancelled && !userEndedCallRef.current && pendingGoAwayReconnectRef.current) {
                pendingGoAwayReconnectRef.current = false;
                liveReconnectTriggerRef.current?.('gemini goAway proactive reconnect');
              }
            }, goAwayDelayMs);
          }

          // 1) Setup Complete or legacy ready — only now is Live audio streaming enabled
          if (data.setupComplete || data.type === 'ready') {
            wsReadyReceived = true;
            wsReadyRef.current = true;
            wsAttemptRef.current = 0;
            lastWsCategoryRef.current = 'unknown';
            if (wsConnectTimerRef.current) {
              clearTimeout(wsConnectTimerRef.current);
              wsConnectTimerRef.current = null;
            }
            transportModeRef.current = 'live-ws';
            setTransportMode('live-ws');
            setAllLiveAttemptsFailed(false);
            setWsDiagnostic(null);
            setNoticeMessage(null);
            setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
            clearWatchdog();
            return;
          }

          // 2) Gemini Live Server Content
          if (data.serverContent) {
            const content = data.serverContent;

            // Spoken user transcript: keep status listening (NEVER lock in thinking), keep streaming mic to Gemini VAD
            if (content.inputTranscription?.text) {
              const text = content.inputTranscription.text;
              musicCommandConsumedTurnRef.current = false;
              currentUserTurnRef.current += text;
              setUserTranscript(currentUserTurnRef.current);
              if (statusRef.current === 'thinking') {
                setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
              }
              armLiveNoResponseTimer('inputTranscription no-response');

              if (wsMusicDebounceTimerRef.current) {
                clearTimeout(wsMusicDebounceTimerRef.current);
              }
              const candidateTranscript = currentUserTurnRef.current.trim();
              if (candidateTranscript && onMusicCommandTextRef.current) {
                const snap = musicSnapshotRef.current;
                const immediateCmd = parseAlexaMusicCommand(candidateTranscript, {
                  hasActiveTrack: Boolean(snap.currentTrack || snap.isLoading),
                  isPlaying: snap.isPlaying,
                  hasLastPlayed: Boolean(snap.hasSavedHistory || snap.tracks.length > 0),
                });
                const isImmediateControl =
                  immediateCmd.type === 'stop' ||
                  immediateCmd.type === 'pause' ||
                  immediateCmd.type === 'next' ||
                  immediateCmd.type === 'previous' ||
                  immediateCmd.type === 'volume_up' ||
                  immediateCmd.type === 'volume_down' ||
                  immediateCmd.type === 'set_volume';

                if (isImmediateControl) {
                  wsMusicDebounceTimerRef.current = setTimeout(async () => {
                    if (isCancelled || musicCommandConsumedTurnRef.current) return;
                    const latest = currentUserTurnRef.current.trim();
                    if (!latest || !onMusicCommandTextRef.current) return;
                    const handled = await onMusicCommandTextRef.current(latest, 'voice');
                    if (handled) {
                      musicCommandConsumedTurnRef.current = true;
                      clearLiveNoResponseTimer();
                      clearWatchdog();
                      stopAllPlayback();
                      currentAssistantTurnRef.current = '';
                      setAssistantTranscript('');
                      setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
                      setLevel(0);
                    }
                  }, 320);
                }
              }
            }

            // Spoken assistant transcript
            if (content.outputTranscription?.text) {
              clearLiveNoResponseTimer();
              if (!musicCommandConsumedTurnRef.current) {
                clearWatchdog();
                currentAssistantTurnRef.current += content.outputTranscription.text;
                setAssistantTranscript(currentAssistantTurnRef.current);
              }
            }

            // Spoken assistant audio chunks
            for (const part of content.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clearLiveNoResponseTimer();
                if (!musicCommandConsumedTurnRef.current) {
                  clearWatchdog();
                  playLiveAudioChunk(part.inlineData.data);
                }
              }
            }

            // Interrupted by barge-in or user stop
            if (content.interrupted) {
              clearLiveNoResponseTimer();
              stopAllPlayback();
              currentAssistantTurnRef.current = '';
              setAssistantTranscript('');
              setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
              setLevel(0);
            }

            // Turn complete -> always return to listening cleanly once turn/audio finishes
            if (content.turnComplete) {
              clearLiveNoResponseTimer();
              clearWatchdog();
              if (wsMusicDebounceTimerRef.current) {
                clearTimeout(wsMusicDebounceTimerRef.current);
                wsMusicDebounceTimerRef.current = null;
              }
              const uText = currentUserTurnRef.current.trim();
              const aText = currentAssistantTurnRef.current.trim();
              const alreadyConsumed = musicCommandConsumedTurnRef.current;
              musicCommandConsumedTurnRef.current = false;

              if (!alreadyConsumed && uText && onMusicCommandTextRef.current) {
                Promise.resolve(onMusicCommandTextRef.current(uText, 'voice')).then((handled: boolean) => {
                  if (handled) {
                    stopAllPlayback();
                    setAssistantTranscript('');
                    setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
                    setLevel(0);
                  } else if (uText && aText) {
                    onSyncVoiceTurnRef.current(uText, aText);
                  }
                });
              } else if (!alreadyConsumed && uText && aText) {
                onSyncVoiceTurnRef.current(uText, aText);
              }
              currentUserTurnRef.current = '';
              currentAssistantTurnRef.current = '';

              const hasAudioStillPlaying =
                activeSourcesRef.current.length > 0 ||
                (playbackCtxRef.current !== null &&
                  nextPlayTimeRef.current > playbackCtxRef.current.currentTime + 0.08);
              if (!hasAudioStillPlaying) {
                setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
                setLevel(0);
                if (pendingGoAwayReconnectRef.current && !userEndedCallRef.current) {
                  pendingGoAwayReconnectRef.current = false;
                  liveReconnectTriggerRef.current?.('turnComplete goAway reconnect');
                }
              }
            }
            return;
          }

          // 3) Tool calls (Structured Alexa Music Control Suite)
          if (data.toolCall?.functionCalls) {
            clearLiveNoResponseTimer();
            for (const call of data.toolCall.functionCalls) {
              const cmd = mapToolCallToAlexaCommand(
                call.name,
                (call.args ?? {}) as Record<string, unknown>,
                musicSnapshotRef.current.volume
              );
              let outcome: MusicExecutionOutcome | null = null;
              if (cmd.type !== 'none' && onExecuteMusicCommandRef.current) {
                outcome = await onExecuteMusicCommandRef.current(cmd, { source: 'tool' });
              }

              const ok = Boolean(outcome?.ok);
              const snap = outcome?.state ?? musicSnapshotRef.current;
              const toolMsg = outcome
                ? language === 'ar'
                  ? outcome.replyAr
                  : outcome.replyEn
                : language === 'ar'
                  ? 'الأمر غير مدعوم حالياً.'
                  : 'Unsupported command.';

              if (ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    toolResponse: {
                      functionResponses: [
                        {
                          id: call.id,
                          name: call.name,
                          response: {
                            ok,
                            status: snap.isPlaying
                              ? 'playing'
                              : snap.currentTrack
                                ? 'paused'
                                : 'stopped',
                            track: snap.currentTrack?.title ?? null,
                            artist: snap.currentTrack?.artist ?? null,
                            volume: snap.isMuted ? 0 : snap.volume,
                            message: toolMsg,
                          },
                        },
                      ],
                    },
                  })
                );
              }

              const startsAudio =
                cmd.type === 'play' ||
                cmd.type === 'playlist' ||
                cmd.type === 'resume' ||
                cmd.type === 'next' ||
                cmd.type === 'previous' ||
                cmd.type === 'stop';

              if (ok && startsAudio) {
                musicCommandConsumedTurnRef.current = true;
                clearWatchdog();
                stopAllPlayback();
                currentAssistantTurnRef.current = '';
                setAssistantTranscript('');
                setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
                setLevel(0);
              } else if (toolMsg && !ok) {
                setAssistantTranscript(toolMsg);
              }
            }
            return;
          }

          // 4) Legacy bridge compatibility
          if (data.type === 'input_transcript') {
            const text = data.text || '';
            musicCommandConsumedTurnRef.current = false;
            currentUserTurnRef.current += text;
            setUserTranscript(currentUserTurnRef.current);
            if (statusRef.current === 'thinking') {
              setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
            }
            armLiveNoResponseTimer('legacy input_transcript no-response');
          } else if (data.type === 'output_transcript') {
            clearLiveNoResponseTimer();
            if (musicCommandConsumedTurnRef.current) return;
            clearWatchdog();
            const text = data.text || '';
            currentAssistantTurnRef.current += text;
            setAssistantTranscript(currentAssistantTurnRef.current);
          } else if (data.type === 'audio' && data.audio) {
            clearLiveNoResponseTimer();
            if (musicCommandConsumedTurnRef.current) return;
            clearWatchdog();
            playLiveAudioChunk(data.audio);
          } else if (data.type === 'interrupted') {
            clearLiveNoResponseTimer();
            stopAllPlayback();
            currentAssistantTurnRef.current = '';
            setAssistantTranscript('');
            setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
            setLevel(0);
          } else if (data.type === 'turn_complete') {
            clearLiveNoResponseTimer();
            clearWatchdog();
            const uText = currentUserTurnRef.current.trim();
            const aText = currentAssistantTurnRef.current.trim();
            if (uText && aText) {
              onSyncVoiceTurnRef.current(uText, aText);
            }
            currentUserTurnRef.current = '';
            currentAssistantTurnRef.current = '';
            if (activeSourcesRef.current.length === 0) {
              setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
              setLevel(0);
            }
          } else if (data.type === 'error' || data.error) {
            clearLiveNoResponseTimer();
            clearWatchdog();
            const detail = data.errorDetail || data.message || data.error?.message || 'Live server error';
            const serverCategory = (data.category as WsFailureCategory) || classifyServerErrorString(detail);
            lastWsCategoryRef.current = serverCategory;
            lastServerErrorRef.current = detail;
            handleAttemptFailure({
              serverCategory,
              closeCode: 4000,
              closeReason: data.message || detail,
              errorDetail: detail,
            });
          }
        } catch {
          // ignore parse error
        }
      };

      ws.onerror = () => {
        if (isCancelled) return;
        clearLiveNoResponseTimer();
        const detail =
          lastServerErrorRef.current ||
          (wsOpened
            ? language === 'ar'
              ? 'خطأ في قناة WebSocket'
              : 'WebSocket stream error'
            : language === 'ar'
              ? 'تعذّر فتح اتصال WebSocket'
              : 'WebSocket failed to open');
        lastServerErrorRef.current = detail;
        handleAttemptFailure({
          closeCode: wsOpened ? undefined : 1006,
          closeReason: detail,
          errorDetail: detail,
          serverCategory: lastWsCategoryRef.current,
        });
      };

      ws.onclose = (ev) => {
        if (isCancelled || userEndedCallRef.current) return;
        clearLiveNoResponseTimer();
        const wasReady = wsReadyRef.current;
        wsReadyRef.current = false;

        // Reconnect automatically on ANY non-user-initiated close (including 1000 and 1001) using a fresh token
        if (shouldReconnectOnWsClose({ userEndedCall: userEndedCallRef.current })) {
          if (wasReady) {
            setStatus(effectiveMicMutedRef.current ? 'muted' : 'connecting');
            wsRetryTimerRef.current = setTimeout(() => {
              if (!isCancelled && !userEndedCallRef.current) {
                void connectWebSocketAttempt(0);
              }
            }, 300);
            return;
          }

          const reason =
            ev.reason ||
            (ev.code === 1006
              ? language === 'ar'
                ? 'تعذّر إتمام الاتصال المباشر بالخادم'
                : 'Closed abnormally without handshake'
              : language === 'ar'
                ? 'انقطع الاتصال بالجلسة الصوتية'
                : 'Session disconnected unexpectedly');
          const serverCategory: WsFailureCategory =
            ev.reason === 'api_key' ||
            ev.reason === 'model' ||
            ev.reason === 'quota' ||
            ev.reason === 'network'
              ? ev.reason
              : ev.code === 1007
                ? 'model'
                : lastWsCategoryRef.current;
          handleAttemptFailure({
            closeCode: ev.code,
            closeReason: reason,
            errorDetail: `${reason} (code ${ev.code})`,
            serverCategory,
          });
        }
      };
    };

    liveReconnectTriggerRef.current = (_reason: string) => {
      if (isCancelled || userEndedCallRef.current) return;
      clearLiveNoResponseTimer();
      clearWatchdog();
      pendingGoAwayReconnectRef.current = false;
      if (goAwayTimerRef.current) {
        clearTimeout(goAwayTimerRef.current);
        goAwayTimerRef.current = null;
      }
      if (wsConnectTimerRef.current) {
        clearTimeout(wsConnectTimerRef.current);
        wsConnectTimerRef.current = null;
      }
      if (wsRetryTimerRef.current) {
        clearTimeout(wsRetryTimerRef.current);
        wsRetryTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onerror = null;
        wsRef.current.onclose = null;
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
      wsReadyRef.current = false;
      currentUserTurnRef.current = '';
      currentAssistantTurnRef.current = '';
      liveSpeechDetectedRef.current = false;
      lastServerActivityAtRef.current = Date.now();
      setAllLiveAttemptsFailed(false);
      setStatus(effectiveMicMutedRef.current ? 'muted' : 'connecting');
      setLevel(0);
      wsRetryTimerRef.current = setTimeout(() => {
        if (!isCancelled && !userEndedCallRef.current) {
          void connectWebSocketAttempt(0);
        }
      }, 300);
    };

    void connectWebSocketAttempt(0);

    // Resume microphone & playback AudioContexts immediately on ANY touch/pointer/click gesture
    const handleGlobalTouchResume = () => {
      unlockAudioContexts();
    };
    window.addEventListener('touchstart', handleGlobalTouchResume, { passive: true });
    window.addEventListener('pointerdown', handleGlobalTouchResume, { passive: true });
    window.addEventListener('click', handleGlobalTouchResume, { passive: true });

    // Initialize Microphone with continuous streaming + WAV buffer fallback
    async function initMicrophone() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setIsMicMuted(true);
        setStatus('muted');
        setNoticeMessage(
          formatVoiceRequestError({
            code: 'MIC_UNSUPPORTED',
            message:
              language === 'ar'
                ? 'الميكروفون غير مدعوم هنا. يمكنك الكتابة في الخانة بالأسفل.'
                : 'Microphone not supported here. You can type below.',
            language,
          })
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });

        if (isCancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        mediaStreamRef.current = stream;

        const AudioContextClass =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const micCtx = new AudioContextClass();
        micCtxRef.current = micCtx;

        if (micCtx.state === 'suspended') {
          await Promise.race([
            micCtx.resume().catch(() => {}),
            new Promise((resolve) => setTimeout(resolve, 350)),
          ]);
        }

        const sourceNode = micCtx.createMediaStreamSource(stream);
        const processor = micCtx.createScriptProcessor(2048, 1, 1);
        scriptProcessorRef.current = processor;

        // Zero-gain destination prevents mobile OS battery throttling of audio graph
        const silentGain = micCtx.createGain();
        silentGain.gain.value = 0;
        silentGainRef.current = silentGain;

        sourceNode.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(micCtx.destination);

        processor.onaudioprocess = (e) => {
          if (isCancelled) return;

          const inputData = e.inputBuffer.getChannelData(0);
          const rms = calculateRms(inputData);
          const now = performance.now();
          const SPEECH_RMS_THRESHOLD = 0.022;

          if (statusRef.current === 'listening' && !effectiveMicMutedRef.current) {
            setLevel(Math.min(1, rms * 5.5));
          }

          if (
            effectiveMicMutedRef.current ||
            statusRef.current === 'speaking' ||
            statusRef.current === 'thinking' ||
            httpTurnBusyRef.current
          ) {
            const changed = userSpeakingRef.current || liveSpeechDetectedRef.current;
            userSpeakingRef.current = false;
            liveSpeechDetectedRef.current = false;
            fallbackPcmChunksRef.current = [];
            if (changed) syncVoiceDuck();
            return;
          }

          const isWsOpen =
            transportModeRef.current === 'live-ws' &&
            wsReadyRef.current &&
            wsRef.current &&
            wsRef.current.readyState === WebSocket.OPEN;

          // Live WebSocket mode: continuously stream PCM (even silence) while listening so Gemini VAD handles turn detection cleanly
          if (isWsOpen && wsRef.current) {
            if (statusRef.current === 'listening') {
              const resampled16k = resampleTo16k(inputData, micCtx.sampleRate);
              const base64Pcm = float32ToInt16Base64(resampled16k);
              if (base64Pcm) {
                try {
                  wsRef.current.send(JSON.stringify(buildGeminiLiveAudioPayload(base64Pcm)));
                } catch {
                  // onclose/onerror will trigger auto-reconnect
                }
              }

              if (rms > SPEECH_RMS_THRESHOLD) {
                const wasSpeaking = liveSpeechDetectedRef.current;
                liveSpeechDetectedRef.current = true;
                lastLiveVoiceAtRef.current = now;
                if (!wasSpeaking) syncVoiceDuck();
              } else if (liveSpeechDetectedRef.current && now - lastLiveVoiceAtRef.current >= 700) {
                liveSpeechDetectedRef.current = false;
                syncVoiceDuck();
                armLiveNoResponseTimer('live-ws speech no-response 10s');
              }
            }
            return;
          }

          // HTTP fallback mode: local RMS + silence detection -> WAV upload
          if (rms > SPEECH_RMS_THRESHOLD) {
            const wasSpeaking = userSpeakingRef.current;
            userSpeakingRef.current = true;
            lastVoiceAtRef.current = now;
            if (!wasSpeaking) syncVoiceDuck();
            const resampled16k = resampleTo16k(inputData, micCtx.sampleRate);
            fallbackPcmChunksRef.current.push(new Float32Array(resampled16k));
          } else if (userSpeakingRef.current) {
            if (now - lastVoiceAtRef.current < 450) {
              const resampled16k = resampleTo16k(inputData, micCtx.sampleRate);
              fallbackPcmChunksRef.current.push(new Float32Array(resampled16k));
            } else {
              userSpeakingRef.current = false;
              syncVoiceDuck();
              const chunks = fallbackPcmChunksRef.current;
              fallbackPcmChunksRef.current = [];
              const totalSamples = chunks.reduce((acc, c) => acc + c.length, 0);
              let peakRms = 0;
              let activeChunkCount = 0;
              for (const chunk of chunks) {
                const r = calculateRms(chunk);
                if (r > peakRms) peakRms = r;
                if (r > SPEECH_RMS_THRESHOLD) {
                  activeChunkCount += 1;
                }
              }
              const activeSamples = activeChunkCount * 2048;
              if (chunks.length >= 3 && totalSamples >= 9600 && peakRms >= 0.035 && activeSamples >= 4000) {
                const wavBase64 = encodeFloat32ChunksAsWavBase64(chunks, 16000);
                if (wavBase64) {
                  submitHttpVoiceTurn({ audioBase64: wavBase64, mimeType: 'audio/wav' });
                }
              }
            }
          }
        };
      } catch (err) {
        console.warn('[initMicrophone] failed:', err);
        if (isCancelled) return;
        setIsMicMuted(true);
        setStatus('muted');
        const micErrCode = (err as { name?: string })?.name || 'MIC_PERMISSION_ERROR';
        if (micErrCode === 'NotFoundError' || micErrCode === 'DevicesNotFoundError') {
          setNoticeMessage(
            language === 'ar'
              ? 'لم يتم العثور على ميكروفون متصل — تقدر تكتب سؤالك في الخانة بالأسفل.'
              : 'No microphone detected — you can type your message below.'
          );
        } else if (
          micErrCode === 'NotAllowedError' ||
          micErrCode === 'PermissionDeniedError' ||
          micErrCode === 'SecurityError'
        ) {
          setNoticeMessage(
            language === 'ar'
              ? 'يرجى السماح بصلاحية الميكروفون من إعدادات المتصفح، أو الكتابة بالأسفل.'
              : 'Please allow microphone access in browser settings, or type below.'
          );
        } else {
          setNoticeMessage(
            language === 'ar'
              ? 'تعذّر تشغيل الميكروفون حالياً — تقدر تكتب رسالتك في الخانة بالأسفل.'
              : 'Could not access microphone right now — you can type your message below.'
          );
        }
      }
    }

    micInitFnRef.current = initMicrophone;
    initMicrophone();

    // Foreground & Network recovery: resume AudioContexts, verify mic & WS health, restart if dead
    const handleForegroundOrNetworkRecovery = () => {
      if (isCancelled || userEndedCallRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      const micTrackLive = Boolean(
        mediaStreamRef.current?.getAudioTracks().some((t) => t.readyState === 'live' && t.enabled)
      );
      const plan = evaluateForegroundRecovery({
        isActive: true,
        userEndedCall: userEndedCallRef.current,
        isMicMuted: effectiveMicMutedRef.current,
        micSupported: typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia),
        micTrackLive,
        micCtxState: micCtxRef.current ? micCtxRef.current.state : 'none',
        playbackCtxState: playbackCtxRef.current ? playbackCtxRef.current.state : 'none',
        transportMode: transportModeRef.current,
        wsReady: wsReadyRef.current,
        wsReadyState: wsRef.current ? wsRef.current.readyState : null,
      });

      if (plan.resumeMicCtx && micCtxRef.current) {
        micCtxRef.current.resume().catch(() => {});
      }
      if (plan.rebuildPlaybackCtx) {
        ensurePlaybackGraph();
      } else if (plan.resumePlaybackCtx && playbackCtxRef.current) {
        playbackCtxRef.current.resume().catch(() => {});
      }

      if (plan.restartMic && !effectiveMicMutedRef.current) {
        if (scriptProcessorRef.current) {
          try {
            scriptProcessorRef.current.disconnect();
          } catch {
            // ignore
          }
          scriptProcessorRef.current = null;
        }
        if (silentGainRef.current) {
          try {
            silentGainRef.current.disconnect();
          } catch {
            // ignore
          }
          silentGainRef.current = null;
        }
        if (micCtxRef.current) {
          micCtxRef.current.close().catch(() => {});
          micCtxRef.current = null;
        }
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
        }
        void initMicrophone();
      }

      if (plan.reconnectLiveWs) {
        liveReconnectTriggerRef.current?.('visibility/online recovery');
      }
    };

    window.addEventListener('online', handleForegroundOrNetworkRecovery);
    window.addEventListener('focus', handleForegroundOrNetworkRecovery);
    document.addEventListener('visibilitychange', handleForegroundOrNetworkRecovery);

    // Unified 10-second stall monitor for connecting, thinking, and speaking states
    const stallCheckInterval = setInterval(() => {
      if (isCancelled || userEndedCallRef.current) return;
      const isAudioActivelyPlaying =
        (playbackCtxRef.current !== null &&
          playbackCtxRef.current.state === 'running' &&
          (activeSourcesRef.current.length > 0 ||
            nextPlayTimeRef.current > playbackCtxRef.current.currentTime + 0.05)) ||
        Boolean(voiceAudioElRef.current && !voiceAudioElRef.current.paused && !voiceAudioElRef.current.ended) ||
        (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking);

      if (
        isLiveTurnStalled({
          status: statusRef.current,
          lastServerActivityAtMs: lastServerActivityAtRef.current,
          nowMs: Date.now(),
          isAudioActivelyPlaying,
        })
      ) {
        lastServerActivityAtRef.current = Date.now();
        if (statusRef.current === 'connecting') {
          if (transportModeRef.current === 'live-ws') {
            liveReconnectTriggerRef.current?.('connecting stalled >10s');
          } else {
            setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
          }
          return;
        }

        if (statusRef.current === 'thinking') {
          httpAbortRef.current?.abort();
          httpTurnBusyRef.current = false;
          clearWatchdog();
          setLevel(0);
          setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
          if (transportModeRef.current === 'live-ws' && (!wsReadyRef.current || wsRef.current?.readyState !== WebSocket.OPEN)) {
            liveReconnectTriggerRef.current?.('thinking stalled >10s');
          }
          return;
        }

        if (statusRef.current === 'speaking') {
          stopAllPlayback();
          setLevel(0);
          setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
        }
      }
    }, 2000);

    return () => {
      isCancelled = true;
      clearInterval(stallCheckInterval);
      window.removeEventListener('online', handleForegroundOrNetworkRecovery);
      window.removeEventListener('focus', handleForegroundOrNetworkRecovery);
      document.removeEventListener('visibilitychange', handleForegroundOrNetworkRecovery);
      window.removeEventListener('touchstart', handleGlobalTouchResume);
      window.removeEventListener('pointerdown', handleGlobalTouchResume);
      window.removeEventListener('click', handleGlobalTouchResume);
      teardown();
    };
  }, [
    activateHttpFallback,
    armWatchdog,
    clearLiveNoResponseTimer,
    clearWatchdog,
    customInstruction,
    isActive,
    language,
    memoryContext,
    personality,
    playLiveAudioChunk,
    reconnectCount,
    stopAllPlayback,
    submitHttpVoiceTurn,
    teardown,
    unlockAudioContexts,
    voice,
    voiceProfile,
  ]);

  // Handle typing inside voice mode
  const handleTypedSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const text = typedInput.trim();
    if (!text) return;

    unlockAudioContexts();
    setUserTranscript(text);
    currentUserTurnRef.current = text;
    currentAssistantTurnRef.current = '';
    setAssistantTranscript('');
    setTypedInput('');
    stopAllPlayback();

    const snap = musicSnapshotRef.current;
    const typedCmd = parseAlexaMusicCommand(text, {
      hasActiveTrack: Boolean(snap.currentTrack || snap.isLoading),
      isPlaying: snap.isPlaying,
      hasLastPlayed: Boolean(snap.hasSavedHistory || snap.tracks.length > 0),
    });
    if (typedCmd.type !== 'none' && onExecuteMusicCommandRef.current) {
      const outcome = await onExecuteMusicCommandRef.current(typedCmd, { source: 'typed' });
      const replyText = language === 'ar' ? outcome.replyAr : outcome.replyEn;
      if (replyText) {
        setAssistantTranscript(replyText);
        onSyncVoiceTurnRef.current(text, replyText);
      }
      setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
      return;
    }

    if (onMusicCommandTextRef.current) {
      const handled = await onMusicCommandTextRef.current(text, 'typed');
      if (handled) {
        setStatus(effectiveMicMutedRef.current ? 'muted' : 'listening');
        return;
      }
    }

    if (
      transportModeRef.current === 'live-ws' &&
      wsReadyRef.current &&
      wsRef.current &&
      wsRef.current.readyState === WebSocket.OPEN
    ) {
      lastServerActivityAtRef.current = Date.now();
      clearLiveNoResponseTimer();
      liveNoResponseTimerRef.current = setTimeout(() => {
        if (transportModeRef.current === 'live-ws' && statusRef.current !== 'speaking') {
          liveReconnectTriggerRef.current?.('typed-turn no-response 10s');
        }
      }, 10000);
      wsRef.current.send(JSON.stringify(buildGeminiLiveTextTurnPayload(text)));
    } else {
      // Automatic HTTP fallback (generateContent + TTS)
      submitHttpVoiceTurn({ text });
    }
  };

  const handleManualRetry = () => {
    stopAllPlayback();
    unlockAudioContexts();
    userEndedCallRef.current = false;
    setAllLiveAttemptsFailed(false);
    setNoticeMessage(null);
    setWsDiagnostic(null);
    lastServerErrorRef.current = null;
    lastServerActivityAtRef.current = Date.now();
    setUserTranscript('');
    setAssistantTranscript('');
    setReconnectCount((c) => c + 1);
  };

  if (!isActive || !isVisible) return null;

  const statusText: Record<LiveStatus, string> =
    language === 'ar'
      ? {
          connecting: 'جاري التجهيز...',
          listening:
            transportMode === 'http-fallback'
              ? 'أنا معاك (الوضع المباشر البديل)، اتكلم براحتك'
              : 'أنا معاك، اتكلم براحتك',
          thinking: 'ثواني بفكر...',
          speaking: 'أحمد أبو النيل بيتكلم',
          muted: 'الميكروفون مكتوم — تقدر تكتب هنا برضه',
        }
      : {
          connecting: 'Preparing...',
          listening:
            transportMode === 'http-fallback'
              ? 'Listening (HTTP fallback mode)...'
              : 'Listening...',
          thinking: 'Thinking...',
          speaking: 'Ahmed Abou El Nile is speaking',
          muted: 'Microphone muted — you can type below',
        };

  return (
    <div
      onClick={unlockAudioContexts}
      onTouchStart={unlockAudioContexts}
      onPointerDown={unlockAudioContexts}
      className="fixed inset-0 z-50 flex flex-col justify-between bg-black text-white overflow-hidden"
      style={{
        paddingTop: 'max(1rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))',
      }}
      role="dialog"
      aria-modal="true"
      aria-label={language === 'ar' ? 'المحادثة الصوتية المباشرة' : 'Live Voice Conversation'}
    >
      {/* Full-screen Realistic Animated Digital Avatar */}
      <SpeakingAvatar
        audioLevel={level}
        isSpeaking={status === 'speaking'}
        isListening={status === 'listening'}
        analyserNodeRef={outputAnalyserRef}
        textVisemeRef={textVisemeRef}
        status={status}
        onTap={() => {
          unlockAudioContexts();
          if (status === 'speaking') {
            stopAllPlayback();
            setStatus(micMutedRef.current ? 'muted' : 'listening');
            setLevel(0);
          }
        }}
        ariaLabel={
          status === 'speaking'
            ? language === 'ar'
              ? 'اضغط لمقاطعة الرد'
              : 'Tap to interrupt'
            : statusText[status]
        }
        fullScreen={true}
      />

      {/* Top Minimal Control Bar — White buttons with dark icons & dark text */}
      <div className="relative z-20 flex w-full items-center justify-between gap-3 px-4 pt-1 sm:px-6">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBackToChat}
            aria-label={language === 'ar' ? 'الرجوع للمحادثة الكتابية' : 'Back to text chat'}
            title={language === 'ar' ? 'الرجوع للمحادثة الكتابية' : 'Back to text chat'}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-zinc-900 shadow-sm transition-colors hover:bg-zinc-100"
          >
            <MessageSquareText className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={() => setIsSpeakerMuted((prev) => !prev)}
            aria-label={
              isSpeakerMuted
                ? language === 'ar'
                  ? 'تشغيل صوت المساعد'
                  : 'Unmute assistant voice'
                : language === 'ar'
                  ? 'كتم صوت المساعد'
                  : 'Mute assistant voice'
            }
            title={
              isSpeakerMuted
                ? language === 'ar'
                  ? 'تشغيل صوت المساعد'
                  : 'Unmute assistant voice'
                : language === 'ar'
                  ? 'كتم صوت المساعد'
                  : 'Mute assistant voice'
            }
            className={`flex h-10 w-10 items-center justify-center rounded-full bg-white text-zinc-900 shadow-sm transition-colors hover:bg-zinc-100 ${
              isSpeakerMuted ? 'ring-2 ring-amber-400' : ''
            }`}
          >
            {isSpeakerMuted ? <VolumeX className="h-[18px] w-[18px]" /> : <Volume2 className="h-[18px] w-[18px]" />}
          </button>
        </div>

        <div className="flex items-center gap-2">
          {status === 'speaking' && (
            <button
              type="button"
              onClick={() => {
                stopAllPlayback();
                setStatus(micMutedRef.current ? 'muted' : 'listening');
                setLevel(0);
              }}
              aria-label={language === 'ar' ? 'مقاطعة الرد' : 'Interrupt response'}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-semibold text-zinc-900 shadow-sm transition-colors hover:bg-zinc-100 whitespace-nowrap"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>{language === 'ar' ? 'مقاطعة' : 'Stop'}</span>
            </button>
          )}

          {(allLiveAttemptsFailed || noticeMessage || wsDiagnostic) && (
            <button
              type="button"
              data-testid="voice-reconnect-btn"
              onClick={handleManualRetry}
              aria-label={language === 'ar' ? 'إعادة الاتصال' : 'Reconnect'}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-semibold text-zinc-900 shadow-sm transition-colors hover:bg-zinc-100 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{language === 'ar' ? 'إعادة الاتصال' : 'Reconnect'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Floating Center / Lower Call Overlay (Transcripts, Diagnostics, Alert Banners) */}
      <div className="relative z-10 flex flex-1 flex-col items-center justify-end px-4 pb-4 text-center pointer-events-none transition-[padding] duration-200">
        {/* User-friendly connection status notice when direct WebSocket falls back */}
        {wsDiagnostic && (
          <div
            data-testid="ws-diagnostic-box"
            dir={language === 'ar' ? 'rtl' : 'ltr'}
            className="pointer-events-auto mb-3 max-w-md rounded-xl border border-zinc-800 bg-zinc-900/95 px-4 py-2.5 text-center text-xs leading-5 text-zinc-200 shadow-lg backdrop-blur-md"
          >
            <p className="font-semibold text-sky-300">
              {language === 'ar' ? wsDiagnostic.diagnosis.titleAr : wsDiagnostic.diagnosis.titleEn}
            </p>
            <p className="mt-0.5 text-zinc-300">
              {language === 'ar' ? wsDiagnostic.diagnosis.reasonAr : wsDiagnostic.diagnosis.reasonEn}
            </p>
            <button
              type="button"
              data-testid="voice-reconnect-inline-btn"
              onClick={handleManualRetry}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-sky-700"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{language === 'ar' ? 'إعادة الاتصال' : 'Reconnect'}</span>
            </button>
          </div>
        )}

        {noticeMessage && (
          <div
            role="alert"
            data-testid="voice-error-banner"
            className="pointer-events-auto mb-3 max-w-md rounded-2xl border border-amber-500/40 bg-zinc-900/95 px-4 py-2.5 text-center shadow-lg backdrop-blur-md"
          >
            <p className="text-xs leading-5 text-amber-200">{noticeMessage}</p>
            {allLiveAttemptsFailed && !wsDiagnostic && (
              <button
                type="button"
                onClick={handleManualRetry}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{language === 'ar' ? 'إعادة الاتصال' : 'Reconnect'}</span>
              </button>
            )}
          </div>
        )}

        {(userTranscript || assistantTranscript) && (
          <div className="pointer-events-auto max-w-lg space-y-2 px-2 text-center">
            {userTranscript && (
              <div className="inline-block rounded-2xl border border-white/10 bg-black/65 px-4 py-2 text-xs leading-5 text-zinc-200 shadow-xl backdrop-blur-md">
                <span className="font-semibold text-zinc-400 ml-1.5">{language === 'ar' ? 'أنت:' : 'You:'}</span>
                <span>{userTranscript}</span>
              </div>
            )}
            {assistantTranscript && (
              <div className="inline-block rounded-2xl border border-sky-400/25 bg-sky-950/80 px-4 py-2 text-xs leading-5 text-sky-100 shadow-xl backdrop-blur-md">
                <span className="font-bold text-sky-300 ml-1.5">{language === 'ar' ? 'أحمد أبو النيل:' : 'Ahmed:'}</span>
                <span>{assistantTranscript.slice(-180)}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Dock — White buttons with dark icons */}
      <div className="relative z-20 w-full px-3 pt-2 sm:px-5">
        <div className="mx-auto flex w-full max-w-lg items-center gap-2.5">
          <form
            onSubmit={handleTypedSubmit}
            className="flex min-w-0 flex-1 items-center gap-1.5 rounded-full border border-zinc-800/90 bg-zinc-900 px-2 py-1.5 focus-within:border-zinc-500"
          >
            <button
              type="button"
              onClick={onPickAttachment}
              aria-label={language === 'ar' ? 'إضافة مرفق' : 'Add attachment'}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-zinc-900 transition-colors hover:bg-zinc-100"
            >
              <Plus className="h-5 w-5" />
            </button>

            <input
              type="text"
              value={typedInput}
              onChange={(e) => setTypedInput(e.target.value)}
              placeholder={language === 'ar' ? 'اسأل أحمد أبو النيل' : 'Ask Ahmed Abou El Nile'}
              aria-label={language === 'ar' ? 'اسأل أحمد أبو النيل' : 'Ask Ahmed Abou El Nile'}
              className="min-w-0 flex-1 bg-transparent px-1.5 text-sm text-white placeholder:text-zinc-400 outline-none"
            />

            {typedInput.trim().length > 0 && (
              <button
                type="submit"
                aria-label={language === 'ar' ? 'إرسال' : 'Send'}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-zinc-900 transition-transform hover:bg-zinc-100 active:scale-95"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            )}
          </form>

          <button
            type="button"
            onClick={() => {
              unlockAudioContexts();
              setIsMicMuted((prev) => {
                const next = !prev;
                if (status !== 'connecting') {
                  setStatus(next ? 'muted' : 'listening');
                }
                return next;
              });
            }}
            aria-label={
              effectiveMicMuted
                ? language === 'ar'
                  ? 'تشغيل الميكروفون'
                  : 'Unmute microphone'
                : language === 'ar'
                  ? 'كتم الميكروفون'
                  : 'Mute microphone'
            }
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-zinc-900 shadow-sm transition-colors hover:bg-zinc-100 ${
              effectiveMicMuted ? 'ring-2 ring-zinc-400' : ''
            }`}
          >
            {effectiveMicMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          </button>

          <button
            type="button"
            onClick={() => {
              userEndedCallRef.current = true;
              sessionResumptionHandleRef.current = null;
              teardown();
              onEndCall();
            }}
            aria-label={language === 'ar' ? 'إنهاء المكالمة' : 'End call'}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-zinc-900 shadow-sm transition-transform hover:bg-zinc-100 active:scale-95"
          >
            <X className="h-6 w-6" strokeWidth={2.2} />
          </button>
        </div>
      </div>
    </div>
  );
}

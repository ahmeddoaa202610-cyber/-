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
import type { AppSettings, ChatMessage, Language } from '../types';
import { getFullServerUrl, getFullWebSocketUrl } from '../utils/apiConfig';
import {
  base64Int16ToFloat32,
  calculateRms,
  encodeFloat32ChunksAsWavBase64,
  float32ToInt16Base64,
  resampleTo16k,
} from '../utils/audioPcm';
import { stripMarkdownForSpeech } from '../utils/chatLogic';

type LiveStatus = 'connecting' | 'listening' | 'thinking' | 'speaking' | 'muted';
type TransportMode = 'live-ws' | 'http-fallback';

interface WsDiagnosticInfo {
  url: string;
  closeCode?: number;
  closeReason?: string;
  errorDetail: string;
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
  speechRate: number;
  memoryContext?: string;
  history: ChatMessage[];
  /** Audio element unlocked synchronously on the first tap opening Voice Mode */
  sharedAudioElRef: MutableRefObject<HTMLAudioElement | null>;
}

export function VoiceModeOverlay({
  isActive,
  isVisible,
  onBackToChat,
  onEndCall,
  onSyncVoiceTurn,
  onPickAttachment,
  language,
  voice,
  speechRate,
  memoryContext = '',
  history,
  sharedAudioElRef,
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

  // WebSocket & Transport Mode refs
  const wsRef = useRef<WebSocket | null>(null);
  const wsReadyRef = useRef(false);
  const transportModeRef = useRef<TransportMode>('live-ws');
  const activeWsUrlRef = useRef<string>('');
  const wsConnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Web Audio Contexts
  const micCtxRef = useRef<AudioContext | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const playbackGainRef = useRef<GainNode | null>(null);

  // Playback queue & scheduling
  const nextPlayTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const turnEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 15-second watchdog timer & HTTP fallback abort controller
  const watchdogTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const httpAbortRef = useRef<AbortController | null>(null);
  const httpTurnBusyRef = useRef(false);
  const lastServerErrorRef = useRef<string | null>(null);

  // Client-side VAD & WAV fallback buffers
  const userSpeakingRef = useRef(false);
  const lastVoiceAtRef = useRef(0);
  const fallbackPcmChunksRef = useRef<Float32Array[]>([]);

  // Turn transcripts accumulation
  const currentUserTurnRef = useRef('');
  const currentAssistantTurnRef = useRef('');

  // Status & settings refs for callbacks
  const micMutedRef = useRef(false);
  const speakerMutedRef = useRef(false);
  const statusRef = useRef<LiveStatus>('connecting');
  const historyRef = useRef<ChatMessage[]>(history);
  const onSyncVoiceTurnRef = useRef(onSyncVoiceTurn);
  const pulseRafRef = useRef<number | null>(null);

  historyRef.current = history;
  onSyncVoiceTurnRef.current = onSyncVoiceTurn;

  useEffect(() => {
    micMutedRef.current = isMicMuted;
  }, [isMicMuted]);

  useEffect(() => {
    speakerMutedRef.current = isSpeakerMuted;
    if (playbackGainRef.current) {
      playbackGainRef.current.gain.value = isSpeakerMuted ? 0 : 1;
    }
    if (sharedAudioElRef.current) {
      sharedAudioElRef.current.muted = isSpeakerMuted;
    }
    if (isSpeakerMuted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, [isSpeakerMuted, sharedAudioElRef]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  // Mobile Web Audio Unlocker: synchronous execution on touch / click
  const unlockAudioContexts = useCallback(() => {
    try {
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

      if (!playbackCtxRef.current || playbackCtxRef.current.state === 'closed') {
        playbackCtxRef.current = new AudioContextClass();
        const gain = playbackCtxRef.current.createGain();
        gain.gain.value = speakerMutedRef.current ? 0 : 1;
        gain.connect(playbackCtxRef.current.destination);
        playbackGainRef.current = gain;
      }

      if (playbackCtxRef.current.state === 'suspended') {
        playbackCtxRef.current.resume().catch(() => {});
      }

      try {
        const silentBuf = playbackCtxRef.current.createBuffer(1, 1, 22050);
        const src = playbackCtxRef.current.createBufferSource();
        src.buffer = silentBuf;
        src.connect(playbackCtxRef.current.destination);
        src.start(0);
      } catch {
        // ignore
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
  }, [sharedAudioElRef]);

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
              ? 'انتهت مهلة استجابة السيرفر (15 ثانية)'
              : 'Server response timed out (15 seconds)');
          setNoticeMessage(
            language === 'ar'
              ? `تأخر الرد لأكثر من 15 ثانية: (${detail})`
              : `Response delayed over 15s: (${detail})`
          );
          setStatus(micMutedRef.current ? 'muted' : 'listening');
          setLevel(0);
        }
      }, 15000);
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
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    const audio = sharedAudioElRef.current;
    if (audio) {
      audio.onplay = null;
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
    }
  }, [clearWatchdog, sharedAudioElRef]);

  const startSpeakingPulse = useCallback(() => {
    if (pulseRafRef.current !== null) {
      cancelAnimationFrame(pulseRafRef.current);
    }
    const tick = () => {
      if (statusRef.current !== 'speaking') return;
      setLevel(0.25 + Math.abs(Math.sin(performance.now() / 130)) * 0.55);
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

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleaned);
      const hasArabic = /[\u0600-\u06FF]/.test(cleaned);
      const targetLang = hasArabic ? 'ar' : 'en';
      utterance.lang = hasArabic ? 'ar-EG' : 'en-US';
      utterance.rate = speechRate;
      utterance.volume = speakerMutedRef.current ? 0 : 1;

      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => v.lang.toLowerCase().startsWith(targetLang)) ||
        voices.find((v) => v.default);
      if (preferred) utterance.voice = preferred;

      utterance.onstart = () => {
        setStatus('speaking');
        startSpeakingPulse();
      };
      utterance.onend = () => {
        if (pulseRafRef.current !== null) {
          cancelAnimationFrame(pulseRafRef.current);
          pulseRafRef.current = null;
        }
        setLevel(0);
        setStatus(micMutedRef.current ? 'muted' : 'listening');
      };
      utterance.onerror = () => {
        if (pulseRafRef.current !== null) {
          cancelAnimationFrame(pulseRafRef.current);
          pulseRafRef.current = null;
        }
        setLevel(0);
        setStatus(micMutedRef.current ? 'muted' : 'listening');
      };

      setStatus('speaking');
      startSpeakingPulse();
      window.speechSynthesis.speak(utterance);
      return true;
    },
    [speechRate, startSpeakingPulse]
  );

  // Automatic HTTP fallback using POST /api/voice/turn (generateContent + TTS on server)
  const submitHttpVoiceTurn = useCallback(
    async (payload: { audioBase64?: string; mimeType?: string; text?: string }) => {
      if (httpTurnBusyRef.current) return;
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

        const res = await fetch(getFullServerUrl('/api/voice/turn'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            ...payload,
            language,
            voice,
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
        };

        clearWatchdog();

        if (data.silent) {
          setStatus(micMutedRef.current ? 'muted' : 'listening');
          setLevel(0);
          return;
        }

        if (data.userTranscript) setUserTranscript(data.userTranscript);
        if (data.assistantText) setAssistantTranscript(data.assistantText);
        if (data.userTranscript && data.assistantText) {
          onSyncVoiceTurnRef.current(data.userTranscript, data.assistantText);
        }

        if (!res.ok || !data.assistantText) {
          const errMsg = data.error || `HTTP ${res.status}`;
          lastServerErrorRef.current = errMsg;
          setNoticeMessage(errMsg);
          setStatus(micMutedRef.current ? 'muted' : 'listening');
          setLevel(0);
          return;
        }

        if (data.audioDataUrl && !speakerMutedRef.current) {
          const audio = sharedAudioElRef.current || new Audio();
          sharedAudioElRef.current = audio;
          audio.muted = speakerMutedRef.current;
          audio.playbackRate = speechRate;
          audio.src = data.audioDataUrl;

          audio.onplay = () => {
            setStatus('speaking');
            startSpeakingPulse();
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
            startSpeakingPulse();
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
          lastServerErrorRef.current = msg;
          setNoticeMessage(
            language === 'ar'
              ? `تعذر إكمال طلب الصوت (HTTP): ${msg}`
              : `HTTP voice request failed: ${msg}`
          );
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
      language,
      memoryContext,
      sharedAudioElRef,
      speakFallbackWithBrowser,
      speechRate,
      startSpeakingPulse,
      voice,
    ]
  );

  // Switch seamlessly into HTTP fallback when WebSocket fails — and immediately clear "ثواني بفكر..."
  const activateHttpFallback = useCallback(
    (info: { closeCode?: number; closeReason?: string; errorDetail: string }) => {
      if (wsConnectTimerRef.current) {
        clearTimeout(wsConnectTimerRef.current);
        wsConnectTimerRef.current = null;
      }
      transportModeRef.current = 'http-fallback';
      setTransportMode('http-fallback');
      wsReadyRef.current = false;

      const cleanDisplayUrl = activeWsUrlRef.current.split('?')[0] || activeWsUrlRef.current;
      setWsDiagnostic({
        url: cleanDisplayUrl,
        closeCode: info.closeCode,
        closeReason: info.closeReason,
        errorDetail: info.errorDetail,
        fallbackActive: true,
      });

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

        let ctx = playbackCtxRef.current;
        if (!ctx || ctx.state === 'closed') {
          const AudioContextClass =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          ctx = new AudioContextClass();
          playbackCtxRef.current = ctx;
          const gain = ctx.createGain();
          gain.gain.value = speakerMutedRef.current ? 0 : 1;
          gain.connect(ctx.destination);
          playbackGainRef.current = gain;
          nextPlayTimeRef.current = ctx.currentTime;
        }

        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }

        const buffer = ctx.createBuffer(1, float32Samples.length, 24000);
        buffer.getChannelData(0).set(float32Samples);

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        if (playbackGainRef.current) {
          source.connect(playbackGainRef.current);
        } else {
          source.connect(ctx.destination);
        }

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
          startSpeakingPulse();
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
          }
        }, remainingDelayMs);
      } catch (err) {
        console.warn('[playLiveAudioChunk] error:', err);
      }
    },
    [clearWatchdog, startSpeakingPulse]
  );

  const teardown = useCallback(() => {
    if (wsConnectTimerRef.current) {
      clearTimeout(wsConnectTimerRef.current);
      wsConnectTimerRef.current = null;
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

    userSpeakingRef.current = false;
    lastVoiceAtRef.current = 0;
    fallbackPcmChunksRef.current = [];
  }, [stopAllPlayback]);

  // Connect live session and microphone
  useEffect(() => {
    if (!isActive) {
      teardown();
      return;
    }

    let isCancelled = false;
    transportModeRef.current = 'live-ws';
    setTransportMode('live-ws');
    setStatus('connecting');
    setNoticeMessage(null);
    setWsDiagnostic(null);
    setUserTranscript('');
    setAssistantTranscript('');
    currentUserTurnRef.current = '';
    currentAssistantTurnRef.current = '';
    setLevel(0);
    lastServerErrorRef.current = null;

    // Check server health & API key state
    fetch(getFullServerUrl('/api/health'))
      .then((res) => res.json())
      .then((health) => {
        if (isCancelled) return;
        if (!health?.ok || !health?.geminiConfigured) {
          const msg =
            language === 'ar'
              ? 'مفتاح GEMINI_API_KEY غير مضبوط على السيرفر.'
              : 'GEMINI_API_KEY is not configured on the server.';
          lastServerErrorRef.current = msg;
          setNoticeMessage(msg);
        }
      })
      .catch((err) => {
        if (isCancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        lastServerErrorRef.current = `Health check failed: ${msg}`;
      });

    const recentChatSlice = historyRef.current
      .filter((m) => !m.error && m.type === 'text' && m.content.trim().length > 0)
      .slice(-6)
      .map((m) => `${m.role === 'user' ? 'المستخدم' : 'أحمد'}: ${m.content.trim().slice(0, 150)}`)
      .join('\n');

    const wsUrl = getFullWebSocketUrl('/api/live', {
      voice,
      lang: language,
      memory: memoryContext || '',
      context: recentChatSlice,
    });
    activeWsUrlRef.current = wsUrl;

    let wsOpened = false;
    let wsReadyReceived = false;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    // 5-second connection timeout: if WebSocket does not open/ready, switch automatically to HTTP fallback
    wsConnectTimerRef.current = setTimeout(() => {
      if (!isCancelled && !wsReadyReceived) {
        try {
          ws.close();
        } catch {
          // ignore
        }
        activateHttpFallback({
          closeCode: 1006,
          closeReason: language === 'ar' ? 'انتهت مهلة فتح WebSocket (5 ثوانٍ)' : 'WebSocket handshake timed out (5s)',
          errorDetail: 'WebSocket connection timeout',
        });
      }
    }, 5000);

    ws.onopen = () => {
      if (isCancelled) return;
      wsOpened = true;
      wsReadyRef.current = true;
    };

    ws.onmessage = (event) => {
      if (isCancelled) return;
      try {
        const data = JSON.parse(event.data);

        if (data.type === 'ready') {
          wsReadyReceived = true;
          if (wsConnectTimerRef.current) {
            clearTimeout(wsConnectTimerRef.current);
            wsConnectTimerRef.current = null;
          }
          transportModeRef.current = 'live-ws';
          setTransportMode('live-ws');
          setWsDiagnostic(null);
          setNoticeMessage(null);
          setStatus(micMutedRef.current ? 'muted' : 'listening');
          clearWatchdog();
        } else if (data.type === 'input_transcript') {
          const text = data.text || '';
          currentUserTurnRef.current += text;
          setUserTranscript(currentUserTurnRef.current);
          setStatus('thinking');
          armWatchdog('input_transcript received');
        } else if (data.type === 'output_transcript') {
          clearWatchdog();
          const text = data.text || '';
          currentAssistantTurnRef.current += text;
          setAssistantTranscript(currentAssistantTurnRef.current);
        } else if (data.type === 'audio' && data.audio) {
          clearWatchdog();
          playLiveAudioChunk(data.audio);
        } else if (data.type === 'interrupted') {
          stopAllPlayback();
          currentAssistantTurnRef.current = '';
          setAssistantTranscript('');
          setStatus(micMutedRef.current ? 'muted' : 'listening');
          setLevel(0);
        } else if (data.type === 'turn_complete') {
          clearWatchdog();
          const uText = currentUserTurnRef.current.trim();
          const aText = currentAssistantTurnRef.current.trim();
          if (uText && aText) {
            onSyncVoiceTurnRef.current(uText, aText);
          }
          currentUserTurnRef.current = '';
          currentAssistantTurnRef.current = '';
        } else if (data.type === 'error') {
          clearWatchdog();
          const detail = data.errorDetail || data.message || 'Live server error';
          lastServerErrorRef.current = detail;
          activateHttpFallback({
            errorDetail: detail,
          });
        }
      } catch {
        // ignore parse error
      }
    };

    ws.onerror = () => {
      if (isCancelled) return;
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
      activateHttpFallback({
        closeCode: wsOpened ? undefined : 1006,
        closeReason: detail,
        errorDetail: detail,
      });
    };

    ws.onclose = (ev) => {
      if (isCancelled) return;
      wsReadyRef.current = false;
      if (ev.code !== 1000 && ev.code !== 1001) {
        const reason =
          ev.reason ||
          (ev.code === 1006
            ? language === 'ar'
              ? 'أُغلق الاتصال بدون فتح أو رفض الترقية (1006)'
              : 'Closed abnormally without handshake (1006)'
            : language === 'ar'
              ? 'إغلاق غير متوقع'
              : 'Unexpected close');
        activateHttpFallback({
          closeCode: ev.code,
          closeReason: reason,
          errorDetail: `${reason} (code ${ev.code})`,
        });
      }
    };

    // Initialize Microphone with continuous streaming + WAV buffer fallback
    async function initMicrophone() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setIsMicMuted(true);
        setStatus('muted');
        setNoticeMessage(
          language === 'ar'
            ? 'الميكروفون غير مدعوم هنا. يمكنك الكتابة في الخانة بالأسفل.'
            : 'Microphone not supported here. You can type below.'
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
          await micCtx.resume();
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

          if (statusRef.current === 'listening' && !micMutedRef.current) {
            setLevel(Math.min(1, rms * 5.5));
          }

          if (
            micMutedRef.current ||
            statusRef.current === 'speaking' ||
            statusRef.current === 'thinking' ||
            httpTurnBusyRef.current
          ) {
            userSpeakingRef.current = false;
            fallbackPcmChunksRef.current = [];
            return;
          }

          const isWsOpen =
            transportModeRef.current === 'live-ws' &&
            wsRef.current &&
            wsRef.current.readyState === WebSocket.OPEN;

          if (rms > SPEECH_RMS_THRESHOLD) {
            userSpeakingRef.current = true;
            lastVoiceAtRef.current = now;
            const resampled16k = resampleTo16k(inputData, micCtx.sampleRate);

            if (isWsOpen && wsRef.current) {
              const base64Pcm = float32ToInt16Base64(resampled16k);
              if (base64Pcm) {
                wsRef.current.send(JSON.stringify({ audio: base64Pcm }));
              }
            } else {
              // Buffer resampled 16kHz audio for instant HTTP WAV submission
              fallbackPcmChunksRef.current.push(new Float32Array(resampled16k));
            }
          } else if (userSpeakingRef.current) {
            if (now - lastVoiceAtRef.current < 450) {
              const resampled16k = resampleTo16k(inputData, micCtx.sampleRate);
              if (isWsOpen && wsRef.current) {
                const base64Pcm = float32ToInt16Base64(resampled16k);
                if (base64Pcm) {
                  wsRef.current.send(JSON.stringify({ audio: base64Pcm }));
                }
              } else {
                fallbackPcmChunksRef.current.push(new Float32Array(resampled16k));
              }
            } else {
              userSpeakingRef.current = false;
              if (isWsOpen && wsRef.current) {
                setStatus('thinking');
                armWatchdog('vad turn_end');
                wsRef.current.send(JSON.stringify({ type: 'turn_end' }));
              } else {
                // HTTP fallback turn! Never get stuck on "thinking" without sending
                const chunks = fallbackPcmChunksRef.current;
                fallbackPcmChunksRef.current = [];
                if (chunks.length >= 2) {
                  const wavBase64 = encodeFloat32ChunksAsWavBase64(chunks, 16000);
                  if (wavBase64) {
                    submitHttpVoiceTurn({ audioBase64: wavBase64, mimeType: 'audio/wav' });
                  }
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
        setNoticeMessage(
          language === 'ar'
            ? 'يرجى السماح بصلاحية الميكروفون من إعدادات الهاتف، أو الكتابة بالأسفل.'
            : 'Please grant microphone permission in settings, or type below.'
        );
      }
    }

    initMicrophone();

    return () => {
      isCancelled = true;
      teardown();
    };
  }, [
    activateHttpFallback,
    armWatchdog,
    clearWatchdog,
    isActive,
    language,
    memoryContext,
    playLiveAudioChunk,
    reconnectCount,
    stopAllPlayback,
    submitHttpVoiceTurn,
    teardown,
    voice,
  ]);

  // Handle typing inside voice mode
  const handleTypedSubmit = (e: FormEvent) => {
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

    if (
      transportModeRef.current === 'live-ws' &&
      wsRef.current &&
      wsRef.current.readyState === WebSocket.OPEN
    ) {
      setStatus('thinking');
      armWatchdog('handleTypedSubmit');
      wsRef.current.send(JSON.stringify({ type: 'text', text }));
    } else {
      // Automatic HTTP fallback (generateContent + TTS)
      submitHttpVoiceTurn({ text });
    }
  };

  const handleManualRetry = () => {
    stopAllPlayback();
    unlockAudioContexts();
    setNoticeMessage(null);
    setWsDiagnostic(null);
    lastServerErrorRef.current = null;
    setUserTranscript('');
    setAssistantTranscript('');
    setReconnectCount((c) => c + 1);
  };

  if (!isActive || !isVisible) return null;

  const orbScale =
    status === 'speaking'
      ? 1 + level * 0.22
      : status === 'listening'
        ? 1 + level * 0.12
        : status === 'thinking'
          ? 0.96
          : 1;

  const orbGlowOpacity =
    status === 'speaking'
      ? 0.55 + level * 0.35
      : status === 'listening'
        ? 0.32 + level * 0.25
        : status === 'muted'
          ? 0.2
          : 0.28;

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
          speaking: 'Speaking...',
          muted: 'Microphone muted — you can type below',
        };

  return (
    <div
      onClick={unlockAudioContexts}
      onTouchStart={unlockAudioContexts}
      className="fixed inset-0 z-50 flex flex-col justify-between bg-black text-white overflow-hidden"
      style={{
        paddingTop: 'max(1rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))',
      }}
      role="dialog"
      aria-modal="true"
      aria-label={language === 'ar' ? 'المحادثة الصوتية المباشرة' : 'Live Voice Conversation'}
    >
      {/* Top Minimal Control Bar */}
      <div className="flex w-full items-center justify-between gap-3 px-4 pt-1 sm:px-6">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBackToChat}
            aria-label={language === 'ar' ? 'الرجوع للمحادثة الكتابية' : 'Back to text chat'}
            title={language === 'ar' ? 'الرجوع للمحادثة الكتابية' : 'Back to text chat'}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-900/90 text-zinc-200 transition-colors hover:bg-zinc-800 hover:text-white"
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
            className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
              isSpeakerMuted
                ? 'bg-amber-500/20 text-amber-300'
                : 'bg-zinc-900/90 text-zinc-200 hover:bg-zinc-800 hover:text-white'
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
                if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                  wsRef.current.send(JSON.stringify({ type: 'interrupt' }));
                }
                setStatus(micMutedRef.current ? 'muted' : 'listening');
                setLevel(0);
              }}
              aria-label={language === 'ar' ? 'مقاطعة الرد' : 'Interrupt response'}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-zinc-900/90 px-3.5 text-xs font-medium text-white transition-colors hover:bg-zinc-800"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>{language === 'ar' ? 'مقاطعة' : 'Stop'}</span>
            </button>
          )}

          {(noticeMessage || wsDiagnostic) && (
            <button
              type="button"
              onClick={handleManualRetry}
              aria-label={language === 'ar' ? 'إعادة المحاولة' : 'Retry'}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-purple-600/90 px-3.5 text-xs font-medium text-white transition-colors hover:bg-purple-500"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{language === 'ar' ? 'إعادة المحاولة' : 'Retry'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Center Luminous Pink / Purple / White Reactive Orb */}
      <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <div className="relative flex h-[260px] w-[260px] items-center justify-center sm:h-[300px] sm:w-[300px]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full transition-all duration-150 ease-out"
            style={{
              background:
                'radial-gradient(circle, rgba(244,114,182,0.75) 0%, rgba(168,85,247,0.55) 45%, rgba(0,0,0,0) 72%)',
              filter: 'blur(38px)',
              opacity: orbGlowOpacity,
              transform: `scale(${orbScale * 1.15})`,
            }}
          />

          <button
            type="button"
            onClick={() => {
              unlockAudioContexts();
              if (status === 'speaking') {
                stopAllPlayback();
                if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                  wsRef.current.send(JSON.stringify({ type: 'interrupt' }));
                }
                setStatus(micMutedRef.current ? 'muted' : 'listening');
                setLevel(0);
              }
            }}
            aria-label={
              status === 'speaking'
                ? language === 'ar'
                  ? 'اضغط لمقاطعة الرد'
                  : 'Tap to interrupt'
                : statusText[status]
            }
            className="relative h-[190px] w-[190px] rounded-full transition-transform duration-150 ease-out focus:outline-none sm:h-[220px] sm:w-[220px]"
            style={{
              transform: `scale(${orbScale})`,
              background:
                'radial-gradient(circle at 38% 32%, #ffffff 0%, #fce7f3 20%, #f472b6 48%, #a855f7 76%, #6b21a8 100%)',
              boxShadow:
                '0 0 60px rgba(244, 114, 182, 0.45), 0 0 110px rgba(168, 85, 247, 0.35), inset 0 0 38px rgba(255, 255, 255, 0.7)',
            }}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-[14%] rounded-full"
              style={{
                background:
                  'radial-gradient(circle at 50% 42%, rgba(255,255,255,0.92) 0%, rgba(251,207,232,0.45) 45%, rgba(192,132,252,0) 78%)',
                filter: 'blur(10px)',
              }}
            />
          </button>
        </div>

        <p className="mt-5 text-sm font-medium text-zinc-300">{statusText[status]}</p>

        {/* WebSocket diagnostics printed clearly on screen when WebSocket fails */}
        {wsDiagnostic && (
          <div
            data-testid="ws-diagnostic-box"
            dir="ltr"
            className="mt-3 max-w-md rounded-xl bg-zinc-900/90 border border-zinc-800 px-3.5 py-2 text-left text-[11px] leading-4 text-zinc-300 shadow"
          >
            <p className="font-semibold text-amber-300" dir={language === 'ar' ? 'rtl' : 'ltr'}>
              {language === 'ar'
                ? 'تعذّر فتح WebSocket — تم التحويل تلقائياً لطلب HTTP العادي:'
                : 'WebSocket failed — switched automatically to HTTP fallback:'}
            </p>
            <p className="mt-1 break-all text-zinc-400">WS URL: {wsDiagnostic.url}</p>
            <p className="text-zinc-400">
              Code: {wsDiagnostic.closeCode ?? 'none'} | Reason:{' '}
              {wsDiagnostic.closeReason || wsDiagnostic.errorDetail}
            </p>
          </div>
        )}

        {noticeMessage && (
          <div className="mt-3 max-w-md rounded-2xl bg-zinc-900/90 border border-zinc-800 px-4 py-2 text-center shadow-lg">
            <p className="text-xs leading-5 text-amber-200/90">{noticeMessage}</p>
          </div>
        )}

        {(userTranscript || assistantTranscript) && (
          <div className="mt-3 max-w-md space-y-1 px-2 text-center text-xs leading-5 text-zinc-400">
            {userTranscript && <p className="truncate text-zinc-300">{userTranscript}</p>}
            {assistantTranscript && (
              <p className="line-clamp-2 text-pink-200/90">{assistantTranscript.slice(-180)}</p>
            )}
          </div>
        )}
      </div>

      {/* Bottom Dock */}
      <div className="w-full px-3 pt-2 sm:px-5">
        <div className="mx-auto flex w-full max-w-lg items-center gap-2.5">
          <form
            onSubmit={handleTypedSubmit}
            className="flex min-w-0 flex-1 items-center gap-1.5 rounded-full bg-zinc-900 px-2 py-1.5 border border-zinc-800/90 focus-within:border-zinc-600"
          >
            <button
              type="button"
              onClick={onPickAttachment}
              aria-label={language === 'ar' ? 'إضافة مرفق' : 'Add attachment'}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white"
            >
              <Plus className="h-5 w-5" />
            </button>

            <input
              type="text"
              value={typedInput}
              onChange={(e) => setTypedInput(e.target.value)}
              placeholder={language === 'ar' ? 'اسأل أحمد أبو النيل' : 'Ask Ahmed Abou El Nile'}
              aria-label={language === 'ar' ? 'اسأل أحمد أبو النيل' : 'Ask Ahmed Abou El Nile'}
              className="min-w-0 flex-1 bg-transparent px-1 text-sm text-white placeholder:text-zinc-400 outline-none"
            />

            {typedInput.trim().length > 0 && (
              <button
                type="submit"
                aria-label={language === 'ar' ? 'إرسال' : 'Send'}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-black transition-transform active:scale-95"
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
              isMicMuted
                ? language === 'ar'
                  ? 'تشغيل الميكروفون'
                  : 'Unmute microphone'
                : language === 'ar'
                  ? 'كتم الميكروفون'
                  : 'Mute microphone'
            }
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition-colors ${
              isMicMuted
                ? 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                : 'bg-zinc-800 text-white hover:bg-zinc-700'
            }`}
          >
            {isMicMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          </button>

          <button
            type="button"
            onClick={() => {
              teardown();
              onEndCall();
            }}
            aria-label={language === 'ar' ? 'إنهاء المكالمة' : 'End call'}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-black transition-transform hover:bg-zinc-200 active:scale-95"
          >
            <X className="h-6 w-6" strokeWidth={2.2} />
          </button>
        </div>
      </div>
    </div>
  );
}

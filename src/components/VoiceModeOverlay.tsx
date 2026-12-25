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
import { base64Int16ToFloat32, calculateRms, float32ToInt16Base64, resampleTo16k } from '../utils/audioPcm';
import { stripMarkdownForSpeech } from '../utils/chatLogic';

type LiveStatus = 'connecting' | 'listening' | 'thinking' | 'speaking' | 'muted';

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
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [level, setLevel] = useState(0);
  const [userTranscript, setUserTranscript] = useState('');
  const [assistantTranscript, setAssistantTranscript] = useState('');
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [typedInput, setTypedInput] = useState('');
  const [reconnectCount, setReconnectCount] = useState(0);

  // WebSocket for Gemini Live API
  const wsRef = useRef<WebSocket | null>(null);
  const wsReadyRef = useRef(false);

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

  // 15-second watchdog timer to prevent getting stuck in "thinking"
  const watchdogTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastServerErrorRef = useRef<string | null>(null);

  // Client-side VAD state
  const userSpeakingRef = useRef(false);
  const lastVoiceAtRef = useRef(0);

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

      // Play 1-sample silent buffer to unlock speaker routing on mobile Safari/Android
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

  // Clear watchdog timer
  const clearWatchdog = useCallback(() => {
    if (watchdogTimerRef.current) {
      clearTimeout(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }
  }, []);

  // Arm 15-second watchdog timer
  const armWatchdog = useCallback(
    (reasonLabel: string) => {
      clearWatchdog();
      watchdogTimerRef.current = setTimeout(() => {
        if (statusRef.current === 'thinking' || statusRef.current === 'connecting') {
          const detail =
            lastServerErrorRef.current ||
            (language === 'ar'
              ? 'انتهت مهلة استجابة السيرفر (15 ثانية)'
              : 'Server response timed out (15 seconds)');
          setNoticeMessage(
            language === 'ar'
              ? `تأخر الرد لأكثر من 15 ثانية: (${detail}). يمكنك الضغط على "إعادة المحاولة" أو التحدث مجدداً.`
              : `Response delayed over 15s: (${detail}). Tap Retry or speak again.`
          );
          setStatus('listening');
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
  }, [clearWatchdog]);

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

  // Fallback turn-based speech using Web Speech API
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

  // Play an incoming 24kHz raw PCM base64 chunk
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

        // Reschedule turn end transition timer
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

  // Teardown all resources
  const teardown = useCallback(() => {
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
  }, [stopAllPlayback]);

  // Connect live session and microphone
  useEffect(() => {
    if (!isActive) {
      teardown();
      return;
    }

    let isCancelled = false;
    setStatus('connecting');
    setNoticeMessage(null);
    setUserTranscript('');
    setAssistantTranscript('');
    currentUserTurnRef.current = '';
    currentAssistantTurnRef.current = '';
    setLevel(0);
    lastServerErrorRef.current = null;

    // Check server health and API key configuration first
    fetch(getFullServerUrl('/api/health'))
      .then((res) => res.json())
      .then((health) => {
        if (isCancelled) return;
        if (!health?.ok || !health?.geminiConfigured) {
          lastServerErrorRef.current =
            language === 'ar'
              ? 'مفتاح GEMINI_API_KEY غير مهيأ على السيرفر'
              : 'GEMINI_API_KEY is not configured on the server';
          setNoticeMessage(
            language === 'ar'
              ? 'تنبيه: مفتاح الذكاء الاصطناعي GEMINI_API_KEY غير مضبوط على السيرفر. يرجى إضافته في الإعدادات.'
              : 'Alert: GEMINI_API_KEY is not configured on the server.'
          );
        }
      })
      .catch((err) => {
        if (isCancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        lastServerErrorRef.current = `Health check failed: ${msg}`;
        console.warn('[health check] error:', msg);
      });

    // Extract recent messages context safely
    const recentChatSlice = historyRef.current
      .filter((m) => !m.error && m.type === 'text' && m.content.trim().length > 0)
      .slice(-6)
      .map((m) => `${m.role === 'user' ? 'المستخدم' : 'أحمد'}: ${m.content.trim().slice(0, 150)}`)
      .join('\n');

    // Build full WebSocket URL to ensure mobile standalone PWAs connect to the right host
    const wsUrl = getFullWebSocketUrl('/api/live', {
      voice,
      lang: language,
      memory: memoryContext || '',
      context: recentChatSlice,
    });

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      if (isCancelled) return;
      wsReadyRef.current = true;
    };

    ws.onmessage = (event) => {
      if (isCancelled) return;
      try {
        const data = JSON.parse(event.data);

        if (data.type === 'ready') {
          setStatus('listening');
          setNoticeMessage(null);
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
          const detail = data.errorDetail || data.message || 'Unknown server error';
          lastServerErrorRef.current = detail;
          setNoticeMessage(
            language === 'ar'
              ? `حدث تعذر في الاتصال: (${detail}). اضغط "إعادة المحاولة" للمتابعة.`
              : `Connection error: (${detail}). Tap Retry to reconnect.`
          );
          setStatus('listening');
        }
      } catch {
        // ignore parse error
      }
    };

    ws.onerror = (ev) => {
      if (isCancelled) return;
      const detail =
        lastServerErrorRef.current ||
        (language === 'ar' ? 'تعذّر فتح اتصال البث المباشر (WebSocket)' : 'WebSocket connection error');
      lastServerErrorRef.current = detail;
      setNoticeMessage(
        language === 'ar'
          ? `تعذّر الاتصال بالبث الصوتي المباشر: (${detail}). اضغط "إعادة المحاولة" للمتابعة.`
          : `Live voice stream connection error: (${detail}). Tap Retry to reconnect.`
      );
    };

    ws.onclose = (ev) => {
      if (isCancelled) return;
      wsReadyRef.current = false;
      if (ev.code !== 1000 && ev.code !== 1001 && statusRef.current !== 'connecting') {
        const detail = ev.reason ? `رمز ${ev.code}: ${ev.reason}` : `رمز إغلاق ${ev.code}`;
        lastServerErrorRef.current = detail;
      }
    };

    // Initialize Microphone with continuous streaming and client VAD
    async function initMicrophone() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setIsMicMuted(true);
        setStatus('muted');
        setNoticeMessage(
          language === 'ar'
            ? 'الميكروفون غير مدعوم في هذا المتصفح. يمكنك الكتابة في الخانة بالأسفل.'
            : 'Microphone is not supported in this browser. You can type below.'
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

        // ScriptProcessor with 2048 buffer (~42ms at 48kHz, ~130ms at 16kHz)
        const processor = micCtx.createScriptProcessor(2048, 1, 1);
        scriptProcessorRef.current = processor;

        // Silent sink to ensure mobile PWA doesn't throttle or pause the audio clock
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

          // Update orb level if user is speaking
          if (statusRef.current === 'listening' && !micMutedRef.current) {
            setLevel(Math.min(1, rms * 5.5));
          }

          // If mic is muted or assistant is actively speaking, don't stream
          if (micMutedRef.current || statusRef.current === 'speaking') {
            userSpeakingRef.current = false;
            return;
          }

          // If in "thinking" status, DO NOT keep streaming ambient room noise!
          // Streaming noise during "thinking" causes Gemini VAD to delay response!
          if (statusRef.current === 'thinking') {
            userSpeakingRef.current = false;
            return;
          }

          // Client-side Voice Activity Detection (VAD)
          if (rms > SPEECH_RMS_THRESHOLD) {
            userSpeakingRef.current = true;
            lastVoiceAtRef.current = now;

            // Stream audio chunk
            const resampled16k = resampleTo16k(inputData, micCtx.sampleRate);
            const base64Pcm = float32ToInt16Base64(resampled16k);

            if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && base64Pcm) {
              wsRef.current.send(JSON.stringify({ audio: base64Pcm }));
            }
          } else if (userSpeakingRef.current) {
            // User was speaking, now paused/silent
            // Buffer trailing silence for 400ms to avoid clipping word endings
            if (now - lastVoiceAtRef.current < 450) {
              const resampled16k = resampleTo16k(inputData, micCtx.sampleRate);
              const base64Pcm = float32ToInt16Base64(resampled16k);

              if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && base64Pcm) {
                wsRef.current.send(JSON.stringify({ audio: base64Pcm }));
              }
            } else {
              // Silence exceeded 450ms: mark turn end, stop streaming, and signal server!
              userSpeakingRef.current = false;
              setStatus('thinking');
              armWatchdog('vad turn_end');

              if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                wsRef.current.send(JSON.stringify({ type: 'turn_end' }));
              }
            }
          }
        };
      } catch (err) {
        console.warn('[initMicrophone] failed:', err);
        if (isCancelled) return;
        setIsMicMuted(true);
        setStatus('muted');
        const msg = err instanceof Error ? err.message : String(err);
        lastServerErrorRef.current = `Mic permission error: ${msg}`;
        setNoticeMessage(
          language === 'ar'
            ? 'يرجى السماح بصلاحية الميكروفون من إعدادات الهاتف لاستخدام المحادثة الصوتية، أو الكتابة بالأسفل.'
            : 'Please grant microphone permission in device settings or type below.'
        );
      }
    }

    initMicrophone();

    return () => {
      isCancelled = true;
      teardown();
    };
  }, [
    armWatchdog,
    clearWatchdog,
    isActive,
    language,
    memoryContext,
    playLiveAudioChunk,
    reconnectCount,
    stopAllPlayback,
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
    setStatus('thinking');
    stopAllPlayback();
    armWatchdog('handleTypedSubmit');

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'text', text }));
    } else {
      // Fallback: fetch turn-based endpoint with full server URL
      fetch(getFullServerUrl('/api/voice/turn'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          language,
          voice,
          memoryContext,
          history: historyRef.current.slice(-10),
        }),
      })
        .then((res) => res.json())
        .then((data) => {
          clearWatchdog();
          if (data.assistantText) {
            setAssistantTranscript(data.assistantText);
            onSyncVoiceTurnRef.current(text, data.assistantText);
            if (data.audioDataUrl && sharedAudioElRef.current) {
              const audio = sharedAudioElRef.current;
              audio.src = data.audioDataUrl;
              audio.playbackRate = speechRate;
              audio.muted = speakerMutedRef.current;
              audio.onplay = () => {
                setStatus('speaking');
                startSpeakingPulse();
              };
              audio.onended = () => {
                setStatus(micMutedRef.current ? 'muted' : 'listening');
                setLevel(0);
              };
              audio.onerror = () => {
                speakFallbackWithBrowser(data.assistantText);
              };
              audio.play().catch(() => {
                speakFallbackWithBrowser(data.assistantText);
              });
            } else {
              speakFallbackWithBrowser(data.assistantText);
            }
          } else {
            setNoticeMessage(
              language === 'ar'
                ? 'في ضغط دلوقتي، جرّب تاني بعد شوية'
                : 'Things are busy right now, please try again in a moment.'
            );
            setStatus('listening');
          }
        })
        .catch((err) => {
          clearWatchdog();
          const msg = err instanceof Error ? err.message : String(err);
          setNoticeMessage(
            language === 'ar'
              ? `تعذر استلام الرد: (${msg}). اضغط "إعادة المحاولة".`
              : `Failed to receive response: (${msg}). Tap Retry.`
          );
          setStatus('listening');
        });
    }
  };

  const handleManualRetry = () => {
    stopAllPlayback();
    unlockAudioContexts();
    setNoticeMessage(null);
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
          listening: 'أنا معاك، اتكلم براحتك',
          thinking: 'ثواني بفكر...',
          speaking: 'أحمد أبو النيل بيتكلم',
          muted: 'الميكروفون مكتوم — تقدر تكتب هنا برضه',
        }
      : {
          connecting: 'Preparing...',
          listening: 'Listening...',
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
      {/* Top Minimal Control Bar (NO voice dropdown, pure clean layout) */}
      <div className="flex w-full items-center justify-between gap-3 px-4 pt-1 sm:px-6">
        <div className="flex items-center gap-2">
          {/* Back to text chat (preserves same conversation & active voice call) */}
          <button
            type="button"
            onClick={onBackToChat}
            aria-label={language === 'ar' ? 'الرجوع للمحادثة الكتابية' : 'Back to text chat'}
            title={language === 'ar' ? 'الرجوع للمحادثة الكتابية' : 'Back to text chat'}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-900/90 text-zinc-200 transition-colors hover:bg-zinc-800 hover:text-white"
          >
            <MessageSquareText className="h-[18px] w-[18px]" />
          </button>

          {/* Assistant Speaker Volume Mute / Unmute */}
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

          {noticeMessage && (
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
        <div className="relative flex h-[280px] w-[280px] items-center justify-center sm:h-[320px] sm:w-[320px]">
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
            className="relative h-[200px] w-[200px] rounded-full transition-transform duration-150 ease-out focus:outline-none sm:h-[232px] sm:w-[232px]"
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

        <p className="mt-6 text-sm font-medium text-zinc-300">{statusText[status]}</p>

        {noticeMessage && (
          <div className="mt-3 max-w-md rounded-2xl bg-zinc-900/90 border border-zinc-800 px-4 py-2.5 text-center shadow-lg">
            <p className="text-xs leading-5 text-amber-200/90">{noticeMessage}</p>
            <button
              type="button"
              onClick={handleManualRetry}
              className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-purple-600 px-3.5 py-1 text-xs font-medium text-white transition hover:bg-purple-500"
            >
              <RotateCcw className="h-3 w-3" />
              <span>{language === 'ar' ? 'إعادة المحاولة الآن' : 'Retry now'}</span>
            </button>
          </div>
        )}

        {(userTranscript || assistantTranscript) && !noticeMessage && (
          <div className="mt-4 max-w-md space-y-1.5 px-2 text-center text-xs leading-5 text-zinc-400">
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

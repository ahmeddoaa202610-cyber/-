import { useCallback, useEffect, useRef, useState, type FormEvent, type MutableRefObject } from 'react';
import {
  ArrowUp,
  MessageSquareText,
  Mic,
  MicOff,
  Plus,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AppSettings, ChatMessage, Language } from '../types';
import { calculateRms } from '../utils/audioPcm';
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
  const [status, setStatus] = useState<LiveStatus>('listening');
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [level, setLevel] = useState(0);
  const [userTranscript, setUserTranscript] = useState('');
  const [assistantTranscript, setAssistantTranscript] = useState('');
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [typedInput, setTypedInput] = useState('');

  const turnRecorderRef = useRef<MediaRecorder | null>(null);
  const turnChunksRef = useRef<BlobPart[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const vadCtxRef = useRef<AudioContext | null>(null);
  const vadRafRef = useRef<number | null>(null);
  const pulseRafRef = useRef<number | null>(null);
  const speechDetectedRef = useRef(false);
  const speechStartedAtRef = useRef(0);
  const lastVoiceAtRef = useRef(0);
  const processingTurnRef = useRef(false);

  const micMutedRef = useRef(false);
  const speakerMutedRef = useRef(false);
  const statusRef = useRef<LiveStatus>('listening');
  const historyRef = useRef<ChatMessage[]>(history);
  const onSyncVoiceTurnRef = useRef(onSyncVoiceTurn);
  const startTurnCaptureRef = useRef<(() => void) | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const submitVoiceTurnRef = useRef<
    (payload: { audioBase64?: string; mimeType?: string; text?: string }) => Promise<void>
  >(async () => {});

  historyRef.current = history;
  onSyncVoiceTurnRef.current = onSyncVoiceTurn;

  useEffect(() => {
    micMutedRef.current = isMicMuted;
  }, [isMicMuted]);

  useEffect(() => {
    speakerMutedRef.current = isSpeakerMuted;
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

  const stopAllPlayback = useCallback(() => {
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
      try {
        audio.currentTime = 0;
      } catch {
        // ignore if unloaded
      }
    }
  }, [sharedAudioElRef]);

  const teardown = useCallback(() => {
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    stopAllPlayback();

    if (vadRafRef.current !== null) {
      cancelAnimationFrame(vadRafRef.current);
      vadRafRef.current = null;
    }
    if (turnRecorderRef.current && turnRecorderRef.current.state !== 'inactive') {
      try {
        turnRecorderRef.current.onstop = null;
        turnRecorderRef.current.stop();
      } catch {
        // ignore
      }
      turnRecorderRef.current = null;
    }
    if (vadCtxRef.current) {
      vadCtxRef.current.close().catch(() => {});
      vadCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    processingTurnRef.current = false;
    speechDetectedRef.current = false;
    startTurnCaptureRef.current = null;
  }, [stopAllPlayback]);

  const finishSpeakingTurn = useCallback(() => {
    if (pulseRafRef.current !== null) {
      cancelAnimationFrame(pulseRafRef.current);
      pulseRafRef.current = null;
    }
    processingTurnRef.current = false;
    setLevel(0);
    setStatus(micMutedRef.current ? 'muted' : 'listening');
    if (!micMutedRef.current) {
      startTurnCaptureRef.current?.();
    }
  }, []);

  const startSpeakingPulse = useCallback(() => {
    if (pulseRafRef.current !== null) {
      cancelAnimationFrame(pulseRafRef.current);
    }
    const tick = () => {
      if (statusRef.current !== 'speaking') return;
      setLevel(0.25 + Math.abs(Math.sin(performance.now() / 140)) * 0.55);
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
      utterance.onend = () => finishSpeakingTurn();
      utterance.onerror = () => finishSpeakingTurn();

      setStatus('speaking');
      startSpeakingPulse();
      window.speechSynthesis.speak(utterance);
      return true;
    },
    [finishSpeakingTurn, speechRate, startSpeakingPulse]
  );

  const submitVoiceTurn = useCallback(
    async (payload: { audioBase64?: string; mimeType?: string; text?: string }) => {
      if (processingTurnRef.current) return;
      processingTurnRef.current = true;
      setStatus('thinking');
      setNoticeMessage(null);
      setLevel(0.15);

      const controller = new AbortController();
      activeAbortRef.current = controller;

      try {
        const recentHistory = historyRef.current
          .filter((m) => !m.error && m.type === 'text' && m.content.trim().length > 0)
          .slice(-10)
          .map((m) => ({
            role: m.role,
            type: m.type,
            content: m.content,
          }));

        const res = await fetch('/api/voice/turn', {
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
        };

        if (data.silent) {
          finishSpeakingTurn();
          return;
        }

        if (data.userTranscript) setUserTranscript(data.userTranscript);
        if (data.assistantText) setAssistantTranscript(data.assistantText);
        if (data.userTranscript && data.assistantText) {
          onSyncVoiceTurnRef.current(data.userTranscript, data.assistantText);
        }

        if (!res.ok || !data.assistantText) {
          setNoticeMessage(
            language === 'ar'
              ? 'في ضغط دلوقتي، جرّب تاني بعد شوية'
              : 'Things are busy right now, please try again in a moment.'
          );
          finishSpeakingTurn();
          return;
        }

        if (data.audioDataUrl) {
          const audio = sharedAudioElRef.current || new Audio();
          sharedAudioElRef.current = audio;
          audio.muted = speakerMutedRef.current;
          audio.playbackRate = speechRate;
          audio.src = data.audioDataUrl;

          audio.onplay = () => {
            setStatus('speaking');
            startSpeakingPulse();
          };
          audio.onended = () => finishSpeakingTurn();
          audio.onerror = () => {
            if (!speakFallbackWithBrowser(data.assistantText || '')) {
              finishSpeakingTurn();
            }
          };

          try {
            await audio.play();
            return;
          } catch {
            if (speakFallbackWithBrowser(data.assistantText)) {
              return;
            }
            finishSpeakingTurn();
            return;
          }
        }

        if (!speakFallbackWithBrowser(data.assistantText)) {
          finishSpeakingTurn();
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setNoticeMessage(
          language === 'ar'
            ? 'في ضغط دلوقتي، جرّب تاني بعد شوية'
            : 'Things are busy right now, please try again in a moment.'
        );
        finishSpeakingTurn();
      } finally {
        if (activeAbortRef.current === controller) {
          activeAbortRef.current = null;
        }
      }
    },
    [
      finishSpeakingTurn,
      language,
      memoryContext,
      sharedAudioElRef,
      speakFallbackWithBrowser,
      speechRate,
      startSpeakingPulse,
      voice,
    ]
  );

  submitVoiceTurnRef.current = submitVoiceTurn;

  const teardownRef = useRef(teardown);
  teardownRef.current = teardown;

  useEffect(() => {
    if (!isActive) {
      teardownRef.current();
      return;
    }

    let cancelled = false;
    setStatus('connecting');
    setNoticeMessage(null);
    setUserTranscript('');
    setAssistantTranscript('');
    setIsMicMuted(false);
    setLevel(0);

    async function startVoiceTurnLoop() {
      const hasMicApi =
        typeof navigator !== 'undefined' &&
        Boolean(navigator.mediaDevices?.getUserMedia) &&
        typeof MediaRecorder !== 'undefined';

      if (!hasMicApi) {
        setIsMicMuted(true);
        setStatus('muted');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        mediaStreamRef.current = stream;

        const vadCtx = new AudioContext();
        vadCtxRef.current = vadCtx;
        if (vadCtx.state === 'suspended') await vadCtx.resume();
        const source = vadCtx.createMediaStreamSource(stream);
        const analyser = vadCtx.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        const timeData = new Float32Array(analyser.fftSize);

        const candidateMimes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', ''];
        const chosenMime =
          candidateMimes.find((m) => !m || MediaRecorder.isTypeSupported(m)) || '';

        const startCapture = () => {
          if (cancelled || micMutedRef.current || processingTurnRef.current) return;
          if (turnRecorderRef.current && turnRecorderRef.current.state !== 'inactive') return;

          const recorder = chosenMime
            ? new MediaRecorder(stream, { mimeType: chosenMime })
            : new MediaRecorder(stream);
          turnChunksRef.current = [];
          speechDetectedRef.current = false;
          speechStartedAtRef.current = 0;
          lastVoiceAtRef.current = 0;

          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
              turnChunksRef.current.push(ev.data);
            }
          };
          recorder.onstop = async () => {
            turnRecorderRef.current = null;
            if (cancelled || !speechDetectedRef.current) return;

            const blob = new Blob(turnChunksRef.current, {
              type: recorder.mimeType || 'audio/webm',
            });
            turnChunksRef.current = [];
            if (blob.size < 600) {
              if (!micMutedRef.current && !processingTurnRef.current) {
                startCapture();
              }
              return;
            }

            const dataUrl = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = () => reject(new Error('Failed to read recorded turn'));
              reader.readAsDataURL(blob);
            });
            const commaIdx = dataUrl.indexOf(',');
            const audioBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
            await submitVoiceTurnRef.current({
              audioBase64,
              mimeType: (recorder.mimeType || 'audio/webm').split(';')[0],
            });
          };

          turnRecorderRef.current = recorder;
          recorder.start(200);
        };

        startTurnCaptureRef.current = startCapture;
        setStatus('listening');
        startCapture();

        const monitorAudio = () => {
          if (cancelled) return;
          if (
            statusRef.current === 'listening' &&
            !micMutedRef.current &&
            !processingTurnRef.current
          ) {
            analyser.getFloatTimeDomainData(timeData);
            const rms = calculateRms(timeData);
            setLevel(Math.min(1, rms * 5));

            const now = performance.now();
            if (rms > 0.025) {
              if (!speechDetectedRef.current) {
                speechDetectedRef.current = true;
                speechStartedAtRef.current = now;
              }
              lastVoiceAtRef.current = now;
            } else if (
              speechDetectedRef.current &&
              now - speechStartedAtRef.current > 450 &&
              now - lastVoiceAtRef.current > 1200
            ) {
              if (turnRecorderRef.current && turnRecorderRef.current.state === 'recording') {
                turnRecorderRef.current.stop();
              }
            }
          }
          vadRafRef.current = requestAnimationFrame(monitorAudio);
        };
        vadRafRef.current = requestAnimationFrame(monitorAudio);
      } catch {
        if (cancelled) return;
        // Keep Voice Mode usable via text input and auto-played AI voice even if mic is unavailable/blocked
        setIsMicMuted(true);
        setStatus('muted');
      }
    }

    startVoiceTurnLoop();

    return () => {
      cancelled = true;
      teardownRef.current();
    };
  }, [isActive]);

  const handleTypedSubmit = (e: FormEvent) => {
    e.preventDefault();
    const text = typedInput.trim();
    if (!text) return;

    if (sharedAudioElRef.current && sharedAudioElRef.current.paused) {
      try {
        sharedAudioElRef.current.muted = true;
        sharedAudioElRef.current.play().catch(() => {});
      } catch {
        // ignore
      }
    }

    setUserTranscript(text);
    setTypedInput('');

    if (turnRecorderRef.current && turnRecorderRef.current.state === 'recording') {
      speechDetectedRef.current = false;
      try {
        turnRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    submitVoiceTurn({ text });
  };

  if (!isActive || !isVisible) return null;

  const orbScale =
    status === 'speaking'
      ? 1 + level * 0.2
      : status === 'listening'
        ? 1 + level * 0.1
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
      className="fixed inset-0 z-50 flex flex-col justify-between bg-black text-white overflow-hidden"
      style={{
        paddingTop: 'max(1rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))',
      }}
      role="dialog"
      aria-modal="true"
      aria-label={language === 'ar' ? 'المحادثة الصوتية المباشرة' : 'Live Voice Conversation'}
    >
      {/* Top Minimal Control Bar (NO voice dropdown) */}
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
                finishSpeakingTurn();
              }}
              aria-label={language === 'ar' ? 'مقاطعة الرد' : 'Interrupt response'}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-zinc-900/90 px-3.5 text-xs font-medium text-white transition-colors hover:bg-zinc-800"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>{language === 'ar' ? 'مقاطعة' : 'Stop'}</span>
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
              if (status === 'speaking') {
                stopAllPlayback();
                finishSpeakingTurn();
              } else if (
                status === 'listening' &&
                turnRecorderRef.current &&
                turnRecorderRef.current.state === 'recording'
              ) {
                speechDetectedRef.current = true;
                turnRecorderRef.current.stop();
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
          <p className="mt-3 max-w-md px-4 py-1 text-xs leading-5 text-zinc-300">
            {noticeMessage}
          </p>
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
              setIsMicMuted((prev) => {
                const next = !prev;
                if (status !== 'connecting') {
                  setStatus(next ? 'muted' : 'listening');
                }
                if (next && turnRecorderRef.current?.state === 'recording') {
                  speechDetectedRef.current = false;
                  try {
                    turnRecorderRef.current.stop();
                  } catch {
                    // ignore
                  }
                } else if (!next && !processingTurnRef.current) {
                  setTimeout(() => startTurnCaptureRef.current?.(), 50);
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

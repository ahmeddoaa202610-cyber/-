import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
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
import type { AppSettings, Language } from '../types';
import { base64Int16ToFloat32, calculateRms, float32ToInt16Base64 } from '../utils/audioPcm';

type LiveStatus = 'connecting' | 'listening' | 'thinking' | 'speaking' | 'muted' | 'error';

interface VoiceModeOverlayProps {
  /** Whether a live voice session is active (kept alive when minimized) */
  isActive: boolean;
  /** Whether the full-screen overlay is currently visible */
  isVisible: boolean;
  /** Switch back to the text chat while preserving the same conversation & voice session */
  onBackToChat: () => void;
  /** Fully end and tear down the voice call and return to the same chat */
  onEndCall: () => void;
  /** Send a typed message directly into the SAME active text conversation */
  onSendTextMessage: (text: string) => void;
  /** Trigger attaching a file/image into the same active conversation */
  onPickAttachment: () => void;
  language: Language;
  voice: AppSettings['geminiVoice'];
  onVoiceChange: (voice: AppSettings['geminiVoice']) => void;
  memoryContext?: string;
}

const VOICES: Array<AppSettings['geminiVoice']> = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'];

export function VoiceModeOverlay({
  isActive,
  isVisible,
  onBackToChat,
  onEndCall,
  onSendTextMessage,
  onPickAttachment,
  language,
  voice,
  onVoiceChange,
  memoryContext = '',
}: VoiceModeOverlayProps) {
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [level, setLevel] = useState(0);
  const [userTranscript, setUserTranscript] = useState('');
  const [assistantTranscript, setAssistantTranscript] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [typedInput, setTypedInput] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const outputGainRef = useRef<GainNode | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const nextStartTimeRef = useRef(0);
  const micMutedRef = useRef(false);
  const statusRef = useRef<LiveStatus>('connecting');
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    micMutedRef.current = isMicMuted;
  }, [isMicMuted]);

  useEffect(() => {
    if (outputGainRef.current && outputCtxRef.current) {
      outputGainRef.current.gain.setValueAtTime(
        isSpeakerMuted ? 0 : 1,
        outputCtxRef.current.currentTime
      );
    }
  }, [isSpeakerMuted]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const stopAllPlayback = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore already stopped nodes
      }
    }
    activeSourcesRef.current = [];
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }, []);

  const playPcmChunk = useCallback((base64: string) => {
    const ctx = outputCtxRef.current;
    const gain = outputGainRef.current;
    if (!ctx || !gain) return;

    const samples = base64Int16ToFloat32(base64);
    if (samples.length === 0) return;

    const rms = calculateRms(samples);
    setLevel(Math.min(1, rms * 3.8));

    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);

    const startAt = Math.max(ctx.currentTime + 0.02, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;
    activeSourcesRef.current.push(source);

    setStatus('speaking');

    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
      if (activeSourcesRef.current.length === 0 && statusRef.current === 'speaking') {
        setStatus(micMutedRef.current ? 'muted' : 'listening');
        setLevel(0);
      }
    };
  }, []);

  const teardown = useCallback(() => {
    stopAllPlayback();
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    outputGainRef.current = null;
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
  }, [stopAllPlayback]);

  cleanupRef.current = teardown;

  useEffect(() => {
    if (!isActive) {
      teardown();
      return;
    }

    let cancelled = false;
    setStatus('connecting');
    setErrorMessage(null);
    setUserTranscript('');
    setAssistantTranscript('');
    setIsMicMuted(false);
    setLevel(0);

    async function startLiveSession() {
      try {
        const outputCtx = new AudioContext({ sampleRate: 24000 });
        const gainNode = outputCtx.createGain();
        gainNode.gain.setValueAtTime(isSpeakerMuted ? 0 : 1, outputCtx.currentTime);
        gainNode.connect(outputCtx.destination);
        outputCtxRef.current = outputCtx;
        outputGainRef.current = gainNode;
        nextStartTimeRef.current = outputCtx.currentTime;
        if (outputCtx.state === 'suspended') {
          await outputCtx.resume();
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            sampleRate: 16000,
            echoCancellation: true,
            noiseSuppression: true,
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        mediaStreamRef.current = stream;

        const inputCtx = new AudioContext({ sampleRate: 16000 });
        inputCtxRef.current = inputCtx;
        if (inputCtx.state === 'suspended') {
          await inputCtx.resume();
        }

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const memoryQuery = memoryContext ? `&memory=${encodeURIComponent(memoryContext.slice(0, 600))}` : '';
        const wsUrl = `${protocol}//${window.location.host}/api/live?voice=${encodeURIComponent(
          voice
        )}&lang=${encodeURIComponent(language)}${memoryQuery}`;

        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onmessage = (event) => {
          if (cancelled) return;
          try {
            const msg = JSON.parse(event.data) as {
              type?: string;
              audio?: string;
              text?: string;
              message?: string;
            };

            if (msg.type === 'ready') {
              setStatus(micMutedRef.current ? 'muted' : 'listening');
            } else if (msg.type === 'input_transcript' && msg.text) {
              setUserTranscript(msg.text);
              if (statusRef.current !== 'speaking') {
                setStatus('thinking');
              }
            } else if (msg.type === 'output_transcript' && msg.text) {
              setAssistantTranscript((prev) => `${prev}${msg.text}`);
            } else if (msg.type === 'audio' && msg.audio) {
              playPcmChunk(msg.audio);
            } else if (msg.type === 'interrupted') {
              stopAllPlayback();
              setStatus(micMutedRef.current ? 'muted' : 'listening');
            } else if (msg.type === 'turn_complete') {
              if (activeSourcesRef.current.length === 0) {
                setStatus(micMutedRef.current ? 'muted' : 'listening');
                setLevel(0);
              }
            } else if (msg.type === 'error') {
              setErrorMessage(
                msg.message ||
                  (language === 'ar' ? 'حدث خطأ في الاتصال الصوتي.' : 'Live voice error.')
              );
              setStatus('error');
            }
          } catch {
            // ignore malformed frame
          }
        };

        ws.onerror = () => {
          if (!cancelled) {
            setErrorMessage(
              language === 'ar'
                ? 'تعذّر الاتصال بخادم المحادثة الصوتية المباشرة.'
                : 'Failed to connect to the live voice server.'
            );
            setStatus('error');
          }
        };

        ws.onclose = () => {
          if (!cancelled && statusRef.current !== 'error') {
            setStatus('muted');
          }
        };

        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (e) => {
          if (
            cancelled ||
            micMutedRef.current ||
            !wsRef.current ||
            wsRef.current.readyState !== WebSocket.OPEN
          ) {
            return;
          }
          const samples = e.inputBuffer.getChannelData(0);
          const rms = calculateRms(samples);
          if (statusRef.current !== 'speaking') {
            setLevel(Math.min(1, rms * 4.5));
          }
          const base64 = float32ToInt16Base64(samples);
          wsRef.current.send(JSON.stringify({ audio: base64 }));
        };

        source.connect(processor);
        processor.connect(inputCtx.destination);
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMessage(
          language === 'ar'
            ? msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('denied')
              ? 'يرجى السماح بصلاحية الميكروفون في المتصفح لبدء المحادثة الصوتية.'
              : `تعذّر تشغيل الميكروفون: ${msg}`
            : msg
        );
        setStatus('error');
      }
    }

    startLiveSession();

    return () => {
      cancelled = true;
      cleanupRef.current?.();
    };
    // Intentionally exclude isSpeakerMuted so toggling speaker never reconnects the call
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, language, voice, playPcmChunk, stopAllPlayback, teardown]);

  const handleTypedSubmit = (e: FormEvent) => {
    e.preventDefault();
    const text = typedInput.trim();
    if (!text) return;

    // 1. Add to the SAME active text conversation & trigger streaming response
    onSendTextMessage(text);

    // 2. Also forward to the live Gemini voice session when connected
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'text', text }));
    }

    setUserTranscript(text);
    setTypedInput('');
  };

  if (!isActive || !isVisible) return null;

  // Dynamic orb scale & glow intensity driven by real live audio amplitude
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
          ? 0.16
          : 0.28;

  const statusText: Record<LiveStatus, string> =
    language === 'ar'
      ? {
          connecting: 'جاري الاتصال...',
          listening: 'أنا معاك، اتكلم براحتك',
          thinking: 'ثواني بفكر...',
          speaking: 'أحمد أبو النيل بيتكلم',
          muted: 'الميكروفون مكتوم',
          error: 'الميكروفون غير متاح حالياً',
        }
      : {
          connecting: 'Connecting...',
          listening: 'Listening...',
          thinking: 'Thinking...',
          speaking: 'Speaking...',
          muted: 'Microphone muted',
          error: 'Microphone unavailable',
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
      {/* Top Minimal Control Bar */}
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
          {/* Interrupt button when assistant is actively speaking */}
          {status === 'speaking' && (
            <button
              type="button"
              onClick={() => {
                stopAllPlayback();
                setStatus(isMicMuted ? 'muted' : 'listening');
                setLevel(0);
              }}
              aria-label={language === 'ar' ? 'مقاطعة الرد' : 'Interrupt response'}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-zinc-900/90 px-3.5 text-xs font-medium text-white transition-colors hover:bg-zinc-800"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>{language === 'ar' ? 'مقاطعة' : 'Stop'}</span>
            </button>
          )}

          {/* Voice preset selector */}
          <select
            value={voice}
            onChange={(e) => onVoiceChange(e.target.value as AppSettings['geminiVoice'])}
            aria-label={language === 'ar' ? 'اختيار الصوت' : 'Select Voice'}
            className="h-10 rounded-full bg-zinc-900/90 px-3.5 text-xs font-medium text-zinc-200 outline-none transition-colors hover:bg-zinc-800"
          >
            {VOICES.map((v) => (
              <option key={v} value={v} className="bg-zinc-900 text-white">
                {v}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Center Luminous Pink / Purple / White Reactive Orb */}
      <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <div className="relative flex h-[280px] w-[280px] items-center justify-center sm:h-[320px] sm:w-[320px]">
          {/* Outer soft ambient glow */}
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

          {/* Primary luminous sphere */}
          <button
            type="button"
            onClick={() => {
              if (status === 'speaking') {
                stopAllPlayback();
                setStatus(isMicMuted ? 'muted' : 'listening');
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
            {/* Inner soft white cloud sheen */}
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

        {/* Minimal status label & live transcript */}
        <p className="mt-6 text-sm font-medium text-zinc-300">{statusText[status]}</p>

        {errorMessage && (
          <p className="mt-3 max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900/90 px-4 py-2 text-xs leading-5 text-zinc-300">
            {errorMessage}
          </p>
        )}

        {(userTranscript || assistantTranscript) && !errorMessage && (
          <div className="mt-4 max-w-md space-y-1.5 px-2 text-center text-xs leading-5 text-zinc-400">
            {userTranscript && <p className="truncate text-zinc-300">{userTranscript}</p>}
            {assistantTranscript && (
              <p className="line-clamp-2 text-pink-200/90">{assistantTranscript.slice(-180)}</p>
            )}
          </div>
        )}
      </div>

      {/* Bottom Dock: Rounded Input Pill ("اسأل أحمد أبو النيل" + "+" button) + Circular Mute + White End Call */}
      <div className="w-full px-3 pt-2 sm:px-5">
        <div className="mx-auto flex w-full max-w-lg items-center gap-2.5">
          {/* Rounded gray input pill with integrated "+" attachment button */}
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

          {/* Circular Microphone Mute / Unmute button */}
          <button
            type="button"
            onClick={() => {
              setIsMicMuted((prev) => {
                const next = !prev;
                if (status !== 'error' && status !== 'connecting') {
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
                ? 'bg-red-500/20 text-red-400 border border-red-500/40'
                : 'bg-zinc-800 text-white hover:bg-zinc-700'
            }`}
          >
            {isMicMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          </button>

          {/* White Circular End Call Button */}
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

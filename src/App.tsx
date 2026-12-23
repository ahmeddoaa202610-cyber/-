import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Equal,
  Moon,
  MoreVertical,
  Pause,
  PhoneOff,
  Play,
  Settings,
  Square,
  SquarePen,
  Sun,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  Attachment,
  ChatMessage,
  ComposerMode,
  Conversation,
  ImageAspectRatio,
} from './types';
import {
  DEFAULT_SETTINGS,
  addMessageToConversation,
  createConversation,
  deleteConversation,
  generateId,
  renameConversation,
  sanitizeConversationsForStorage,
  stripMarkdownForSpeech,
  takeNextStreamSlice,
} from './utils/chatLogic';
import { getStrings } from './utils/i18n';
import {
  EMPTY_MEMORY,
  buildMemoryPromptBlock,
  clearUserMemoryStorage,
  loadUserMemory,
  saveUserMemory,
  updateMemoryFromUserTurn,
  type UserMemory,
} from './utils/memory';
import {
  SILENT_WAV_DATA_URI,
  UNIFIED_VOICE_ID,
  formatPersonalVoiceMissingMessage,
  migrateVoiceSettings,
} from './utils/voiceProfile';
import { BrandLogo } from './components/BrandLogo';
import { Composer } from './components/Composer';
import { MessageItem, type SpeechStatus } from './components/MessageItem';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { VoiceModeOverlay } from './components/VoiceModeOverlay';

const STORAGE_CONVS_KEY = 'aan_ai_conversations_v1';
const STORAGE_SETTINGS_KEY = 'aan_ai_settings_v1';
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return migrateVoiceSettings(JSON.parse(raw), DEFAULT_SETTINGS);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function clearSavedConversations(): void {
  try {
    localStorage.removeItem(STORAGE_CONVS_KEY);
  } catch {
    // ignore
  }
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  // Start every fresh app launch with a clean empty chat (old messages cleared on exit/reopen),
  // while Long-Term Memory persists independently in aan_ai_memory_v1.
  const [conversations, setConversations] = useState<Conversation[]>(() => {
    clearSavedConversations();
    return [];
  });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [memory, setMemory] = useState<UserMemory>(loadUserMemory);

  const [input, setInput] = useState('');
  const [mode, setMode] = useState<ComposerMode>('chat');
  const [aspectRatio, setAspectRatio] = useState<ImageAspectRatio>('1:1');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [editingImage, setEditingImage] = useState<ChatMessage | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [voiceCallActive, setVoiceCallActive] = useState(false);
  const [voiceModeVisible, setVoiceModeVisible] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Voice & Speech state
  const [isRecording, setIsRecording] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [speechStatus, setSpeechStatus] = useState<SpeechStatus>('idle');
  const [personalVoiceReady, setPersonalVoiceReady] = useState(false);
  const [personalVoiceProvider, setPersonalVoiceProvider] = useState<
    'elevenlabs' | 'gemini-replicated' | 'none'
  >('none');

  const abortControllerRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const baseDictationRef = useRef('');

  const strings = useMemo(() => getStrings(settings.language), [settings.language]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? null,
    [conversations, activeId]
  );

  const totalMessages = useMemo(
    () => conversations.reduce((sum, c) => sum + c.messages.length, 0),
    [conversations]
  );

  // Sync theme, lang, and dir on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', settings.theme === 'dark');
    root.lang = settings.language;
    root.dir = settings.language === 'ar' ? 'rtl' : 'ltr';
  }, [settings.theme, settings.language]);

  // Persist settings
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage errors
    }
  }, [settings]);

  // Persist durable Long-Term Memory separately from chat transcripts
  useEffect(() => {
    saveUserMemory(memory);
  }, [memory]);

  // Clear active chat transcript on full app close/exit while keeping Long-Term Memory intact
  useEffect(() => {
    const handleExit = () => {
      clearSavedConversations();
    };
    window.addEventListener('pagehide', handleExit);
    window.addEventListener('beforeunload', handleExit);
    return () => {
      window.removeEventListener('pagehide', handleExit);
      window.removeEventListener('beforeunload', handleExit);
    };
  }, []);

  // Derive prompt memory context (without claiming non-existent prior chat sessions)
  const memoryContext = useMemo(
    () => buildMemoryPromptBlock(memory, settings.language),
    [memory, settings.language]
  );

  const welcomeSubtitle = strings.welcomeSubtitle;

  // Persist current-session conversations safely (cleared again on full app reopen)
  useEffect(() => {
    try {
      const sanitized = sanitizeConversationsForStorage(conversations);
      localStorage.setItem(STORAGE_CONVS_KEY, JSON.stringify(sanitized));
    } catch {
      // Quota exceeded (e.g. many large base64 images) - keep running in memory
    }
  }, [conversations]);

  // Auto-scroll when messages update
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeConversation?.messages.length, isBusy]);

  // Check server voice cloning capability on launch
  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setPersonalVoiceReady(Boolean(data.personalVoiceReady));
        if (
          data.personalVoiceProvider === 'elevenlabs' ||
          data.personalVoiceProvider === 'gemini-replicated'
        ) {
          setPersonalVoiceProvider(data.personalVoiceProvider);
        } else {
          setPersonalVoiceProvider('none');
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Stop any audio playback and mic streams on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      recognitionRef.current?.stop();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      recordingStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      audioElRef.current?.pause();
    };
  }, []);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const unlockMobileAudio = useCallback((): HTMLAudioElement | null => {
    if (typeof Audio === 'undefined') return null;
    if (!audioElRef.current) {
      audioElRef.current = new Audio();
      audioElRef.current.preload = 'auto';
    }
    const audio = audioElRef.current;
    try {
      audio.muted = true;
      audio.src = SILENT_WAV_DATA_URI;
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {});
      }
    } catch {
      // Ignore mobile unlock error outside gesture
    }
    return audio;
  }, []);

  const stopSpeech = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (audioElRef.current) {
      audioElRef.current.onplay = null;
      audioElRef.current.onpause = null;
      audioElRef.current.onended = null;
      audioElRef.current.onerror = null;
      audioElRef.current.pause();
      try {
        audioElRef.current.currentTime = 0;
      } catch {
        // ignore if media hasn't loaded yet
      }
    }
    setSpeakingMessageId(null);
    setSpeechStatus('idle');
  }, []);

  const speakWithBrowser = useCallback(
    (messageId: string, text: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        showNotice(strings.micUnsupported);
        return;
      }
      const cleaned = stripMarkdownForSpeech(text);
      if (!cleaned) return;

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleaned);
      const hasArabic = /[\u0600-\u06FF]/.test(cleaned);
      const targetLang = hasArabic ? 'ar' : 'en';
      utterance.lang = hasArabic ? 'ar-EG' : 'en-US';
      utterance.rate = settings.speechRate;

      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => v.lang.toLowerCase().startsWith(targetLang)) ||
        voices.find((v) => v.default);
      if (preferred) utterance.voice = preferred;

      utterance.onstart = () => {
        setSpeakingMessageId(messageId);
        setSpeechStatus('playing');
      };
      utterance.onpause = () => setSpeechStatus('paused');
      utterance.onresume = () => setSpeechStatus('playing');
      utterance.onend = () => {
        setSpeakingMessageId(null);
        setSpeechStatus('idle');
      };
      utterance.onerror = () => {
        setSpeakingMessageId(null);
        setSpeechStatus('idle');
      };

      setSpeakingMessageId(messageId);
      setSpeechStatus('playing');
      window.speechSynthesis.speak(utterance);
    },
    [settings.speechRate, showNotice, strings.micUnsupported]
  );

  const speakMessage = useCallback(
    async (message: ChatMessage) => {
      const text = message.content;
      if (!text.trim()) return;

      // Toggle pause/resume if clicking the currently active message
      if (speakingMessageId === message.id) {
        if (settings.voiceEngine === 'gemini' && audioElRef.current) {
          if (speechStatus === 'playing') {
            audioElRef.current.pause();
            setSpeechStatus('paused');
          } else if (speechStatus === 'paused') {
            await audioElRef.current.play();
            setSpeechStatus('playing');
          }
          return;
        }
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          if (speechStatus === 'playing') {
            window.speechSynthesis.pause();
            setSpeechStatus('paused');
          } else if (speechStatus === 'paused') {
            window.speechSynthesis.resume();
            setSpeechStatus('playing');
          }
          return;
        }
      }

      stopSpeech();

      if (settings.voiceEngine === 'gemini') {
        const cleaned = stripMarkdownForSpeech(text);
        if (!cleaned) return;
        const audio = unlockMobileAudio() || new Audio();
        audioElRef.current = audio;
        setSpeakingMessageId(message.id);
        setSpeechStatus('loading');
        try {
          const res = await fetch('/api/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: cleaned,
              language: /[\u0600-\u06FF]/.test(cleaned) ? 'ar' : 'en',
              voice: settings.geminiVoice,
            }),
          });
          const data = await res.json();
          if (!res.ok || !data.audioDataUrl) {
            // NEVER substitute a default/prebuilt/browser voice when personal voice is requested
            if (
              settings.geminiVoice === UNIFIED_VOICE_ID ||
              data.code === 'PERSONAL_VOICE_NOT_CONFIGURED'
            ) {
              setSpeakingMessageId(null);
              setSpeechStatus('idle');
              showNotice(
                data.error || formatPersonalVoiceMissingMessage(settings.language)
              );
              return;
            }
            setSpeakingMessageId(null);
            setSpeechStatus('idle');
            showNotice(
              data.error ||
                (settings.language === 'ar'
                  ? 'تعذّر توليد الصوت من الخادم حالياً.'
                  : 'Could not generate speech audio from the server.')
            );
            return;
          }

          audio.muted = false;
          audio.src = data.audioDataUrl;
          audio.playbackRate = settings.speechRate;
          audio.onplay = () => setSpeechStatus('playing');
          audio.onpause = () => {
            if (!audio.ended) setSpeechStatus('paused');
          };
          audio.onended = () => {
            setSpeakingMessageId(null);
            setSpeechStatus('idle');
          };
          audio.onerror = () => {
            setSpeakingMessageId(null);
            setSpeechStatus('idle');
            showNotice(
              settings.language === 'ar'
                ? 'تعذّر تشغيل الملف الصوتي على هذا الجهاز.'
                : 'Could not play the audio response on this device.'
            );
          };
          try {
            await audio.play();
          } catch (playErr) {
            const errName = playErr instanceof Error ? playErr.name : '';
            if (errName === 'NotAllowedError') {
              setSpeechStatus('paused');
            } else {
              setSpeakingMessageId(null);
              setSpeechStatus('idle');
              showNotice(
                settings.language === 'ar'
                  ? 'تعذّر تشغيل الصوت تلقائياً؛ اضغط تشغيل للمحاولة مرة أخرى.'
                  : 'Could not auto-play audio; tap play to retry.'
              );
            }
          }
        } catch {
          setSpeakingMessageId(null);
          setSpeechStatus('idle');
          showNotice(
            settings.language === 'ar'
              ? 'تعذّر الاتصال بخدمة الصوت على الخادم.'
              : 'Failed to reach the voice service.'
          );
        }
        return;
      }

      speakWithBrowser(message.id, text);
    },
    [
      settings.geminiVoice,
      settings.language,
      settings.speechRate,
      settings.voiceEngine,
      showNotice,
      speakWithBrowser,
      speakingMessageId,
      speechStatus,
      stopSpeech,
      unlockMobileAudio,
    ]
  );

  // Microphone toggle: universal MediaRecorder -> /api/stt (Gemini Transcribe) with SpeechRecognition fallback
  const toggleRecording = useCallback(async () => {
    if (isRecording) {
      recognitionRef.current?.stop();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      setIsRecording(false);
      return;
    }

    stopSpeech();
    setNotice(null);

    const hasMediaRecorder =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== 'undefined';

    if (hasMediaRecorder) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        recordingStreamRef.current = stream;

        const candidateMimes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', ''];
        const chosenMime =
          candidateMimes.find((m) => !m || MediaRecorder.isTypeSupported(m)) || '';
        const recorder = chosenMime
          ? new MediaRecorder(stream, { mimeType: chosenMime })
          : new MediaRecorder(stream);

        const chunks: BlobPart[] = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };

        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          recordingStreamRef.current = null;
          mediaRecorderRef.current = null;
          setIsRecording(false);

          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          if (blob.size < 400) return;

          try {
            const dataUrl = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = () => reject(new Error('Failed to read audio'));
              reader.readAsDataURL(blob);
            });
            const commaIdx = dataUrl.indexOf(',');
            const audioBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

            const sttRes = await fetch('/api/stt', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                audioBase64,
                mimeType: (recorder.mimeType || 'audio/webm').split(';')[0],
                language: settings.language,
              }),
            });
            const sttData = await sttRes.json();
            if (!sttRes.ok) {
              showNotice(
                sttData.error ||
                  (settings.language === 'ar'
                    ? 'تعذّر تحويل الصوت إلى نص.'
                    : 'Could not transcribe audio.')
              );
              return;
            }
            const transcript = String(sttData.transcript || '').trim();
            if (transcript) {
              setInput((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
            }
          } catch {
            showNotice(
              settings.language === 'ar'
                ? 'تعذّر إرسال التسجيل الصوتي لتحويله إلى نص.'
                : 'Failed to transcribe recorded audio.'
            );
          }
        };

        mediaRecorderRef.current = recorder;
        setIsRecording(true);
        recorder.start(250);
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (msg.includes('permission') || msg.includes('denied') || msg.includes('notallowed')) {
          setIsRecording(false);
          showNotice(
            settings.language === 'ar'
              ? 'يرجى السماح بصلاحية الميكروفون في المتصفح للتحدث.'
              : 'Please allow microphone access in your browser to dictate.'
          );
          return;
        }
        // Otherwise try Web Speech API fallback below
      }
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      showNotice(strings.micUnsupported);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = settings.language === 'ar' ? 'ar-EG' : 'en-US';
      rec.interimResults = true;
      rec.continuous = false;
      baseDictationRef.current = input.trim() ? `${input.trim()} ` : '';

      rec.onresult = (event) => {
        let interim = '';
        let finalText = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalText += transcript;
          } else {
            interim += transcript;
          }
        }
        if (finalText) {
          baseDictationRef.current += `${finalText} `;
        }
        setInput(`${baseDictationRef.current}${interim}`.trimStart());
      };

      rec.onerror = (e) => {
        setIsRecording(false);
        if (e?.error === 'not-allowed') {
          showNotice(
            settings.language === 'ar'
              ? 'يرجى السماح بصلاحية الميكروفون في المتصفح للتحدث.'
              : 'Please allow microphone access in your browser to dictate.'
          );
        }
      };
      rec.onend = () => {
        setIsRecording(false);
      };

      recognitionRef.current = rec;
      setIsRecording(true);
      rec.start();
    } catch {
      setIsRecording(false);
      showNotice(strings.micUnsupported);
    }
  }, [input, isRecording, settings.language, showNotice, stopSpeech, strings.micUnsupported]);

  const handleAddFiles = useCallback(
    async (files: FileList) => {
      const added: Attachment[] = [];

      for (const file of Array.from(files)) {
        if (file.size > MAX_FILE_BYTES) {
          showNotice(strings.fileTooLarge);
          continue;
        }

        const isImage = file.type.startsWith('image/');
        const isPdf = file.type === 'application/pdf';
        const isText =
          file.type.startsWith('text/') ||
          /\.(txt|md|csv|json|js|ts|tsx|jsx|py|html|css|sql|xml)$/i.test(file.name);

        if (!isImage && !isPdf && !isText) {
          showNotice(strings.unsupportedFile);
          continue;
        }

        if (isText) {
          const textContent = await file.text();
          added.push({
            id: generateId(),
            name: file.name,
            mimeType: file.type || 'text/plain',
            size: file.size,
            data: '',
            kind: 'text',
            textContent,
          });
        } else {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error('Failed to read file'));
            reader.readAsDataURL(file);
          });
          const commaIdx = dataUrl.indexOf(',');
          const rawBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
          added.push({
            id: generateId(),
            name: file.name,
            mimeType: file.type || (isPdf ? 'application/pdf' : 'image/png'),
            size: file.size,
            data: rawBase64,
            previewUrl: isImage ? dataUrl : undefined,
            kind: isImage ? 'image' : 'document',
          });
        }
      }

      if (added.length > 0) {
        setAttachments((prev) => [...prev, ...added]);
      }
    },
    [showNotice, strings.fileTooLarge, strings.unsupportedFile]
  );

  const handleNewChat = useCallback(() => {
    abortControllerRef.current?.abort();
    stopSpeech();
    setIsBusy(false);
    setActiveId(null);
    setAttachments([]);
    setEditingImage(null);
    setInput('');
    setNotice(null);
  }, [stopSpeech]);

  const handleStopGenerating = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsBusy(false);
    setConversations((prev) =>
      prev.map((c) => ({
        ...c,
        messages: c.messages.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)),
      }))
    );
  }, []);

  const ensureConversation = useCallback((): string => {
    if (activeId && conversations.some((c) => c.id === activeId)) {
      return activeId;
    }
    const created = createConversation(strings.newChat);
    setConversations((prev) => [created, ...prev]);
    setActiveId(created.id);
    return created.id;
  }, [activeId, conversations, strings.newChat]);

  const runChatStream = useCallback(
    async (convId: string, historyForServer: ChatMessage[], assistantMsgId: string) => {
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsBusy(true);

      let pendingBuffer = '';
      let displayedText = '';
      let streamFinished = false;
      let hadError = false;

      const updateAssistantContent = (text: string, stillStreaming = true) => {
        setConversations((prev) =>
          prev.map((c) =>
            c.id !== convId
              ? c
              : {
                  ...c,
                  updatedAt: Date.now(),
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId ? { ...m, content: text, isStreaming: stillStreaming } : m
                  ),
                }
          )
        );
      };

      const drainLoop = (async () => {
        while (!controller.signal.aborted && !hadError) {
          if (pendingBuffer.length > 0) {
            const { slice, rest } = takeNextStreamSlice(pendingBuffer);
            pendingBuffer = rest;
            displayedText += slice;
            updateAssistantContent(displayedText, true);
            await new Promise<void>((resolve) => setTimeout(resolve, 45));
            continue;
          }
          if (streamFinished) break;
          await new Promise<void>((resolve) => setTimeout(resolve, 20));
        }
      })();

      try {
        const res = await fetch('/api/chat/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            language: settings.language,
            customInstruction: settings.customInstruction,
            memoryContext: buildMemoryPromptBlock(memory, settings.language),
            messages: historyForServer.map((m) => ({
              role: m.role,
              type: m.type,
              content: m.content,
              attachments: m.attachments?.map((att) => ({
                name: att.name,
                mimeType: att.mimeType,
                data: att.data,
                kind: att.kind,
                textContent: att.textContent,
              })),
            })),
          }),
        });

        if (!res.ok) {
          hadError = true;
          throw new Error('SERVER_BUSY');
        }

        const reader = res.body?.getReader();
        if (!reader) {
          hadError = true;
          throw new Error('STREAM_UNAVAILABLE');
        }

        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            let eventName = 'message';
            let dataLine = '';
            for (const line of frame.split('\n')) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLine += line.slice(5).trim();
              }
            }
            if (!dataLine) continue;

            const payload = JSON.parse(dataLine) as { text?: string; message?: string };
            if (eventName === 'delta' && payload.text) {
              pendingBuffer += payload.text;
            } else if (eventName === 'error') {
              hadError = true;
              throw new Error('STREAM_ERROR');
            }
          }
        }

        streamFinished = true;
        await drainLoop;

        if (!controller.signal.aborted && !hadError) {
          updateAssistantContent(displayedText, false);
        }

        if (
          settings.autoSpeak &&
          displayedText.trim() &&
          !hadError &&
          !controller.signal.aborted &&
          (settings.voiceEngine === 'browser' ||
            settings.geminiVoice !== UNIFIED_VOICE_ID ||
            personalVoiceReady)
        ) {
          speakMessage({
            id: assistantMsgId,
            role: 'assistant',
            type: 'text',
            content: displayedText,
            createdAt: Date.now(),
          });
        }
      } catch (err) {
        streamFinished = true;
        if ((err as Error).name === 'AbortError') {
          return;
        }
        setConversations((prev) =>
          prev.map((c) =>
            c.id !== convId
              ? c
              : {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? { ...m, isStreaming: false, error: true, content: strings.busyRetryMessage }
                      : m
                  ),
                }
          )
        );
      } finally {
        streamFinished = true;
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setIsBusy(false);
      }
    },
    [
      memory,
      personalVoiceReady,
      settings.autoSpeak,
      settings.customInstruction,
      settings.geminiVoice,
      settings.language,
      settings.voiceEngine,
      speakMessage,
      strings.busyRetryMessage,
    ]
  );

  const runImageGeneration = useCallback(
    async (convId: string, prompt: string, ratio: ImageAspectRatio, sourceMsg?: ChatMessage | null) => {
      const assistantMsgId = generateId();
      const placeholder: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        type: 'image',
        content: prompt,
        imagePrompt: prompt,
        aspectRatio: ratio,
        createdAt: Date.now(),
        isStreaming: true,
      };

      setConversations((prev) => addMessageToConversation(prev, convId, placeholder, false));
      setIsBusy(true);

      let sourceImage: { data: string; mimeType: string } | undefined;
      if (sourceMsg?.imageUrl && sourceMsg.imageUrl.startsWith('data:')) {
        const commaIdx = sourceMsg.imageUrl.indexOf(',');
        if (commaIdx >= 0) {
          sourceImage = {
            data: sourceMsg.imageUrl.slice(commaIdx + 1),
            mimeType: sourceMsg.imageMimeType || 'image/png',
          };
        }
      }

      try {
        const res = await fetch('/api/images/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt,
            aspectRatio: ratio,
            sourceImage,
            language: settings.language,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.imageUrl) {
          throw new Error('IMAGE_GENERATION_BUSY');
        }

        setConversations((prev) =>
          prev.map((c) =>
            c.id !== convId
              ? c
              : {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? {
                          ...m,
                          isStreaming: false,
                          imageUrl: data.imageUrl,
                          imageMimeType: data.mimeType,
                          imagePrompt: data.prompt || prompt,
                          aspectRatio: data.aspectRatio || ratio,
                        }
                      : m
                  ),
                }
          )
        );
      } catch {
        setConversations((prev) =>
          prev.map((c) =>
            c.id !== convId
              ? c
              : {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? {
                          ...m,
                          type: 'text',
                          isStreaming: false,
                          error: true,
                          content: strings.busyRetryMessage,
                        }
                      : m
                  ),
                }
          )
        );
      } finally {
        setIsBusy(false);
      }
    },
    [settings.language, strings.busyRetryMessage]
  );

  const handleSubmit = useCallback(
    async (overridePrompt?: string) => {
      if (isBusy) return;
      const text = (overridePrompt ?? input).trim();
      if (!text && attachments.length === 0) return;

      if (isRecording) {
        recognitionRef.current?.stop();
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          try {
            mediaRecorderRef.current.stop();
          } catch {
            // ignore
          }
        }
        setIsRecording(false);
      }
      stopSpeech();
      if (settings.autoSpeak && personalVoiceReady) {
        unlockMobileAudio();
      }
      setNotice(null);

      const convId = ensureConversation();
      // Update durable Long-Term Memory immediately (independent of active chat transcript)
      if (text) {
        setMemory((prev) => {
          const next = updateMemoryFromUserTurn(prev, text);
          saveUserMemory(next);
          return next;
        });
      }
      const userMsg: ChatMessage = {
        id: generateId(),
        role: 'user',
        type: 'text',
        content: text,
        createdAt: Date.now(),
        attachments: mode === 'chat' && attachments.length > 0 ? [...attachments] : undefined,
      };

      const existingMessages = conversations.find((c) => c.id === convId)?.messages ?? [];
      const updatedHistory = [...existingMessages, userMsg];

      setConversations((prev) => addMessageToConversation(prev, convId, userMsg, true));
      if (overridePrompt === undefined) setInput('');
      setAttachments([]);

      if (mode === 'image') {
        const source = editingImage;
        setEditingImage(null);
        await runImageGeneration(convId, text, aspectRatio, source);
        return;
      }

      const assistantMsgId = generateId();
      const assistantPlaceholder: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        type: 'text',
        content: '',
        createdAt: Date.now(),
        isStreaming: true,
      };
      setConversations((prev) => addMessageToConversation(prev, convId, assistantPlaceholder, false));
      await runChatStream(convId, updatedHistory, assistantMsgId);
    },
    [
      aspectRatio,
      attachments,
      conversations,
      editingImage,
      ensureConversation,
      input,
      isBusy,
      isRecording,
      mode,
      runChatStream,
      runImageGeneration,
      stopSpeech,
      unlockMobileAudio,
      settings.autoSpeak,
      personalVoiceReady,
    ]
  );

  const handleSyncVoiceTurn = useCallback(
    (userText: string, assistantText: string) => {
      const cleanUser = userText.trim();
      const cleanAssistant = assistantText.trim();
      if (!cleanUser && !cleanAssistant) return;

      const convId = ensureConversation();
      if (cleanUser) {
        setMemory((prev) => {
          const next = updateMemoryFromUserTurn(prev, cleanUser);
          saveUserMemory(next);
          return next;
        });
      }

      const now = Date.now();
      const additions: ChatMessage[] = [];
      if (cleanUser) {
        additions.push({
          id: generateId(),
          role: 'user',
          type: 'text',
          content: cleanUser,
          createdAt: now,
        });
      }
      if (cleanAssistant) {
        additions.push({
          id: generateId(),
          role: 'assistant',
          type: 'text',
          content: cleanAssistant,
          createdAt: now + 1,
        });
      }

      setConversations((prev) => {
        let next = prev;
        for (const msg of additions) {
          next = addMessageToConversation(next, convId, msg, msg.role === 'user');
        }
        return next;
      });
    },
    [ensureConversation]
  );

  const handleRetryLast = useCallback(async () => {
    if (!activeConversation || isBusy) return;
    const msgs = [...activeConversation.messages];
    if (msgs.length === 0) return;

    // Remove trailing assistant message(s) so we retry the last user turn
    while (msgs.length > 0 && msgs[msgs.length - 1].role === 'assistant') {
      msgs.pop();
    }
    if (msgs.length === 0) return;

    stopSpeech();
    const assistantMsgId = generateId();
    const placeholder: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      type: 'text',
      content: '',
      createdAt: Date.now(),
      isStreaming: true,
    };

    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id
          ? { ...c, updatedAt: Date.now(), messages: [...msgs, placeholder] }
          : c
      )
    );
    await runChatStream(activeConversation.id, msgs, assistantMsgId);
  }, [activeConversation, isBusy, runChatStream, stopSpeech]);

  const handleEditImage = useCallback((message: ChatMessage) => {
    setMode('image');
    setEditingImage(message);
    if (message.aspectRatio) setAspectRatio(message.aspectRatio);
  }, []);

  const handleUploadImageToEdit = useCallback(
    async (file: File) => {
      if (file.size > MAX_FILE_BYTES) {
        showNotice(strings.fileTooLarge);
        return;
      }
      if (!file.type.startsWith('image/')) {
        showNotice(strings.unsupportedFile);
        return;
      }
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('Failed to read image'));
          reader.readAsDataURL(file);
        });
        setMode('image');
        setEditingImage({
          id: generateId(),
          role: 'assistant',
          type: 'image',
          content: file.name,
          imagePrompt: file.name,
          imageUrl: dataUrl,
          imageMimeType: file.type || 'image/png',
          aspectRatio,
          createdAt: Date.now(),
        });
      } catch {
        showNotice(strings.unsupportedFile);
      }
    },
    [aspectRatio, showNotice, strings.fileTooLarge, strings.unsupportedFile]
  );

  const handleRegenerateImage = useCallback(
    async (message: ChatMessage) => {
      if (!activeConversation || isBusy || !message.imagePrompt) return;
      await runImageGeneration(
        activeConversation.id,
        message.imagePrompt,
        message.aspectRatio || aspectRatio,
        null
      );
    },
    [activeConversation, aspectRatio, isBusy, runImageGeneration]
  );

  const handleMessageFeedback = useCallback(
    (messageId: string, feedback: 'like' | 'dislike' | null) => {
      if (!activeId) return;
      setConversations((prev) =>
        prev.map((c) =>
          c.id !== activeId
            ? c
            : {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === messageId ? { ...m, feedback } : m
                ),
              }
        )
      );
    },
    [activeId]
  );

  const handleDeleteMessage = useCallback(
    (messageId: string) => {
      if (!activeId) return;
      if (speakingMessageId === messageId) {
        stopSpeech();
      }
      setConversations((prev) =>
        prev.map((c) =>
          c.id !== activeId
            ? c
            : {
                ...c,
                updatedAt: Date.now(),
                messages: c.messages.filter((m) => m.id !== messageId),
              }
        )
      );
    },
    [activeId, speakingMessageId, stopSpeech]
  );

  const handleToggleActiveSpeech = useCallback(async () => {
    if (!speakingMessageId || !activeConversation) return;
    const msg = activeConversation.messages.find((m) => m.id === speakingMessageId);
    if (msg) {
      await speakMessage(msg);
    }
  }, [activeConversation, speakMessage, speakingMessageId]);

  const handleExportChats = useCallback(() => {
    const blob = new Blob([JSON.stringify(conversations, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ahmed-abou-el-nile-ai-chats-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [conversations]);

  const handleClearAllChats = useCallback(() => {
    stopSpeech();
    setConversations([]);
    setActiveId(null);
    clearSavedConversations();
    // Intentionally preserve Long-Term Memory when clearing chat history
  }, [stopSpeech]);

  const handleClearMemory = useCallback(() => {
    clearUserMemoryStorage();
    setMemory(EMPTY_MEMORY);
    showNotice(strings.memoryCleared);
  }, [showNotice, strings.memoryCleared]);

  const isEmpty = !activeConversation || activeConversation.messages.length === 0;
  const lastAssistantId = useMemo(() => {
    if (!activeConversation) return null;
    for (let i = activeConversation.messages.length - 1; i >= 0; i -= 1) {
      if (activeConversation.messages[i].role === 'assistant') {
        return activeConversation.messages[i].id;
      }
    }
    return null;
  }, [activeConversation]);

  const [isSplashLoading, setIsSplashLoading] = useState(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') return false;
    }
    return true;
  });
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const headerMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isSplashLoading) return;
    const timer = setTimeout(() => {
      setIsSplashLoading(false);
    }, 1200);
    return () => clearTimeout(timer);
  }, [isSplashLoading]);

  useEffect(() => {
    if (!headerMenuOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(e.target as Node)) {
        setHeaderMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [headerMenuOpen]);

  if (isSplashLoading) {
    return (
      <div
        data-testid="splash-screen"
        className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black"
      >
        <div className="flex flex-col items-center gap-6">
          <div className="flex h-24 w-24 items-center justify-center rounded-[24px] bg-white p-3 shadow-2xl">
            <BrandLogo variant="splash" className="h-16 w-16" />
          </div>
          <div
            role="status"
            aria-label={strings.thinking}
            className="h-7 w-7 animate-spin rounded-full border-2 border-zinc-800 border-t-purple-600"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-white text-zinc-900 dark:bg-black dark:text-zinc-100">
      {/* Sidebar */}
      <Sidebar
        conversations={conversations}
        activeId={activeId}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onSelect={(id) => {
          stopSpeech();
          setActiveId(id);
          setNotice(null);
        }}
        onNewChat={handleNewChat}
        onRename={(id, title) => setConversations((prev) => renameConversation(prev, id, title))}
        onDelete={(id) => {
          setConversations((prev) => deleteConversation(prev, id));
          if (activeId === id) setActiveId(null);
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        theme={settings.theme}
        onToggleTheme={() =>
          updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
        }
        strings={strings}
        displayName={settings.displayName}
      />

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col bg-white dark:bg-black">
        {/* Clean Header: Right (Circular Menu + Title), Left (Pill with New Chat + Three Dots) */}
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 bg-white/95 px-3 backdrop-blur-md dark:bg-black/95 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label={strings.sidebarOpen}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-zinc-100 text-zinc-700 transition-colors hover:bg-zinc-200 dark:border-zinc-800 dark:bg-[#1C1C22] dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Equal className="h-5 w-5" />
            </button>
            <h1 className="truncate text-base font-bold tracking-tight text-zinc-950 dark:text-white whitespace-nowrap">
              {strings.brandName}
            </h1>
          </div>

          <div className="relative flex shrink-0 items-center rounded-full border border-zinc-200 bg-zinc-100 p-0.5 dark:border-zinc-800 dark:bg-[#1C1C22]" ref={headerMenuRef}>
            <button
              type="button"
              onClick={handleNewChat}
              aria-label={strings.newChat}
              title={strings.newChat}
              className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-700 transition-colors hover:bg-zinc-200/80 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <SquarePen className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              onClick={() => setHeaderMenuOpen((prev) => !prev)}
              aria-label={strings.moreOptions}
              title={strings.moreOptions}
              aria-expanded={headerMenuOpen}
              aria-haspopup="menu"
              className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-700 transition-colors hover:bg-zinc-200/80 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <MoreVertical className="h-[18px] w-[18px]" />
            </button>
            {headerMenuOpen && (
              <div
                role="menu"
                className="absolute top-12 end-0 z-30 min-w-[180px] overflow-hidden rounded-2xl border border-zinc-200 bg-white py-1.5 shadow-xl text-zinc-800 dark:border-zinc-800 dark:bg-[#1C1C20] dark:text-zinc-200"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' });
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-start text-xs font-medium transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  {settings.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                  <span>{settings.theme === 'dark' ? strings.lightMode : strings.darkMode}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    setSettingsOpen(true);
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-start text-xs font-medium transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <Settings className="h-4 w-4" />
                  <span>{strings.settings}</span>
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Clean Chat Area (broken wallpaper and frame removed) */}
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-white dark:bg-black">

          {/* Minimized Live Voice Call Bar (Return to Voice Mode or End Call) */}
          {voiceCallActive && !voiceModeVisible && (
            <div className="relative z-10 mx-auto mt-2 flex w-full max-w-3xl items-center justify-between gap-3 px-4">
            <div className="flex w-full items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-200">
              <button
                type="button"
                onClick={() => setVoiceModeVisible(true)}
                className="inline-flex min-w-0 flex-1 items-center gap-2 font-medium hover:underline text-start"
              >
                <AudioLines className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span className="truncate">
                  {settings.language === 'ar'
                    ? 'العودة إلى المحادثة الصوتية'
                    : 'Return to Voice Conversation'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setVoiceCallActive(false);
                  setVoiceModeVisible(false);
                }}
                aria-label={settings.language === 'ar' ? 'إنهاء المكالمة الصوتية' : 'End voice call'}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-red-500 whitespace-nowrap"
              >
                <PhoneOff className="h-3.5 w-3.5" />
                <span>{settings.language === 'ar' ? 'إنهاء المكالمة' : 'End'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Inline Notice Banner */}
        {notice && (
          <div className="relative z-10 mx-auto mt-2 flex w-full max-w-3xl items-center justify-between gap-3 px-4">
            <div className="flex w-full items-center justify-between gap-3 rounded-xl border border-amber-300/70 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label={strings.cancel}
                className="shrink-0 rounded p-0.5 hover:bg-amber-200/60 dark:hover:bg-amber-900/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Main Viewport */}
        {isEmpty ? (
          <>
            <main className="relative z-10 flex-1 overflow-y-auto px-4 py-8">
              <div className="mx-auto flex w-full max-w-3xl flex-col items-center justify-center text-center min-h-full">
                <h2 className="text-balance text-2xl font-bold tracking-tight text-zinc-950 drop-shadow-sm dark:text-white sm:text-3xl">
                  {strings.welcomeTitle}
                </h2>
                <p className="mt-2.5 max-w-xl text-base leading-relaxed text-zinc-800 dark:text-zinc-200">
                  {welcomeSubtitle}
                </p>
              </div>
            </main>

            <div
              className="relative z-10 shrink-0 bg-white pt-1.5 dark:bg-black"
              style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
            >
              <Composer
                value={input}
                onChange={setInput}
                onSubmit={() => handleSubmit()}
                onStop={handleStopGenerating}
                isBusy={isBusy}
                mode={mode}
                onModeChange={(m) => {
                  setMode(m);
                  if (m === 'chat') setEditingImage(null);
                }}
                aspectRatio={aspectRatio}
                onAspectRatioChange={setAspectRatio}
                attachments={attachments}
                onAddFiles={handleAddFiles}
                onRemoveAttachment={(id) =>
                  setAttachments((prev) => prev.filter((a) => a.id !== id))
                }
                onUploadImageToEdit={handleUploadImageToEdit}
                isRecording={isRecording}
                onToggleRecording={toggleRecording}
                onOpenVoiceMode={() => {
                  stopSpeech();
                  setVoiceCallActive(true);
                  setVoiceModeVisible(true);
                }}
                editingImage={editingImage}
                onCancelEditImage={() => setEditingImage(null)}
                strings={strings}
              />
            </div>
          </>
        ) : (
          <>
            <main className="relative z-10 flex-1 overflow-y-auto">
              <div className="mx-auto w-full max-w-3xl py-4">
                {activeConversation.messages.map((msg) => (
                  <MessageItem
                    key={msg.id}
                    message={msg}
                    strings={strings}
                    speechStatus={speakingMessageId === msg.id ? speechStatus : 'idle'}
                    onSpeakToggle={speakMessage}
                    onFeedback={handleMessageFeedback}
                    onDeleteMessage={handleDeleteMessage}
                    onRetry={handleRetryLast}
                    onEditImage={handleEditImage}
                    onRegenerateImage={handleRegenerateImage}
                    isLastAssistant={msg.id === lastAssistantId}
                    isBusy={isBusy}
                  />
                ))}
                <div ref={messagesEndRef} className="h-4" />
              </div>
            </main>

            {/* Floating Audio Playback Indicator (shown while reading a reply aloud) */}
            {speakingMessageId && speechStatus !== 'idle' && (
              <div className="relative z-10 mx-auto mb-2 w-full max-w-3xl px-3 sm:px-4">
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center justify-between gap-3 rounded-2xl border border-purple-500/40 bg-white/95 px-3.5 py-2 shadow-lg backdrop-blur-md dark:border-purple-500/40 dark:bg-[#17171C]/95"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-purple-600/20 text-purple-700 dark:text-purple-300">
                      <Volume2
                        className={`h-4 w-4 ${speechStatus === 'playing' || speechStatus === 'loading' ? 'animate-pulse' : ''}`}
                      />
                    </span>
                    <span className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
                      {speechStatus === 'loading'
                        ? strings.preparingAudio
                        : speechStatus === 'paused'
                          ? strings.speechPaused
                          : strings.readingAloud}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {speechStatus !== 'loading' && (
                      <button
                        type="button"
                        onClick={handleToggleActiveSpeech}
                        aria-label={speechStatus === 'playing' ? strings.pauseSpeech : strings.resumeSpeech}
                        title={speechStatus === 'playing' ? strings.pauseSpeech : strings.resumeSpeech}
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-purple-600 text-white transition-colors hover:bg-purple-500"
                      >
                        {speechStatus === 'playing' ? (
                          <Pause className="h-3.5 w-3.5" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={stopSpeech}
                      aria-label={strings.stopSpeech}
                      title={strings.stopSpeech}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-200 text-zinc-800 transition-colors hover:bg-red-500 hover:text-white dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-red-600 dark:hover:text-white"
                    >
                      <Square className="h-3 w-3 fill-current" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div
              className="relative z-10 shrink-0 bg-white pt-1.5 dark:bg-black"
              style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
            >
              <Composer
                value={input}
                onChange={setInput}
                onSubmit={() => handleSubmit()}
                onStop={handleStopGenerating}
                isBusy={isBusy}
                mode={mode}
                onModeChange={(m) => {
                  setMode(m);
                  if (m === 'chat') setEditingImage(null);
                }}
                aspectRatio={aspectRatio}
                onAspectRatioChange={setAspectRatio}
                attachments={attachments}
                onAddFiles={handleAddFiles}
                onRemoveAttachment={(id) =>
                  setAttachments((prev) => prev.filter((a) => a.id !== id))
                }
                onUploadImageToEdit={handleUploadImageToEdit}
                isRecording={isRecording}
                onToggleRecording={toggleRecording}
                onOpenVoiceMode={() => {
                  stopSpeech();
                  setVoiceCallActive(true);
                  setVoiceModeVisible(true);
                }}
                editingImage={editingImage}
                onCancelEditImage={() => setEditingImage(null)}
                strings={strings}
              />
            </div>
          </>
        )}
        </div>
      </div>

      {/* Settings Modal */}
      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={updateSettings}
        conversationsCount={conversations.length}
        messagesCount={totalMessages}
        onExportChats={handleExportChats}
        onClearAllChats={handleClearAllChats}
        memory={memory}
        onClearMemory={handleClearMemory}
        strings={strings}
      />

      {/* Real-Time Voice Mode (Face-to-Face with Personal Cloned Voice or Gemini Live) */}
      <VoiceModeOverlay
        isActive={voiceCallActive}
        isVisible={voiceModeVisible}
        onBackToChat={() => setVoiceModeVisible(false)}
        onEndCall={() => {
          setVoiceCallActive(false);
          setVoiceModeVisible(false);
        }}
        onSendTextMessage={(text) => {
          handleSubmit(text);
        }}
        onSyncVoiceTurn={handleSyncVoiceTurn}
        onPickAttachment={() => {
          setVoiceModeVisible(false);
        }}
        language={settings.language}
        voice={settings.geminiVoice}
        onVoiceChange={(geminiVoice) => updateSettings({ geminiVoice })}
        memoryContext={memoryContext}
        personalVoiceReady={personalVoiceReady}
        personalVoiceProvider={personalVoiceProvider}
        history={activeConversation?.messages ?? []}
      />
    </div>
  );
}

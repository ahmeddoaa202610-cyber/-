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
import { onAuthStateChanged, signOut, updateProfile, type User } from 'firebase/auth';
import {
  clearAllConversationsInFirestore,
  clearUserMemoryInFirestore,
  deleteConversationInFirestore,
  deleteMessageInFirestore,
  loadConversationMessagesFromFirestore,
  loadOrCreateUserProfile,
  loadUserConversationsFromFirestore,
  loadUserMemoryFromFirestore,
  renameConversationInFirestore,
  saveUserMemoryToFirestore,
  saveUserSettingsToFirestore,
  syncConversationToFirestore,
  updateMessageFeedbackInFirestore,
} from './services/userFirestore';
import { auth } from './firebase';
import { AuthGate } from './components/AuthGate';
import {
  DEFAULT_SETTINGS,
  addMessageToConversation,
  createConversation,
  deleteConversation,
  generateId,
  renameConversation,
  stripMarkdownForSpeech,
  takeNextStreamSlice,
} from './utils/chatLogic';
import { getStrings } from './utils/i18n';
import {
  EMPTY_MEMORY,
  buildMemoryPromptBlock,
  updateMemoryFromUserTurn,
  type UserMemory,
} from './utils/memory';
import { SILENT_WAV_DATA_URI } from './utils/voiceProfile';
import { getFullServerUrl } from './utils/apiConfig';
import { AHMED_AVATAR_URL, BrandLogo, preloadCoreBrandAssets } from './components/BrandLogo';
import { Composer } from './components/Composer';
import { MessageItem, type SpeechStatus } from './components/MessageItem';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { VoiceModeOverlay } from './components/VoiceModeOverlay';

const LEGACY_STORAGE_KEYS = [
  'aan_ai_conversations_v1',
  'aan_ai_settings_v1',
  'aan_ai_memory_v1',
];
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

function clearLegacyLocalStorage(): void {
  try {
    for (const key of LEGACY_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userDataLoading, setUserDataLoading] = useState(false);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [memory, setMemory] = useState<UserMemory>(EMPTY_MEMORY);
  const [isTestingVoice, setIsTestingVoice] = useState(false);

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

  const abortControllerRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUnlockedRef = useRef(false);
  const speechStatusRef = useRef<SpeechStatus>('idle');
  const scrollContainerRef = useRef<HTMLElement>(null);
  const shouldAutoScrollRef = useRef(true);
  const scrollRafRef = useRef<number | null>(null);
  const prevMsgCountRef = useRef(0);
  const baseDictationRef = useRef('');

  const authEpochRef = useRef(0);
  const knownCreatedConvIdsRef = useRef<Set<string>>(new Set());
  const loadedConvIdsRef = useRef<Set<string>>(new Set());
  const knownSavedMsgFingerprintsRef = useRef<Map<string, string>>(new Map());
  const pendingSettingsSaveRef = useRef(false);
  const pendingMemorySaveRef = useRef(false);
  const settingsSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const memorySyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const convSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  speechStatusRef.current = speechStatus;

  const strings = useMemo(() => getStrings(settings.language), [settings.language]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? null,
    [conversations, activeId]
  );

  const totalMessages = useMemo(
    () => conversations.reduce((sum, c) => sum + c.messages.length, 0),
    [conversations]
  );

  // Clear legacy cross-user localStorage keys once at startup
  useEffect(() => {
    clearLegacyLocalStorage();
  }, []);

  // Firebase Auth Readiness Gate & per-user Firestore hydration
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      authEpochRef.current += 1;
      const epoch = authEpochRef.current;

      if (settingsSyncTimerRef.current) clearTimeout(settingsSyncTimerRef.current);
      if (memorySyncTimerRef.current) clearTimeout(memorySyncTimerRef.current);
      if (convSyncTimerRef.current) clearTimeout(convSyncTimerRef.current);
      pendingSettingsSaveRef.current = false;
      pendingMemorySaveRef.current = false;
      knownCreatedConvIdsRef.current.clear();
      loadedConvIdsRef.current.clear();
      knownSavedMsgFingerprintsRef.current.clear();

      if (!user) {
        setFirebaseUser(null);
        setSettings(DEFAULT_SETTINGS);
        setConversations([]);
        setActiveId(null);
        setMemory(EMPTY_MEMORY);
        setSettingsOpen(false);
        setSidebarOpen(false);
        setVoiceCallActive(false);
        setVoiceModeVisible(false);
        setUserDataLoading(false);
        setAuthReady(true);
        return;
      }

      setFirebaseUser(user);
      setUserDataLoading(true);

      try {
        const profileSettings = await loadOrCreateUserProfile(user, DEFAULT_SETTINGS);
        if (authEpochRef.current !== epoch) return;

        const [loadedMemory, loadedConvs] = await Promise.all([
          loadUserMemoryFromFirestore(user.uid),
          loadUserConversationsFromFirestore(user.uid),
        ]);

        if (authEpochRef.current !== epoch) return;

        for (const c of loadedConvs) {
          knownCreatedConvIdsRef.current.add(c.id);
        }

        setSettings(profileSettings);
        setMemory(loadedMemory);
        setConversations(profileSettings.saveChatHistory ? loadedConvs : []);
        setActiveId(null);
      } catch (err) {
        if (authEpochRef.current !== epoch) return;
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      } finally {
        if (authEpochRef.current === epoch) {
          setUserDataLoading(false);
          setAuthReady(true);
        }
      }
    });

    return () => unsubscribe();
  }, []);

  // Lazily load messages when selecting an existing Firestore conversation
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid || !activeId) return;
    if (loadedConvIdsRef.current.has(activeId)) return;

    let cancelled = false;
    loadConversationMessagesFromFirestore(uid, activeId)
      .then((msgs) => {
        if (cancelled) return;
        loadedConvIdsRef.current.add(activeId);
        for (const m of msgs) {
          const fp = `${m.content.length}:${m.type}:${m.feedback || ''}:${m.error ? 1 : 0}:${m.imageUrl ? m.imageUrl.length : 0}`;
          knownSavedMsgFingerprintsRef.current.set(`${activeId}:${m.id}`, fp);
        }
        setConversations((prev) =>
          prev.map((c) => (c.id === activeId ? { ...c, messages: msgs } : c))
        );
      })
      .catch((err) => {
        if (!cancelled) {
          setFatalError(err instanceof Error ? err : new Error(String(err)));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeId, firebaseUser?.uid]);

  // Sync theme, lang, and dir on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', settings.theme === 'dark');
    root.lang = settings.language;
    root.dir = settings.language === 'ar' ? 'rtl' : 'ltr';
  }, [settings.theme, settings.language]);

  // Debounced per-user Settings sync to Firestore
  useEffect(() => {
    if (!authReady || !firebaseUser || !pendingSettingsSaveRef.current) return;
    if (settingsSyncTimerRef.current) clearTimeout(settingsSyncTimerRef.current);

    settingsSyncTimerRef.current = setTimeout(() => {
      pendingSettingsSaveRef.current = false;
      saveUserSettingsToFirestore(firebaseUser, settings).catch((err) => {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      });
      const trimmedName = settings.displayName.trim();
      if (trimmedName && trimmedName !== (firebaseUser.displayName || '').trim()) {
        updateProfile(firebaseUser, { displayName: trimmedName }).catch(() => {});
      }
    }, 600);

    return () => {
      if (settingsSyncTimerRef.current) clearTimeout(settingsSyncTimerRef.current);
    };
  }, [authReady, firebaseUser, settings]);

  // Debounced per-user Memory sync to Firestore
  useEffect(() => {
    if (!authReady || !firebaseUser || !pendingMemorySaveRef.current) return;
    if (memorySyncTimerRef.current) clearTimeout(memorySyncTimerRef.current);

    memorySyncTimerRef.current = setTimeout(() => {
      pendingMemorySaveRef.current = false;
      saveUserMemoryToFirestore(firebaseUser.uid, memory).catch((err) => {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      });
    }, 600);

    return () => {
      if (memorySyncTimerRef.current) clearTimeout(memorySyncTimerRef.current);
    };
  }, [authReady, firebaseUser, memory]);

  // Derive prompt memory context only when Memory feature is enabled
  const memoryContext = useMemo(
    () => (settings.memoryEnabled ? buildMemoryPromptBlock(memory, settings.language) : ''),
    [memory, settings.language, settings.memoryEnabled]
  );

  const welcomeSubtitle = strings.welcomeSubtitle;

  // Persist completed user/assistant conversations to Firestore per-user when idle
  useEffect(() => {
    if (!authReady || !firebaseUser || isBusy || !settings.saveChatHistory) return;
    if (conversations.length === 0) return;

    if (convSyncTimerRef.current) clearTimeout(convSyncTimerRef.current);
    convSyncTimerRef.current = setTimeout(() => {
      const syncAll = async () => {
        for (const conv of conversations) {
          if (conv.messages.length === 0) continue;
          if (conv.messages.some((m) => m.isStreaming)) continue;
          await syncConversationToFirestore(
            firebaseUser.uid,
            conv,
            knownCreatedConvIdsRef.current,
            knownSavedMsgFingerprintsRef.current
          );
        }
      };
      syncAll().catch((err) => {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      });
    }, 350);

    return () => {
      if (convSyncTimerRef.current) clearTimeout(convSyncTimerRef.current);
    };
  }, [authReady, conversations, firebaseUser, isBusy, settings.saveChatHistory]);

  const handleChatScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distFromBottom < 120;
  }, []);

  const lastMessageContent =
    activeConversation?.messages[activeConversation.messages.length - 1]?.content ?? '';
  const activeMsgCount = activeConversation?.messages.length ?? 0;

  // Jitter-free smart auto-scroll that respects manual user scrolling
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) {
      prevMsgCountRef.current = activeMsgCount;
      return;
    }

    if (activeMsgCount !== prevMsgCountRef.current) {
      prevMsgCountRef.current = activeMsgCount;
      shouldAutoScrollRef.current = true;
    }

    if (!shouldAutoScrollRef.current) return;
    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
    }
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const target = scrollContainerRef.current;
      if (target && shouldAutoScrollRef.current) {
        target.scrollTop = target.scrollHeight;
      }
    });
  }, [activeMsgCount, lastMessageContent, isBusy]);

  // Preload and pre-decode avatar & logo assets immediately at startup
  useEffect(() => {
    preloadCoreBrandAssets();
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
    pendingSettingsSaveRef.current = true;
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const unlockMobileAudio = useCallback((): HTMLAudioElement | null => {
    if (typeof Audio === 'undefined') return null;
    if (!audioElRef.current) {
      audioElRef.current = new Audio();
      audioElRef.current.preload = 'auto';
    }
    const audio = audioElRef.current;

    // If a real reply was blocked earlier waiting for user gesture, resume it immediately
    if (
      speechStatusRef.current === 'paused' &&
      audio.src &&
      audio.src !== SILENT_WAV_DATA_URI
    ) {
      audio.muted = false;
      audio
        .play()
        .then(() => {
          audioUnlockedRef.current = true;
          setSpeechStatus('playing');
        })
        .catch(() => {});
      return audio;
    }

    // Never hijack or overwrite an actively playing real TTS audio track
    if (
      audioUnlockedRef.current &&
      audio.src &&
      audio.src !== SILENT_WAV_DATA_URI &&
      !audio.paused &&
      !audio.ended
    ) {
      return audio;
    }

    try {
      audio.muted = true;
      audio.src = SILENT_WAV_DATA_URI;
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          audioUnlockedRef.current = true;
          audio.pause();
        }).catch(() => {});
      }
    } catch {
      // Ignore mobile unlock error outside gesture
    }

    // Also warm Web Audio once inside user gesture
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const buf = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
        setTimeout(() => ctx.close().catch(() => {}), 80);
      }
    } catch {
      // ignore
    }

    audioUnlockedRef.current = true;
    return audio;
  }, []);

  // Permanently unlock audio on the user's very first touch / pointer / key gesture
  useEffect(() => {
    const onFirstTouch = () => {
      unlockMobileAudio();
    };
    window.addEventListener('pointerdown', onFirstTouch, { once: true, capture: true });
    window.addEventListener('touchstart', onFirstTouch, { once: true, capture: true });
    window.addEventListener('keydown', onFirstTouch, { once: true, capture: true });
    return () => {
      window.removeEventListener('pointerdown', onFirstTouch, { capture: true });
      window.removeEventListener('touchstart', onFirstTouch, { capture: true });
      window.removeEventListener('keydown', onFirstTouch, { capture: true });
    };
  }, [unlockMobileAudio]);

  const playUiChime = useCallback(() => {
    if (!settings.soundEffectsEnabled || !audioUnlockedRef.current) return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.04, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.16);
      setTimeout(() => ctx.close().catch(() => {}), 220);
    } catch {
      // ignore
    }
  }, [settings.soundEffectsEnabled]);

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
    [settings.speechRate]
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
          const res = await fetch(getFullServerUrl('/api/tts'), {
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
            speakWithBrowser(message.id, text);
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
            speakWithBrowser(message.id, text);
          };
          try {
            await audio.play();
          } catch (playErr) {
            const errName = playErr instanceof Error ? playErr.name : '';
            if (errName === 'NotAllowedError') {
              setSpeechStatus('paused');
            } else {
              speakWithBrowser(message.id, text);
            }
          }
        } catch {
          speakWithBrowser(message.id, text);
        }
        return;
      }

      speakWithBrowser(message.id, text);
    },
    [
      settings.geminiVoice,
      settings.speechRate,
      settings.voiceEngine,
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

            const sttRes = await fetch(getFullServerUrl('/api/stt'), {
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
    loadedConvIdsRef.current.add(created.id);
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
        const res = await fetch(getFullServerUrl('/api/chat/stream'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            language: settings.language,
            personality: settings.assistantPersonality,
            customInstruction: settings.customInstruction,
            memoryContext: settings.memoryEnabled
              ? buildMemoryPromptBlock(memory, settings.language)
              : '',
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
          displayedText.trim() &&
          !hadError &&
          !controller.signal.aborted
        ) {
          playUiChime();
          if (
            settings.notificationsEnabled &&
            typeof document !== 'undefined' &&
            document.hidden &&
            typeof Notification !== 'undefined' &&
            Notification.permission === 'granted'
          ) {
            try {
              new Notification(strings.brandName, {
                body: stripMarkdownForSpeech(displayedText).slice(0, 120),
                icon: '/icon-192.png',
              });
            } catch {
              // ignore notification errors
            }
          }
          if (settings.autoSpeak) {
            speakMessage({
              id: assistantMsgId,
              role: 'assistant',
              type: 'text',
              content: displayedText,
              createdAt: Date.now(),
            });
          }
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
      playUiChime,
      settings.assistantPersonality,
      settings.autoSpeak,
      settings.customInstruction,
      settings.language,
      settings.memoryEnabled,
      settings.notificationsEnabled,
      speakMessage,
      strings.brandName,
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
        const res = await fetch(getFullServerUrl('/api/images/generate'), {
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
      if (settings.autoSpeak) {
        unlockMobileAudio();
      }
      setNotice(null);

      const convId = ensureConversation();
      // Update durable Long-Term Memory only when Memory setting is enabled
      if (text && settings.memoryEnabled) {
        pendingMemorySaveRef.current = true;
        setMemory((prev) => updateMemoryFromUserTurn(prev, text));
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
      settings.memoryEnabled,
    ]
  );

  const handleSyncVoiceTurn = useCallback(
    (userText: string, assistantText: string) => {
      const cleanUser = userText.trim();
      const cleanAssistant = assistantText.trim();
      if (!cleanUser && !cleanAssistant) return;

      const convId = ensureConversation();
      if (cleanUser && settings.memoryEnabled) {
        pendingMemorySaveRef.current = true;
        setMemory((prev) => updateMemoryFromUserTurn(prev, cleanUser));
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
    [ensureConversation, settings.memoryEnabled]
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
    if (settings.autoSpeak) {
      unlockMobileAudio();
    }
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
  }, [activeConversation, isBusy, runChatStream, settings.autoSpeak, stopSpeech, unlockMobileAudio]);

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
      if (
        firebaseUser &&
        knownSavedMsgFingerprintsRef.current.has(`${activeId}:${messageId}`)
      ) {
        updateMessageFeedbackInFirestore(firebaseUser.uid, activeId, messageId, feedback).catch(
          () => {}
        );
      }
    },
    [activeId, firebaseUser]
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
      if (
        firebaseUser &&
        knownSavedMsgFingerprintsRef.current.has(`${activeId}:${messageId}`)
      ) {
        knownSavedMsgFingerprintsRef.current.delete(`${activeId}:${messageId}`);
        deleteMessageInFirestore(firebaseUser.uid, activeId, messageId).catch(() => {});
      }
    },
    [activeId, firebaseUser, speakingMessageId, stopSpeech]
  );

  const handleToggleActiveSpeech = useCallback(async () => {
    if (!speakingMessageId || !activeConversation) return;
    const msg = activeConversation.messages.find((m) => m.id === speakingMessageId);
    if (msg) {
      await speakMessage(msg);
    }
  }, [activeConversation, speakMessage, speakingMessageId]);

  const handleExportChats = useCallback(async () => {
    let exportList = conversations;
    if (firebaseUser) {
      exportList = await Promise.all(
        conversations.map(async (conv) => {
          if (loadedConvIdsRef.current.has(conv.id)) return conv;
          try {
            const msgs = await loadConversationMessagesFromFirestore(firebaseUser.uid, conv.id);
            loadedConvIdsRef.current.add(conv.id);
            return { ...conv, messages: msgs };
          } catch {
            return conv;
          }
        })
      );
      setConversations(exportList);
    }

    const blob = new Blob([JSON.stringify(exportList, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ahmed-abou-el-nile-ai-chats-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [conversations, firebaseUser]);

  const handleClearAllChats = useCallback(() => {
    stopSpeech();
    setConversations([]);
    setActiveId(null);
    knownCreatedConvIdsRef.current.clear();
    loadedConvIdsRef.current.clear();
    knownSavedMsgFingerprintsRef.current.clear();
    if (firebaseUser) {
      clearAllConversationsInFirestore(firebaseUser.uid).catch((err) => {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      });
    }
    // Intentionally preserve Long-Term Memory when clearing chat history
  }, [firebaseUser, stopSpeech]);

  const handleClearMemory = useCallback(() => {
    pendingMemorySaveRef.current = false;
    setMemory(EMPTY_MEMORY);
    if (firebaseUser) {
      clearUserMemoryInFirestore(firebaseUser.uid).catch((err) => {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      });
    }
    showNotice(strings.memoryCleared);
  }, [firebaseUser, showNotice, strings.memoryCleared]);

  const handleRemoveMemoryPreference = useCallback((index: number) => {
    pendingMemorySaveRef.current = true;
    setMemory((prev) => ({
      ...prev,
      preferences: prev.preferences.filter((_, idx) => idx !== index),
      updatedAt: Date.now(),
    }));
  }, []);

  const handleTestVoice = useCallback(async () => {
    unlockMobileAudio();
    setIsTestingVoice(true);
    try {
      await speakMessage({
        id: '__settings_voice_test__',
        role: 'assistant',
        type: 'text',
        content: strings.testVoiceSample,
        createdAt: Date.now(),
      });
    } finally {
      setIsTestingVoice(false);
    }
  }, [speakMessage, strings.testVoiceSample, unlockMobileAudio]);

  const handleLogout = useCallback(async () => {
    if (settingsSyncTimerRef.current) clearTimeout(settingsSyncTimerRef.current);
    if (memorySyncTimerRef.current) clearTimeout(memorySyncTimerRef.current);
    if (convSyncTimerRef.current) clearTimeout(convSyncTimerRef.current);
    pendingSettingsSaveRef.current = false;
    pendingMemorySaveRef.current = false;

    stopSpeech();
    setVoiceCallActive(false);
    setVoiceModeVisible(false);
    setSettingsOpen(false);
    setSidebarOpen(false);
    setConversations([]);
    setActiveId(null);
    setMemory(EMPTY_MEMORY);
    knownCreatedConvIdsRef.current.clear();
    loadedConvIdsRef.current.clear();
    knownSavedMsgFingerprintsRef.current.clear();
    clearLegacyLocalStorage();

    await signOut(auth);
  }, [stopSpeech]);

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

  if (fatalError) {
    throw fatalError;
  }

  if (isSplashLoading || !authReady || userDataLoading) {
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
            className="h-7 w-7 animate-spin rounded-full border-2 border-white/25 border-t-sky-400"
          />
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <AuthGate language={settings.language} onAudioUnlock={unlockMobileAudio} />;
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
        onRename={(id, title) => {
          setConversations((prev) => renameConversation(prev, id, title));
          if (firebaseUser && knownCreatedConvIdsRef.current.has(id)) {
            renameConversationInFirestore(firebaseUser.uid, id, title).catch(() => {});
          }
        }}
        onDelete={(id) => {
          setConversations((prev) => deleteConversation(prev, id));
          if (activeId === id) setActiveId(null);
          if (firebaseUser && knownCreatedConvIdsRef.current.has(id)) {
            knownCreatedConvIdsRef.current.delete(id);
            loadedConvIdsRef.current.delete(id);
            deleteConversationInFirestore(firebaseUser.uid, id).catch(() => {});
          }
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        theme={settings.theme}
        onToggleTheme={() =>
          updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
        }
        strings={strings}
        displayName={settings.displayName || firebaseUser.displayName || firebaseUser.email || ''}
      />

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col bg-white dark:bg-black">
        {/* Clean Header: White buttons with dark icons & dark text */}
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-2 bg-white/95 px-3 backdrop-blur-md dark:bg-black/95 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label={strings.sidebarOpen}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
            >
              <Equal className="h-5 w-5" />
            </button>
            <h1 className="truncate text-base font-bold tracking-tight text-zinc-950 dark:text-white whitespace-nowrap">
              {strings.brandName}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <PWAInstallButton language={settings.language} />
            <div className="relative flex shrink-0 items-center gap-1 rounded-full border border-zinc-200 bg-white/90 p-0.5 shadow-xs" ref={headerMenuRef}>
            <button
              type="button"
              onClick={handleNewChat}
              aria-label={strings.newChat}
              title={strings.newChat}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-zinc-900 transition-colors hover:bg-zinc-100"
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
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-zinc-900 transition-colors hover:bg-zinc-100"
            >
              <MoreVertical className="h-[18px] w-[18px]" />
            </button>
            {headerMenuOpen && (
              <div
                role="menu"
                className="absolute top-12 end-0 z-30 min-w-[180px] overflow-hidden rounded-2xl border border-zinc-200 bg-white py-1.5 shadow-xl text-zinc-900"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' });
                  }}
                  className="flex w-full items-center gap-2.5 bg-white px-3.5 py-2 text-start text-xs font-medium text-zinc-900 transition-colors hover:bg-zinc-100"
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
                  className="flex w-full items-center gap-2.5 bg-white px-3.5 py-2 text-start text-xs font-medium text-zinc-900 transition-colors hover:bg-zinc-100"
                >
                  <Settings className="h-4 w-4" />
                  <span>{strings.settings}</span>
                </button>
              </div>
            )}
            </div>
          </div>
        </header>

        {/* Chat Area with Fixed Full-Area Background Photo + 60% Dark Scrim */}
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-black">
          <div
            aria-hidden="true"
            data-testid="chat-background"
            className="pointer-events-none absolute inset-0 z-0 overflow-hidden select-none"
          >
            <img
              src={AHMED_AVATAR_URL}
              alt=""
              loading="eager"
              decoding="sync"
              fetchPriority="high"
              className="h-full w-full object-cover object-[50%_20%]"
            />
            <div className="absolute inset-0 bg-black/60" />
          </div>

          {/* Minimized Live Voice Call Bar (Return to Voice Mode or End Call) */}
          {voiceCallActive && !voiceModeVisible && (
            <div className="relative z-10 mx-auto mt-2 flex w-full max-w-3xl items-center justify-between gap-3 px-4">
            <div className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-sky-400/50 bg-sky-950/60 px-3 py-2 text-xs text-white backdrop-blur-md">
              <button
                type="button"
                onClick={() => setVoiceModeVisible(true)}
                className="inline-flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 font-semibold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 text-start"
              >
                <AudioLines className="h-4 w-4 shrink-0 text-sky-700" />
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
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 shadow-xs transition-colors hover:bg-red-50 whitespace-nowrap"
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
                className="shrink-0 rounded-full border border-zinc-200 bg-white p-1 text-zinc-900 hover:bg-zinc-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Main Viewport */}
        {isEmpty ? (
          <>
            <main className="relative z-10 flex-1 overflow-y-auto px-4 py-8">
              <div className="mx-auto flex w-full max-w-3xl flex-col items-center justify-center text-center min-h-full">
                <h2 className="text-balance text-2xl font-bold tracking-tight text-white drop-shadow-sm sm:text-3xl">
                  {strings.welcomeTitle}
                </h2>
                <p className="mt-2.5 max-w-xl text-base leading-relaxed text-zinc-200 drop-shadow-sm">
                  {welcomeSubtitle}
                </p>
              </div>
            </main>

            <div
              className="relative z-10 shrink-0 bg-transparent pt-1.5"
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
                  unlockMobileAudio();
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
            <main
              ref={scrollContainerRef}
              onScroll={handleChatScroll}
              className="chat-scroll-region relative z-10 flex-1 overflow-y-auto"
            >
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
                <div className="h-4" />
              </div>
            </main>

            {/* Floating Audio Playback Indicator (shown while reading a reply aloud) */}
            {speakingMessageId && speechStatus !== 'idle' && (
              <div className="relative z-10 mx-auto mb-2 w-full max-w-3xl px-3 sm:px-4">
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center justify-between gap-3 rounded-2xl border border-sky-400/50 bg-white/95 px-3.5 py-2 shadow-lg backdrop-blur-md dark:border-sky-500/40 dark:bg-[#17171C]/95"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-zinc-900 shadow-xs"
                      style={{
                        background:
                          'linear-gradient(135deg, #ffffff 0%, #bae6fd 35%, #38bdf8 70%, #2563eb 100%)',
                      }}
                    >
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
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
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
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-zinc-200 bg-white text-red-700 shadow-xs transition-colors hover:bg-red-50"
                    >
                      <Square className="h-3 w-3 fill-current" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div
              className="relative z-10 shrink-0 bg-transparent pt-1.5"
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
                  unlockMobileAudio();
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

      {/* Full Chat-App Settings Page */}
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
        onRemoveMemoryPreference={handleRemoveMemoryPreference}
        onClearMemory={handleClearMemory}
        onTestVoice={handleTestVoice}
        isTestingVoice={isTestingVoice}
        onLogout={handleLogout}
        strings={strings}
      />

      {/* Voice Mode using standard Gemini AI voice with first-tap audio unlock & lip-sync portrait */}
      <VoiceModeOverlay
        isActive={voiceCallActive}
        isVisible={voiceModeVisible}
        onBackToChat={() => setVoiceModeVisible(false)}
        onEndCall={() => {
          setVoiceCallActive(false);
          setVoiceModeVisible(false);
        }}
        onSyncVoiceTurn={handleSyncVoiceTurn}
        onPickAttachment={() => {
          setVoiceModeVisible(false);
        }}
        language={settings.language}
        voice={settings.geminiVoice}
        speechRate={settings.speechRate}
        personality={settings.assistantPersonality}
        customInstruction={settings.customInstruction}
        memoryContext={memoryContext}
        history={activeConversation?.messages ?? []}
        sharedAudioElRef={audioElRef}
      />

      <OfflineIndicator language={settings.language} />
    </div>
  );
}

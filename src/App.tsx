import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Equal,
  Moon,
  MoreVertical,
  PhoneOff,
  Settings,
  SquarePen,
  Sun,
  Video,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  Attachment,
  ChatMessage,
  ComposerMode,
  Conversation,
  ImageAspectRatio,
  VideoResultItem,
  VideoSearchLinks,
  VoicePresetId,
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
import {
  formatServerErrorWithStatus,
  uploadAudioForAnalysis,
  validateAudioAnalysisFile,
  type AudioUploadPreparedResult,
} from './utils/audioAnalysis';
import { clearLegacyAuthStorage } from './utils/authCleanup';
import { getStrings } from './utils/i18n';
import {
  buildMemoryPromptBlock,
  clearUserMemoryStorage,
  loadUserMemory,
  saveUserMemory,
  updateMemoryFromUserTurn,
  type UserMemory,
} from './utils/memory';
import {
  DEFAULT_VOICE_PRESET,
  SILENT_WAV_DATA_URI,
  VOICE_PREFERENCE_STORAGE_KEY,
  getVoicePreset,
  isSupportedVoicePreset,
  loadSavedVoicePreference,
  migrateVoiceSettings,
  saveVoicePreference,
} from './utils/voiceProfile';
import { getFullServerUrl } from './utils/apiConfig';
import { getDeviceHeaders, getOrCreateDeviceId, isStandalonePwa } from './utils/deviceId';
import { getOrCreateClientId, resizeImageDataUrlForFlux } from './utils/imageResize';
import {
  attachmentToSourceMessage,
  detectChatImageIntent,
  findLatestImageInMessages,
} from './utils/imageIntent';
import { parseVideoCommand } from './utils/videoIntent';
import {
  DEFAULT_DUCK_VOLUME,
  buildMusicContextForGemini,
  computeDuckVolume,
  parseAlexaMusicCommand,
  resolveVolumeCommandBase,
  type AlexaMusicCommand,
} from './utils/musicController';
import {
  deriveHandsFreeState,
  isStopHandsFreePhrase,
  shouldGateHandsFreeMic,
} from './utils/handsFreeVoice';
import { useMusicEngine, type MusicExecutionOutcome } from './hooks/useMusicEngine';
import { AHMED_AVATAR_URL, BrandLogo, preloadCoreBrandAssets } from './components/BrandLogo';
import { Composer } from './components/Composer';
import { MessageItem, type SpeechStatus } from './components/MessageItem';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SettingsModal } from './components/SettingsModal';
import { MetaConnectModal } from './components/MetaConnectModal';
import { Sidebar } from './components/Sidebar';
import { VoiceModeOverlay } from './components/VoiceModeOverlay';
import { TopAudioPlayerBar } from './components/TopAudioPlayerBar';
import { FloatingMusicPlayer } from './components/FloatingMusicPlayer';
import { loadSavedMetaConnections, saveMetaConnections, type MetaAccountConnection, type MetaProviderId } from './utils/metaIntegration';
import { estimateSpeechDurationSeconds } from './utils/audioPlayerState';

const CONVERSATIONS_STORAGE_KEY = 'aan_ai_conversations_v1';
const SETTINGS_STORAGE_KEY = 'aan_ai_settings_v1';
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
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function loadLocalSettings(): AppSettings {
  try {
    const rawSavedPref = localStorage.getItem(VOICE_PREFERENCE_STORAGE_KEY);
    const hasSavedPref = isSupportedVoicePreset(rawSavedPref);
    const savedPref = loadSavedVoicePreference();
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      const preset = getVoicePreset(hasSavedPref ? savedPref : DEFAULT_VOICE_PRESET);
      return {
        ...DEFAULT_SETTINGS,
        voicePreset: preset.id,
        geminiVoice: preset.geminiVoice,
        isSignedOut: false,
      };
    }
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const migrated = migrateVoiceSettings(
      { ...DEFAULT_SETTINGS, ...parsed, isSignedOut: false },
      DEFAULT_SETTINGS
    );
    if (hasSavedPref) {
      const preset = getVoicePreset(savedPref);
      migrated.voicePreset = preset.id;
      migrated.geminiVoice = preset.geminiVoice;
    } else {
      const preset = getVoicePreset(migrated.voicePreset ?? DEFAULT_VOICE_PRESET);
      migrated.voicePreset = preset.id;
      migrated.geminiVoice = preset.geminiVoice;
    }
    return migrated;
  } catch {
    return { ...DEFAULT_SETTINGS, isSignedOut: false };
  }
}

function loadLocalConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(CONVERSATIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((c): c is Conversation => Boolean(c && typeof c.id === 'string' && Array.isArray(c.messages)))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(loadLocalSettings);
  const [conversations, setConversations] = useState<Conversation[]>(() =>
    loadLocalSettings().saveChatHistory ? loadLocalConversations() : []
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [memory, setMemory] = useState<UserMemory>(loadUserMemory);
  const [previewingVoiceId, setPreviewingVoiceId] = useState<VoicePresetId | null>(null);
  const [voiceSelectionError, setVoiceSelectionError] = useState<string | null>(null);

  const [input, setInput] = useState('');
  const [mode, setMode] = useState<ComposerMode>('chat');
  const [aspectRatio, setAspectRatio] = useState<ImageAspectRatio>('1:1');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [deepThink, setDeepThink] = useState(false);
  const [editingImage, setEditingImage] = useState<ChatMessage | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [metaConnectModalOpen, setMetaConnectModalOpen] = useState(false);
  const [metaConnections, setMetaConnections] = useState<Record<MetaProviderId, MetaAccountConnection>>(loadSavedMetaConnections);
  const [voiceCallActive, setVoiceCallActive] = useState(false);
  const [voiceModeVisible, setVoiceModeVisible] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [globalAnnouncement, setGlobalAnnouncement] = useState<string>('');
  const [dismissedAnnouncement, setDismissedAnnouncement] = useState<string | null>(null);

  const handleUpdateMetaConnection = (providerId: MetaProviderId, patch: Partial<MetaAccountConnection>) => {
    setMetaConnections((prev) => {
      const next = {
        ...prev,
        [providerId]: { ...prev[providerId], ...patch },
      };
      saveMetaConnections(next);
      return next;
    });
  };

  // Voice & Speech state
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribingMic, setIsTranscribingMic] = useState(false);
  const [voiceOverlayDucking, setVoiceOverlayDucking] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [speechStatus, setSpeechStatus] = useState<SpeechStatus>('idle');
  const [speechCurrentTimeSec, setSpeechCurrentTimeSec] = useState(0);
  const [speechDurationSec, setSpeechDurationSec] = useState(0);

  // Unified Floating Mini Music Engine (shared across Chat & Voice Mode)
  const musicEngine = useMusicEngine(settings.language);
  const musicEngineRef = useRef(musicEngine);
  musicEngineRef.current = musicEngine;

  // Continuous "أحمد، اسمعني" Hands-Free Listening state
  const [handsFreeActive, setHandsFreeActive] = useState(false);
  const [handsFreeInterim, setHandsFreeInterim] = useState('');
  const [handsFreeProcessing, setHandsFreeProcessing] = useState(false);
  const [handsFreeMicSpeaking, setHandsFreeMicSpeaking] = useState(false);
  const [handsFreeStartupDuck, setHandsFreeStartupDuck] = useState(false);
  const [handsFreeRestartTick, setHandsFreeRestartTick] = useState(0);
  const [handsFreeError, setHandsFreeError] = useState(false);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const abortControllerRef = useRef<AbortController | null>(null);
  const ttsAbortControllerRef = useRef<AbortController | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewGenIdRef = useRef(0);
  const speechProgressTimerRef = useRef<number | null>(null);
  const browserSpeechTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechGenerationIdRef = useRef(0);
  const lastSpeechEndedAtRef = useRef(0);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const handsFreeRecRef = useRef<SpeechRecognitionLike | null>(null);
  const handsFreeRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handsFreeStartupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handsFreeProcessingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const preDuckVolumeRef = useRef<number | null>(null);
  const duckRestoreTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shouldDuckMusicRef = useRef(false);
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
  const audioUploadsRef = useRef<
    Map<
      string,
      {
        file: File;
        abortController: AbortController;
        promise: Promise<AudioUploadPreparedResult | null>;
      }
    >
  >(new Map());
  const audioInlineCacheRef = useRef<Map<string, { data: string; mimeType: string }>>(new Map());
  const handleSubmitRef = useRef<
    (overridePrompt?: string, options?: { autoSpeakReply?: boolean }) => Promise<void>
  >(async () => {});
  const handleMusicCommandTextRef = useRef<
    (text: string, source: 'voice' | 'typed' | 'chat') => Promise<boolean>
  >(async () => false);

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

  // Clear ONLY legacy auth sessions (localStorage + IndexedDB) on startup without touching conversations
  useEffect(() => {
    void clearLegacyAuthStorage();
  }, []);

  // Check if device registration should be ignored (bots, webdriver, AI Studio preview)
  const shouldIgnoreDeviceRegistration = () => {
    if (typeof window === 'undefined') return true;
    if (typeof navigator !== 'undefined' && navigator.webdriver) return true;
    const ua = (navigator.userAgent || '').toLowerCase();
    const botKeywords = [
      'bot',
      'crawler',
      'spider',
      'headless',
      'lighthouse',
      'phantom',
      'selenium',
      'puppeteer',
      'playwright',
      'preview',
      'aistudio',
      'google-structured-data-testing-tool',
      'pingdom',
      'gtmetrix',
    ];
    if (botKeywords.some((kw) => ua.includes(kw))) return true;
    try {
      const hostname = window.location.hostname || '';
      if (hostname.includes('ais-') || hostname.includes('googleusercontent') || hostname.includes('run.app')) {
        return true;
      }
    } catch {}
    return false;
  };

  // Fetch public settings gracefully on startup without registering device
  useEffect(() => {
    let active = true;
    const fetchPublicSettings = async () => {
      try {
        const res = await fetch(getFullServerUrl('/api/admin?action=heartbeat'), {
          method: 'GET',
        });
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as {
          settings?: { announcement?: string };
        } | null;
        if (!active || !data) return;
        if (typeof data.settings?.announcement === 'string') {
          setGlobalAnnouncement(data.settings.announcement.trim());
        }
      } catch {}
    };
    void fetchPublicSettings();
    return () => {
      active = false;
    };
  }, []);

  const hasInteractedRef = useRef(false);
  const triggerDeviceHeartbeat = useCallback(async () => {
    if (shouldIgnoreDeviceRegistration()) return;
    try {
      const res = await fetch(getFullServerUrl('/api/admin?action=heartbeat'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getDeviceHeaders(),
        },
        body: JSON.stringify({
          deviceId: getOrCreateDeviceId(),
          installed: isStandalonePwa(),
        }),
      });
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as {
        settings?: { announcement?: string };
        device?: { blocked?: boolean } | null;
      } | null;
      if (!data) return;
      if (typeof data.settings?.announcement === 'string') {
        setGlobalAnnouncement(data.settings.announcement.trim());
      }
      if (data.device?.blocked) {
        setNotice(
          settings.language === 'ar'
            ? 'تم إيقاف هذا الجهاز من قِبل الإدارة.'
            : 'This device has been blocked by the administrator.'
        );
      }
    } catch {}
  }, [settings.language]);

  const recordInteraction = useCallback(() => {
    if (!hasInteractedRef.current) {
      hasInteractedRef.current = true;
      void triggerDeviceHeartbeat();
    }
  }, [triggerDeviceHeartbeat]);

  useEffect(() => {
    if (shouldIgnoreDeviceRegistration()) return;
    let timer: ReturnType<typeof setInterval> | null = null;

    const sendIfVisible = () => {
      if (document.visibilityState === 'visible' && hasInteractedRef.current) {
        void triggerDeviceHeartbeat();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        sendIfVisible();
        if (!timer) {
          timer = setInterval(sendIfVisible, 60000);
        }
      } else {
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    if (document.visibilityState === 'visible' && hasInteractedRef.current) {
      timer = setInterval(sendIfVisible, 60000);
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (timer) clearInterval(timer);
    };
  }, [triggerDeviceHeartbeat]);

  // Sync theme, lang, and dir on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', settings.theme === 'dark');
    root.lang = settings.language;
    root.dir = settings.language === 'ar' ? 'rtl' : 'ltr';
  }, [settings.theme, settings.language]);

  // Persist settings locally
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ ...settings, isSignedOut: false }));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  // Persist memory locally
  useEffect(() => {
    saveUserMemory(memory);
  }, [memory]);

  // Derive prompt memory context only when Memory feature is enabled
  const memoryContext = useMemo(
    () => (settings.memoryEnabled ? buildMemoryPromptBlock(memory, settings.language) : ''),
    [memory, settings.language, settings.memoryEnabled]
  );

  const welcomeSubtitle = strings.welcomeSubtitle;

  // Persist conversations locally when idle (preserving chat history without login)
  useEffect(() => {
    if (isBusy) return;
    if (!settings.saveChatHistory) return;
    try {
      const compactConvs = sanitizeConversationsForStorage(
        conversations.map((conv) => ({
          ...conv,
          messages: conv.messages
            .filter((m) => !m.isStreaming)
            .map((m) => ({ ...m, isStreaming: false })),
        }))
      );
      localStorage.setItem(CONVERSATIONS_STORAGE_KEY, JSON.stringify(compactConvs));
    } catch {
      // Ignore storage quota errors on very large image payloads
    }
  }, [conversations, isBusy, settings.saveChatHistory]);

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
      ttsAbortControllerRef.current?.abort();
      if (speechProgressTimerRef.current !== null) {
        window.clearInterval(speechProgressTimerRef.current);
        speechProgressTimerRef.current = null;
      }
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
    setSettings((prev) => {
      const next: AppSettings = { ...prev, ...patch };
      if (patch.voicePreset && isSupportedVoicePreset(patch.voicePreset)) {
        const preset = getVoicePreset(patch.voicePreset);
        next.voicePreset = preset.id;
        next.geminiVoice = preset.geminiVoice;
        saveVoicePreference(preset.id);
      }
      return next;
    });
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

    // Already unlocked in this session — never overwrite audio.src or schedule an async pause
    if (audioUnlockedRef.current) {
      return audio;
    }

    try {
      audio.muted = true;
      audio.src = SILENT_WAV_DATA_URI;
      const p = audio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          audioUnlockedRef.current = true;
          if (audio.src === SILENT_WAV_DATA_URI) {
            audio.pause();
          }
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

  const clearSpeechProgressTimer = useCallback(() => {
    if (speechProgressTimerRef.current !== null) {
      window.clearInterval(speechProgressTimerRef.current);
      speechProgressTimerRef.current = null;
    }
  }, []);

  const startSpeechProgressTimer = useCallback(
    (genId: number, estimatedDurationSec: number) => {
      clearSpeechProgressTimer();
      speechProgressTimerRef.current = window.setInterval(() => {
        if (speechGenerationIdRef.current !== genId) {
          clearSpeechProgressTimer();
          return;
        }
        setSpeechCurrentTimeSec((prev) =>
          Math.min(estimatedDurationSec, Number((prev + 0.2).toFixed(2)))
        );
      }, 200);
    },
    [clearSpeechProgressTimer]
  );

  const stopSpeech = useCallback(() => {
    speechGenerationIdRef.current += 1;
    ttsAbortControllerRef.current?.abort();
    ttsAbortControllerRef.current = null;
    clearSpeechProgressTimer();
    if (browserSpeechTimeoutRef.current) {
      clearTimeout(browserSpeechTimeoutRef.current);
      browserSpeechTimeoutRef.current = null;
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (audioElRef.current) {
      audioElRef.current.onloadedmetadata = null;
      audioElRef.current.ondurationchange = null;
      audioElRef.current.ontimeupdate = null;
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
    if (speechStatusRef.current === 'playing' || speechStatusRef.current === 'loading') {
      lastSpeechEndedAtRef.current = Date.now();
    }
    setSpeakingMessageId(null);
    setSpeechStatus('idle');
    setSpeechCurrentTimeSec(0);
    setSpeechDurationSec(0);
  }, [clearSpeechProgressTimer]);

  const pickBrowserVoiceForPreset = useCallback(
    (voices: SpeechSynthesisVoice[], targetLang: 'ar' | 'en', gender: 'female' | 'male' | 'child') => {
      const langMatches = voices.filter((v) => v.lang.toLowerCase().startsWith(targetLang));
      const pool = langMatches.length > 0 ? langMatches : voices;
      if (gender === 'female') {
        const femaleHit = pool.find((v) =>
          /female|woman|girl|hoda|laila|salma|sara|zeina|amira|mariam|samantha|victoria|karen|zira/i.test(
            v.name
          )
        );
        if (femaleHit) return femaleHit;
      } else if (gender === 'male') {
        const maleHit = pool.find((v) =>
          /male|man|tariq|naayf|maged|omar|ahmed|david|mark|daniel|alex/i.test(v.name)
        );
        if (maleHit) return maleHit;
      }
      return langMatches[0] || voices.find((v) => v.default) || voices[0];
    },
    []
  );

  const speakWithBrowser = useCallback(
    (messageId: string, text: string, genId: number, presetOverride?: VoicePresetId) => {
      if (speechGenerationIdRef.current !== genId) return;
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        stopSpeech();
        return;
      }
      const cleaned = stripMarkdownForSpeech(text);
      if (!cleaned) {
        stopSpeech();
        return;
      }

      const activePreset = getVoicePreset(presetOverride ?? settings.voicePreset);
      const effectiveRate = Math.min(
        2,
        Math.max(0.5, settings.speechRate * activePreset.browserRateMultiplier)
      );
      const estimatedSec = estimateSpeechDurationSeconds(cleaned, effectiveRate);
      setSpeechDurationSec(estimatedSec);
      setSpeechCurrentTimeSec(0);

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleaned);
      const hasArabic = /[\u0600-\u06FF]/.test(cleaned);
      const targetLang = hasArabic ? 'ar' : 'en';
      utterance.lang = hasArabic ? 'ar-EG' : 'en-US';
      utterance.rate = effectiveRate;
      utterance.pitch = activePreset.browserPitch;

      const voices = window.speechSynthesis.getVoices();
      const preferred = pickBrowserVoiceForPreset(voices, targetLang, activePreset.browserGender);
      if (preferred) utterance.voice = preferred;

      utterance.onstart = () => {
        if (speechGenerationIdRef.current !== genId) return;
        setSpeakingMessageId(messageId);
        setSpeechStatus('playing');
        startSpeechProgressTimer(genId, estimatedSec);
      };
      utterance.onpause = () => {
        if (speechGenerationIdRef.current !== genId) return;
        clearSpeechProgressTimer();
        setSpeechStatus('paused');
      };
      utterance.onresume = () => {
        if (speechGenerationIdRef.current !== genId) return;
        setSpeechStatus('playing');
        startSpeechProgressTimer(genId, estimatedSec);
      };
      utterance.onend = () => {
        if (browserSpeechTimeoutRef.current) {
          clearTimeout(browserSpeechTimeoutRef.current);
          browserSpeechTimeoutRef.current = null;
        }
        if (speechGenerationIdRef.current !== genId) return;
        lastSpeechEndedAtRef.current = Date.now();
        clearSpeechProgressTimer();
        setSpeakingMessageId(null);
        setSpeechStatus('idle');
        setSpeechCurrentTimeSec(0);
        setSpeechDurationSec(0);
      };
      utterance.onerror = () => {
        if (browserSpeechTimeoutRef.current) {
          clearTimeout(browserSpeechTimeoutRef.current);
          browserSpeechTimeoutRef.current = null;
        }
        if (speechGenerationIdRef.current !== genId) return;
        lastSpeechEndedAtRef.current = Date.now();
        clearSpeechProgressTimer();
        setSpeakingMessageId(null);
        setSpeechStatus('idle');
        setSpeechCurrentTimeSec(0);
        setSpeechDurationSec(0);
      };

      if (browserSpeechTimeoutRef.current) {
        clearTimeout(browserSpeechTimeoutRef.current);
      }
      browserSpeechTimeoutRef.current = setTimeout(() => {
        browserSpeechTimeoutRef.current = null;
        if (speechGenerationIdRef.current !== genId) return;
        lastSpeechEndedAtRef.current = Date.now();
        clearSpeechProgressTimer();
        setSpeakingMessageId(null);
        setSpeechStatus('idle');
        setSpeechCurrentTimeSec(0);
        setSpeechDurationSec(0);
      }, Math.max(6000, (estimatedSec + 4) * 1000));

      setSpeakingMessageId(messageId);
      setSpeechStatus('playing');
      startSpeechProgressTimer(genId, estimatedSec);
      window.speechSynthesis.speak(utterance);
    },
    [
      clearSpeechProgressTimer,
      pickBrowserVoiceForPreset,
      settings.speechRate,
      settings.voicePreset,
      startSpeechProgressTimer,
      stopSpeech,
    ]
  );

  const speakMessage = useCallback(
    async (message: ChatMessage) => {
      const text = message.content;
      if (!text.trim()) return;

      // Toggle pause/resume if clicking the currently active message
      if (speakingMessageId === message.id) {
        if (
          settings.voiceEngine === 'gemini' &&
          audioElRef.current &&
          audioElRef.current.src &&
          audioElRef.current.src !== SILENT_WAV_DATA_URI
        ) {
          if (speechStatus === 'playing') {
            audioElRef.current.pause();
            setSpeechStatus('paused');
          } else if (speechStatus === 'paused') {
            await audioElRef.current.play().catch(() => {});
            setSpeechStatus('playing');
          }
          return;
        }
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          if (speechStatus === 'playing') {
            window.speechSynthesis.pause();
            clearSpeechProgressTimer();
            setSpeechStatus('paused');
          } else if (speechStatus === 'paused') {
            window.speechSynthesis.resume();
            setSpeechStatus('playing');
            startSpeechProgressTimer(speechGenerationIdRef.current, speechDurationSec || 1);
          }
          return;
        }
      }

      stopSpeech();
      const genId = speechGenerationIdRef.current;
      const activePreset = getVoicePreset(settings.voicePreset);

      if (settings.voiceEngine === 'gemini') {
        const cleaned = stripMarkdownForSpeech(text);
        if (!cleaned) return;
        const effectivePlaybackRate = Math.min(
          1.9,
          Math.max(0.5, settings.speechRate * activePreset.playbackRateMultiplier)
        );
        const estimatedSec = estimateSpeechDurationSeconds(cleaned, effectivePlaybackRate);
        const audio = unlockMobileAudio() || new Audio();
        audioElRef.current = audio;
        const ttsController = new AbortController();
        ttsAbortControllerRef.current = ttsController;

        setSpeakingMessageId(message.id);
        setSpeechStatus('loading');
        setSpeechCurrentTimeSec(0);
        setSpeechDurationSec(estimatedSec);

        try {
          const res = await fetch(getFullServerUrl('/api/tts'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...getDeviceHeaders() },
            signal: ttsController.signal,
            body: JSON.stringify({
              text: cleaned,
              language: /[\u0600-\u06FF]/.test(cleaned) ? 'ar' : 'en',
              voice: activePreset.geminiVoice,
              voiceProfile: activePreset.id,
            }),
          });
          if (speechGenerationIdRef.current !== genId) return;

          const data = await res.json();
          if (speechGenerationIdRef.current !== genId) return;

          if (!res.ok || !data.audioDataUrl) {
            speakWithBrowser(message.id, text, genId, activePreset.id);
            return;
          }

          let didFallback = false;
          const fallbackToBrowser = () => {
            if (didFallback || speechGenerationIdRef.current !== genId) return;
            didFallback = true;
            speakWithBrowser(message.id, text, genId, activePreset.id);
          };

          audio.muted = false;
          audio.src = data.audioDataUrl;
          audio.playbackRate = effectivePlaybackRate;
          const syncAudioDuration = () => {
            if (speechGenerationIdRef.current !== genId) return;
            if (Number.isFinite(audio.duration) && audio.duration > 0) {
              setSpeechDurationSec(audio.duration / Math.max(0.5, effectivePlaybackRate));
            }
          };
          audio.onloadedmetadata = syncAudioDuration;
          audio.ondurationchange = syncAudioDuration;
          audio.ontimeupdate = () => {
            if (speechGenerationIdRef.current !== genId) return;
            if (Number.isFinite(audio.currentTime)) {
              setSpeechCurrentTimeSec(audio.currentTime / Math.max(0.5, effectivePlaybackRate));
            }
            if (Number.isFinite(audio.duration) && audio.duration > 0) {
              setSpeechDurationSec(audio.duration / Math.max(0.5, effectivePlaybackRate));
            }
          };
          audio.onplay = () => {
            if (speechGenerationIdRef.current !== genId) return;
            setSpeechStatus('playing');
          };
          audio.onpause = () => {
            if (speechGenerationIdRef.current !== genId) return;
            if (!audio.ended) setSpeechStatus('paused');
          };
          audio.onended = () => {
            if (speechGenerationIdRef.current !== genId) return;
            lastSpeechEndedAtRef.current = Date.now();
            setSpeakingMessageId(null);
            setSpeechStatus('idle');
            setSpeechCurrentTimeSec(0);
            setSpeechDurationSec(0);
          };
          audio.onerror = fallbackToBrowser;
          try {
            await audio.play();
          } catch (playErr) {
            if (speechGenerationIdRef.current !== genId) return;
            const errName = playErr instanceof Error ? playErr.name : '';
            if (errName === 'NotAllowedError') {
              setSpeechStatus('paused');
            } else {
              fallbackToBrowser();
            }
          }
        } catch (err) {
          if ((err as Error)?.name === 'AbortError' || speechGenerationIdRef.current !== genId) {
            return;
          }
          speakWithBrowser(message.id, text, genId, activePreset.id);
        }
        return;
      }

      speakWithBrowser(message.id, text, genId, activePreset.id);
    },
    [
      clearSpeechProgressTimer,
      settings.speechRate,
      settings.voiceEngine,
      settings.voicePreset,
      speakWithBrowser,
      speakingMessageId,
      speechDurationSec,
      speechStatus,
      startSpeechProgressTimer,
      stopSpeech,
      unlockMobileAudio,
    ]
  );

  // Microphone toggle: universal MediaRecorder -> /api/stt (Gemini Transcribe) with SpeechRecognition fallback
  const toggleRecording = useCallback(async () => {
    recordInteraction();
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
        const recordStartTime = Date.now();
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };

        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          recordingStreamRef.current = null;
          mediaRecorderRef.current = null;
          setIsRecording(false);

          const durationMs = Date.now() - recordStartTime;
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          if (durationMs < 600 || blob.size < 3000) return;

          setIsTranscribingMic(true);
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
              headers: { 'Content-Type': 'application/json', ...getDeviceHeaders() },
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
          } finally {
            if (isMountedRef.current) {
              setIsTranscribingMic(false);
            }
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

        const isImage =
          file.type.startsWith('image/') ||
          /\.(png|jpe?g|webp|gif|heic|heif|bmp)$/i.test(file.name);
        const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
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
          const inferredImageMime = /\.jpe?g$/i.test(file.name)
            ? 'image/jpeg'
            : /\.webp$/i.test(file.name)
              ? 'image/webp'
              : 'image/png';
          added.push({
            id: generateId(),
            name: file.name,
            mimeType: file.type || (isPdf ? 'application/pdf' : inferredImageMime),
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

  const startAudioAttachmentUpload = useCallback(
    (attId: string, file: File): Promise<AudioUploadPreparedResult | null> => {
      const prevEntry = audioUploadsRef.current.get(attId);
      if (prevEntry) {
        prevEntry.abortController.abort();
      }
      const abortController = new AbortController();

      const promise = (async (): Promise<AudioUploadPreparedResult | null> => {
        try {
          const result = await uploadAudioForAnalysis({
            file,
            language: settings.language,
            signal: abortController.signal,
            onProgress: (pct) => {
              setAttachments((prev) =>
                prev.map((a) =>
                  a.id === attId
                    ? {
                        ...a,
                        uploadProgress: pct,
                        uploadStatus: pct >= 100 ? 'ready' : a.uploadStatus,
                      }
                    : a
                )
              );
            },
            onStatusText: (statusText) => {
              const isCompressing =
                statusText.includes('ضغط') || statusText.toLowerCase().includes('compress');
              setAttachments((prev) =>
                prev.map((a) =>
                  a.id === attId
                    ? {
                        ...a,
                        uploadStatus: isCompressing ? 'compressing' : 'uploading',
                        uploadStatusText: statusText,
                      }
                    : a
                )
              );
            },
          });

          if (result.fallbackBase64) {
            audioInlineCacheRef.current.set(attId, {
              data: result.fallbackBase64,
              mimeType: result.mimeType,
            });
          }

          setAttachments((prev) =>
            prev.map((a) =>
              a.id === attId
                ? {
                    ...a,
                    mimeType: result.mimeType,
                    compressedSizeBytes: result.compressed ? result.size : undefined,
                    data: result.fallbackBase64 || '',
                    fileUri: result.fileUri,
                    fileExpiresAt: result.fileUri ? Date.now() + 47 * 60 * 60 * 1000 : undefined,
                    uploadStatus: 'ready',
                    uploadProgress: 100,
                    uploadStatusText: result.trimmedPartial
                      ? strings.audioPartialBadge
                      : strings.audioReady,
                    uploadError: undefined,
                    compressed: result.compressed,
                    trimmedPartial: result.trimmedPartial,
                    analyzedDurationSec: result.analyzedDurationSec,
                    totalDurationSec: result.totalDurationSec,
                  }
                : a
            )
          );
          return result;
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') {
            return null;
          }
          const errMsg =
            err instanceof Error && err.message
              ? err.message
              : settings.language === 'ar'
                ? 'تعذّر رفع الملف الصوتي. اضغط إعادة المحاولة.'
                : 'Audio upload failed. Please retry.';
          setAttachments((prev) =>
            prev.map((a) =>
              a.id === attId
                ? {
                    ...a,
                    uploadStatus: 'error',
                    uploadError: errMsg,
                    uploadStatusText: undefined,
                  }
                : a
            )
          );
          return null;
        }
      })();

      audioUploadsRef.current.set(attId, { file, abortController, promise });
      return promise;
    },
    [settings.language, strings.audioPartialBadge, strings.audioReady]
  );

  const handleAddAudioFiles = useCallback(
    (files: FileList) => {
      const selected = Array.from(files)[0];
      if (!selected) return;

      const validation = validateAudioAnalysisFile(selected, settings.language);
      if (!validation.valid) {
        showNotice(validation.error || strings.unsupportedFile);
        return;
      }

      setNotice(null);
      const attId = generateId();
      const objectUrl =
        typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
          ? URL.createObjectURL(selected)
          : undefined;

      const audioAtt: Attachment = {
        id: attId,
        name: selected.name,
        mimeType: validation.mimeType,
        size: selected.size,
        data: '',
        kind: 'audio',
        audioObjectUrl: objectUrl,
        uploadStatus: 'uploading',
        uploadProgress: 5,
        uploadStatusText: strings.audioPreparing,
      };

      setAttachments((prev) => {
        // Keep a single active audio file at a time (replace any previous pending audio attachment)
        for (const existing of prev) {
          if (existing.kind === 'audio') {
            audioUploadsRef.current.get(existing.id)?.abortController.abort();
            audioUploadsRef.current.delete(existing.id);
            if (existing.audioObjectUrl && typeof URL.revokeObjectURL === 'function') {
              URL.revokeObjectURL(existing.audioObjectUrl);
            }
          }
        }
        return [...prev.filter((a) => a.kind !== 'audio'), audioAtt];
      });

      void startAudioAttachmentUpload(attId, selected);
    },
    [settings.language, showNotice, startAudioAttachmentUpload, strings.audioPreparing, strings.unsupportedFile]
  );

  const handleRetryAudioAttachment = useCallback(
    (attId: string) => {
      const entry = audioUploadsRef.current.get(attId);
      if (!entry) return;
      setAttachments((prev) =>
        prev.map((a) =>
          a.id === attId
            ? {
                ...a,
                uploadStatus: 'uploading',
                uploadProgress: 5,
                uploadError: undefined,
                uploadStatusText: strings.audioPreparing,
              }
            : a
        )
      );
      void startAudioAttachmentUpload(attId, entry.file);
    },
    [startAudioAttachmentUpload, strings.audioPreparing]
  );

  const handleRemoveAttachment = useCallback((attId: string) => {
    const entry = audioUploadsRef.current.get(attId);
    if (entry) {
      entry.abortController.abort();
      audioUploadsRef.current.delete(attId);
    }
    setAttachments((prev) => {
      for (const a of prev) {
        if (a.id === attId && a.audioObjectUrl && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(a.audioObjectUrl);
        }
      }
      return prev.filter((a) => a.id !== attId);
    });
  }, []);

  const handleNewChat = useCallback(() => {
    abortControllerRef.current?.abort();
    stopSpeech();
    setIsBusy(false);
    setActiveId(null);
    setAttachments((prev) => {
      for (const a of prev) {
        audioUploadsRef.current.get(a.id)?.abortController.abort();
        audioUploadsRef.current.delete(a.id);
        if (a.audioObjectUrl && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(a.audioObjectUrl);
        }
      }
      return [];
    });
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
    async (
      convId: string,
      historyForServer: ChatMessage[],
      assistantMsgId: string
    ): Promise<string | null> => {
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
          headers: { 'Content-Type': 'application/json', ...getDeviceHeaders() },
          signal: controller.signal,
          body: JSON.stringify({
            language: settings.language,
            personality: settings.assistantPersonality,
            customInstruction: settings.customInstruction,
            deepThink,
            musicContext: buildMusicContextForGemini(
              musicEngineRef.current.stateRef.current,
              settings.language
            ),
            memoryContext: settings.memoryEnabled
              ? buildMemoryPromptBlock(memory, settings.language)
              : '',
            messages: historyForServer.map((m) => ({
              role: m.role,
              type: m.type,
              content: m.content,
              attachments: m.attachments?.map((att) => {
                const cachedInline =
                  att.kind === 'audio' ? audioInlineCacheRef.current.get(att.id) : undefined;
                return {
                  name: att.name,
                  mimeType: cachedInline?.mimeType || att.mimeType,
                  data: att.data || cachedInline?.data || '',
                  kind: att.kind,
                  textContent: att.textContent,
                  fileUri: att.fileUri,
                  fileExpiresAt: att.fileExpiresAt,
                };
              }),
            })),
          }),
        });

        if (!res.ok) {
          hadError = true;
          const errPayload = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
          if (res.status === 403 && errPayload?.error) {
            throw new Error(`POLICY:${errPayload.error}`);
          }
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
        }
        if (!controller.signal.aborted && !hadError) {
          return displayedText;
        }
        return null;
      } catch (err) {
        streamFinished = true;
        if ((err as Error).name === 'AbortError') {
          return null;
        }
        const rawErrMsg = err instanceof Error ? err.message : '';
        const displayError = rawErrMsg.startsWith('POLICY:')
          ? rawErrMsg.slice(7)
          : strings.busyRetryMessage;
        setConversations((prev) =>
          prev.map((c) =>
            c.id !== convId
              ? c
              : {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? { ...m, isStreaming: false, error: true, content: displayError }
                      : m
                  ),
                }
          )
        );
        return null;
      } finally {
        streamFinished = true;
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setIsBusy(false);
      }
    },
    [
      deepThink,
      memory,
      playUiChime,
      settings.assistantPersonality,
      settings.customInstruction,
      settings.language,
      settings.memoryEnabled,
      settings.notificationsEnabled,
      strings.brandName,
      strings.busyRetryMessage,
    ]
  );

  const runAudioAnalysisTurn = useCallback(
    async ({
      convId,
      userMsgId,
      assistantMsgId,
      audioAttachment,
      userPrompt,
      historyBeforeTurn,
    }: {
      convId: string;
      userMsgId: string;
      assistantMsgId: string;
      audioAttachment: Attachment;
      userPrompt: string;
      historyBeforeTurn: ChatMessage[];
    }): Promise<string | null> => {
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsBusy(true);

      try {
        const inlineCache = audioInlineCacheRef.current.get(audioAttachment.id);
        const res = await fetch(getFullServerUrl('/api/audio/analyze'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getDeviceHeaders() },
          signal: controller.signal,
          body: JSON.stringify({
            action: 'analyze',
            fileUri: audioAttachment.fileUri,
            audioBase64: !audioAttachment.fileUri
              ? audioAttachment.data || inlineCache?.data || undefined
              : undefined,
            mimeType: inlineCache?.mimeType || audioAttachment.mimeType,
            fileName: audioAttachment.name,
            prompt: userPrompt,
            trimmedPartial: Boolean(audioAttachment.trimmedPartial),
            analyzedDurationSec: audioAttachment.analyzedDurationSec,
            totalDurationSec: audioAttachment.totalDurationSec,
            language: settings.language,
            personality: settings.assistantPersonality,
            customInstruction: settings.customInstruction,
            memoryContext: settings.memoryEnabled
              ? buildMemoryPromptBlock(memory, settings.language)
              : '',
            history: historyBeforeTurn.slice(-12).map((m) => ({
              role: m.role,
              type: m.type,
              content: m.content,
              attachments: m.attachments?.map((att) => {
                const cached =
                  att.kind === 'audio' ? audioInlineCacheRef.current.get(att.id) : undefined;
                return {
                  name: att.name,
                  mimeType: cached?.mimeType || att.mimeType,
                  data: att.data || cached?.data || '',
                  kind: att.kind,
                  textContent: att.textContent,
                  fileUri: att.fileUri,
                  fileExpiresAt: att.fileExpiresAt,
                };
              }),
            })),
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          text?: string;
          fileUri?: string;
          fileExpiresAt?: number;
          mimeType?: string;
          error?: string;
        };

        if (!res.ok || !data?.text) {
          const baseErrMsg =
            typeof data?.error === 'string' && data.error.trim()
              ? data.error
              : strings.busyRetryMessage;
          const errMsg = !res.ok
            ? formatServerErrorWithStatus(baseErrMsg, res.status)
            : baseErrMsg;
          throw new Error(errMsg);
        }

        const analysisText = data.text.trim();
        setConversations((prev) =>
          prev.map((c) =>
            c.id !== convId
              ? c
              : {
                  ...c,
                  updatedAt: Date.now(),
                  messages: c.messages.map((m) => {
                    if (m.id === assistantMsgId) {
                      return { ...m, content: analysisText, isStreaming: false };
                    }
                    if (m.id === userMsgId && data.fileUri && m.attachments) {
                      return {
                        ...m,
                        attachments: m.attachments.map((att) =>
                          att.id === audioAttachment.id
                            ? {
                                ...att,
                                fileUri: data.fileUri,
                                fileExpiresAt: data.fileExpiresAt,
                                mimeType: data.mimeType || att.mimeType,
                                data: '',
                              }
                            : att
                        ),
                      };
                    }
                    return m;
                  }),
                }
          )
        );
        playUiChime();
        return analysisText;
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          return null;
        }
        const errMsg =
          err instanceof Error && err.message ? err.message : strings.busyRetryMessage;
        setConversations((prev) =>
          prev.map((c) =>
            c.id !== convId
              ? c
              : {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? { ...m, isStreaming: false, error: true, errorDetail: errMsg, content: errMsg }
                      : m
                  ),
                }
          )
        );
        return null;
      } finally {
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
      settings.customInstruction,
      settings.language,
      settings.memoryEnabled,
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
        content: sourceMsg ? strings.editingImageProgress : strings.generatingImage,
        imagePrompt: prompt,
        aspectRatio: ratio,
        createdAt: Date.now(),
        isStreaming: true,
      };

      setConversations((prev) => addMessageToConversation(prev, convId, placeholder, false));
      setIsBusy(true);

      let sourceImage: { data: string; mimeType: string } | undefined;
      if (sourceMsg?.imageUrl && sourceMsg.imageUrl.startsWith('data:')) {
        try {
          const resized = await resizeImageDataUrlForFlux(
            sourceMsg.imageUrl,
            sourceMsg.imageMimeType || 'image/jpeg'
          );
          sourceImage = {
            data: resized.data,
            mimeType: resized.mimeType,
          };
        } catch {
          const commaIdx = sourceMsg.imageUrl.indexOf(',');
          if (commaIdx >= 0) {
            sourceImage = {
              data: sourceMsg.imageUrl.slice(commaIdx + 1),
              mimeType: sourceMsg.imageMimeType || 'image/jpeg',
            };
          }
        }
      }

      try {
        const res = await fetch(getFullServerUrl('/api/image'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Client-Id': getOrCreateClientId(),
            ...getDeviceHeaders(),
          },
          credentials: 'include',
          body: JSON.stringify({
            prompt,
            aspectRatio: ratio,
            sourceImage,
            language: settings.language,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.imageUrl) {
          throw new Error(typeof data?.error === 'string' && data.error.trim() ? data.error : strings.busyRetryMessage);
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
      } catch (err) {
        const errMsg = err instanceof Error && err.message ? err.message : strings.busyRetryMessage;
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
                          errorDetail: errMsg,
                          content: errMsg,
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
    [settings.language, strings.busyRetryMessage, strings.editingImageProgress, strings.generatingImage]
  );

  const runAlexaCommandInChat = useCallback(
    async (
      convId: string,
      cmd: AlexaMusicCommand,
      options?: { speakReply?: boolean; writeUserText?: string; skipDedup?: boolean }
    ): Promise<MusicExecutionOutcome> => {
      if (options?.writeUserText) {
        setConversations((prev) =>
          addMessageToConversation(
            prev,
            convId,
            {
              id: generateId(),
              role: 'user',
              type: 'text',
              content: options.writeUserText!,
              createdAt: Date.now(),
            },
            true
          )
        );
      }

      if (cmd.type === 'play' || cmd.type === 'playlist') {
        stopSpeech();
        const assistantMsgId = generateId();
        const placeholder: ChatMessage = {
          id: assistantMsgId,
          role: 'assistant',
          type: 'text',
          content:
            settings.language === 'ar'
              ? `جاري تشغيل "${cmd.query}"...`
              : `Playing "${cmd.query}"...`,
          createdAt: Date.now(),
          isStreaming: true,
        };
        setConversations((prev) => addMessageToConversation(prev, convId, placeholder, false));

        const outcome = await musicEngine.executeAlexaCommand(cmd, {
          messageId: assistantMsgId,
          skipDedup: options?.skipDedup,
        });

        const replyText = settings.language === 'ar' ? outcome.replyAr : outcome.replyEn;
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
                          error: !(outcome.ok && outcome.tracks && outcome.tracks.length > 0),
                          errorDetail:
                            !(outcome.ok && outcome.tracks && outcome.tracks.length > 0)
                              ? replyText
                              : undefined,
                          content: replyText,
                        }
                      : m
                  ),
                }
          )
        );

        if (!outcome.ok && options?.speakReply && replyText) {
          void speakMessage({
            id: assistantMsgId,
            role: 'assistant',
            type: 'text',
            content: replyText,
            createdAt: Date.now(),
          });
        }
        return outcome;
      }

      const isVolumeCmd =
        cmd.type === 'volume_up' || cmd.type === 'volume_down' || cmd.type === 'set_volume';
      const snap = musicEngineRef.current.stateRef.current;
      const baseVolume =
        cmd.type === 'volume_up' || cmd.type === 'volume_down'
          ? resolveVolumeCommandBase(snap.volume, preDuckVolumeRef.current)
          : undefined;
      if (isVolumeCmd) {
        preDuckVolumeRef.current = null;
      }

      const prevActiveMusicMsgId = musicEngineRef.current.activeMessageId;
      const outcome = await musicEngine.executeAlexaCommand(cmd, {
        skipDedup: options?.skipDedup,
        baseVolume,
      });

      if (isVolumeCmd && shouldDuckMusicRef.current && outcome.ok) {
        if (!outcome.state.isMuted && outcome.state.volume > DEFAULT_DUCK_VOLUME) {
          preDuckVolumeRef.current = outcome.state.volume;
          musicEngineRef.current.setVolume(DEFAULT_DUCK_VOLUME, false);
        } else {
          preDuckVolumeRef.current = null;
        }
      }

      if (cmd.type === 'stop') {
        preDuckVolumeRef.current = null;
        const closedText =
          settings.language === 'ar' ? 'تم إغلاق مشغل الموسيقى.' : 'Music player closed.';
        setConversations((prev) =>
          prev.map((c) => ({
            ...c,
            messages: c.messages.map((m) =>
              m.type === 'music' && (!prevActiveMusicMsgId || m.id === prevActiveMusicMsgId)
                ? { ...m, type: 'text', isStreaming: false, musicTracks: undefined, content: closedText }
                : m
            ),
          }))
        );
      }

      const replyText = settings.language === 'ar' ? outcome.replyAr : outcome.replyEn;
      if (replyText) {
        const msgId = generateId();
        const assistantReply: ChatMessage = {
          id: msgId,
          role: 'assistant',
          type: 'text',
          content: replyText,
          createdAt: Date.now(),
        };
        setConversations((prev) => addMessageToConversation(prev, convId, assistantReply, false));
        if (options?.speakReply) {
          void speakMessage(assistantReply);
        }
      }
      return outcome;
    },
    [musicEngine, settings.language, speakMessage, stopSpeech]
  );

  const handleSubmit = useCallback(
    async (overridePrompt?: string, options?: { autoSpeakReply?: boolean }) => {
      recordInteraction();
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
      setNotice(null);

      // If submitting with a pending audio attachment, wait for in-flight resumable/compression prep cleanly
      let currentAttachments = attachments;
      const pendingAudio = currentAttachments.find((a) => a.kind === 'audio');
      if (mode === 'chat' && pendingAudio) {
        if (pendingAudio.uploadStatus === 'error') {
          showNotice(
            pendingAudio.uploadError ||
              (settings.language === 'ar'
                ? 'فشل رفع الملف الصوتي. اضغط إعادة المحاولة.'
                : 'Audio upload failed. Please retry.')
          );
          return;
        }
        if (pendingAudio.uploadStatus === 'uploading' || pendingAudio.uploadStatus === 'compressing') {
          const inFlight = audioUploadsRef.current.get(pendingAudio.id);
          if (inFlight) {
            setIsBusy(true);
            const prepared = await inFlight.promise;
            setIsBusy(false);
            if (!prepared) {
              return;
            }
            currentAttachments = currentAttachments.map((a) =>
              a.id === pendingAudio.id
                ? {
                    ...a,
                    mimeType: prepared.mimeType,
                    compressedSizeBytes: prepared.compressed ? prepared.size : undefined,
                    data: prepared.fallbackBase64 || '',
                    fileUri: prepared.fileUri,
                    fileExpiresAt: prepared.fileUri ? Date.now() + 47 * 60 * 60 * 1000 : undefined,
                    uploadStatus: 'ready',
                    uploadProgress: 100,
                    compressed: prepared.compressed,
                    trimmedPartial: prepared.trimmedPartial,
                    analyzedDurationSec: prepared.analyzedDurationSec,
                    totalDurationSec: prepared.totalDurationSec,
                  }
                : a
            );
          }
        }
      }

      const convId = ensureConversation();
      if (text && settings.memoryEnabled) {
        setMemory((prev) => updateMemoryFromUserTurn(prev, text));
      }

      const sanitizedMessageAttachments: Attachment[] | undefined =
        mode === 'chat' && currentAttachments.length > 0
          ? currentAttachments.map((att) => {
              if (att.audioObjectUrl && typeof URL.revokeObjectURL === 'function') {
                URL.revokeObjectURL(att.audioObjectUrl);
              }
              return {
                ...att,
                audioObjectUrl: undefined,
                // Keep compressed base64 only in RAM cache, never bloat React state / localStorage when fileUri exists
                data: att.kind === 'audio' && att.fileUri ? '' : att.data,
              };
            })
          : undefined;

      const userMsg: ChatMessage = {
        id: generateId(),
        role: 'user',
        type: 'text',
        content: text,
        createdAt: Date.now(),
        attachments: sanitizedMessageAttachments,
      };

      const existingMessages = conversations.find((c) => c.id === convId)?.messages ?? [];
      const updatedHistory = [...existingMessages, userMsg];

      const imageIntent = detectChatImageIntent({
        text,
        mode,
        attachments: currentAttachments,
        editingImage,
        historyMessages: existingMessages,
      });
      const currentAttachedImage = currentAttachments.find(
        (a) => a.kind === 'image' && (a.previewUrl || a.data)
      );

      setConversations((prev) => addMessageToConversation(prev, convId, userMsg, true));
      if (overridePrompt === undefined) setInput('');
      setAttachments([]);

      const audioAttForTurn = sanitizedMessageAttachments?.find((a) => a.kind === 'audio');
      if (mode === 'chat' && audioAttForTurn) {
        const assistantMsgId = generateId();
        const assistantPlaceholder: ChatMessage = {
          id: assistantMsgId,
          role: 'assistant',
          type: 'text',
          content: '',
          createdAt: Date.now(),
          isStreaming: true,
        };
        setConversations((prev) =>
          addMessageToConversation(prev, convId, assistantPlaceholder, false)
        );
        const analysisText = await runAudioAnalysisTurn({
          convId,
          userMsgId: userMsg.id,
          assistantMsgId,
          audioAttachment: audioAttForTurn,
          userPrompt: text,
          historyBeforeTurn: existingMessages,
        });
        if (analysisText && (options?.autoSpeakReply || settings.autoSpeak)) {
          void speakMessage({
            id: assistantMsgId,
            role: 'assistant',
            type: 'text',
            content: analysisText,
            createdAt: Date.now(),
          });
        }
        return;
      }

      if (imageIntent.action === 'edit') {
        const source =
          editingImage ||
          (currentAttachedImage ? attachmentToSourceMessage(currentAttachedImage) : null) ||
          findLatestImageInMessages(existingMessages);
        setEditingImage(null);
        await runImageGeneration(convId, text, aspectRatio, source);
        return;
      }

      if (imageIntent.action === 'generate') {
        setEditingImage(null);
        await runImageGeneration(convId, text, aspectRatio, null);
        return;
      }

      if (mode === 'chat' && currentAttachments.length === 0 && !editingImage) {
        const videoCmd = parseVideoCommand(text);
        if (videoCmd.type === 'search') {
          await runVideoSearch(convId, videoCmd.query);
          return;
        }

        const snap = musicEngineRef.current.stateRef.current;
        const alexaCmd = parseAlexaMusicCommand(text, {
          hasActiveTrack: Boolean(snap.currentTrack || snap.isLoading),
          isPlaying: snap.isPlaying,
          hasLastPlayed: musicEngineRef.current.hasSavedHistory,
        });
        if (alexaCmd.type !== 'none') {
          await runAlexaCommandInChat(convId, alexaCmd, {
            speakReply: Boolean(options?.autoSpeakReply),
          });
          return;
        }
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
      const finalText = await runChatStream(convId, updatedHistory, assistantMsgId);
      if (finalText && (options?.autoSpeakReply || settings.autoSpeak)) {
        void speakMessage({
          id: assistantMsgId,
          role: 'assistant',
          type: 'text',
          content: finalText,
          createdAt: Date.now(),
        });
      }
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
      recordInteraction,
      runAlexaCommandInChat,
      runAudioAnalysisTurn,
      runChatStream,
      runImageGeneration,
      settings.autoSpeak,
      settings.language,
      settings.memoryEnabled,
      showNotice,
      speakMessage,
      stopSpeech,
    ]
  );

  const handleSyncVoiceTurn = useCallback(
    (userText: string, assistantText: string) => {
      const cleanUser = userText.trim();
      const cleanAssistant = assistantText.trim();
      if (!cleanUser && !cleanAssistant) return;

      const convId = ensureConversation();
      if (cleanUser && settings.memoryEnabled) {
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

  const stopChatMicCapture = useCallback(() => {
    recognitionRef.current?.stop();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    setIsRecording(false);
  }, []);

  const handleCloseMusicMessage = useCallback(
    (messageId: string) => {
      preDuckVolumeRef.current = null;
      if (musicEngine.activeMessageId === messageId) {
        musicEngine.stopAndClose();
      }
      setConversations((prev) =>
        prev.map((c) => ({
          ...c,
          messages: c.messages.map((m) =>
            m.id === messageId && m.type === 'music'
              ? {
                  ...m,
                  type: 'text',
                  musicTracks: undefined,
                  content:
                    settings.language === 'ar'
                      ? 'تم إغلاق مشغل الموسيقى.'
                      : 'Music player closed.',
                }
              : m
          ),
        }))
      );
    },
    [musicEngine, settings.language]
  );

  const runVideoSearch = useCallback(
    async (convId: string, query: string): Promise<boolean> => {
      stopSpeech();
      musicEngineRef.current.pause();
      setNotice(null);

      const assistantMsgId = generateId();
      const placeholder: ChatMessage = {
        id: assistantMsgId,
        role: 'assistant',
        type: 'video',
        content: query,
        videoQuery: query,
        createdAt: Date.now(),
        isStreaming: true,
      };
      setConversations((prev) => addMessageToConversation(prev, convId, placeholder, false));
      setIsBusy(true);

      try {
        const res = await fetch(getFullServerUrl('/api/video/search'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getDeviceHeaders() },
          body: JSON.stringify({ query, language: settings.language }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          videos?: VideoResultItem[];
          searchLinks?: VideoSearchLinks;
          error?: string;
        };

        if (!res.ok) {
          const errMsg =
            data?.error ||
            (settings.language === 'ar'
              ? 'تعذّر البحث عن الفيديو حالياً.'
              : 'Could not search for video.');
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
                            errorDetail: errMsg,
                            content: errMsg,
                            videoResults: undefined,
                            videoSearchLinks: undefined,
                          }
                        : m
                    ),
                  }
            )
          );
          return false;
        }

        const videos = Array.isArray(data.videos) ? data.videos : [];
        const firstTitle = videos[0]?.title || query;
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
                          type: 'video',
                          isStreaming: false,
                          videoQuery: query,
                          videoResults: videos,
                          videoSearchLinks: data.searchLinks,
                          content: firstTitle,
                        }
                      : m
                  ),
                }
          )
        );
        return true;
      } catch (err) {
        const errMsg =
          err instanceof Error && err.message
            ? err.message
            : settings.language === 'ar'
              ? 'تعذّر الاتصال بخدمة البحث عن الفيديو.'
              : 'Failed to reach video search service.';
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
                          errorDetail: errMsg,
                          content: errMsg,
                        }
                      : m
                  ),
                }
          )
        );
        return false;
      } finally {
        setIsBusy(false);
      }
    },
    [settings.language, stopSpeech]
  );

  const executeLiveToolCommand = useCallback(
    async (
      cmd: AlexaMusicCommand,
      options?: { source?: 'voice' | 'typed' | 'tool'; skipDedup?: boolean }
    ): Promise<MusicExecutionOutcome> => {
      if (cmd.type === 'play' || cmd.type === 'playlist') {
        const convId = ensureConversation();
        return runAlexaCommandInChat(convId, cmd, {
          speakReply: false,
          skipDedup: options?.skipDedup,
        });
      }
      const isVolumeCmd =
        cmd.type === 'volume_up' || cmd.type === 'volume_down' || cmd.type === 'set_volume';
      const snap = musicEngineRef.current.stateRef.current;
      const baseVolume =
        cmd.type === 'volume_up' || cmd.type === 'volume_down'
          ? resolveVolumeCommandBase(snap.volume, preDuckVolumeRef.current)
          : undefined;
      if (isVolumeCmd) {
        preDuckVolumeRef.current = null;
      }
      const prevActiveMusicMsgId = musicEngineRef.current.activeMessageId;
      const outcome = await musicEngineRef.current.executeAlexaCommand(cmd, {
        skipDedup: options?.skipDedup,
        baseVolume,
      });
      if (isVolumeCmd && shouldDuckMusicRef.current && outcome.ok) {
        if (!outcome.state.isMuted && outcome.state.volume > DEFAULT_DUCK_VOLUME) {
          preDuckVolumeRef.current = outcome.state.volume;
          musicEngineRef.current.setVolume(DEFAULT_DUCK_VOLUME, false);
        } else {
          preDuckVolumeRef.current = null;
        }
      }
      if (cmd.type === 'stop') {
        preDuckVolumeRef.current = null;
        const closedText =
          settings.language === 'ar' ? 'تم إغلاق مشغل الموسيقى.' : 'Music player closed.';
        setConversations((prev) =>
          prev.map((c) => ({
            ...c,
            messages: c.messages.map((m) =>
              m.type === 'music' && (!prevActiveMusicMsgId || m.id === prevActiveMusicMsgId)
                ? { ...m, type: 'text', isStreaming: false, musicTracks: undefined, content: closedText }
                : m
            ),
          }))
        );
      }
      return outcome;
    },
    [ensureConversation, runAlexaCommandInChat, settings.language]
  );

  const handleMusicCommandText = useCallback(
    async (text: string, source: 'voice' | 'typed' | 'chat'): Promise<boolean> => {
      const videoCmd = parseVideoCommand(text);
      if (videoCmd.type === 'search') {
        const convId = ensureConversation();
        setConversations((prev) =>
          addMessageToConversation(
            prev,
            convId,
            {
              id: generateId(),
              role: 'user',
              type: 'text',
              content: text,
              createdAt: Date.now(),
            },
            true
          )
        );
        if (source !== 'chat') {
          setVoiceModeVisible(false);
        }
        await runVideoSearch(convId, videoCmd.query);
        return true;
      }

      const snap = musicEngineRef.current.stateRef.current;
      const cmd = parseAlexaMusicCommand(text, {
        hasActiveTrack: Boolean(snap.currentTrack || snap.isLoading),
        isPlaying: snap.isPlaying,
        hasLastPlayed: musicEngineRef.current.hasSavedHistory,
      });
      if (cmd.type === 'none') return false;

      if (cmd.type === 'play' || cmd.type === 'playlist') {
        const convId = ensureConversation();
        const outcome = await runAlexaCommandInChat(convId, cmd, {
          speakReply: false,
          writeUserText: source !== 'chat' ? text : undefined,
        });
        return outcome.ok || Boolean(outcome.replyAr);
      }

      const outcome = await executeLiveToolCommand(cmd);
      if (source !== 'chat' && (outcome.replyAr || outcome.replyEn)) {
        handleSyncVoiceTurn(text, settings.language === 'ar' ? outcome.replyAr : outcome.replyEn);
      }
      return true;
    },
    [
      ensureConversation,
      executeLiveToolCommand,
      handleSyncVoiceTurn,
      runAlexaCommandInChat,
      runVideoSearch,
      settings.language,
    ]
  );

  handleSubmitRef.current = handleSubmit;
  handleMusicCommandTextRef.current = handleMusicCommandText;

  // Toggle continuous "أحمد، اسمعني" listening mode
  const handleToggleHandsFree = useCallback(() => {
    recordInteraction();
    unlockMobileAudio();

    if (handsFreeActive) {
      setHandsFreeActive(false);
      setHandsFreeInterim('');
      setHandsFreeProcessing(false);
      setHandsFreeMicSpeaking(false);
      setHandsFreeStartupDuck(false);
      setHandsFreeError(false);
      if (handsFreeStartupTimerRef.current) {
        clearTimeout(handsFreeStartupTimerRef.current);
        handsFreeStartupTimerRef.current = null;
      }
      if (handsFreeProcessingTimerRef.current) {
        clearTimeout(handsFreeProcessingTimerRef.current);
        handsFreeProcessingTimerRef.current = null;
      }
      if (handsFreeRetryTimerRef.current) {
        clearTimeout(handsFreeRetryTimerRef.current);
        handsFreeRetryTimerRef.current = null;
      }
      handsFreeRecRef.current?.stop();
      handsFreeRecRef.current = null;
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      showNotice(strings.handsFreeUnsupported);
      return;
    }

    stopChatMicCapture();
    stopSpeech();
    setNotice(null);
    setHandsFreeError(false);
    setHandsFreeInterim('');
    setHandsFreeProcessing(false);
    setHandsFreeMicSpeaking(false);

    if (handsFreeStartupTimerRef.current) {
      clearTimeout(handsFreeStartupTimerRef.current);
    }
    setHandsFreeStartupDuck(true);
    handsFreeStartupTimerRef.current = setTimeout(() => {
      handsFreeStartupTimerRef.current = null;
      if (isMountedRef.current) {
        setHandsFreeStartupDuck(false);
      }
    }, 4500);

    setHandsFreeActive(true);
  }, [
    handsFreeActive,
    recordInteraction,
    showNotice,
    stopChatMicCapture,
    stopSpeech,
    strings.handsFreeUnsupported,
    unlockMobileAudio,
  ]);

  // Continuous SpeechRecognition + Echo Prevention Gate for "أحمد، اسمعني"
  useEffect(() => {
    if (!handsFreeActive || (voiceCallActive && voiceModeVisible)) {
      if (handsFreeRetryTimerRef.current) {
        clearTimeout(handsFreeRetryTimerRef.current);
        handsFreeRetryTimerRef.current = null;
      }
      handsFreeRecRef.current?.stop();
      handsFreeRecRef.current = null;
      return;
    }

    const gated = shouldGateHandsFreeMic({
      handsFreeEnabled: handsFreeActive,
      assistantSpeaking: speechStatus === 'playing',
      ttsLoading: speechStatus === 'loading',
      lastSpeechEndedAt: lastSpeechEndedAtRef.current,
      now: Date.now(),
    });

    if (gated || handsFreeProcessing || isBusy) {
      handsFreeRecRef.current?.stop();
      handsFreeRecRef.current = null;
      if (speechStatus === 'idle' && !handsFreeProcessing && !isBusy) {
        const waitMs = Math.max(
          150,
          480 - (Date.now() - lastSpeechEndedAtRef.current)
        );
        handsFreeRetryTimerRef.current = setTimeout(() => {
          if (isMountedRef.current) {
            setHandsFreeRestartTick((n) => n + 1);
          }
        }, waitMs);
      }
      return () => {
        if (handsFreeRetryTimerRef.current) {
          clearTimeout(handsFreeRetryTimerRef.current);
          handsFreeRetryTimerRef.current = null;
        }
      };
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setHandsFreeActive(false);
      showNotice(strings.handsFreeUnsupported);
      return;
    }

    let cancelled = false;
    const rec = new SpeechRec();
    rec.lang = settings.language === 'ar' ? 'ar-EG' : 'en-US';
    rec.continuous = true;
    rec.interimResults = true;

    rec.onspeechstart = () => {
      if (cancelled) return;
      if (handsFreeStartupTimerRef.current) {
        clearTimeout(handsFreeStartupTimerRef.current);
        handsFreeStartupTimerRef.current = null;
      }
      setHandsFreeStartupDuck(false);
      setHandsFreeMicSpeaking(true);
    };

    rec.onspeechend = () => {
      if (cancelled) return;
      setHandsFreeMicSpeaking(false);
    };

    rec.onresult = (event) => {
      if (cancelled) return;
      const isCurrentlyGated = shouldGateHandsFreeMic({
        handsFreeEnabled: true,
        assistantSpeaking: speechStatusRef.current === 'playing',
        ttsLoading: speechStatusRef.current === 'loading',
        lastSpeechEndedAt: lastSpeechEndedAtRef.current,
        now: Date.now(),
      });
      if (isCurrentlyGated) return;

      let interim = '';
      let finalChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const chunk = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalChunk += chunk;
        } else {
          interim += chunk;
        }
      }
      const trimmedInterim = interim.trim();
      setHandsFreeInterim(trimmedInterim);
      if (trimmedInterim) {
        if (handsFreeStartupTimerRef.current) {
          clearTimeout(handsFreeStartupTimerRef.current);
          handsFreeStartupTimerRef.current = null;
        }
        setHandsFreeStartupDuck(false);
        setHandsFreeMicSpeaking(true);
      }

      const cleanedFinal = finalChunk.trim();
      if (!cleanedFinal) return;

      setHandsFreeInterim('');
      setHandsFreeMicSpeaking(false);
      setHandsFreeStartupDuck(false);
      if (handsFreeStartupTimerRef.current) {
        clearTimeout(handsFreeStartupTimerRef.current);
        handsFreeStartupTimerRef.current = null;
      }

      if (isStopHandsFreePhrase(cleanedFinal)) {
        setHandsFreeActive(false);
        setHandsFreeProcessing(false);
        return;
      }

      setHandsFreeProcessing(true);
      if (handsFreeProcessingTimerRef.current) {
        clearTimeout(handsFreeProcessingTimerRef.current);
      }
      handsFreeProcessingTimerRef.current = setTimeout(() => {
        handsFreeProcessingTimerRef.current = null;
        if (isMountedRef.current) {
          setHandsFreeProcessing(false);
        }
      }, 25_000);

      void handleSubmitRef
        .current(cleanedFinal, { autoSpeakReply: true })
        .finally(() => {
          if (handsFreeProcessingTimerRef.current) {
            clearTimeout(handsFreeProcessingTimerRef.current);
            handsFreeProcessingTimerRef.current = null;
          }
          if (isMountedRef.current) {
            setHandsFreeProcessing(false);
          }
        });
    };

    rec.onerror = (e) => {
      if (cancelled) return;
      setHandsFreeMicSpeaking(false);
      if (e?.error === 'not-allowed' || e?.error === 'service-not-allowed') {
        setHandsFreeError(true);
        setHandsFreeActive(false);
        setHandsFreeProcessing(false);
        showNotice(strings.handsFreeUnsupported);
      }
    };

    rec.onend = () => {
      if (cancelled) return;
      setHandsFreeMicSpeaking(false);
      if (handsFreeRecRef.current === rec) {
        handsFreeRecRef.current = null;
      }
      if (!shouldGateHandsFreeMic({
        handsFreeEnabled: true,
        assistantSpeaking: speechStatusRef.current === 'playing',
        ttsLoading: speechStatusRef.current === 'loading',
        lastSpeechEndedAt: lastSpeechEndedAtRef.current,
        now: Date.now(),
      })) {
        handsFreeRetryTimerRef.current = setTimeout(() => {
          if (!cancelled && handsFreeRecRef.current === null) {
            try {
              rec.start();
              handsFreeRecRef.current = rec;
            } catch {
              if (isMountedRef.current) {
                setHandsFreeRestartTick((n) => n + 1);
              }
            }
          }
        }, 280);
      }
    };

    try {
      handsFreeRecRef.current = rec;
      rec.start();
    } catch {
      handsFreeRecRef.current = null;
      handsFreeRetryTimerRef.current = setTimeout(() => {
        if (!cancelled && isMountedRef.current) {
          setHandsFreeRestartTick((n) => n + 1);
        }
      }, 450);
    }

    return () => {
      cancelled = true;
      if (handsFreeRetryTimerRef.current) {
        clearTimeout(handsFreeRetryTimerRef.current);
        handsFreeRetryTimerRef.current = null;
      }
      try {
        rec.stop();
      } catch {
        // ignore
      }
      if (handsFreeRecRef.current === rec) {
        handsFreeRecRef.current = null;
      }
    };
  }, [
    handsFreeActive,
    handsFreeProcessing,
    handsFreeRestartTick,
    isBusy,
    settings.language,
    showNotice,
    speechStatus,
    strings.handsFreeUnsupported,
    voiceCallActive,
    voiceModeVisible,
  ]);

  // Smooth Music Audio Ducking while mic, "أحمد اسمعني", or live voice interaction is speaking/replying
  const shouldDuckMusic = Boolean(
    isRecording ||
      isTranscribingMic ||
      voiceOverlayDucking ||
      handsFreeStartupDuck ||
      handsFreeMicSpeaking ||
      handsFreeProcessing ||
      (handsFreeActive && (isBusy || speechStatus === 'loading' || speechStatus === 'playing'))
  );
  shouldDuckMusicRef.current = shouldDuckMusic;

  useEffect(() => {
    if (duckRestoreTimerRef.current) {
      clearTimeout(duckRestoreTimerRef.current);
      duckRestoreTimerRef.current = null;
    }

    if (shouldDuckMusic) {
      const snap = musicEngineRef.current.stateRef.current;
      if (snap.isPlaying && !snap.isMuted) {
        const duckResult = computeDuckVolume(snap.volume, snap.isMuted);
        if (duckResult) {
          if (preDuckVolumeRef.current === null) {
            preDuckVolumeRef.current = duckResult.savedPreDuckVolume;
          }
          musicEngineRef.current.setVolume(duckResult.nextVolume, false);
        }
      }
      return;
    }

    if (preDuckVolumeRef.current !== null) {
      duckRestoreTimerRef.current = setTimeout(() => {
        duckRestoreTimerRef.current = null;
        if (preDuckVolumeRef.current !== null && !shouldDuckMusicRef.current) {
          const restoreTo = preDuckVolumeRef.current;
          preDuckVolumeRef.current = null;
          musicEngineRef.current.setVolume(restoreTo, false);
        }
      }, 250);
    }

    return () => {
      if (duckRestoreTimerRef.current) {
        clearTimeout(duckRestoreTimerRef.current);
        duckRestoreTimerRef.current = null;
      }
    };
  }, [musicEngine.isPlaying, shouldDuckMusic]);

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
    const lastUserMsg = msgs[msgs.length - 1];
    const lastAudioAtt = lastUserMsg?.attachments?.find((a) => a.kind === 'audio');
    if (lastAudioAtt) {
      await runAudioAnalysisTurn({
        convId: activeConversation.id,
        userMsgId: lastUserMsg.id,
        assistantMsgId,
        audioAttachment: lastAudioAtt,
        userPrompt: lastUserMsg.content || '',
        historyBeforeTurn: msgs.slice(0, -1),
      });
      return;
    }
    await runChatStream(activeConversation.id, msgs, assistantMsgId);
  }, [activeConversation, isBusy, runAudioAnalysisTurn, runChatStream, stopSpeech]);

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
      const isImage =
        file.type.startsWith('image/') ||
        /\.(png|jpe?g|webp|gif|heic|heif|bmp)$/i.test(file.name);
      if (!isImage) {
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
        const resized = await resizeImageDataUrlForFlux(dataUrl, file.type || 'image/jpeg');
        setMode('image');
        setEditingImage({
          id: generateId(),
          role: 'assistant',
          type: 'image',
          content: file.name,
          imagePrompt: file.name,
          imageUrl: resized.dataUrl,
          imageMimeType: resized.mimeType,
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
    if (!speakingMessageId) return;
    const msg = activeConversation?.messages.find((m) => m.id === speakingMessageId);
    if (msg) {
      await speakMessage(msg);
    }
  }, [activeConversation, speakMessage, speakingMessageId]);

  const handleExportChats = useCallback(() => {
    const blob = new Blob([JSON.stringify(conversations, null, 2)], {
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
  }, [conversations]);

  const handleClearAllChats = useCallback(() => {
    stopSpeech();
    setConversations([]);
    setActiveId(null);
    try {
      localStorage.removeItem(CONVERSATIONS_STORAGE_KEY);
    } catch {
      // ignore
    }
    // Intentionally preserve Long-Term Memory when clearing chat history
  }, [stopSpeech]);

  const handleClearMemory = useCallback(() => {
    clearUserMemoryStorage();
    setMemory({
      userName: null,
      lastTopic: null,
      lastSummary: null,
      preferences: [],
      updatedAt: 0,
    });
    showNotice(strings.memoryCleared);
  }, [showNotice, strings.memoryCleared]);

  const handleRemoveMemoryPreference = useCallback((index: number) => {
    setMemory((prev) => ({
      ...prev,
      preferences: prev.preferences.filter((_, idx) => idx !== index),
      updatedAt: Date.now(),
    }));
  }, []);

  const stopVoicePreview = useCallback(() => {
    previewGenIdRef.current += 1;
    previewAbortRef.current?.abort();
    previewAbortRef.current = null;
    if (previewAudioRef.current) {
      previewAudioRef.current.onended = null;
      previewAudioRef.current.onerror = null;
      previewAudioRef.current.pause();
      try {
        previewAudioRef.current.currentTime = 0;
      } catch {
        // ignore
      }
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setPreviewingVoiceId(null);
  }, []);

  const handleSelectVoicePreset = useCallback(
    (presetId: VoicePresetId) => {
      if (!isSupportedVoicePreset(presetId)) {
        setVoiceSelectionError(
          settings.language === 'ar'
            ? 'هذا الصوت غير متاح حالياً، تم الاحتفاظ بالصوت السابق.'
            : 'This voice is unavailable right now. Kept your previous voice.'
        );
        return;
      }
      setVoiceSelectionError(null);
      updateSettings({ voicePreset: presetId });
    },
    [settings.language, updateSettings]
  );

  const handlePreviewVoice = useCallback(
    async (presetId: VoicePresetId) => {
      stopSpeech();
      stopVoicePreview();

      if (!isSupportedVoicePreset(presetId)) {
        setVoiceSelectionError(
          settings.language === 'ar'
            ? 'هذا الصوت غير متاح حالياً، تم الاحتفاظ بالصوت السابق.'
            : 'This voice is unavailable right now. Kept your previous voice.'
        );
        return;
      }

      setVoiceSelectionError(null);
      const preset = getVoicePreset(presetId);
      const previewGenId = previewGenIdRef.current;
      setPreviewingVoiceId(preset.id);

      const sampleText =
        settings.language === 'ar'
          ? `أهلاً بيك، أنا أحمد أبو النيل وده تجربة ${preset.name}.`
          : `Hi there, I am Ahmed Abou El Nile and this is the ${preset.nameEn} preview.`;

      const playBrowserSample = () => {
        if (previewGenIdRef.current !== previewGenId) return;
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          setPreviewingVoiceId(null);
          setVoiceSelectionError(
            settings.language === 'ar'
              ? 'تشغيل المعاينة الصوتية غير متاح على هذا المتصفح حالياً، تم الاحتفاظ بالصوت السابق.'
              : 'Voice preview is unavailable in this browser right now. Previous selection preserved.'
          );
          return;
        }
        try {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(sampleText);
          const hasArabic = /[\u0600-\u06FF]/.test(sampleText);
          const targetLang: 'ar' | 'en' = hasArabic ? 'ar' : 'en';
          utterance.lang = hasArabic ? 'ar-EG' : 'en-US';
          utterance.pitch = preset.browserPitch;
          utterance.rate = Math.min(
            2,
            Math.max(0.5, settings.speechRate * preset.browserRateMultiplier)
          );
          const preferred = pickBrowserVoiceForPreset(
            window.speechSynthesis.getVoices(),
            targetLang,
            preset.browserGender
          );
          if (preferred) utterance.voice = preferred;
          utterance.onend = () => {
            if (previewGenIdRef.current === previewGenId) {
              setPreviewingVoiceId(null);
            }
          };
          utterance.onerror = () => {
            if (previewGenIdRef.current === previewGenId) {
              setPreviewingVoiceId(null);
            }
          };
          window.speechSynthesis.speak(utterance);
        } catch {
          if (previewGenIdRef.current === previewGenId) {
            setPreviewingVoiceId(null);
          }
        }
      };

      if (settings.voiceEngine === 'browser') {
        playBrowserSample();
        return;
      }

      const controller = new AbortController();
      previewAbortRef.current = controller;

      try {
        const res = await fetch(getFullServerUrl('/api/tts'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getDeviceHeaders() },
          signal: controller.signal,
          body: JSON.stringify({
            text: sampleText,
            language: settings.language,
            voice: preset.geminiVoice,
            voiceProfile: preset.id,
          }),
        });
        if (previewGenIdRef.current !== previewGenId) return;

        const data = (await res.json().catch(() => ({}))) as {
          audioDataUrl?: string | null;
          unavailable?: boolean;
          error?: string;
        };

        if (!res.ok || data?.unavailable) {
          setPreviewingVoiceId(null);
          setVoiceSelectionError(
            data?.error ||
              (settings.language === 'ar'
                ? 'هذا الصوت غير متاح حالياً، تم الاحتفاظ بالصوت السابق.'
                : 'This voice is currently unavailable. Kept previous voice.')
          );
          return;
        }

        if (data?.audioDataUrl && typeof Audio !== 'undefined') {
          if (!previewAudioRef.current) {
            previewAudioRef.current = new Audio();
          }
          const audio = previewAudioRef.current;
          audio.muted = false;
          audio.src = data.audioDataUrl;
          audio.playbackRate = Math.min(
            1.9,
            Math.max(0.5, settings.speechRate * preset.playbackRateMultiplier)
          );
          audio.onended = () => {
            if (previewGenIdRef.current === previewGenId) {
              setPreviewingVoiceId(null);
            }
          };
          audio.onerror = () => {
            playBrowserSample();
          };
          await audio.play().catch(() => {
            playBrowserSample();
          });
          return;
        }

        playBrowserSample();
      } catch (err) {
        if ((err as Error)?.name === 'AbortError' || previewGenIdRef.current !== previewGenId) {
          return;
        }
        playBrowserSample();
      }
    },
    [
      pickBrowserVoiceForPreset,
      settings.language,
      settings.speechRate,
      settings.voiceEngine,
      stopSpeech,
      stopVoicePreview,
    ]
  );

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
            className="h-7 w-7 animate-spin rounded-full border-2 border-white/25 border-t-sky-400"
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
        onRename={(id, title) => {
          setConversations((prev) => renameConversation(prev, id, title));
        }}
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

          {/* Top-of-Chat Floating Audio Player (only shown after user taps message speaker icon) */}
          {speakingMessageId && speechStatus !== 'idle' && (
            <TopAudioPlayerBar
              status={speechStatus}
              currentTimeSec={speechCurrentTimeSec}
              durationSec={speechDurationSec}
              onTogglePlayPause={handleToggleActiveSpeech}
              onClose={stopSpeech}
              strings={strings}
            />
          )}

          {/* Minimized Live Voice Call Bar (Return to Voice Mode or End Call) */}
          {voiceCallActive && !voiceModeVisible && (
            <div className="relative z-10 mx-auto mt-2 flex w-full max-w-3xl items-center justify-between gap-3 px-4">
            <div className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-sky-400/50 bg-sky-950/60 px-3 py-2 text-xs text-white backdrop-blur-md">
              <button
                type="button"
                onClick={() => setVoiceModeVisible(true)}
                className="inline-flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 font-semibold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 text-start"
              >
                <Video className="h-4 w-4 shrink-0 text-sky-700" />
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

        {/* Global Admin Announcement Banner */}
        {globalAnnouncement && globalAnnouncement !== dismissedAnnouncement && (
          <div
            data-testid="global-announcement-banner"
            className="relative z-10 mx-auto mt-2 flex w-full max-w-3xl items-center justify-between gap-3 px-4"
          >
            <div className="flex w-full items-center justify-between gap-3 rounded-xl border border-sky-300/70 bg-sky-50/95 px-3.5 py-2.5 text-xs font-medium text-sky-950 shadow-xs backdrop-blur-md dark:border-sky-700/60 dark:bg-sky-950/75 dark:text-sky-100">
              <span className="leading-5">{globalAnnouncement}</span>
              <button
                type="button"
                onClick={() => setDismissedAnnouncement(globalAnnouncement)}
                aria-label={strings.cancel}
                className="shrink-0 rounded-full border border-zinc-200 bg-white p-1 text-zinc-900 hover:bg-zinc-100"
              >
                <X className="h-3.5 w-3.5" />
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
            <main
              className={`relative z-10 flex-1 overflow-y-auto px-4 py-8 ${
                speakingMessageId && speechStatus !== 'idle' ? 'pt-20' : ''
              }`}
            >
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
              {(musicEngine.currentTrack || musicEngine.isLoading) &&
                !(voiceCallActive && voiceModeVisible) && (
                  <FloatingMusicPlayer
                    track={musicEngine.currentTrack}
                    tracksCount={musicEngine.tracks.length}
                    currentIndex={musicEngine.currentIndex}
                    isPlaying={musicEngine.isPlaying}
                    isLoading={musicEngine.isLoading}
                    autoplayBlocked={musicEngine.autoplayBlocked}
                    currentTimeSec={musicEngine.currentTimeSec}
                    durationSec={musicEngine.durationSec}
                    volume={musicEngine.volume}
                    isMuted={musicEngine.isMuted}
                    language={settings.language}
                    onPlayPause={musicEngine.togglePlayPause}
                    onSeek={musicEngine.seekTo}
                    onNext={musicEngine.nextTrack}
                    onPrevious={musicEngine.previousTrack}
                    onVolumeChange={(v) => {
                      preDuckVolumeRef.current = null;
                      musicEngine.setVolume(v, v === 0);
                    }}
                    onToggleMute={() => {
                      preDuckVolumeRef.current = null;
                      musicEngine.toggleMute();
                    }}
                    onClose={() => {
                      preDuckVolumeRef.current = null;
                      if (musicEngine.activeMessageId) {
                        handleCloseMusicMessage(musicEngine.activeMessageId);
                      } else {
                        musicEngine.stopAndClose();
                      }
                    }}
                  />
                )}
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
                onAddAudioFiles={handleAddAudioFiles}
                onRetryAudioAttachment={handleRetryAudioAttachment}
                onRemoveAttachment={handleRemoveAttachment}
                onUploadImageToEdit={handleUploadImageToEdit}
                isRecording={isRecording}
                onToggleRecording={toggleRecording}
                handsFreeActive={handsFreeActive}
                handsFreeState={deriveHandsFreeState({
                  enabled: handsFreeActive,
                  assistantSpeaking: speechStatus === 'playing',
                  ttsLoading: speechStatus === 'loading',
                  isProcessingTurn: handsFreeProcessing || isBusy,
                  hasError: handsFreeError,
                })}
                handsFreeInterim={handsFreeInterim}
                onToggleHandsFree={handleToggleHandsFree}
                onOpenVoiceMode={() => {
                  stopSpeech();
                  if (handsFreeActive) handleToggleHandsFree();
                  unlockMobileAudio();
                  setVoiceCallActive(true);
                  setVoiceModeVisible(true);
                }}
                editingImage={editingImage}
                onCancelEditImage={() => setEditingImage(null)}
                deepThink={deepThink}
                onToggleDeepThink={() => setDeepThink((prev) => !prev)}
                strings={strings}
              />
            </div>
          </>
        ) : (
          <>
            <main
              ref={scrollContainerRef}
              onScroll={handleChatScroll}
              className={`chat-scroll-region relative z-10 flex-1 overflow-y-auto ${
                speakingMessageId && speechStatus !== 'idle' ? 'pt-16' : ''
              }`}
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

            <div
              className="relative z-10 shrink-0 bg-transparent pt-1.5"
              style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
            >
              {(musicEngine.currentTrack || musicEngine.isLoading) &&
                !(voiceCallActive && voiceModeVisible) && (
                  <FloatingMusicPlayer
                    track={musicEngine.currentTrack}
                    tracksCount={musicEngine.tracks.length}
                    currentIndex={musicEngine.currentIndex}
                    isPlaying={musicEngine.isPlaying}
                    isLoading={musicEngine.isLoading}
                    autoplayBlocked={musicEngine.autoplayBlocked}
                    currentTimeSec={musicEngine.currentTimeSec}
                    durationSec={musicEngine.durationSec}
                    volume={musicEngine.volume}
                    isMuted={musicEngine.isMuted}
                    language={settings.language}
                    onPlayPause={musicEngine.togglePlayPause}
                    onSeek={musicEngine.seekTo}
                    onNext={musicEngine.nextTrack}
                    onPrevious={musicEngine.previousTrack}
                    onVolumeChange={(v) => {
                      preDuckVolumeRef.current = null;
                      musicEngine.setVolume(v, v === 0);
                    }}
                    onToggleMute={() => {
                      preDuckVolumeRef.current = null;
                      musicEngine.toggleMute();
                    }}
                    onClose={() => {
                      preDuckVolumeRef.current = null;
                      if (musicEngine.activeMessageId) {
                        handleCloseMusicMessage(musicEngine.activeMessageId);
                      } else {
                        musicEngine.stopAndClose();
                      }
                    }}
                  />
                )}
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
                onAddAudioFiles={handleAddAudioFiles}
                onRetryAudioAttachment={handleRetryAudioAttachment}
                onRemoveAttachment={handleRemoveAttachment}
                onUploadImageToEdit={handleUploadImageToEdit}
                isRecording={isRecording}
                onToggleRecording={toggleRecording}
                handsFreeActive={handsFreeActive}
                handsFreeState={deriveHandsFreeState({
                  enabled: handsFreeActive,
                  assistantSpeaking: speechStatus === 'playing',
                  ttsLoading: speechStatus === 'loading',
                  isProcessingTurn: handsFreeProcessing || isBusy,
                  hasError: handsFreeError,
                })}
                handsFreeInterim={handsFreeInterim}
                onToggleHandsFree={handleToggleHandsFree}
                onOpenVoiceMode={() => {
                  stopSpeech();
                  if (handsFreeActive) handleToggleHandsFree();
                  unlockMobileAudio();
                  setVoiceCallActive(true);
                  setVoiceModeVisible(true);
                }}
                editingImage={editingImage}
                onCancelEditImage={() => setEditingImage(null)}
                deepThink={deepThink}
                onToggleDeepThink={() => setDeepThink((prev) => !prev)}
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
        onClose={() => {
          stopVoicePreview();
          setSettingsOpen(false);
        }}
        settings={settings}
        onUpdateSettings={updateSettings}
        conversationsCount={conversations.length}
        messagesCount={totalMessages}
        onExportChats={handleExportChats}
        onClearAllChats={handleClearAllChats}
        memory={memory}
        onRemoveMemoryPreference={handleRemoveMemoryPreference}
        onClearMemory={handleClearMemory}
        onSelectVoicePreset={handleSelectVoicePreset}
        onPreviewVoice={handlePreviewVoice}
        onStopPreviewVoice={stopVoicePreview}
        previewingVoiceId={previewingVoiceId}
        voiceSelectionError={voiceSelectionError}
        onOpenMetaConnect={() => {
          setSettingsOpen(false);
          setMetaConnectModalOpen(true);
        }}
        strings={strings}
      />

      {/* Meta Social Accounts Integration Modal */}
      <MetaConnectModal
        isOpen={metaConnectModalOpen}
        onClose={() => setMetaConnectModalOpen(false)}
        language={settings.language}
        connections={metaConnections}
        onUpdateConnection={handleUpdateMetaConnection}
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
        voiceProfile={settings.voicePreset ?? 'natural'}
        speechRate={settings.speechRate}
        personality={settings.assistantPersonality}
        customInstruction={settings.customInstruction}
        memoryContext={memoryContext}
        history={activeConversation?.messages ?? []}
        sharedAudioElRef={audioElRef}
        musicSnapshot={musicEngine.stateRef.current}
        onExecuteMusicCommand={executeLiveToolCommand}
        onMusicCommandText={(text, source) => handleMusicCommandText(text, source)}
        onVoiceDuckChange={setVoiceOverlayDucking}
      />

      {/* Off-screen YouTube audio player host (never display:none or 0x0 so YouTube plays reliably while chat UI stays clean) */}
      <div
        ref={musicEngine.ytHostRef}
        aria-hidden="true"
        data-testid="youtube-audio-host"
        className="pointer-events-none fixed -left-[9999px] -top-[9999px] h-[200px] w-[200px] opacity-[0.001]"
      />

      <OfflineIndicator language={settings.language} />
    </div>
  );
}

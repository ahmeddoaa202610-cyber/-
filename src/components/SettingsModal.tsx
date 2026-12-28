import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bell,
  Brain,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  Download,
  Globe,
  HelpCircle,
  Infinity,
  Lock,
  MessageSquareText,
  Moon,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Square,
  Sun,
  Trash2,
  User,
  Volume2,
  Wifi,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  AssistantPersonality,
  Language,
  Theme,
  VoiceEngine,
  VoicePresetId,
} from '../types';
import { getFullServerUrl } from '../utils/apiConfig';
import type { UiStrings } from '../utils/i18n';
import type { UserMemory } from '../utils/memory';
import { VOICE_PRESETS, getVoicePreset } from '../utils/voiceProfile';
import { VoiceCharacterAvatar } from './VoiceCharacterAvatar';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  conversationsCount: number;
  messagesCount: number;
  onExportChats: () => void;
  onClearAllChats: () => void;
  memory: UserMemory;
  onRemoveMemoryPreference: (index: number) => void;
  onClearMemory: () => void;
  onSelectVoicePreset: (presetId: VoicePresetId) => Promise<void> | void;
  onPreviewVoice: (presetId: VoicePresetId) => Promise<void> | void;
  onStopPreviewVoice?: () => void;
  previewingVoiceId?: VoicePresetId | null;
  voiceSelectionError?: string | null;
  onOpenMetaConnect?: () => void;
  strings: UiStrings;
}

type SectionId =
  | 'account'
  | 'appearance'
  | 'language'
  | 'voice'
  | 'personality'
  | 'custom'
  | 'memory'
  | 'notifications'
  | 'privacy'
  | 'deleteChats'
  | 'help';

export function SettingsModal({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  conversationsCount,
  messagesCount,
  onExportChats,
  onClearAllChats,
  memory,
  onRemoveMemoryPreference,
  onClearMemory,
  onSelectVoicePreset,
  onPreviewVoice,
  onStopPreviewVoice,
  previewingVoiceId = null,
  voiceSelectionError = null,
  onOpenMetaConnect,
  strings,
}: SettingsModalProps) {
  const [activeSection, setActiveSection] = useState<SectionId>('account');
  const [confirmClearChats, setConfirmClearChats] = useState(false);
  const [confirmClearMemory, setConfirmClearMemory] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [connStatus, setConnStatus] = useState<'idle' | 'checking' | 'ok' | 'fail'>('idle');
  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const sectionRefs = useRef<Partial<Record<SectionId, HTMLElement | null>>>({});
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    };
  }, []);

  if (!isOpen) return null;

  const isRtl = settings.language === 'ar';

  const patchWithFeedback = (patch: Partial<AppSettings>) => {
    onUpdateSettings(patch);
    setSavedToast(true);
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    savedTimerRef.current = setTimeout(() => setSavedToast(false), 1600);
  };

  const handleAvatarFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !file.type.startsWith('image/')) return;

    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawUrl) return;
      const img = new Image();
      img.onload = () => {
        try {
          const size = 256;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            patchWithFeedback({ accountAvatar: rawUrl });
            return;
          }
          const minSide = Math.min(img.width, img.height);
          const sx = Math.max(0, (img.width - minSide) / 2);
          const sy = Math.max(0, (img.height - minSide) / 2);
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
          const compact = canvas.toDataURL('image/jpeg', 0.85);
          patchWithFeedback({ accountAvatar: compact });
        } catch {
          patchWithFeedback({ accountAvatar: rawUrl });
        }
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const jumpToSection = (id: SectionId) => {
    setActiveSection(id);
    const el = sectionRefs.current[id];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleToggleNotifications = async () => {
    const next = !settings.notificationsEnabled;
    if (next && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try {
        const perm = await Notification.requestPermission();
        setNotifPerm(perm);
      } catch {
        // ignore permission prompt error in restricted iframe
      }
    }
    patchWithFeedback({ notificationsEnabled: next });
  };

  const handleCheckConnection = async () => {
    setConnStatus('checking');
    try {
      const res = await fetch(getFullServerUrl('/api/health'));
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setConnStatus('ok');
      } else {
        setConnStatus('fail');
      }
    } catch {
      setConnStatus('fail');
    }
  };

  const navItems: Array<{ id: SectionId; label: string; icon: typeof User }> = [
    { id: 'account', label: strings.sectionAccount, icon: User },
    { id: 'appearance', label: strings.sectionAppearance, icon: Sun },
    { id: 'language', label: strings.sectionLanguage, icon: Globe },
    { id: 'voice', label: strings.sectionVoice, icon: Volume2 },
    { id: 'personality', label: strings.sectionPersonality, icon: Sparkles },
    { id: 'custom', label: strings.sectionCustomInstruction, icon: MessageSquareText },
    { id: 'memory', label: strings.sectionMemory, icon: Brain },
    { id: 'notifications', label: strings.sectionNotifications, icon: Bell },
    { id: 'privacy', label: strings.sectionPrivacy, icon: Shield },
    { id: 'deleteChats', label: strings.sectionDeleteChats, icon: Trash2 },
    { id: 'help', label: strings.sectionHelp, icon: HelpCircle },
  ];

  const personalityOptions: Array<{
    id: AssistantPersonality;
    title: string;
    desc: string;
  }> = [
    { id: 'friendly', title: strings.personalityFriendly, desc: strings.personalityFriendlyDesc },
    { id: 'formal', title: strings.personalityFormal, desc: strings.personalityFormalDesc },
    { id: 'concise', title: strings.personalityConcise, desc: strings.personalityConciseDesc },
    { id: 'creative', title: strings.personalityCreative, desc: strings.personalityCreativeDesc },
  ];

  const faqs = [
    { q: strings.helpFaq1Q, a: strings.helpFaq1A },
    { q: strings.helpFaq2Q, a: strings.helpFaq2A },
    { q: strings.helpFaq3Q, a: strings.helpFaq3A },
  ];

  return (
    <div
      data-testid="settings-page"
      role="dialog"
      aria-modal="true"
      aria-label={strings.settingsTitle}
      className="fixed inset-0 z-50 flex flex-col bg-zinc-100 text-zinc-900 dark:bg-[#0B0B0F] dark:text-zinc-100"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {/* Top Bar */}
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-200 bg-zinc-50 px-4 py-3 dark:border-zinc-800 dark:bg-[#111116] sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            aria-label={strings.back}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3.5 text-sm font-semibold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 whitespace-nowrap"
          >
            {isRtl ? <ArrowRight className="h-4 w-4 shrink-0" /> : <ArrowLeft className="h-4 w-4 shrink-0" />}
            <span>{strings.back}</span>
          </button>
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold text-zinc-950 dark:text-white sm:text-lg">
              {strings.settingsTitle}
            </h2>
            <p className="hidden truncate text-xs text-zinc-500 dark:text-zinc-400 sm:block">
              {strings.settingsSubtitle}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {savedToast && (
            <span
              role="status"
              className="inline-flex items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800 dark:bg-sky-950/60 dark:text-sky-200 whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{strings.settingsSaved}</span>
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={strings.cancel}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Main Split Container (Chat-App Settings Architecture) */}
      <div className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col md:flex-row">
        {/* Section Index Sidebar */}
        <nav
          aria-label={strings.settingsTitle}
          className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-zinc-200 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-[#101014] md:w-64 md:flex-col md:overflow-y-auto md:border-b-0 md:border-e md:p-4"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const isDanger = item.id === 'deleteChats';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => jumpToSection(item.id)}
                className={`flex min-h-[42px] shrink-0 items-center gap-2.5 rounded-xl border bg-white px-3.5 py-2 text-start text-sm font-medium shadow-xs transition-all hover:bg-zinc-100 whitespace-nowrap ${
                  active
                    ? 'border-sky-500 ring-2 ring-sky-400/40 text-zinc-900'
                    : isDanger
                      ? 'border-zinc-200 text-red-700'
                      : 'border-zinc-200 text-zinc-900'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${isDanger ? 'text-red-700' : 'text-zinc-800'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Scrollable Sections */}
        <div className="flex-1 overflow-y-auto p-4 pb-16 space-y-5 sm:p-6">
          {/* 1. الحساب (Account) */}
          <section
            ref={(el) => {
              sectionRefs.current.account = el;
            }}
            data-testid="settings-section-account"
            className="rounded-2xl border border-zinc-200 bg-white/95 p-5 shadow-xs dark:border-zinc-800 dark:bg-[#14141A] space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3.5">
                <div
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full p-[2.5px]"
                  style={{
                    background:
                      'linear-gradient(135deg, #ffffff 0%, #bae6fd 35%, #38bdf8 70%, #2563eb 100%)',
                  }}
                >
                  {settings.accountAvatar ? (
                    <img
                      src={settings.accountAvatar}
                      alt={settings.displayName || strings.sectionAccount}
                      data-testid="settings-account-avatar-img"
                      className="h-full w-full rounded-full object-cover"
                    />
                  ) : (
                    <div
                      data-testid="settings-account-avatar-default"
                      aria-label={isRtl ? 'صورة الحساب الافتراضية' : 'Default account avatar'}
                      className="flex h-full w-full items-center justify-center rounded-full bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                    >
                      <User className="h-7 w-7" />
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-zinc-950 dark:text-white">
                    {strings.sectionAccount}
                  </h3>
                  <p className="truncate text-xs text-zinc-500 dark:text-zinc-400" dir="ltr">
                    {settings.email || (isRtl ? 'ملفك الشخصي المحلي' : 'Local profile')}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarFileChange}
                  className="hidden"
                  data-testid="settings-avatar-input"
                />
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 whitespace-nowrap"
                >
                  <Camera className="h-3.5 w-3.5 shrink-0" />
                  <span>{isRtl ? 'تغيير الصورة' : 'Change photo'}</span>
                </button>
                {settings.accountAvatar && (
                  <button
                    type="button"
                    onClick={() => patchWithFeedback({ accountAvatar: '' })}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                    <span>{isRtl ? 'الافتراضية' : 'Reset'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="settings-display-name"
                  className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300"
                >
                  {strings.displayNameLabel}
                </label>
                <input
                  id="settings-display-name"
                  type="text"
                  maxLength={80}
                  value={settings.displayName}
                  onChange={(e) => patchWithFeedback({ displayName: e.target.value })}
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 outline-none focus:border-sky-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="settings-email"
                  className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300"
                >
                  {strings.emailLabel}
                </label>
                <input
                  id="settings-email"
                  type="email"
                  dir="ltr"
                  maxLength={160}
                  value={settings.email}
                  onChange={(e) => patchWithFeedback({ email: e.target.value })}
                  placeholder="name@example.com"
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 outline-none focus:border-sky-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>
          </section>

          {/* 2. المظهر (Appearance) & 3. اللغة (Language) */}
          <div className="grid gap-5 sm:grid-cols-2">
            <section
              ref={(el) => {
                sectionRefs.current.appearance = el;
              }}
              data-testid="settings-section-appearance"
              className="rounded-2xl border border-zinc-200 bg-white/95 p-5 shadow-xs dark:border-zinc-800 dark:bg-[#14141A] space-y-3"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-zinc-950 dark:text-white">
                {settings.theme === 'dark' ? <Moon className="h-4 w-4 text-sky-500" /> : <Sun className="h-4 w-4 text-sky-600" />}
                <h3>{strings.sectionAppearance}</h3>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {(['dark', 'light'] as Theme[]).map((t) => {
                  const selected = settings.theme === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => patchWithFeedback({ theme: t })}
                      aria-pressed={selected}
                      className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border bg-white px-3 py-2.5 text-sm font-semibold text-zinc-900 shadow-xs transition-all hover:bg-zinc-100 whitespace-nowrap ${
                        selected ? 'border-sky-500 ring-2 ring-sky-400/50' : 'border-zinc-200'
                      }`}
                    >
                      {t === 'dark' ? <Moon className="h-4 w-4 shrink-0" /> : <Sun className="h-4 w-4 shrink-0" />}
                      <span>{t === 'dark' ? strings.darkMode : strings.lightMode}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section
              ref={(el) => {
                sectionRefs.current.language = el;
              }}
              data-testid="settings-section-language"
              className="rounded-2xl border border-zinc-200 bg-white/95 p-5 shadow-xs dark:border-zinc-800 dark:bg-[#14141A] space-y-3"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-zinc-950 dark:text-white">
                <Globe className="h-4 w-4 text-sky-500" />
                <h3>{strings.sectionLanguage}</h3>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {(['ar', 'en'] as Language[]).map((lang) => {
                  const selected = settings.language === lang;
                  return (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => patchWithFeedback({ language: lang })}
                      aria-pressed={selected}
                      className={`flex min-h-[44px] items-center justify-center rounded-xl border bg-white px-3 py-2.5 text-sm font-semibold text-zinc-900 shadow-xs transition-all hover:bg-zinc-100 whitespace-nowrap ${
                        selected ? 'border-sky-500 ring-2 ring-sky-400/50' : 'border-zinc-200'
                      }`}
                    >
                      {lang === 'ar' ? 'العربية' : 'English'}
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          {/* 4. إعدادات الصوت (Voice Selection Settings) */}
          <section
            ref={(el) => {
              sectionRefs.current.voice = el;
            }}
            data-testid="settings-section-voice"
            dir={isRtl ? 'rtl' : 'ltr'}
            className="rounded-2xl border border-zinc-800 bg-[#0A0A0E] p-4 sm:p-5 text-white shadow-lg space-y-4"
          >
            {/* Header & Orange Divider */}
            <div className="space-y-2 text-center">
              <h3 className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
                {isRtl ? 'إعدادات الصوت' : 'Voice Settings'}
              </h3>
              <p className="text-xs sm:text-sm text-zinc-300">
                {isRtl
                  ? 'اختار الصوت اللي تحب تسمع بيه أحمد أبو النيل'
                  : 'Choose the voice you want Ahmed Abou El Nile to speak with'}
              </p>
              <div className="h-[1.5px] w-full rounded-full bg-gradient-to-r from-[#F97316]/35 via-[#F97316] to-[#F97316]/35" />
            </div>

            {voiceSelectionError && (
              <div
                role="alert"
                data-testid="voice-selection-error"
                className="flex items-center gap-2.5 rounded-xl border border-red-500/40 bg-red-950/60 px-3.5 py-2.5 text-xs font-medium text-red-200"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                <span>{voiceSelectionError}</span>
              </div>
            )}

            {/* Vertical Voice Cards */}
            <div
              role="radiogroup"
              aria-label={isRtl ? 'اختيار الصوت' : 'Voice selection'}
              className="space-y-2.5"
            >
              {VOICE_PRESETS.map((preset) => {
                const activePresetId = settings.voicePreset ?? 'natural';
                const selected = activePresetId === preset.id;
                const isPreviewingThis = previewingVoiceId === preset.id;
                const displayName = isRtl ? preset.name : preset.nameEn;
                const displayDesc = isRtl ? preset.description : preset.descriptionEn;

                const handleCardSelect = () => {
                  void onSelectVoicePreset(preset.id);
                  setSavedToast(true);
                  if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
                  savedTimerRef.current = setTimeout(() => setSavedToast(false), 1600);
                };

                return (
                  <div
                    key={preset.id}
                    role="radio"
                    aria-checked={selected}
                    tabIndex={0}
                    data-testid={`voice-card-${preset.id}`}
                    onClick={handleCardSelect}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleCardSelect();
                      }
                    }}
                    className={`flex cursor-pointer items-center gap-2.5 sm:gap-4 rounded-2xl p-2.5 sm:p-3.5 transition-all duration-200 outline-none focus-visible:ring-2 focus-visible:ring-[#F97316] ${
                      selected
                        ? 'border-[1.5px] border-[#F97316] bg-gradient-to-l from-[#351906] via-[#261306] to-[#17120E] shadow-[0_0_22px_rgba(249,115,22,0.22)]'
                        : 'border border-[#25252D] bg-[#141418] hover:border-orange-500/45 hover:bg-[#19191F]'
                    }`}
                  >
                    <VoiceCharacterAvatar presetId={preset.id} alt={displayName} />

                    <div className="min-w-0 flex-1 text-start">
                      <p className="text-[14px] sm:text-base font-bold leading-snug text-white">
                        {displayName}
                      </p>
                      <p className="mt-0.5 text-[11px] sm:text-[13px] leading-snug text-zinc-400">
                        {displayDesc}
                      </p>
                    </div>

                    <button
                      type="button"
                      data-testid={`voice-preview-${preset.id}`}
                      aria-label={
                        isPreviewingThis
                          ? isRtl
                            ? `إيقاف تجربة ${displayName}`
                            : `Stop preview ${displayName}`
                          : isRtl
                            ? `تجربة ${displayName}`
                            : `Preview ${displayName}`
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isPreviewingThis && onStopPreviewVoice) {
                          onStopPreviewVoice();
                        } else {
                          void onPreviewVoice(preset.id);
                        }
                      }}
                      className={`inline-flex h-8 sm:h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-2.5 sm:px-3.5 text-[11px] sm:text-sm font-bold text-white transition-all active:scale-95 whitespace-nowrap ${
                        isPreviewingThis
                          ? 'bg-orange-500 ring-2 ring-orange-300/60 shadow-[0_0_16px_rgba(249,115,22,0.5)]'
                          : 'bg-[#EE680D] hover:bg-[#F97316] shadow-[0_2px_10px_rgba(249,115,22,0.35)]'
                      }`}
                    >
                      {isPreviewingThis ? (
                        <>
                          <Square className="h-3.5 w-3.5 shrink-0 fill-current" />
                          <span>{isRtl ? 'إيقاف' : 'Stop'}</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5 shrink-0 fill-current" />
                          <span>{isRtl ? 'تجربة' : 'Preview'}</span>
                        </>
                      )}
                    </button>

                    <span
                      aria-hidden="true"
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                        selected ? 'border-[#F97316]' : 'border-zinc-500'
                      }`}
                    >
                      {selected && <span className="h-2.5 w-2.5 rounded-full bg-[#F97316]" />}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Bottom Selected Voice Summary Box */}
            {(() => {
              const activePreset = getVoicePreset(settings.voicePreset ?? 'natural');
              const activeName = isRtl ? activePreset.name : activePreset.nameEn;
              const bars = [12, 20, 30, 18, 34, 24, 30, 16, 12];
              return (
                <div
                  data-testid="selected-voice-summary"
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[#4A250E] bg-gradient-to-l from-[#2A1508] via-[#1C110B] to-[#17110D] px-4 py-3.5"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F97316] text-white shadow-[0_2px_12px_rgba(249,115,22,0.45)]">
                    <Check className="h-5 w-5 stroke-[2.5]" />
                  </div>

                  <div className="min-w-0 flex-1 text-center">
                    <p className="text-xs font-medium text-zinc-300">
                      {isRtl ? 'الصوت المختار' : 'Selected Voice'}
                    </p>
                    <p
                      data-testid="selected-voice-name"
                      className="mt-0.5 truncate text-base font-extrabold text-[#F97316]"
                    >
                      {activeName}
                    </p>
                  </div>

                  <div className="flex h-9 shrink-0 items-center gap-[3px]" aria-hidden="true">
                    {bars.map((h, i) => (
                      <span
                        key={i}
                        className={`w-[3px] rounded-full bg-[#F97316] transition-all ${
                          previewingVoiceId ? 'animate-pulse' : ''
                        }`}
                        style={{
                          height: `${h}px`,
                          animationDelay: `${i * 75}ms`,
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Preserved Voice Engine, Speech Rate & AutoSpeak Controls */}
            <div className="border-t border-zinc-800/90 pt-4 space-y-3">
              <div className="grid gap-2.5 sm:grid-cols-2">
                {(['gemini', 'browser'] as VoiceEngine[]).map((engine) => {
                  const selected = settings.voiceEngine === engine;
                  return (
                    <button
                      key={engine}
                      type="button"
                      onClick={() => patchWithFeedback({ voiceEngine: engine })}
                      aria-pressed={selected}
                      className={`flex min-h-[42px] items-center justify-between rounded-xl border px-4 py-2 text-start text-xs sm:text-sm font-semibold transition-all ${
                        selected
                          ? 'border-[#F97316] bg-[#261409] text-white'
                          : 'border-zinc-800 bg-[#141418] text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      <span>
                        {engine === 'browser' ? strings.voiceEngineBrowser : strings.voiceEngineGemini}
                      </span>
                      {selected && <Check className="h-4 w-4 shrink-0 text-[#F97316]" />}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <label htmlFor="settings-speech-rate" className="text-zinc-300">
                    {strings.speechRateLabel}
                  </label>
                  <span className="font-mono text-[#F97316] tabular-nums">
                    {settings.speechRate.toFixed(1)}x
                  </span>
                </div>
                <input
                  id="settings-speech-rate"
                  type="range"
                  min={0.6}
                  max={1.8}
                  step={0.1}
                  value={settings.speechRate}
                  onChange={(e) => patchWithFeedback({ speechRate: Number(e.target.value) })}
                  className="w-full accent-[#F97316]"
                />
              </div>

              <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-[#141418] px-4 py-3">
                <span className="text-xs sm:text-sm font-medium text-zinc-200">
                  {strings.autoSpeakLabel}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.autoSpeak}
                  aria-label={strings.autoSpeakLabel}
                  onClick={() => patchWithFeedback({ autoSpeak: !settings.autoSpeak })}
                  className={`inline-flex h-8 min-w-[68px] shrink-0 items-center justify-center rounded-full border px-3 text-xs font-bold transition-colors ${
                    settings.autoSpeak
                      ? 'border-[#F97316] bg-[#F97316] text-white'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-300'
                  }`}
                >
                  {settings.autoSpeak ? (isRtl ? 'مفعّل' : 'ON') : isRtl ? 'متوقف' : 'OFF'}
                </button>
              </div>
            </div>
          </section>

          {/* Meta Connect Card */}
          <section
            data-testid="settings-section-meta-connect"
            className="rounded-2xl border border-[#FF7900]/40 bg-gradient-to-l from-[#1f1004] via-[#140b03] to-[#0d0702] p-5 shadow-lg space-y-3 cursor-pointer transition-transform hover:scale-[1.01]"
            onClick={onOpenMetaConnect}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3.5">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#FF7900] text-white shadow-md">
                  <Infinity className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-extrabold text-white">
                    {isRtl ? 'ربط حسابات التواصل' : 'Connect Social Accounts'}
                  </h3>
                  <p className="text-xs text-orange-200/80">
                    {isRtl ? 'واتساب - واتساب للأعمال - ماسنجر' : 'WhatsApp - WhatsApp Business - Messenger'}
                  </p>
                </div>
              </div>
              <ChevronLeft className={`h-5 w-5 text-[#FF7900] ${isRtl ? 'rotate-0' : 'rotate-180'}`} />
            </div>
          </section>

          {/* 5. شخصية المساعد (Assistant Personality) */}
          <section
            ref={(el) => {
              sectionRefs.current.personality = el;
            }}
            data-testid="settings-section-personality"
            className="rounded-2xl border border-zinc-200 bg-white/95 p-5 shadow-xs dark:border-zinc-800 dark:bg-[#14141A] space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-zinc-950 dark:text-white">
              <Sparkles className="h-4 w-4 text-sky-500" />
              <h3>{strings.sectionPersonality}</h3>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {personalityOptions.map((opt) => {
                const selected = settings.assistantPersonality === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => patchWithFeedback({ assistantPersonality: opt.id })}
                    aria-pressed={selected}
                    className={`flex flex-col items-start gap-1 rounded-xl border bg-white p-3.5 text-start text-zinc-900 shadow-xs transition-all hover:bg-zinc-100 ${
                      selected ? 'border-sky-500 ring-2 ring-sky-400/50' : 'border-zinc-200'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-sm font-bold text-zinc-900">{opt.title}</span>
                      {selected && <Check className="h-4 w-4 shrink-0 text-sky-600" />}
                    </div>
                    <span className="text-xs leading-5 text-zinc-600">{opt.desc}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 6. تعليمات مخصصة (Custom Instructions) */}
          <section
            ref={(el) => {
              sectionRefs.current.custom = el;
            }}
            data-testid="settings-section-custom"
            className="rounded-2xl border border-zinc-200 bg-white/95 p-5 shadow-xs dark:border-zinc-800 dark:bg-[#14141A] space-y-2.5"
          >
            <label
              htmlFor="settings-custom-instruction"
              className="flex items-center gap-2 text-sm font-bold text-zinc-950 dark:text-white"
            >
              <MessageSquareText className="h-4 w-4 text-sky-500" />
              <span>{strings.customInstructionLabel}</span>
            </label>
            <textarea
              id="settings-custom-instruction"
              rows={3}
              value={settings.customInstruction}
              onChange={(e) => patchWithFeedback({ customInstruction: e.target.value })}
              placeholder={strings.customInstructionHint}
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 outline-none focus:border-sky-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </section>

          {/* 7. الذاكرة (Memory) */}
          <section
            ref={(el) => {
              sectionRefs.current.memory = el;
            }}
            data-testid="settings-section-memory"
            className="rounded-2xl border border-zinc-200 bg-white/95 p-5 shadow-xs dark:border-zinc-800 dark:bg-[#14141A] space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-bold text-zinc-950 dark:text-white">
                  <Brain className="h-4 w-4 text-sky-500" />
                  <h3>{strings.memoryTitle}</h3>
                </div>
                <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-400">
                  {strings.memoryToggleDesc}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.memoryEnabled}
                aria-label={strings.memoryToggleLabel}
                onClick={() => patchWithFeedback({ memoryEnabled: !settings.memoryEnabled })}
                className={`inline-flex h-8 min-w-[68px] shrink-0 items-center justify-center rounded-full border bg-white px-3 text-xs font-bold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 ${
                  settings.memoryEnabled ? 'border-sky-500 ring-2 ring-sky-400/40' : 'border-zinc-300'
                }`}
              >
                {settings.memoryEnabled ? (isRtl ? 'مفعّلة' : 'ON') : isRtl ? 'متوقفة' : 'OFF'}
              </button>
            </div>

            {memory.userName || memory.lastTopic || memory.preferences.length > 0 ? (
              <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/70">
                {memory.userName && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400">{strings.memoryNameLabel}:</span>
                    <span className="font-semibold text-zinc-900 dark:text-white">{memory.userName}</span>
                  </div>
                )}
                {memory.lastTopic && (
                  <div className="space-y-0.5">
                    <span className="text-zinc-500 dark:text-zinc-400">{strings.memoryTopicLabel}:</span>
                    <p className="text-zinc-800 dark:text-zinc-200">{memory.lastTopic}</p>
                  </div>
                )}
                {memory.preferences.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <span className="text-zinc-500 dark:text-zinc-400">{strings.memoryPrefsLabel}:</span>
                    <div className="space-y-1.5">
                      {memory.preferences.map((pref, idx) => (
                        <div
                          key={`${pref}-${idx}`}
                          className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 dark:border-zinc-700 dark:bg-zinc-900"
                        >
                          <span className="truncate text-zinc-800 dark:text-zinc-200">{pref}</span>
                          <button
                            type="button"
                            onClick={() => onRemoveMemoryPreference(idx)}
                            aria-label={`${strings.delete}: ${pref}`}
                            className="shrink-0 rounded-md border border-zinc-200 bg-white p-1 text-red-700 hover:bg-red-50"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">{strings.memoryEmpty}</p>
            )}

            {!confirmClearMemory ? (
              <button
                type="button"
                onClick={() => setConfirmClearMemory(true)}
                disabled={!memory.userName && !memory.lastTopic && memory.preferences.length === 0}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-semibold text-red-700 shadow-xs transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{strings.clearMemory}</span>
              </button>
            ) : (
              <div className="space-y-2 rounded-xl border border-red-300 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950/50">
                <p className="text-xs text-red-800 dark:text-red-200">{strings.clearMemoryConfirm}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClearMemory();
                      setConfirmClearMemory(false);
                    }}
                    className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    {strings.delete}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearMemory(false)}
                    className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-100"
                  >
                    {strings.cancel}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* 8. الإشعارات (Notifications & Sound Effects) */}
          <section
            ref={(el) => {
              sectionRefs.current.notifications = el;
            }}
            data-testid="settings-section-notifications"
            className="rounded-2xl border border-zinc-200 bg-white/95 p-5 shadow-xs dark:border-zinc-800 dark:bg-[#14141A] space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-zinc-950 dark:text-white">
              <Bell className="h-4 w-4 text-sky-500" />
              <h3>{strings.sectionNotifications}</h3>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/60">
              <div className="min-w-0">
                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  {strings.notificationsToggleLabel}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {strings.notificationsToggleDesc}
                  {notifPerm === 'denied' &&
                    (isRtl ? ' (ممنوعة من إعدادات المتصفح)' : ' (blocked in browser)')}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.notificationsEnabled}
                aria-label={strings.notificationsToggleLabel}
                onClick={handleToggleNotifications}
                className={`inline-flex h-8 min-w-[68px] shrink-0 items-center justify-center rounded-full border bg-white px-3 text-xs font-bold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 ${
                  settings.notificationsEnabled
                    ? 'border-sky-500 ring-2 ring-sky-400/40'
                    : 'border-zinc-300'
                }`}
              >
                {settings.notificationsEnabled ? (isRtl ? 'مفعّلة' : 'ON') : isRtl ? 'متوقفة' : 'OFF'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/60">
              <div className="min-w-0">
                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  {strings.soundEffectsLabel}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {strings.soundEffectsDesc}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.soundEffectsEnabled}
                aria-label={strings.soundEffectsLabel}
                onClick={() =>
                  patchWithFeedback({ soundEffectsEnabled: !settings.soundEffectsEnabled })
                }
                className={`inline-flex h-8 min-w-[68px] shrink-0 items-center justify-center rounded-full border bg-white px-3 text-xs font-bold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 ${
                  settings.soundEffectsEnabled
                    ? 'border-sky-500 ring-2 ring-sky-400/40'
                    : 'border-zinc-300'
                }`}
              >
                {settings.soundEffectsEnabled ? (isRtl ? 'مفعّلة' : 'ON') : isRtl ? 'متوقفة' : 'OFF'}
              </button>
            </div>
          </section>

          {/* 9. الخصوصية (Privacy) */}
          <section
            ref={(el) => {
              sectionRefs.current.privacy = el;
            }}
            data-testid="settings-section-privacy"
            className="rounded-2xl border border-zinc-200 bg-white/95 p-5 shadow-xs dark:border-zinc-800 dark:bg-[#14141A] space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-zinc-950 dark:text-white">
              <Lock className="h-4 w-4 text-sky-500" />
              <h3>{strings.sectionPrivacy}</h3>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/60">
              <div className="min-w-0">
                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  {strings.saveHistoryLabel}
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">{strings.saveHistoryDesc}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.saveChatHistory}
                aria-label={strings.saveHistoryLabel}
                onClick={() => patchWithFeedback({ saveChatHistory: !settings.saveChatHistory })}
                className={`inline-flex h-8 min-w-[68px] shrink-0 items-center justify-center rounded-full border bg-white px-3 text-xs font-bold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 ${
                  settings.saveChatHistory ? 'border-sky-500 ring-2 ring-sky-400/40' : 'border-zinc-300'
                }`}
              >
                {settings.saveChatHistory ? (isRtl ? 'مفعّل' : 'ON') : isRtl ? 'متوقف' : 'OFF'}
              </button>
            </div>

            <p className="text-xs leading-5 text-zinc-600 dark:text-zinc-400">{strings.privacyNote}</p>
            <p
              data-testid="settings-privacy-device-note"
              className="rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 text-xs leading-5 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300"
            >
              {strings.privacyDeviceNote}
            </p>

            <button
              type="button"
              onClick={onExportChats}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
            >
              <Download className="h-4 w-4" />
              <span>{strings.exportChats}</span>
            </button>
          </section>

          {/* 10. حذف المحادثات (Delete Conversations) */}
          <section
            ref={(el) => {
              sectionRefs.current.deleteChats = el;
            }}
            data-testid="settings-section-delete-chats"
            className="rounded-2xl border border-zinc-200 bg-white/95 p-5 shadow-xs dark:border-zinc-800 dark:bg-[#14141A] space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-zinc-950 dark:text-white">
                <Trash2 className="h-4 w-4 text-red-600" />
                <h3>{strings.sectionDeleteChats}</h3>
              </div>
              <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                {conversationsCount} · {messagesCount} {strings.messagesCount}
              </span>
            </div>

            {!confirmClearChats ? (
              <button
                type="button"
                onClick={() => setConfirmClearChats(true)}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-700 shadow-xs transition-colors hover:bg-red-50"
              >
                <Trash2 className="h-4 w-4" />
                <span>{strings.clearAllChats}</span>
              </button>
            ) : (
              <div className="space-y-2.5 rounded-xl border border-red-300 bg-red-50 p-3.5 dark:border-red-900 dark:bg-red-950/50">
                <p className="text-sm text-red-800 dark:text-red-200">{strings.clearAllConfirm}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClearAllChats();
                      setConfirmClearChats(false);
                    }}
                    className="rounded-lg border border-red-300 bg-white px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    {strings.delete}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearChats(false)}
                    className="rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-900 hover:bg-zinc-100"
                  >
                    {strings.cancel}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* 11. المساعدة (Help) */}
          <section
            ref={(el) => {
              sectionRefs.current.help = el;
            }}
            data-testid="settings-section-help"
            className="rounded-2xl border border-zinc-200 bg-white/95 p-5 shadow-xs dark:border-zinc-800 dark:bg-[#14141A] space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-zinc-950 dark:text-white">
                <HelpCircle className="h-4 w-4 text-sky-500" />
                <h3>{strings.sectionHelp}</h3>
              </div>
              <button
                type="button"
                onClick={handleCheckConnection}
                disabled={connStatus === 'checking'}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 disabled:opacity-60 whitespace-nowrap"
              >
                <Wifi className="h-3.5 w-3.5 shrink-0" />
                <span>{strings.testConnectionLabel}</span>
              </button>
            </div>

            {connStatus !== 'idle' && connStatus !== 'checking' && (
              <p
                data-testid="help-connection-result"
                className={`rounded-xl border px-3.5 py-2 text-xs font-medium ${
                  connStatus === 'ok'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200'
                    : 'border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200'
                }`}
              >
                {connStatus === 'ok' ? strings.connectionOkLabel : strings.connectionFailLabel}
              </p>
            )}

            <div className="space-y-2">
              {faqs.map((faq, idx) => {
                const open = openFaq === idx;
                return (
                  <div
                    key={faq.q}
                    className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaq(open ? null : idx)}
                      aria-expanded={open}
                      className="flex w-full items-center justify-between gap-2 bg-white px-3.5 py-2.5 text-start text-xs font-semibold text-zinc-900 transition-colors hover:bg-zinc-100"
                    >
                      <span>{faq.q}</span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
                      />
                    </button>
                    {open && (
                      <div className="border-t border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-xs leading-5 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-300">
                        {faq.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { Brain, Download, Shield, Trash2, User, Volume2, X, SlidersHorizontal } from 'lucide-react';
import type { AppSettings, Language, Theme, VoiceEngine } from '../types';
import type { UiStrings } from '../utils/i18n';
import type { UserMemory } from '../utils/memory';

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
  onClearMemory: () => void;
  strings: UiStrings;
}

type SettingsTab = 'general' | 'voice' | 'account' | 'privacy';

const GEMINI_VOICES: Array<AppSettings['geminiVoice']> = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];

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
  onClearMemory,
  strings,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmClearMemory, setConfirmClearMemory] = useState(false);

  if (!isOpen) return null;

  const tabs: Array<{ id: SettingsTab; label: string; icon: typeof SlidersHorizontal }> = [
    { id: 'general', label: strings.tabGeneral, icon: SlidersHorizontal },
    { id: 'voice', label: strings.tabVoice, icon: Volume2 },
    { id: 'account', label: strings.tabAccount, icon: User },
    { id: 'privacy', label: strings.tabPrivacy, icon: Shield },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={strings.settingsTitle}
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-[#141418]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <h2 className="text-base font-semibold text-zinc-950 dark:text-white">{strings.settingsTitle}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={strings.cancel}
            className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          {/* Tabs sidebar */}
          <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-zinc-200 p-2.5 sm:w-48 sm:flex-col sm:border-b-0 sm:border-e dark:border-zinc-800">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-zinc-200/80 text-zinc-950 dark:bg-zinc-800 dark:text-white'
                      : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {activeTab === 'general' && (
              <>
                <div className="space-y-2">
                  <label className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {strings.languageLabel}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['ar', 'en'] as Language[]).map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => onUpdateSettings({ language: lang })}
                        className={`rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors ${
                          settings.language === lang
                            ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                            : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900'
                        }`}
                      >
                        {lang === 'ar' ? 'العربية (RTL)' : 'English (LTR)'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {strings.themeLabel}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['dark', 'light'] as Theme[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => onUpdateSettings({ theme: t })}
                        className={`rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors ${
                          settings.theme === t
                            ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                            : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900'
                        }`}
                      >
                        {t === 'dark' ? strings.darkMode : strings.lightMode}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="custom-instruction"
                    className="block text-sm font-medium text-zinc-900 dark:text-zinc-100"
                  >
                    {strings.customInstructionLabel}
                  </label>
                  <textarea
                    id="custom-instruction"
                    rows={3}
                    value={settings.customInstruction}
                    onChange={(e) => onUpdateSettings({ customInstruction: e.target.value })}
                    placeholder={strings.customInstructionHint}
                    className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </>
            )}

            {activeTab === 'voice' && (
              <>
                <div className="space-y-2">
                  <label className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {strings.voiceEngineLabel}
                  </label>
                  <div className="space-y-2">
                    {(['browser', 'gemini'] as VoiceEngine[]).map((engine) => (
                      <button
                        key={engine}
                        type="button"
                        onClick={() => onUpdateSettings({ voiceEngine: engine })}
                        className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-start text-sm font-medium transition-colors ${
                          settings.voiceEngine === engine
                            ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                            : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900'
                        }`}
                      >
                        <span>
                          {engine === 'browser' ? strings.voiceEngineBrowser : strings.voiceEngineGemini}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {settings.voiceEngine === 'gemini' && (
                  <div className="space-y-2">
                    <label
                      htmlFor="gemini-voice"
                      className="block text-sm font-medium text-zinc-900 dark:text-zinc-100"
                    >
                      {strings.geminiVoiceLabel}
                    </label>
                    <select
                      id="gemini-voice"
                      value={settings.geminiVoice}
                      onChange={(e) =>
                        onUpdateSettings({
                          geminiVoice: e.target.value as AppSettings['geminiVoice'],
                        })
                      }
                      className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                    >
                      {GEMINI_VOICES.map((voice) => (
                        <option key={voice} value={voice}>
                          {voice}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <label htmlFor="speech-rate" className="font-medium text-zinc-900 dark:text-zinc-100">
                      {strings.speechRateLabel}
                    </label>
                    <span className="font-mono text-xs text-zinc-500 tabular-nums">
                      {settings.speechRate.toFixed(1)}x
                    </span>
                  </div>
                  <input
                    id="speech-rate"
                    type="range"
                    min={0.6}
                    max={1.8}
                    step={0.1}
                    value={settings.speechRate}
                    onChange={(e) => onUpdateSettings({ speechRate: Number(e.target.value) })}
                    className="w-full accent-emerald-600"
                  />
                </div>

                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-4 py-3 dark:border-zinc-800">
                  <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {strings.autoSpeakLabel}
                  </span>
                  <input
                    type="checkbox"
                    checked={settings.autoSpeak}
                    onChange={(e) => onUpdateSettings({ autoSpeak: e.target.checked })}
                    className="h-4 w-4 accent-emerald-600"
                  />
                </label>
              </>
            )}

            {activeTab === 'account' && (
              <>
                <div className="space-y-2">
                  <label
                    htmlFor="display-name"
                    className="block text-sm font-medium text-zinc-900 dark:text-zinc-100"
                  >
                    {strings.displayNameLabel}
                  </label>
                  <input
                    id="display-name"
                    type="text"
                    value={settings.displayName}
                    onChange={(e) => onUpdateSettings({ displayName: e.target.value })}
                    className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="account-email"
                    className="block text-sm font-medium text-zinc-900 dark:text-zinc-100"
                  >
                    {strings.emailLabel}
                  </label>
                  <input
                    id="account-email"
                    type="email"
                    dir="ltr"
                    value={settings.email}
                    onChange={(e) => onUpdateSettings({ email: e.target.value })}
                    placeholder="name@example.com"
                    className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 outline-none focus:border-emerald-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </>
            )}

            {activeTab === 'privacy' && (
              <>
                <p className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-sm leading-6 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-300">
                  {strings.privacyNote}
                </p>

                {/* Long-Term Smart Memory Card */}
                <div className="space-y-3 rounded-xl border border-purple-500/30 bg-purple-500/5 p-4 dark:border-purple-500/30 dark:bg-purple-950/20">
                  <div className="flex items-center gap-2 text-sm font-semibold text-zinc-950 dark:text-white">
                    <Brain className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                    <span>{strings.memoryTitle}</span>
                  </div>
                  <p className="text-xs leading-5 text-zinc-600 dark:text-zinc-300">
                    {strings.memoryNote}
                  </p>

                  {memory.userName || memory.lastTopic || memory.preferences.length > 0 ? (
                    <div className="space-y-1.5 rounded-lg border border-zinc-200/80 bg-white/80 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900/70">
                      {memory.userName && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-zinc-500 dark:text-zinc-400">{strings.memoryNameLabel}:</span>
                          <span className="font-medium text-zinc-900 dark:text-white">{memory.userName}</span>
                        </div>
                      )}
                      {memory.lastTopic && (
                        <div className="space-y-0.5">
                          <span className="text-zinc-500 dark:text-zinc-400">{strings.memoryTopicLabel}:</span>
                          <p className="text-zinc-800 dark:text-zinc-200">{memory.lastTopic}</p>
                        </div>
                      )}
                      {memory.preferences.length > 0 && (
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span className="text-zinc-500 dark:text-zinc-400">{strings.memoryPrefsLabel}:</span>
                          <span className="font-mono text-zinc-800 dark:text-zinc-200 tabular-nums">
                            {memory.preferences.length}
                          </span>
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
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-purple-300 bg-white px-4 py-2 text-xs font-medium text-purple-700 transition-colors hover:bg-purple-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-purple-800/70 dark:bg-zinc-900 dark:text-purple-300 dark:hover:bg-purple-950/50"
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
                          className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700"
                        >
                          {strings.delete}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearMemory(false)}
                          className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                        >
                          {strings.cancel}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-4 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                  <span>{conversationsCount} {strings.newChat}</span>
                  <span aria-hidden="true">·</span>
                  <span>{messagesCount} {strings.messagesCount}</span>
                </div>

                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    onClick={onExportChats}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-800 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                  >
                    <Download className="h-4 w-4" />
                    <span>{strings.exportChats}</span>
                  </button>

                  {!confirmClear ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700 transition-colors hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400 dark:hover:bg-red-950/70"
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>{strings.clearAllChats}</span>
                    </button>
                  ) : (
                    <div className="space-y-2 rounded-xl border border-red-300 bg-red-50 p-3.5 dark:border-red-900 dark:bg-red-950/50">
                      <p className="text-sm text-red-800 dark:text-red-200">{strings.clearAllConfirm}</p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onClearAllChats();
                            setConfirmClear(false);
                            onClose();
                          }}
                          className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-red-700"
                        >
                          {strings.delete}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClear(false)}
                          className="rounded-lg border border-zinc-300 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                        >
                          {strings.cancel}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

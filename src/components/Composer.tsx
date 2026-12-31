import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  ArrowUp,
  AudioLines,
  Brain,
  Camera,
  FileText,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Music,
  Plus,
  Radio,
  RefreshCw,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import type { Attachment, ChatMessage, ComposerMode, ImageAspectRatio } from '../types';
import { AUDIO_ACCEPT_ATTRIBUTE } from '../utils/audioAnalysis';
import { formatFileSize } from '../utils/chatLogic';
import type { HandsFreeState } from '../utils/handsFreeVoice';
import type { UiStrings } from '../utils/i18n';

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  isBusy: boolean;
  mode: ComposerMode;
  onModeChange: (mode: ComposerMode) => void;
  aspectRatio: ImageAspectRatio;
  onAspectRatioChange: (ratio: ImageAspectRatio) => void;
  attachments: Attachment[];
  onAddFiles: (files: FileList) => void;
  onAddAudioFiles: (files: FileList) => void;
  onRetryAudioAttachment?: (id: string) => void;
  onRemoveAttachment: (id: string) => void;
  onUploadImageToEdit: (file: File) => void;
  isRecording: boolean;
  onToggleRecording: () => void;
  handsFreeActive?: boolean;
  handsFreeState?: HandsFreeState;
  handsFreeInterim?: string;
  onToggleHandsFree?: () => void;
  onOpenVoiceMode: () => void;
  editingImage: ChatMessage | null;
  onCancelEditImage: () => void;
  deepThink: boolean;
  onToggleDeepThink: () => void;
  strings: UiStrings;
  centered?: boolean;
}

const ASPECT_RATIOS: ImageAspectRatio[] = ['1:1', '16:9', '9:16', '4:3', '3:4'];

export function Composer({
  value,
  onChange,
  onSubmit,
  onStop,
  isBusy,
  mode,
  onModeChange,
  aspectRatio,
  onAspectRatioChange,
  attachments,
  onAddFiles,
  onAddAudioFiles,
  onRetryAudioAttachment,
  onRemoveAttachment,
  onUploadImageToEdit,
  isRecording,
  onToggleRecording,
  handsFreeActive = false,
  handsFreeState = 'off',
  handsFreeInterim = '',
  onToggleHandsFree,
  onOpenVoiceMode,
  editingImage,
  onCancelEditImage,
  deepThink,
  onToggleDeepThink,
  strings,
  centered = false,
}: ComposerProps) {
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const editImageInputRef = useRef<HTMLInputElement>(null);
  const plusMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (!value) {
      if (el.style.height !== '36px') {
        el.style.height = '36px';
      }
      return;
    }
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [value]);

  useEffect(() => {
    if (!plusMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (plusMenuRef.current && !plusMenuRef.current.contains(e.target as Node)) {
        setPlusMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPlusMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape as unknown as EventListener);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape as unknown as EventListener);
    };
  }, [plusMenuOpen]);

  const hasActiveOrReadyAttachment = attachments.some((a) => a.uploadStatus !== 'error');
  const canSend = value.trim().length > 0 || hasActiveOrReadyAttachment;

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isBusy && canSend) {
        onSubmit();
      }
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onAddFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleAudioFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onAddAudioFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleEditImageFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      onUploadImageToEdit(e.target.files[0]);
      e.target.value = '';
    }
  };

  return (
    <div className={`w-full ${centered ? 'max-w-3xl' : 'mx-auto max-w-3xl px-3 sm:px-4'}`}>
      {/* Hands-free "أحمد، اسمعني" Active Listening Bar or Trigger */}
      {onToggleHandsFree && (
        <div className="mb-2 flex items-center justify-between gap-2">
          {handsFreeActive ? (
            <div
              data-testid="hands-free-bar"
              className="flex w-full items-center justify-between gap-2 rounded-2xl border border-emerald-500/45 bg-emerald-950/90 px-3 py-1.5 text-xs text-white shadow-sm backdrop-blur-md"
            >
              <div className="flex min-w-0 items-center gap-2">
                {handsFreeState === 'processing' ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-sky-300" />
                ) : handsFreeState === 'paused_for_speech' ? (
                  <MicOff className="h-4 w-4 shrink-0 text-amber-300" />
                ) : (
                  <Radio className="h-4 w-4 shrink-0 animate-pulse text-emerald-400" />
                )}
                <div className="min-w-0">
                  <p className="truncate font-semibold">
                    {handsFreeState === 'paused_for_speech'
                      ? strings.handsFreePausedForSpeech
                      : handsFreeState === 'processing'
                        ? strings.handsFreeProcessing
                        : strings.handsFreeListening}
                  </p>
                  {handsFreeInterim && (
                    <p className="truncate text-[11px] text-emerald-200">{handsFreeInterim}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                data-testid="hands-free-stop-btn"
                onClick={onToggleHandsFree}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl bg-white px-3 py-1 text-xs font-semibold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 whitespace-nowrap"
              >
                <Square className="h-3 w-3 fill-current text-red-600" />
                <span>{strings.handsFreeStop}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              data-testid="hands-free-toggle"
              onClick={onToggleHandsFree}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-zinc-200/90 bg-white/95 px-3 py-1.5 text-xs font-semibold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 dark:border-zinc-700/80 dark:bg-[#1C1C22]/95 dark:text-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap"
            >
              <Radio className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{strings.handsFreeStart}</span>
            </button>
          )}
        </div>
      )}

      {/* Active Deep Think indicator chip */}
      {deepThink && mode === 'chat' && (
        <div
          data-testid="deep-think-indicator"
          className="mb-2 flex items-center justify-between gap-2 rounded-2xl border border-sky-400/60 bg-white/95 px-3 py-1.5 text-xs shadow-xs dark:border-sky-500/50 dark:bg-[#17171C]/95"
        >
          <div className="flex items-center gap-2">
            <Brain className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">
              {strings.deepThinkOption}
            </span>
            <span className="rounded-md bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-900/60 dark:text-sky-200">
              {strings.deepThinkOn}
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleDeepThink}
            aria-label={`${strings.deepThinkOption}: ${strings.deepThinkOff}`}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-1.5 py-0.5 text-zinc-900 hover:bg-zinc-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Active Image Generation Mode indicator chip (only shown when Image Mode is selected via +) */}
      {mode === 'image' && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs dark:border-zinc-800 dark:bg-[#17171C]">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
            <span className="font-medium text-zinc-800 dark:text-zinc-200">{strings.imageMode}</span>
            <select
              value={aspectRatio}
              onChange={(e) => onAspectRatioChange(e.target.value as ImageAspectRatio)}
              aria-label={strings.aspectRatio}
              className="rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[11px] font-mono text-zinc-800 outline-none focus:border-purple-500 dark:border-zinc-700 dark:bg-[#222229] dark:text-zinc-200"
            >
              {ASPECT_RATIOS.map((ratio) => (
                <option key={ratio} value={ratio}>
                  {ratio}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => onModeChange('chat')}
            aria-label={strings.chatMode}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-1.5 py-0.5 text-zinc-900 hover:bg-zinc-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Editing image banner */}
      {editingImage && mode === 'image' && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-zinc-50 px-3.5 py-2 dark:border-zinc-800 dark:bg-[#17171A]">
          <div className="flex min-w-0 items-center gap-2.5">
            {editingImage.imageUrl && (
              <img
                src={editingImage.imageUrl}
                alt={editingImage.imagePrompt || ''}
                referrerPolicy="no-referrer"
                className="h-9 w-9 shrink-0 rounded-md border border-zinc-200 object-cover dark:border-zinc-700"
              />
            )}
            <span className="truncate text-xs text-zinc-600 dark:text-zinc-300">
              {strings.editingImageLabel} {editingImage.imagePrompt}
            </span>
          </div>
          <button
            type="button"
            onClick={onCancelEditImage}
            aria-label={strings.cancelEditImage}
            className="shrink-0 rounded-md border border-zinc-200 bg-white p-1 text-zinc-900 hover:bg-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Attachment previews */}
      {attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2 rounded-2xl border border-zinc-200 bg-zinc-50 p-2.5 dark:border-zinc-800 dark:bg-[#17171A]">
          {attachments.map((att) =>
            att.kind === 'audio' ? (
              <div
                key={att.id}
                data-testid="audio-attachment-card"
                className="flex w-full flex-col gap-2 rounded-xl border border-zinc-200 bg-white p-3 text-xs dark:border-zinc-700 dark:bg-[#222227]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300">
                      <Music className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p
                        data-testid="audio-attachment-name"
                        className="truncate font-semibold text-zinc-900 dark:text-zinc-100"
                      >
                        {att.name}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500 tabular-nums dark:text-zinc-400">
                        <span>{formatFileSize(att.size)}</span>
                        {att.compressed && att.compressedSizeBytes ? (
                          <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-medium text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                            MP3: {formatFileSize(att.compressedSizeBytes)}
                          </span>
                        ) : null}
                        {att.trimmedPartial && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            {strings.audioPartialBadge}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="audio-remove-btn"
                    onClick={() => onRemoveAttachment(att.id)}
                    aria-label={`${strings.removeAttachment}: ${att.name}`}
                    className="shrink-0 rounded-full border border-zinc-200 bg-white p-1.5 text-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {att.audioObjectUrl && (
                  <audio
                    controls
                    preload="metadata"
                    src={att.audioObjectUrl}
                    data-testid="audio-preview-player"
                    className="h-9 w-full"
                  />
                )}

                {att.uploadStatus === 'error' ? (
                  <div
                    role="alert"
                    data-testid="audio-upload-error"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
                  >
                    <span className="flex-1 leading-5">{att.uploadError}</span>
                    {onRetryAudioAttachment && (
                      <button
                        type="button"
                        data-testid="audio-retry-btn"
                        onClick={() => onRetryAudioAttachment(att.id)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs font-bold text-red-700 hover:bg-red-100 dark:border-red-800 dark:bg-zinc-900 dark:text-red-300"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>{strings.audioRetryUpload}</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-600 dark:text-zinc-300">
                      <span className="truncate">
                        {att.uploadStatusText ||
                          (att.uploadStatus === 'ready'
                            ? strings.audioReady
                            : strings.audioPreparing)}
                      </span>
                      <span className="font-mono font-semibold tabular-nums">
                        {att.uploadProgress ?? 0}%
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={att.uploadProgress ?? 0}
                      data-testid="audio-upload-progress"
                      className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
                    >
                      <div
                        className={`h-full transition-[width] duration-75 ${
                          att.uploadStatus === 'ready' ? 'bg-emerald-500' : 'bg-sky-500'
                        }`}
                        style={{
                          width: `${att.uploadStatus === 'ready' ? 100 : Math.max(4, Math.min(100, att.uploadProgress ?? 0))}%`,
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div
                key={att.id}
                className="relative flex items-center gap-2 rounded-xl border border-zinc-200 bg-white p-1.5 pe-2.5 text-xs dark:border-zinc-700 dark:bg-[#222227]"
              >
                {att.kind === 'image' && att.previewUrl ? (
                  <img
                    src={att.previewUrl}
                    alt={att.name}
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 rounded-lg object-cover"
                  />
                ) : (
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-200 dark:bg-zinc-800">
                    <FileText className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                  </div>
                )}
                <div className="min-w-0 max-w-[140px]">
                  <p className="truncate font-medium text-zinc-800 dark:text-zinc-200">{att.name}</p>
                  <p className="text-[11px] text-zinc-500 tabular-nums">
                    {att.kind !== 'image'
                      ? `${att.mimeType === 'application/pdf' || /\.pdf$/i.test(att.name) ? 'PDF' : 'TXT'} · ${formatFileSize(att.size)}`
                      : formatFileSize(att.size)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(att.id)}
                  aria-label={`${strings.removeAttachment}: ${att.name}`}
                  className="ms-1 rounded-full border border-zinc-200 bg-white p-1 text-zinc-900 hover:bg-zinc-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )
          )}
        </div>
      )}

      {/* Hidden file inputs */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        data-testid="camera-file-input"
        className="hidden"
      />
      <input
        ref={photoInputRef}
        type="file"
        multiple
        accept="image/*"
        onChange={handleFileChange}
        data-testid="photo-file-input"
        className="hidden"
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.txt,application/pdf,text/plain"
        onChange={handleFileChange}
        data-testid="document-file-input"
        className="hidden"
      />
      <input
        ref={audioInputRef}
        type="file"
        accept={AUDIO_ACCEPT_ATTRIBUTE}
        onChange={handleAudioFileChange}
        data-testid="audio-file-input"
        className="hidden"
      />
      <input
        ref={editImageInputRef}
        type="file"
        accept="image/*"
        onChange={handleEditImageFileChange}
        className="hidden"
      />

      {/* Single Capsule Input Bar: [ + | Textarea | Mic | (Send/Stop) | Voice Circle ] */}
      <div className="relative flex w-full min-w-0 items-end gap-1.5 rounded-[28px] border border-zinc-200/90 bg-zinc-100/95 px-2 py-1.5 shadow-sm transition-colors focus-within:border-zinc-400 dark:border-zinc-800/90 dark:bg-[#1C1C20] dark:focus-within:border-zinc-600">
        {/* + Menu trigger */}
        <div className="relative shrink-0" ref={plusMenuRef}>
          <button
            type="button"
            onClick={() => setPlusMenuOpen((prev) => !prev)}
            aria-label={strings.attachFile}
            title={strings.attachFile}
            aria-expanded={plusMenuOpen}
            aria-haspopup="menu"
            className={`flex h-9 w-9 items-center justify-center rounded-full border bg-white text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 ${
              deepThink ? 'border-sky-500 ring-2 ring-sky-400/50' : 'border-zinc-200'
            }`}
          >
            <Plus className="h-5 w-5" />
          </button>

          {plusMenuOpen && (
            <div
              role="menu"
              className="absolute bottom-12 start-0 z-30 min-w-[260px] overflow-hidden rounded-2xl border border-zinc-200 bg-white py-1.5 shadow-xl text-zinc-900"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPlusMenuOpen(false);
                  onModeChange('chat');
                  cameraInputRef.current?.click();
                }}
                className="flex w-full items-center gap-2.5 bg-white px-3.5 py-2 text-start text-xs font-medium text-zinc-900 transition-colors hover:bg-zinc-100"
              >
                <Camera className="h-4 w-4 text-zinc-900" />
                <span>{strings.cameraOption}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPlusMenuOpen(false);
                  onModeChange('chat');
                  photoInputRef.current?.click();
                }}
                className="flex w-full items-center gap-2.5 bg-white px-3.5 py-2 text-start text-xs font-medium text-zinc-900 transition-colors hover:bg-zinc-100"
              >
                <ImageIcon className="h-4 w-4 text-zinc-900" />
                <span>{strings.photosOption}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPlusMenuOpen(false);
                  onModeChange('chat');
                  fileInputRef.current?.click();
                }}
                className="flex w-full items-center justify-between gap-2.5 bg-white px-3.5 py-2 text-start text-xs font-medium text-zinc-900 transition-colors hover:bg-zinc-100"
              >
                <span className="flex items-center gap-2.5 whitespace-nowrap">
                  <FileText className="h-4 w-4 text-zinc-900" />
                  <span>{strings.filesOption}</span>
                </span>
                <span className="text-[10px] font-medium text-zinc-500 whitespace-nowrap">{strings.filesSubtitle}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                data-testid="plus-menu-audio-analysis"
                onClick={() => {
                  setPlusMenuOpen(false);
                  onModeChange('chat');
                  audioInputRef.current?.click();
                }}
                className="flex w-full items-center justify-between gap-2.5 bg-white px-3.5 py-2 text-start text-xs font-medium text-zinc-900 transition-colors hover:bg-zinc-100"
              >
                <span className="flex items-center gap-2.5 whitespace-nowrap">
                  <Music className="h-4 w-4 text-sky-600" />
                  <span>{strings.audioAnalysisOption}</span>
                </span>
                <span className="text-[10px] font-medium text-zinc-500 whitespace-nowrap">
                  {strings.audioAnalysisSubtitle}
                </span>
              </button>

              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={deepThink}
                onClick={() => {
                  onModeChange('chat');
                  onToggleDeepThink();
                  setPlusMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2.5 bg-white px-3.5 py-2 text-start text-xs font-medium text-zinc-900 transition-colors hover:bg-zinc-100 ${
                  deepThink ? 'border-s-2 border-sky-500' : ''
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Brain className="h-4 w-4 text-zinc-900" />
                  <span>{strings.deepThinkOption}</span>
                </span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                    deepThink
                      ? 'bg-sky-100 text-sky-800'
                      : 'bg-zinc-100 text-zinc-600'
                  }`}
                >
                  {deepThink ? strings.deepThinkOn : strings.deepThinkOff}
                </span>
              </button>

              <div className="my-1 border-t border-zinc-200" />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPlusMenuOpen(false);
                  if (mode === 'image' && !editingImage) {
                    onModeChange('chat');
                  } else {
                    onCancelEditImage();
                    onModeChange('image');
                  }
                }}
                className="flex w-full items-center gap-2.5 bg-white px-3.5 py-2 text-start text-xs font-medium text-zinc-900 transition-colors hover:bg-zinc-100"
              >
                {mode === 'image' && !editingImage ? (
                  <>
                    <MessageSquare className="h-4 w-4 text-zinc-900" />
                    <span>{strings.chatMode}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4 text-zinc-900" />
                    <span>{strings.imageMode}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPlusMenuOpen(false);
                  editImageInputRef.current?.click();
                }}
                className="flex w-full items-center gap-2.5 bg-white px-3.5 py-2 text-start text-xs font-medium text-zinc-900 transition-colors hover:bg-zinc-100"
              >
                <Wand2 className="h-4 w-4 text-zinc-900" />
                <span>{strings.editImage}</span>
              </button>
            </div>
          )}
        </div>

        {/* Text input */}
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            mode === 'image'
              ? editingImage
                ? `${strings.editingImageLabel} ...`
                : strings.imagePlaceholder
              : strings.chatPlaceholder
          }
          aria-label={mode === 'image' ? strings.imagePlaceholder : strings.chatPlaceholder}
          className="block max-h-[140px] min-h-[36px] min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[14px] leading-6 text-zinc-900 placeholder:text-zinc-500 outline-none dark:text-zinc-100 dark:placeholder:text-zinc-400 sm:text-[15px]"
        />

        {/* Regular Microphone dictation button (Speech-to-Text inside capsule) */}
        <button
          type="button"
          onClick={onToggleRecording}
          aria-label={isRecording ? strings.micStop : strings.micStart}
          title={isRecording ? strings.micStop : strings.micStart}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-white shadow-xs transition-colors hover:bg-zinc-100 ${
            isRecording
              ? 'ring-2 ring-red-600 text-red-700 animate-pulse'
              : 'text-zinc-900'
          }`}
        >
          {isRecording ? <MicOff className="h-[18px] w-[18px]" /> : <Mic className="h-[18px] w-[18px]" />}
        </button>

        {/* Send / Stop button appears inline inside the capsule when busy or text/attachments present */}
        {isBusy ? (
          <button
            type="button"
            onClick={onStop}
            aria-label={strings.stopGenerating}
            title={strings.stopGenerating}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>
        ) : canSend ? (
          <button
            type="button"
            onClick={onSubmit}
            aria-label={mode === 'image' ? strings.generateImage : strings.send}
            title={mode === 'image' ? strings.generateImage : strings.send}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-900 shadow-sm transition-colors hover:bg-zinc-100"
          >
            {mode === 'image' ? (
              <ImageIcon className="h-4 w-4" />
            ) : (
              <ArrowUp className="h-[18px] w-[18px]" />
            )}
          </button>
        ) : null}

        {/* White circular Live Voice Mode button inside capsule */}
        <button
          type="button"
          onClick={onOpenVoiceMode}
          aria-label={strings.voiceChatMode}
          title={strings.voiceChatMode}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-900 shadow-sm transition-colors hover:bg-zinc-100 active:scale-95"
        >
          <AudioLines className="h-[18px] w-[18px]" />
        </button>
      </div>
    </div>
  );
}

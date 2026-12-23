import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  ArrowUp,
  AudioLines,
  FileText,
  Image as ImageIcon,
  MessageSquare,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import type { Attachment, ChatMessage, ComposerMode, ImageAspectRatio } from '../types';
import { formatFileSize } from '../utils/chatLogic';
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
  onRemoveAttachment: (id: string) => void;
  onUploadImageToEdit: (file: File) => void;
  isRecording: boolean;
  onToggleRecording: () => void;
  onOpenVoiceMode: () => void;
  editingImage: ChatMessage | null;
  onCancelEditImage: () => void;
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
  onRemoveAttachment,
  onUploadImageToEdit,
  isRecording,
  onToggleRecording,
  onOpenVoiceMode,
  editingImage,
  onCancelEditImage,
  strings,
  centered = false,
}: ComposerProps) {
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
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

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isBusy && (value.trim().length > 0 || attachments.length > 0)) {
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

  const handleEditImageFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      onUploadImageToEdit(e.target.files[0]);
      e.target.value = '';
    }
  };

  const canSend = value.trim().length > 0 || attachments.length > 0;

  return (
    <div className={`w-full ${centered ? 'max-w-3xl' : 'mx-auto max-w-3xl px-3 sm:px-4'}`}>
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
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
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
            className="shrink-0 rounded-md p-1 text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Attachment previews */}
      {attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2 rounded-2xl border border-zinc-200 bg-zinc-50 p-2.5 dark:border-zinc-800 dark:bg-[#17171A]">
          {attachments.map((att) => (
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
                <p className="text-[11px] text-zinc-500 tabular-nums">{formatFileSize(att.size)}</p>
              </div>
              <button
                type="button"
                onClick={() => onRemoveAttachment(att.id)}
                aria-label={`${strings.removeAttachment}: ${att.name}`}
                className="ms-1 rounded-full p-1 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 dark:hover:bg-zinc-700 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Hidden file inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,.pdf,.txt,.md,.csv,.json,.js,.ts,.tsx,.jsx,.py,.html,.css,.sql,.xml"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={editImageInputRef}
        type="file"
        accept="image/*"
        onChange={handleEditImageFileChange}
        className="hidden"
      />

      {/* Single Capsule Input Bar: [ + | Textarea | Mic | (Send/Stop) | Purple Voice Circle ] */}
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
            className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-600 transition-colors hover:bg-zinc-200/80 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            <Plus className="h-5 w-5" />
          </button>

          {plusMenuOpen && (
            <div
              role="menu"
              className="absolute bottom-12 start-0 z-30 min-w-[190px] overflow-hidden rounded-2xl border border-zinc-200 bg-white py-1.5 shadow-xl dark:border-zinc-800 dark:bg-[#1C1C20] text-zinc-800 dark:text-zinc-200"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPlusMenuOpen(false);
                  onModeChange('chat');
                  fileInputRef.current?.click();
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-start text-xs font-medium transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <Paperclip className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />
                <span>{strings.attachFile}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPlusMenuOpen(false);
                  onModeChange(mode === 'image' ? 'chat' : 'image');
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-start text-xs font-medium transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                {mode === 'image' ? (
                  <>
                    <MessageSquare className="h-4 w-4 text-emerald-500" />
                    <span>{strings.chatMode}</span>
                  </>
                ) : (
                  <>
                    <ImageIcon className="h-4 w-4 text-purple-500" />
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
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-start text-xs font-medium transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <Wand2 className="h-4 w-4 text-purple-400" />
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
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
            isRecording
              ? 'bg-red-500 text-white animate-pulse hover:bg-red-600'
              : 'text-zinc-600 hover:bg-zinc-200/80 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white'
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
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-white transition-colors hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>
        ) : canSend ? (
          <button
            type="button"
            onClick={onSubmit}
            aria-label={mode === 'image' ? strings.generateImage : strings.send}
            title={mode === 'image' ? strings.generateImage : strings.send}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-white shadow-sm transition-colors hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
          >
            {mode === 'image' ? (
              <ImageIcon className="h-4 w-4" />
            ) : (
              <ArrowUp className="h-[18px] w-[18px]" />
            )}
          </button>
        ) : null}

        {/* Purple circular Live Voice Mode button inside capsule */}
        <button
          type="button"
          onClick={onOpenVoiceMode}
          aria-label={strings.voiceChatMode}
          title={strings.voiceChatMode}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#9333ea] text-white shadow-md shadow-purple-950/40 transition-colors hover:bg-purple-500 active:scale-95"
        >
          <AudioLines className="h-[18px] w-[18px]" />
        </button>
      </div>
    </div>
  );
}

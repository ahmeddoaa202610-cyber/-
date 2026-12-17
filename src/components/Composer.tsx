import { useRef, useEffect, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  ArrowUp,
  AudioLines,
  FileText,
  Image as ImageIcon,
  MessageSquare,
  Mic,
  MicOff,
  Plus,
  Square,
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
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const editImageInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [value]);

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
      {/* Mode selector bar above composer */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
        <div
          className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-zinc-100/80 p-0.5 dark:border-zinc-800/90 dark:bg-[#141417]"
          role="tablist"
          aria-label={strings.chatMode}
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'chat'}
            onClick={() => onModeChange('chat')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'chat'
                ? 'bg-white text-zinc-950 shadow-sm dark:bg-[#26262B] dark:text-white'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>{strings.chatMode}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'image'}
            onClick={() => onModeChange('image')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              mode === 'image'
                ? 'bg-white text-zinc-950 shadow-sm dark:bg-[#26262B] dark:text-white'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
            }`}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span>{strings.imageMode}</span>
          </button>
        </div>

        {/* Aspect ratio selector when in Image Mode */}
        {mode === 'image' && (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-zinc-500 dark:text-zinc-400">{strings.aspectRatio}:</span>
            <select
              value={aspectRatio}
              onChange={(e) => onAspectRatioChange(e.target.value as ImageAspectRatio)}
              aria-label={strings.aspectRatio}
              className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-mono text-zinc-800 outline-none focus:border-purple-500 dark:border-zinc-800 dark:bg-[#141417] dark:text-zinc-200"
            >
              {ASPECT_RATIOS.map((ratio) => (
                <option key={ratio} value={ratio}>
                  {ratio}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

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

      {/* Sleek Bottom Input Bar: + | Text Box | Mic | Purple Voice Mode */}
      <div className="flex w-full min-w-0 items-end gap-1.5 sm:gap-2">
        {/* + Attach button */}
        <button
          type="button"
          onClick={() =>
            mode === 'chat' ? fileInputRef.current?.click() : editImageInputRef.current?.click()
          }
          aria-label={mode === 'chat' ? strings.attachFile : strings.editImage}
          title={mode === 'chat' ? strings.attachFile : strings.editImage}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-zinc-200/80 bg-white/92 text-zinc-700 backdrop-blur-md transition-colors hover:bg-white dark:border-zinc-700/80 dark:bg-[#1C1C22]/92 dark:text-zinc-200 dark:hover:bg-[#26262E] sm:h-11 sm:w-11"
        >
          <Plus className="h-5 w-5" />
        </button>

        {/* Rounded dark gray text input pill with inline Send / Stop & regular dictation Mic */}
        <div className="flex min-h-[40px] min-w-0 flex-1 items-end gap-1 rounded-[24px] border border-zinc-200/80 bg-white/92 px-2.5 py-1 backdrop-blur-md transition-colors focus-within:border-zinc-400 dark:border-zinc-700/80 dark:bg-[#1C1C22]/92 dark:focus-within:border-zinc-500 sm:min-h-[44px] sm:px-3 sm:py-1.5">
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              mode === 'image'
                ? editingImage
                  ? strings.editingImageLabel + ' ...'
                  : strings.imagePlaceholder
                : strings.chatPlaceholder
            }
            aria-label={mode === 'image' ? strings.imagePlaceholder : strings.chatPlaceholder}
            className="block max-h-[140px] min-h-[28px] min-w-0 flex-1 resize-none bg-transparent py-1 text-[14px] leading-6 text-zinc-900 placeholder:text-zinc-500 outline-none dark:text-zinc-100 dark:placeholder:text-zinc-400 sm:text-[15px]"
          />

          {/* Regular Microphone dictation button (Speech-to-Text inside input box) */}
          <button
            type="button"
            onClick={onToggleRecording}
            aria-label={isRecording ? strings.micStop : strings.micStart}
            title={isRecording ? strings.micStop : strings.micStart}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
              isRecording
                ? 'bg-red-500 text-white animate-pulse hover:bg-red-600'
                : 'text-zinc-600 hover:bg-zinc-200 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-700 dark:hover:text-white'
            }`}
          >
            {isRecording ? <MicOff className="h-[18px] w-[18px]" /> : <Mic className="h-[18px] w-[18px]" />}
          </button>

          {/* Send / Stop button appears inline when busy or user typed text */}
          {isBusy ? (
            <button
              type="button"
              onClick={onStop}
              aria-label={strings.stopGenerating}
              title={strings.stopGenerating}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-white transition-colors hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : canSend ? (
            <button
              type="button"
              onClick={onSubmit}
              aria-label={mode === 'image' ? strings.generateImage : strings.send}
              title={mode === 'image' ? strings.generateImage : strings.send}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-white shadow-sm transition-colors hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
            >
              {mode === 'image' ? (
                <ImageIcon className="h-4 w-4" />
              ) : (
                <ArrowUp className="h-[18px] w-[18px]" />
              )}
            </button>
          ) : null}
        </div>

        {/* Direct Live Voice Mode button (separate from dictation mic) */}
        <button
          type="button"
          onClick={onOpenVoiceMode}
          aria-label={strings.voiceChatMode}
          title={strings.voiceChatMode}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-1 rounded-full bg-purple-600 px-3 text-xs font-semibold text-white shadow-md shadow-purple-950/40 transition-colors hover:bg-purple-500 active:scale-95 whitespace-nowrap sm:h-11 sm:gap-1.5 sm:px-3.5"
        >
          <AudioLines className="h-[17px] w-[17px] shrink-0 sm:h-[18px] sm:w-[18px]" />
          <span>Voice</span>
        </button>
      </div>
    </div>
  );
}

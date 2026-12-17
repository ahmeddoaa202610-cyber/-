import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  MoreHorizontal,
  Pause,
  Play,
  RefreshCw,
  Share2,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  Wand2,
} from 'lucide-react';
import type { ChatMessage } from '../types';
import { formatFileSize, stripMarkdownForSpeech } from '../utils/chatLogic';
import type { UiStrings } from '../utils/i18n';
import { BrandLogo } from './BrandLogo';
import { MarkdownRenderer } from './MarkdownRenderer';

export type SpeechStatus = 'idle' | 'loading' | 'playing' | 'paused';

interface MessageItemProps {
  message: ChatMessage;
  strings: UiStrings;
  speechStatus: SpeechStatus;
  onSpeakToggle: (message: ChatMessage) => void;
  onFeedback?: (messageId: string, feedback: 'like' | 'dislike' | null) => void;
  onDeleteMessage?: (messageId: string) => void;
  onRetry?: () => void;
  onEditImage?: (message: ChatMessage) => void;
  onRegenerateImage?: (message: ChatMessage) => void;
  isLastAssistant: boolean;
  isBusy: boolean;
}

export function MessageItem({
  message,
  strings,
  speechStatus,
  onSpeakToggle,
  onFeedback,
  onDeleteMessage,
  onRetry,
  onEditImage,
  onRegenerateImage,
  isLastAssistant,
  isBusy,
}: MessageItemProps) {
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  const handleCopy = async (plain = false) => {
    const raw = message.content || message.imagePrompt || '';
    const text = plain ? stripMarkdownForSpeech(raw) : raw;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure in restricted iframe
    }
  };

  const handleShare = async () => {
    const shareText = message.content || message.imagePrompt || '';
    if (navigator.share) {
      try {
        await navigator.share({ title: strings.brandName, text: shareText });
        return;
      } catch {
        // User cancelled or share unsupported, fall back to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(shareText);
      setShared(true);
      setTimeout(() => setShared(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleDownloadImage = () => {
    if (!message.imageUrl) return;
    const ext = message.imageMimeType?.includes('jpeg') ? 'jpg' : 'png';
    const link = document.createElement('a');
    link.href = message.imageUrl;
    link.download = `ahmed-abou-el-nile-ai-${Date.now()}.${ext}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleLikeToggle = () => {
    if (!onFeedback) return;
    onFeedback(message.id, message.feedback === 'like' ? null : 'like');
  };

  const handleDislikeToggle = () => {
    if (!onFeedback) return;
    onFeedback(message.id, message.feedback === 'dislike' ? null : 'dislike');
  };

  const isReading =
    speechStatus === 'loading' || speechStatus === 'playing' || speechStatus === 'paused';

  if (message.role === 'user') {
    return (
      <div className="flex justify-end px-4 py-2.5">
        <div className="max-w-[85%] space-y-2 sm:max-w-[76%]">
          {message.attachments && message.attachments.length > 0 && (
            <div className="flex flex-wrap justify-end gap-2">
              {message.attachments.map((att) =>
                att.kind === 'image' && att.previewUrl ? (
                  <img
                    key={att.id}
                    src={att.previewUrl}
                    alt={att.name}
                    referrerPolicy="no-referrer"
                    className="h-32 w-auto max-w-[220px] rounded-xl border border-zinc-200 object-cover dark:border-zinc-700"
                  />
                ) : (
                  <div
                    key={att.id}
                    className="inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-100 px-3 py-2 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-[#1E1E22] dark:text-zinc-300"
                  >
                    <FileText className="h-4 w-4 shrink-0 text-purple-600 dark:text-purple-400" />
                    <span className="max-w-[160px] truncate">{att.name}</span>
                    <span className="text-zinc-400 tabular-nums">{formatFileSize(att.size)}</span>
                  </div>
                )
              )}
            </div>
          )}
          <div className="rounded-2xl rounded-se-sm bg-zinc-900/95 px-4 py-3 text-[15px] leading-7 text-white shadow-sm backdrop-blur-md dark:bg-[#242429]/92 dark:text-zinc-100 whitespace-pre-wrap break-words">
            {message.content}
          </div>
        </div>
      </div>
    );
  }

  return (
    <article className="px-4 py-3">
      <div className="flex items-start gap-2.5 sm:gap-3">
        {/* Custom geometric brand logo as assistant avatar (photo is used ONLY as chat wallpaper) */}
        <div className="mt-0.5 shrink-0">
          <BrandLogo size={28} />
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          {/* Assistant error state */}
          {message.error ? (
            <div className="rounded-2xl rounded-ss-sm border border-red-300/80 bg-red-50/92 px-4 py-3 text-sm leading-6 text-red-900 backdrop-blur-md dark:border-red-900/70 dark:bg-red-950/85 dark:text-red-100">
              <p className="whitespace-pre-wrap">{message.content}</p>
            </div>
          ) : message.type === 'image' ? (
            /* AI Generated Image block */
            <div className="space-y-3">
              {message.isStreaming ? (
                <div className="flex aspect-square max-w-md flex-col items-center justify-center gap-3 rounded-2xl border border-zinc-200/80 bg-white/90 p-6 text-center backdrop-blur-md dark:border-zinc-800 dark:bg-[#17171A]/90">
                  <ImageIcon className="h-8 w-8 animate-pulse text-purple-500" />
                  <p className="text-sm text-zinc-700 dark:text-zinc-200">{strings.generatingImage}</p>
                </div>
              ) : message.imageUrl ? (
                <div className="max-w-lg space-y-2.5">
                  <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-[#17171A]">
                    <img
                      src={message.imageUrl}
                      alt={message.imagePrompt || message.content}
                      referrerPolicy="no-referrer"
                      className="block h-auto w-full object-contain"
                    />
                  </div>
                  {message.imagePrompt && (
                    <p className="inline-block rounded-lg bg-white/80 px-2.5 py-1 text-xs text-zinc-700 backdrop-blur-sm dark:bg-black/60 dark:text-zinc-300">
                      {message.imagePrompt}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleDownloadImage}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white/92 px-3 py-1.5 text-xs font-medium text-zinc-800 backdrop-blur-md transition-colors hover:bg-white dark:border-zinc-700 dark:bg-[#17171A]/92 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{strings.downloadImage}</span>
                    </button>
                    {onEditImage && (
                      <button
                        type="button"
                        onClick={() => onEditImage(message)}
                        disabled={isBusy}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white/92 px-3 py-1.5 text-xs font-medium text-zinc-800 backdrop-blur-md transition-colors hover:bg-white disabled:opacity-50 dark:border-zinc-700 dark:bg-[#17171A]/92 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
                      >
                        <Wand2 className="h-3.5 w-3.5" />
                        <span>{strings.editImage}</span>
                      </button>
                    )}
                    {onRegenerateImage && (
                      <button
                        type="button"
                        onClick={() => onRegenerateImage(message)}
                        disabled={isBusy}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white/92 px-3 py-1.5 text-xs font-medium text-zinc-800 backdrop-blur-md transition-colors hover:bg-white disabled:opacity-50 dark:border-zinc-700 dark:bg-[#17171A]/92 dark:text-zinc-200 dark:hover:bg-zinc-800 whitespace-nowrap"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>{strings.regenerateImage}</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            /* Standard text / streaming Markdown message inside clear high-contrast bubble */
            <div className="inline-block max-w-full rounded-2xl rounded-ss-sm border border-zinc-200/80 bg-white/90 px-4 py-3 text-[15px] leading-7 shadow-sm backdrop-blur-md dark:border-zinc-700/60 dark:bg-[#141418]/88">
              {message.isStreaming && !message.content ? (
                <div className="flex items-center gap-2 py-0.5 text-sm text-zinc-500 dark:text-zinc-400">
                  <span className="streaming-cursor" aria-hidden="true" />
                  <span>{strings.thinking}</span>
                </div>
              ) : (
                <MarkdownRenderer
                  content={message.content}
                  strings={strings}
                  isStreaming={message.isStreaming}
                />
              )}
            </div>
          )}

          {/* Action toolbar beneath every assistant reply in exact requested order:
              1. Copy  2. Like  3. Dislike  4. Read Aloud  5. Share  6. More Options */}
          {!message.isStreaming && (message.content || message.error) && message.type === 'text' && (
            <div className="inline-flex flex-wrap items-center gap-0.5 rounded-xl border border-zinc-200/60 bg-white/80 px-1 py-0.5 backdrop-blur-md dark:border-zinc-800/60 dark:bg-black/65">
              {/* 1. Copy */}
              <button
                type="button"
                onClick={() => handleCopy(false)}
                aria-label={copied ? strings.copied : strings.copy}
                title={copied ? strings.copied : strings.copy}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100"
              >
                {copied ? (
                  <Check className="h-[15px] w-[15px] text-emerald-500" />
                ) : (
                  <Copy className="h-[15px] w-[15px]" />
                )}
              </button>

              {/* 2. Like */}
              <button
                type="button"
                onClick={handleLikeToggle}
                aria-label={strings.like}
                title={strings.like}
                aria-pressed={message.feedback === 'like'}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                  message.feedback === 'like'
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100'
                }`}
              >
                <ThumbsUp
                  className={`h-[15px] w-[15px] ${message.feedback === 'like' ? 'fill-current' : ''}`}
                />
              </button>

              {/* 3. Dislike */}
              <button
                type="button"
                onClick={handleDislikeToggle}
                aria-label={strings.dislike}
                title={strings.dislike}
                aria-pressed={message.feedback === 'dislike'}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                  message.feedback === 'dislike'
                    ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                    : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100'
                }`}
              >
                <ThumbsDown
                  className={`h-[15px] w-[15px] ${message.feedback === 'dislike' ? 'fill-current' : ''}`}
                />
              </button>

              {/* 4. Read Aloud */}
              {!message.error && (
                <button
                  type="button"
                  onClick={() => onSpeakToggle(message)}
                  aria-label={
                    speechStatus === 'playing'
                      ? strings.pauseSpeech
                      : speechStatus === 'paused'
                        ? strings.resumeSpeech
                        : strings.speak
                  }
                  title={
                    speechStatus === 'playing'
                      ? strings.pauseSpeech
                      : speechStatus === 'paused'
                        ? strings.resumeSpeech
                        : strings.speak
                  }
                  aria-pressed={isReading}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                    isReading
                      ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300'
                      : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100'
                  }`}
                >
                  {speechStatus === 'playing' ? (
                    <Pause className="h-[15px] w-[15px]" />
                  ) : speechStatus === 'paused' ? (
                    <Play className="h-[15px] w-[15px]" />
                  ) : (
                    <Volume2
                      className={`h-[15px] w-[15px] ${speechStatus === 'loading' ? 'animate-pulse' : ''}`}
                    />
                  )}
                </button>
              )}

              {/* 5. Share */}
              {!message.error && (
                <button
                  type="button"
                  onClick={handleShare}
                  aria-label={shared ? strings.shared : strings.share}
                  title={shared ? strings.shared : strings.share}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100"
                >
                  {shared ? (
                    <Check className="h-[15px] w-[15px] text-emerald-500" />
                  ) : (
                    <Share2 className="h-[15px] w-[15px]" />
                  )}
                </button>
              )}

              {/* 6. More Options Menu */}
              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-label={strings.moreOptions}
                  title={strings.moreOptions}
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                    menuOpen
                      ? 'bg-zinc-200 text-zinc-900 dark:bg-zinc-800 dark:text-white'
                      : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100'
                  }`}
                >
                  <MoreHorizontal className="h-[15px] w-[15px]" />
                </button>

                {menuOpen && (
                  <div
                    role="menu"
                    className="absolute bottom-9 end-0 z-30 min-w-[175px] overflow-hidden rounded-xl border border-zinc-200 bg-white py-1 shadow-xl dark:border-zinc-800 dark:bg-[#1C1C20]"
                  >
                    {(isLastAssistant || message.error) && onRetry && !isBusy && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          onRetry();
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-start text-xs text-zinc-700 transition-colors hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                      >
                        <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                        <span>{strings.retry}</span>
                      </button>
                    )}
                    {!message.error && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          handleCopy(true);
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-start text-xs text-zinc-700 transition-colors hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                      >
                        <Copy className="h-3.5 w-3.5 shrink-0" />
                        <span>{strings.copyPlainText}</span>
                      </button>
                    )}
                    {onDeleteMessage && !isBusy && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          onDeleteMessage(message.id);
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-start text-xs text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                        <span>{strings.deleteMessage}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

import { memo, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  MoreVertical,
  Music,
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
import type { MusicPlayerSnapshot } from '../utils/musicController';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ChatVideoCard } from './ChatVideoCard';
import { CompactMusicPlayer } from './CompactMusicPlayer';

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
  musicState?: MusicPlayerSnapshot;
  activeMusicMessageId?: string | null;
  musicAutoplayBlocked?: boolean;
  onMusicToggleMessage?: (message: ChatMessage) => void;
  onMusicSeek?: (timeSec: number) => void;
  onMusicNext?: () => void;
  onMusicPrevious?: () => void;
  onMusicVolumeChange?: (vol: number) => void;
  onMusicToggleMute?: () => void;
  onMusicCloseMessage?: (messageId: string) => void;
  isLastAssistant: boolean;
  isBusy: boolean;
}

export const MessageItem = memo(function MessageItem({
  message,
  strings,
  speechStatus,
  onSpeakToggle,
  onFeedback,
  onDeleteMessage,
  onRetry,
  onEditImage,
  onRegenerateImage,
  musicState,
  activeMusicMessageId,
  musicAutoplayBlocked = false,
  onMusicToggleMessage,
  onMusicSeek,
  onMusicNext,
  onMusicPrevious,
  onMusicVolumeChange,
  onMusicToggleMute,
  onMusicCloseMessage,
  isLastAssistant,
  isBusy,
}: MessageItemProps) {
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);
  const [imageShared, setImageShared] = useState(false);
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

  const handleShareImage = async () => {
    if (!message.imageUrl) return;
    const shareTitle = strings.brandName;
    const shareText = message.imagePrompt || message.content || shareTitle;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        const res = await fetch(message.imageUrl);
        const blob = await res.blob();
        const ext = blob.type.includes('jpeg') ? 'jpg' : 'png';
        const file = new File([blob], `ahmed-ai-image.${ext}`, { type: blob.type || 'image/png' });
        if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: shareTitle, text: shareText });
          setImageShared(true);
          setTimeout(() => setImageShared(false), 1800);
          return;
        }
        await navigator.share({ title: shareTitle, text: shareText });
        setImageShared(true);
        setTimeout(() => setImageShared(false), 1800);
        return;
      } catch {
        // Fall back to clipboard copy below
      }
    }

    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write && message.imageUrl.startsWith('data:')) {
        const res = await fetch(message.imageUrl);
        const blob = await res.blob();
        await navigator.clipboard.write([new ClipboardItem({ [blob.type || 'image/png']: blob })]);
      } else {
        await navigator.clipboard.writeText(shareText);
      }
      setImageShared(true);
      setTimeout(() => setImageShared(false), 1800);
    } catch {
      try {
        await navigator.clipboard.writeText(shareText);
        setImageShared(true);
        setTimeout(() => setImageShared(false), 1800);
      } catch {
        // Ignore clipboard errors in restricted iframes
      }
    }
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
                    className="h-32 w-auto max-w-[220px] rounded-xl border border-zinc-700 object-cover"
                  />
                ) : att.kind === 'audio' ? (
                  <div
                    key={att.id}
                    data-testid="message-audio-attachment"
                    className="inline-flex items-center gap-2 rounded-xl border border-sky-700/70 bg-sky-950/75 px-3 py-2 text-xs text-zinc-100"
                  >
                    <Music className="h-4 w-4 shrink-0 text-sky-300" />
                    <span className="max-w-[180px] truncate font-medium">{att.name}</span>
                    <span className="text-sky-200/80 tabular-nums">{formatFileSize(att.size)}</span>
                    {att.trimmedPartial && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                        {strings.audioPartialBadge}
                      </span>
                    )}
                  </div>
                ) : (
                  <div
                    key={att.id}
                    className="inline-flex items-center gap-2 rounded-xl border border-purple-800 bg-[#3b1257] px-3 py-2 text-xs text-zinc-200"
                  >
                    <FileText className="h-4 w-4 shrink-0 text-purple-300" />
                    <span className="max-w-[160px] truncate">{att.name}</span>
                    <span className="text-zinc-400 tabular-nums">{formatFileSize(att.size)}</span>
                  </div>
                )
              )}
            </div>
          )}
          {message.content.trim().length > 0 && (
            <div className="rounded-3xl bg-[#4c135e] px-4 py-2.5 text-[15px] leading-7 text-white shadow-sm whitespace-pre-wrap break-words">
              {message.content}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <article className="px-4 py-3">
      <div className="min-w-0 flex-1 space-y-2">
        {/* Assistant error state: plain normal text + Retry button (no red box or technical details) */}
        {message.error ? (
          <div className="space-y-2.5">
            <p
              data-testid="assistant-error-text"
              className="text-[15px] leading-7 text-zinc-100 whitespace-pre-wrap break-words"
            >
              {message.errorDetail || strings.busyRetryMessage}
            </p>
            {onRetry && !isBusy && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{strings.retry}</span>
              </button>
            )}
          </div>
        ) : message.type === 'image' ? (
          /* AI Generated Image block */
          <div className="space-y-3">
            {message.isStreaming ? (
              <div
                role="status"
                aria-live="polite"
                data-testid="image-loading-indicator"
                className="flex aspect-square max-w-md flex-col items-center justify-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/90 p-6 text-center"
              >
                <Loader2 className="h-8 w-8 animate-spin text-sky-400" />
                <p className="text-sm font-medium text-zinc-200">
                  {message.content || strings.generatingImage}
                </p>
              </div>
            ) : message.imageUrl ? (
              <div className="max-w-lg space-y-2.5">
                <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900">
                  <img
                    src={message.imageUrl}
                    alt={message.imagePrompt || message.content}
                    referrerPolicy="no-referrer"
                    className="block h-auto w-full object-contain"
                  />
                </div>
                {message.imagePrompt && (
                  <p className="inline-block rounded-lg bg-zinc-900 px-2.5 py-1 text-xs text-zinc-300">
                    {message.imagePrompt}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleDownloadImage}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{strings.downloadImage}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleShareImage}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 whitespace-nowrap"
                  >
                    {imageShared ? (
                      <Check className="h-3.5 w-3.5 text-emerald-700" />
                    ) : (
                      <Share2 className="h-3.5 w-3.5" />
                    )}
                    <span>{imageShared ? strings.imageShared : strings.shareImage}</span>
                  </button>
                  {onEditImage && (
                    <button
                      type="button"
                      onClick={() => onEditImage(message)}
                      disabled={isBusy}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                      <span>{strings.editAgain}</span>
                    </button>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        ) : message.type === 'video' ? (
          <ChatVideoCard
            query={message.videoQuery}
            videos={message.videoResults}
            searchLinks={message.videoSearchLinks}
            isStreaming={message.isStreaming}
            language={strings.back === 'رجوع' ? 'ar' : 'en'}
          />
        ) : message.type === 'music' ? (
          <CompactMusicPlayer
            track={
              activeMusicMessageId === message.id && musicState?.currentTrack
                ? musicState.currentTrack
                : message.musicTracks?.[0] ?? null
            }
            tracksCount={
              activeMusicMessageId === message.id && musicState
                ? musicState.tracks.length
                : message.musicTracks?.length ?? 0
            }
            currentIndex={
              activeMusicMessageId === message.id && musicState ? musicState.currentIndex : 0
            }
            playlistTitle={message.musicPlaylistTitle}
            isActiveMessage={activeMusicMessageId === message.id}
            isPlaying={
              activeMusicMessageId === message.id ? Boolean(musicState?.isPlaying) : false
            }
            isLoading={
              Boolean(message.isStreaming) ||
              (activeMusicMessageId === message.id && Boolean(musicState?.isLoading))
            }
            autoplayBlocked={
              activeMusicMessageId === message.id ? musicAutoplayBlocked : false
            }
            currentTimeSec={
              activeMusicMessageId === message.id ? musicState?.currentTimeSec ?? 0 : 0
            }
            durationSec={
              activeMusicMessageId === message.id
                ? musicState?.durationSec ?? 0
                : message.musicTracks?.[0]?.durationSec ?? 0
            }
            volume={musicState?.volume ?? 85}
            isMuted={Boolean(musicState?.isMuted)}
            error={activeMusicMessageId === message.id ? musicState?.error : null}
            language={strings.back === 'رجوع' ? 'ar' : 'en'}
            onPlayPause={() => onMusicToggleMessage?.(message)}
            onSeek={(t) => onMusicSeek?.(t)}
            onNext={() => onMusicNext?.()}
            onPrevious={() => onMusicPrevious?.()}
            onVolumeChange={(v) => onMusicVolumeChange?.(v)}
            onToggleMute={() => onMusicToggleMute?.()}
            onClose={() => onMusicCloseMessage?.(message.id)}
          />
        ) : (
          /* Standard text / streaming Markdown message plain text without box or avatar */
          <div className="text-[15px] leading-7 text-zinc-100 break-words">
            {message.isStreaming && !message.content.trim() ? (
              <div className="py-1.5">
                <span
                  data-testid="thinking-dot"
                  role="status"
                  aria-label={strings.thinking}
                  className="inline-block h-4 w-4 rounded-full bg-gradient-to-br from-white via-sky-300 to-blue-600 shadow-[0_0_12px_rgba(56,189,248,0.75)] animate-sky-pulse"
                />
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

        {/* Action toolbar beneath every non-error assistant reply as small icons without box:
            1. Copy  2. Like  3. Dislike  4. Read Aloud  5. Share  6. More Options */}
        {!message.isStreaming && !message.error && message.content && message.type === 'text' && (
          <div className="inline-flex flex-wrap items-center gap-1.5 pt-1 text-zinc-900">
            {/* 1. Copy */}
            <button
              type="button"
              onClick={() => handleCopy(false)}
              aria-label={copied ? strings.copied : strings.copy}
              title={copied ? strings.copied : strings.copy}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-zinc-200/80 bg-white text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
            >
              {copied ? (
                <Check className="h-[14px] w-[14px] text-emerald-700" />
              ) : (
                <Copy className="h-[14px] w-[14px]" />
              )}
            </button>

            {/* 2. Like */}
            <button
              type="button"
              onClick={handleLikeToggle}
              aria-label={strings.like}
              title={strings.like}
              aria-pressed={message.feedback === 'like'}
              className={`flex h-7 w-7 items-center justify-center rounded-full border border-zinc-200/80 bg-white shadow-xs transition-colors hover:bg-zinc-100 ${
                message.feedback === 'like' ? 'ring-2 ring-emerald-600 text-emerald-700' : 'text-zinc-900'
              }`}
            >
              <ThumbsUp
                className={`h-[14px] w-[14px] ${message.feedback === 'like' ? 'fill-current' : ''}`}
              />
            </button>

            {/* 3. Dislike */}
            <button
              type="button"
              onClick={handleDislikeToggle}
              aria-label={strings.dislike}
              title={strings.dislike}
              aria-pressed={message.feedback === 'dislike'}
              className={`flex h-7 w-7 items-center justify-center rounded-full border border-zinc-200/80 bg-white shadow-xs transition-colors hover:bg-zinc-100 ${
                message.feedback === 'dislike' ? 'ring-2 ring-red-600 text-red-700' : 'text-zinc-900'
              }`}
            >
              <ThumbsDown
                className={`h-[14px] w-[14px] ${message.feedback === 'dislike' ? 'fill-current' : ''}`}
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
                className={`flex h-7 w-7 items-center justify-center rounded-full border border-zinc-200/80 bg-white shadow-xs transition-colors hover:bg-zinc-100 ${
                  isReading ? 'ring-2 ring-sky-600 text-sky-700' : 'text-zinc-900'
                }`}
              >
                {speechStatus === 'playing' ? (
                  <Pause className="h-[14px] w-[14px]" />
                ) : speechStatus === 'paused' ? (
                  <Play className="h-[14px] w-[14px]" />
                ) : (
                  <Volume2
                    className={`h-[14px] w-[14px] ${speechStatus === 'loading' ? 'animate-pulse' : ''}`}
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
                className="flex h-7 w-7 items-center justify-center rounded-full border border-zinc-200/80 bg-white text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
              >
                {shared ? (
                  <Check className="h-[14px] w-[14px] text-emerald-700" />
                ) : (
                  <Share2 className="h-[14px] w-[14px]" />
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
                className="flex h-7 w-7 items-center justify-center rounded-full border border-zinc-200/80 bg-white text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
              >
                <MoreVertical className="h-[14px] w-[14px]" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  className="absolute bottom-9 end-0 z-30 min-w-[175px] overflow-hidden rounded-xl border border-zinc-200 bg-white py-1 shadow-xl text-zinc-900"
                >
                  {(isLastAssistant || message.error) && onRetry && !isBusy && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onRetry();
                      }}
                      className="flex w-full items-center gap-2.5 bg-white px-3 py-2 text-start text-xs font-medium text-zinc-900 transition-colors hover:bg-zinc-100"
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
                      className="flex w-full items-center gap-2.5 bg-white px-3 py-2 text-start text-xs font-medium text-zinc-900 transition-colors hover:bg-zinc-100"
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
                      className="flex w-full items-center gap-2.5 bg-white px-3 py-2 text-start text-xs font-medium text-red-700 transition-colors hover:bg-red-50"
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
    </article>
  );
});

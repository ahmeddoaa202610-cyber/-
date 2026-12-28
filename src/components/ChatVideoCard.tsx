import { useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Film, Loader2 } from 'lucide-react';
import type { Language, VideoResultItem, VideoSearchLinks } from '../types';

interface ChatVideoCardProps {
  query?: string;
  videos?: VideoResultItem[];
  searchLinks?: VideoSearchLinks;
  isStreaming?: boolean;
  language: Language;
}

function isSafeEmbedUrl(url: string): boolean {
  return (
    url.startsWith('https://www.youtube.com/embed/') ||
    url.startsWith('https://www.dailymotion.com/embed/video/')
  );
}

function isSafeExternalLink(url: string | undefined, expectedHostPrefix: string): url is string {
  return typeof url === 'string' && url.startsWith(expectedHostPrefix);
}

export function ChatVideoCard({
  query,
  videos,
  searchLinks,
  isStreaming = false,
  language,
}: ChatVideoCardProps) {
  const [activeIndex, setActiveIndex] = useState(0);

  if (isStreaming) {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="video-loading-indicator"
        className="flex aspect-video max-w-lg flex-col items-center justify-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/90 p-6 text-center"
      >
        <Loader2 className="h-8 w-8 animate-spin text-sky-400" />
        <p className="text-sm font-medium text-zinc-200">
          {language === 'ar' ? 'جاري البحث عن الفيديو...' : 'Searching for safe video...'}
        </p>
      </div>
    );
  }

  const list = Array.isArray(videos) ? videos : [];
  const safeIdx = activeIndex >= 0 && activeIndex < list.length ? activeIndex : 0;
  const activeVideo = list[safeIdx];

  const tiktokUrl = isSafeExternalLink(searchLinks?.tiktok, 'https://www.tiktok.com/')
    ? searchLinks.tiktok
    : null;
  const facebookUrl = isSafeExternalLink(searchLinks?.facebook, 'https://www.facebook.com/')
    ? searchLinks.facebook
    : null;
  const googleVideoUrl = isSafeExternalLink(
    searchLinks?.googleVideo,
    'https://www.google.com/'
  )
    ? searchLinks.googleVideo
    : null;

  return (
    <div data-testid="chat-video-card" className="max-w-lg space-y-2.5">
      {activeVideo && isSafeEmbedUrl(activeVideo.embedUrl) ? (
        <div className="overflow-hidden rounded-2xl border border-zinc-700/80 bg-zinc-900 text-zinc-100 shadow-lg">
          {/* Card Header */}
          <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-3.5 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-zinc-900">
                <Film className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-white">{activeVideo.title}</p>
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <span className="truncate">{activeVideo.channelTitle}</span>
                  <span>·</span>
                  <span data-testid="video-provider-label" className="font-medium text-sky-300">
                    {activeVideo.provider === 'youtube' ? 'YouTube' : 'Dailymotion'}
                  </span>
                </div>
              </div>
            </div>

            {list.length > 1 && (
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setActiveIndex((prev) => (prev - 1 + list.length) % list.length)}
                  aria-label={language === 'ar' ? 'الفيديو السابق' : 'Previous video'}
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
                >
                  {language === 'ar' ? (
                    <ChevronRight className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronLeft className="h-3.5 w-3.5" />
                  )}
                </button>
                <span className="px-1 text-[11px] font-medium text-zinc-300">
                  {safeIdx + 1}/{list.length}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveIndex((prev) => (prev + 1) % list.length)}
                  aria-label={language === 'ar' ? 'الفيديو التالي' : 'Next video'}
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
                >
                  {language === 'ar' ? (
                    <ChevronLeft className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Embedded Official Video Player (YouTube / Dailymotion) */}
          <div className="relative aspect-video w-full overflow-hidden bg-zinc-950">
            {activeVideo.thumbnailUrl && (
              <img
                src={activeVideo.thumbnailUrl}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-35"
              />
            )}
            <iframe
              key={`${activeVideo.provider}-${activeVideo.videoId}`}
              src={activeVideo.embedUrl}
              title={activeVideo.title}
              className="relative z-10 h-full w-full border-0"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/90 px-4 py-3 text-sm text-zinc-200">
          {language === 'ar'
            ? `لم نجد فيديو قابل للتضمين مباشرة لـ "${query || ''}"، يمكنك البحث عبر الروابط بالأسفل:`
            : `No directly embeddable video found for "${query || ''}". You can search safely below:`}
        </div>
      )}

      {/* Safe External Video Search Buttons (TikTok, Facebook, Google Video safe=active) */}
      {(tiktokUrl || facebookUrl || googleVideoUrl) && (
        <div
          data-testid="video-external-search-buttons"
          className="flex flex-wrap items-center gap-1.5"
        >
          {tiktokUrl && (
            <a
              href={tiktokUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="video-search-tiktok"
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{language === 'ar' ? 'بحث تيك توك' : 'TikTok'}</span>
            </a>
          )}
          {facebookUrl && (
            <a
              href={facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="video-search-facebook"
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{language === 'ar' ? 'بحث فيسبوك' : 'Facebook'}</span>
            </a>
          )}
          {googleVideoUrl && (
            <a
              href={googleVideoUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="video-search-google"
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100 whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{language === 'ar' ? 'بحث جوجل فيديو' : 'Google Video'}</span>
            </a>
          )}
        </div>
      )}
    </div>
  );
}

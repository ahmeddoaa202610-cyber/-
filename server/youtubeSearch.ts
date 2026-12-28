export interface YouTubeTrack {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
}

export interface YouTubeSearchResult {
  query: string;
  tracks: YouTubeTrack[];
}

export class YouTubeSearchError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 502, code = 'YOUTUBE_API_ERROR') {
    super(message);
    this.name = 'YouTubeSearchError';
    this.status = status;
    this.code = code;
  }
}

const VALID_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

export function isValidYouTubeVideoId(videoId: unknown): videoId is string {
  return typeof videoId === 'string' && VALID_VIDEO_ID_RE.test(videoId.trim());
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : '';
    });
}

export function normalizeYouTubeQuery(rawQuery: unknown): string {
  if (typeof rawQuery !== 'string') return '';
  return rawQuery.replace(/\s+/g, ' ').trim().slice(0, 160);
}

interface SearchApiItem {
  id?: { videoId?: string };
  snippet?: {
    title?: string;
    channelTitle?: string;
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
    };
  };
}

interface VideosApiItem {
  id?: string;
  status?: {
    embeddable?: boolean;
    privacyStatus?: string;
    uploadStatus?: string;
  };
  contentDetails?: {
    regionRestriction?: {
      blocked?: string[];
    };
  };
  snippet?: {
    title?: string;
    channelTitle?: string;
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
    };
  };
}

function pickThumbnailUrl(
  snippet?: {
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
    };
  },
  videoId?: string
): string {
  return (
    snippet?.thumbnails?.high?.url ||
    snippet?.thumbnails?.medium?.url ||
    snippet?.thumbnails?.default?.url ||
    (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '')
  );
}

export function filterEmbeddableTracks(
  searchItems: SearchApiItem[],
  videoItems: VideosApiItem[]
): YouTubeTrack[] {
  const detailsById = new Map<string, VideosApiItem>();
  for (const item of videoItems) {
    if (isValidYouTubeVideoId(item.id)) {
      detailsById.set(item.id.trim(), item);
    }
  }

  const seen = new Set<string>();
  const tracks: YouTubeTrack[] = [];

  for (const sItem of searchItems) {
    const rawId = sItem.id?.videoId;
    if (!isValidYouTubeVideoId(rawId)) continue;
    const videoId = rawId.trim();
    if (seen.has(videoId)) continue;
    seen.add(videoId);

    const detail = detailsById.get(videoId);
    if (detail) {
      if (detail.status?.embeddable === false) continue;
      if (detail.status?.privacyStatus && detail.status.privacyStatus !== 'public') continue;
      if (detail.status?.uploadStatus === 'rejected' || detail.status?.uploadStatus === 'deleted') {
        continue;
      }
    }

    const snippet = detail?.snippet ?? sItem.snippet;
    const title = decodeHtmlEntities((snippet?.title || 'YouTube Track').trim());
    const channelTitle = decodeHtmlEntities((snippet?.channelTitle || '').trim());
    const thumbnailUrl = pickThumbnailUrl(snippet, videoId);

    tracks.push({
      videoId,
      title,
      channelTitle,
      thumbnailUrl,
    });
  }

  return tracks;
}

export async function searchEmbeddableYouTubeTracks(options: {
  query: string;
  language?: 'ar' | 'en';
  maxResults?: number;
  safeSearch?: 'strict' | 'moderate';
  apiKey?: string;
  fetchImpl?: typeof fetch;
}): Promise<YouTubeSearchResult> {
  const lang: 'ar' | 'en' = options.language === 'en' ? 'en' : 'ar';
  const cleanQuery = normalizeYouTubeQuery(options.query);
  if (!cleanQuery) {
    throw new YouTubeSearchError(
      lang === 'ar' ? 'يرجى كتابة اسم الأغنية أو المهرجان.' : 'Please specify a song or track name.',
      400,
      'EMPTY_QUERY'
    );
  }

  const apiKey = (options.apiKey ?? process.env.YOUTUBE_API_KEY ?? '').trim();
  if (!apiKey || apiKey === 'MY_YOUTUBE_API_KEY') {
    throw new YouTubeSearchError(
      lang === 'ar'
        ? 'مفتاح YOUTUBE_API_KEY غير مضاف على الخادم. أضف المفتاح في Secrets لتشغيل البحث في يوتيوب.'
        : 'YOUTUBE_API_KEY is not configured on the server.',
      503,
      'MISSING_YOUTUBE_API_KEY'
    );
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const maxResults = Math.min(15, Math.max(1, options.maxResults ?? 10));
  const safeSearchMode: 'strict' | 'moderate' = options.safeSearch === 'strict' ? 'strict' : 'moderate';

  const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
  searchUrl.searchParams.set('part', 'snippet');
  searchUrl.searchParams.set('type', 'video');
  searchUrl.searchParams.set('videoEmbeddable', 'true');
  searchUrl.searchParams.set('safeSearch', safeSearchMode);
  searchUrl.searchParams.set('maxResults', String(maxResults));
  searchUrl.searchParams.set('q', cleanQuery);
  searchUrl.searchParams.set('key', apiKey);

  const searchRes = await fetchFn(searchUrl.toString(), {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  const searchJson = (await searchRes.json().catch(() => ({}))) as {
    items?: SearchApiItem[];
    error?: { code?: number; message?: string; errors?: Array<{ reason?: string }> };
  };

  if (!searchRes.ok) {
    const reason = searchJson?.error?.errors?.[0]?.reason || '';
    const detail = searchJson?.error?.message || `HTTP ${searchRes.status}`;
    if (reason === 'quotaExceeded' || searchRes.status === 429) {
      throw new YouTubeSearchError(
        lang === 'ar'
          ? 'حصة YouTube API اليومية خلصت حالياً.'
          : 'YouTube Data API daily quota exceeded.',
        429,
        'YOUTUBE_QUOTA_EXCEEDED'
      );
    }
    throw new YouTubeSearchError(
      lang === 'ar' ? `تعذّر البحث في يوتيوب: ${detail}` : `YouTube search failed: ${detail}`,
      searchRes.status >= 400 && searchRes.status < 600 ? searchRes.status : 502,
      'YOUTUBE_API_ERROR'
    );
  }

  const searchItems = Array.isArray(searchJson.items) ? searchJson.items : [];
  const candidateIds = searchItems
    .map((item) => item.id?.videoId)
    .filter((id): id is string => isValidYouTubeVideoId(id));

  if (candidateIds.length === 0) {
    throw new YouTubeSearchError(
      lang === 'ar'
        ? `مفيش نتائج يوتيوب قابلة للتشغيل لـ "${cleanQuery}".`
        : `No embeddable YouTube results found for "${cleanQuery}".`,
      404,
      'NO_EMBEDDABLE_RESULTS'
    );
  }

  let videoItems: VideosApiItem[] = [];
  try {
    const videosUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
    videosUrl.searchParams.set('part', 'status,snippet,contentDetails');
    videosUrl.searchParams.set('id', candidateIds.join(','));
    videosUrl.searchParams.set('key', apiKey);

    const videosRes = await fetchFn(videosUrl.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (videosRes.ok) {
      const videosJson = (await videosRes.json().catch(() => ({}))) as {
        items?: VideosApiItem[];
      };
      if (Array.isArray(videosJson.items)) {
        videoItems = videosJson.items;
      }
    }
  } catch {
    // Fall back to search snippet list when videos metadata check fails transiently
    videoItems = [];
  }

  const tracks = filterEmbeddableTracks(searchItems, videoItems);
  if (tracks.length === 0) {
    throw new YouTubeSearchError(
      lang === 'ar'
        ? `كل النتائج لقيناها مقفولة عن التضمين لـ "${cleanQuery}". جرّب اسم تاني.`
        : `No embeddable results were available for "${cleanQuery}".`,
      404,
      'NO_EMBEDDABLE_RESULTS'
    );
  }

  return {
    query: cleanQuery,
    tracks,
  };
}

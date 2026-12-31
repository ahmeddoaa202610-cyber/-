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

export interface MusicAudioTrack {
  id: string;
  title: string;
  artist: string;
  audioUrl?: string;
  youtubeVideoId?: string;
  externalUrl?: string;
  durationSec?: number;
  isPreview?: boolean;
  source: 'audius' | 'itunes' | 'youtube';
}

export interface MusicSearchResult {
  query: string;
  playlistTitle?: string;
  tracks: MusicAudioTrack[];
  providerNote?: string;
}

export function parseDurationTextToSec(raw: unknown): number | undefined {
  if (typeof raw !== 'string') return undefined;
  const parts = raw
    .trim()
    .split(':')
    .map((p) => Number(p.trim()));
  if (parts.length < 2 || parts.length > 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
    return undefined;
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

function extractJsonObjectAfterMarker(html: string, marker: string): unknown | null {
  const idx = html.indexOf(marker);
  if (idx < 0) return null;
  const start = html.indexOf('{', idx + marker.length);
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < html.length; i += 1) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function extractTextFromRuns(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const record = node as { simpleText?: unknown; runs?: Array<{ text?: unknown }> };
  if (typeof record.simpleText === 'string') return record.simpleText;
  if (Array.isArray(record.runs)) {
    return record.runs.map((r) => (typeof r?.text === 'string' ? r.text : '')).join('');
  }
  return '';
}

export function parseYouTubeHtmlTracks(html: string, maxResults = 8): MusicAudioTrack[] {
  const initialData =
    extractJsonObjectAfterMarker(html, 'var ytInitialData =') ??
    extractJsonObjectAfterMarker(html, 'window["ytInitialData"] =') ??
    extractJsonObjectAfterMarker(html, 'ytInitialData =');

  if (!initialData || typeof initialData !== 'object') {
    return [];
  }

  const tracks: MusicAudioTrack[] = [];
  const seenIds = new Set<string>();
  const stack: unknown[] = [initialData];

  while (stack.length > 0 && tracks.length < maxResults) {
    const current = stack.pop();
    if (!current || typeof current !== 'object') continue;

    if (Array.isArray(current)) {
      for (let i = current.length - 1; i >= 0; i -= 1) {
        stack.push(current[i]);
      }
      continue;
    }

    const obj = current as Record<string, unknown>;
    const renderer = obj.videoRenderer as Record<string, unknown> | undefined;
    if (renderer && typeof renderer === 'object') {
      const rawId = renderer.videoId;
      if (isValidYouTubeVideoId(rawId)) {
        const videoId = rawId.trim();
        if (!seenIds.has(videoId)) {
          const title = decodeHtmlEntities(extractTextFromRuns(renderer.title).trim());
          const artist =
            decodeHtmlEntities(
              (
                extractTextFromRuns(renderer.ownerText) ||
                extractTextFromRuns(renderer.longBylineText) ||
                extractTextFromRuns(renderer.shortBylineText) ||
                'YouTube'
              ).trim()
            ) || 'YouTube';
          const durationStr = extractTextFromRuns(renderer.lengthText);
          const durationSec = parseDurationTextToSec(durationStr);

          // Skip livestreams without finite duration when clearly marked live
          const badges = Array.isArray(renderer.badges) ? renderer.badges : [];
          const isLive =
            durationSec === undefined &&
            badges.some((b) => JSON.stringify(b).toUpperCase().includes('"LIVE"'));

          if (title && !isLive) {
            seenIds.add(videoId);
            tracks.push({
              id: `youtube:${videoId}`,
              title,
              artist,
              youtubeVideoId: videoId,
              externalUrl: `https://www.youtube.com/watch?v=${videoId}`,
              durationSec,
              isPreview: false,
              source: 'youtube',
            });
          }
        }
      }
      continue;
    }

    const values = Object.values(obj);
    for (let i = values.length - 1; i >= 0; i -= 1) {
      if (values[i] && typeof values[i] === 'object') {
        stack.push(values[i]);
      }
    }
  }

  return tracks;
}

export async function searchYouTubeHtmlTracks(options: {
  query: string;
  language?: 'ar' | 'en';
  maxResults?: number;
  fetchImpl?: typeof fetch;
}): Promise<MusicAudioTrack[]> {
  const cleanQuery = normalizeYouTubeQuery(options.query);
  if (!cleanQuery) return [];
  const lang: 'ar' | 'en' = options.language === 'en' ? 'en' : 'ar';
  const fetchFn = options.fetchImpl ?? fetch;
  const maxResults = Math.min(12, Math.max(1, options.maxResults ?? 8));

  try {
    const url = new URL('https://www.youtube.com/results');
    url.searchParams.set('search_query', cleanQuery);
    url.searchParams.set('hl', lang);
    url.searchParams.set('gl', lang === 'ar' ? 'EG' : 'US');

    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(5500)
        : undefined;

    const res = await fetchFn(url.toString(), {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': lang === 'ar' ? 'ar-EG,ar;q=0.9,en;q=0.8' : 'en-US,en;q=0.9',
        Accept: 'text/html,application/xhtml+xml',
      },
      ...(signal ? { signal } : {}),
    });

    if (!res.ok) return [];
    const html = await res.text();
    return parseYouTubeHtmlTracks(html, maxResults);
  } catch {
    return [];
  }
}

export async function searchMusicTracks(options: {
  query: string;
  language?: 'ar' | 'en';
  maxResults?: number;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}): Promise<MusicSearchResult> {
  const lang: 'ar' | 'en' = options.language === 'en' ? 'en' : 'ar';
  const cleanQuery = normalizeYouTubeQuery(options.query);
  if (!cleanQuery) {
    throw new YouTubeSearchError(
      lang === 'ar' ? 'يرجى كتابة اسم الأغنية أو الفنان.' : 'Please specify a song or artist.',
      400,
      'EMPTY_QUERY'
    );
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const maxResults = Math.min(12, Math.max(1, options.maxResults ?? 8));
  const collected: MusicAudioTrack[] = [];

  // 1. Primary: YouTube Data API v3 when YOUTUBE_API_KEY is configured
  const ytKey = (options.apiKey ?? process.env.YOUTUBE_API_KEY ?? '').trim();
  if (ytKey && ytKey !== 'MY_YOUTUBE_API_KEY') {
    try {
      const ytRes = await searchEmbeddableYouTubeTracks({
        query: cleanQuery,
        language: lang,
        maxResults,
        apiKey: ytKey,
        fetchImpl: fetchFn,
      });
      for (const yt of ytRes.tracks) {
        collected.push({
          id: `youtube:${yt.videoId}`,
          title: yt.title,
          artist: yt.channelTitle || 'YouTube',
          youtubeVideoId: yt.videoId,
          externalUrl: `https://www.youtube.com/watch?v=${yt.videoId}`,
          isPreview: false,
          source: 'youtube',
        });
      }
    } catch {
      // Fall through to direct YouTube HTML search below
    }
  }

  // 2. Primary fallback: Direct YouTube web search using the user's exact query (full songs)
  if (collected.length === 0) {
    const htmlTracks = await searchYouTubeHtmlTracks({
      query: cleanQuery,
      language: lang,
      maxResults,
      fetchImpl: fetchFn,
    });
    collected.push(...htmlTracks);
  }

  if (collected.length === 0) {
    throw new YouTubeSearchError(
      lang === 'ar'
        ? `لم نجد نتائج يوتيوب متاحة لـ "${cleanQuery}" حالياً.`
        : `No YouTube songs found for "${cleanQuery}" right now.`,
      404,
      'NO_AUDIO_RESULTS'
    );
  }

  return {
    query: cleanQuery,
    tracks: collected.slice(0, maxResults),
  };
}


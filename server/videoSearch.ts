import {
  decodeHtmlEntities,
  normalizeYouTubeQuery,
  searchEmbeddableYouTubeTracks,
  YouTubeSearchError,
} from './youtubeSearch.ts';

export type VideoProvider = 'youtube' | 'dailymotion';

export interface VideoSearchItem {
  provider: VideoProvider;
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  embedUrl: string;
}

export interface ExternalVideoSearchLinks {
  tiktok: string;
  facebook: string;
  googleVideo: string;
}

export interface VideoSearchResponse {
  query: string;
  provider: VideoProvider | 'none';
  fallbackUsed: boolean;
  videos: VideoSearchItem[];
  searchLinks: ExternalVideoSearchLinks;
}

export class VideoSearchError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 400, code = 'VIDEO_SEARCH_ERROR') {
    super(message);
    this.name = 'VideoSearchError';
    this.status = status;
    this.code = code;
  }
}

const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670\u0640]/g;

function normalizeSafetyText(raw: string): string {
  return raw
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const EN_ADULT_VIDEO_RE =
  /\b(porn|porno|pornography|pornhub|xvideos|xnxx|xhamster|redtube|youporn|brazzers|onlyfans|nsfw|xxx|nude|nudes|nudity|naked|erotic|erotica|sex|sexual|sexy|hentai|fetish|bdsm|milf|blowjob|handjob|anal|orgasm|masturbat(?:e|ion|ing)?|camgirl|chaturbate|stripper|striptease|topless|bottomless|lingerie|upskirt|bikini\s+body|boudoir|hardcore\s+sex|adult\s+videos?|18\+)\b/i;

const AR_ADULT_VIDEO_RE =
  /(اباحي|اباحيه|سكس|سكسي|بورن|بورنو|عريان|عاري|عاريه|تعر[يي]|نيك|شرموط|دعاره|قحبه|جنس(?:ي|يه)?|ممارسه\s+الجنس|علاقه\s+جنسيه|اوضاع\s+جنسيه|فضيحه\s+جنسيه|للكبار\s+فقط|افلام\s+كبار|بلا\s+ملابس|بدون\s+ملابس|من\s+غير\s+ملابس|من\s+غير\s+هدوم|خلع\s+الملابس|اخلع|شلح|ملابس\s+داخليه|لانجيري|مايوه\s+بكيني|مثير(?:ه)?\s+جنسي|صدر\s+عاري|اعضاء\s+تناسلي|بزاز|طيز|\+18|18\+)/i;

export interface VideoSafetyResult {
  allowed: boolean;
  messageAr: string;
  messageEn: string;
}

export function checkVideoQuerySafety(rawQuery: string): VideoSafetyResult {
  const normalized = normalizeSafetyText(rawQuery);
  if (EN_ADULT_VIDEO_RE.test(normalized) || AR_ADULT_VIDEO_RE.test(normalized)) {
    return {
      allowed: false,
      messageAr: 'مرفوض: غير مسموح بالبحث عن فيديوهات أو محتوى إباحي أو جنسي.',
      messageEn: 'Rejected: Adult, nudity, or sexual video searches are not permitted.',
    };
  }
  return {
    allowed: true,
    messageAr: '',
    messageEn: '',
  };
}

export function buildSafeExternalSearchLinks(query: string): ExternalVideoSearchLinks | null {
  const cleanQuery = normalizeYouTubeQuery(query);
  if (!cleanQuery) return null;

  const safety = checkVideoQuerySafety(cleanQuery);
  if (!safety.allowed) return null;

  const encoded = encodeURIComponent(cleanQuery);
  return {
    tiktok: `https://www.tiktok.com/search?q=${encoded}`,
    facebook: `https://www.facebook.com/search/videos/?q=${encoded}`,
    googleVideo: `https://www.google.com/search?tbm=vid&safe=active&q=${encoded}`,
  };
}

const VALID_DAILYMOTION_ID_RE = /^[a-zA-Z0-9]{4,24}$/;

export function isValidDailymotionId(id: unknown): id is string {
  return typeof id === 'string' && VALID_DAILYMOTION_ID_RE.test(id.trim());
}

interface DailymotionApiItem {
  id?: string;
  title?: string;
  'owner.screenname'?: string;
  thumbnail_720_url?: string;
  thumbnail_url?: string;
  allow_embed?: boolean;
}

export function mapDailymotionItems(items: DailymotionApiItem[]): VideoSearchItem[] {
  const seen = new Set<string>();
  const videos: VideoSearchItem[] = [];

  for (const item of items) {
    if (!isValidDailymotionId(item.id)) continue;
    if (item.allow_embed === false) continue;

    const videoId = item.id.trim();
    if (seen.has(videoId)) continue;
    seen.add(videoId);

    const title = decodeHtmlEntities((item.title || 'Dailymotion Video').trim());
    if (!checkVideoQuerySafety(title).allowed) continue;

    const channelTitle = decodeHtmlEntities((item['owner.screenname'] || 'Dailymotion').trim());
    const thumbnailUrl = item.thumbnail_720_url || item.thumbnail_url || '';

    videos.push({
      provider: 'dailymotion',
      videoId,
      title,
      channelTitle,
      thumbnailUrl,
      embedUrl: `https://www.dailymotion.com/embed/video/${videoId}?autoplay=1&queue-enable=false`,
    });
  }

  return videos;
}

export async function searchSafeDailymotionVideos(options: {
  query: string;
  limit?: number;
  fetchImpl?: typeof fetch;
}): Promise<VideoSearchItem[]> {
  const cleanQuery = normalizeYouTubeQuery(options.query);
  if (!cleanQuery) return [];
  if (!checkVideoQuerySafety(cleanQuery).allowed) return [];

  const fetchFn = options.fetchImpl ?? fetch;
  const limit = Math.min(15, Math.max(1, options.limit ?? 10));

  const url = new URL('https://api.dailymotion.com/videos');
  url.searchParams.set('family_filter', 'true');
  url.searchParams.set('search', cleanQuery);
  url.searchParams.set('limit', String(limit));
  url.searchParams.set(
    'fields',
    'id,title,owner.screenname,thumbnail_720_url,thumbnail_url,allow_embed'
  );

  const res = await fetchFn(url.toString(), {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new VideoSearchError(`Dailymotion API HTTP ${res.status}`, res.status, 'DAILYMOTION_ERROR');
  }

  const data = (await res.json().catch(() => ({}))) as {
    list?: DailymotionApiItem[];
  };
  const items = Array.isArray(data.list) ? data.list : [];
  return mapDailymotionItems(items);
}

export async function searchSafeVideos(options: {
  query: string;
  language?: 'ar' | 'en';
  youtubeApiKey?: string;
  fetchImpl?: typeof fetch;
}): Promise<VideoSearchResponse> {
  const lang: 'ar' | 'en' = options.language === 'en' ? 'en' : 'ar';
  const cleanQuery = normalizeYouTubeQuery(options.query);

  if (!cleanQuery) {
    throw new VideoSearchError(
      lang === 'ar' ? 'يرجى كتابة اسم الفيديو المطلوب.' : 'Please specify a video search query.',
      400,
      'EMPTY_QUERY'
    );
  }

  const safety = checkVideoQuerySafety(cleanQuery);
  if (!safety.allowed) {
    throw new VideoSearchError(
      lang === 'ar' ? safety.messageAr : safety.messageEn,
      400,
      'SAFETY_BLOCKED'
    );
  }

  const searchLinks = buildSafeExternalSearchLinks(cleanQuery);
  if (!searchLinks) {
    throw new VideoSearchError(
      lang === 'ar' ? safety.messageAr : safety.messageEn,
      400,
      'SAFETY_BLOCKED'
    );
  }

  // 1. Try YouTube Data API v3 with strict SafeSearch first
  let needFallback = false;
  try {
    const ytResult = await searchEmbeddableYouTubeTracks({
      query: cleanQuery,
      language: lang,
      safeSearch: 'strict',
      maxResults: 10,
      apiKey: options.youtubeApiKey,
      fetchImpl: options.fetchImpl,
    });

    const safeYtVideos: VideoSearchItem[] = ytResult.tracks
      .filter((t) => checkVideoQuerySafety(t.title).allowed)
      .map((t) => ({
        provider: 'youtube',
        videoId: t.videoId,
        title: t.title,
        channelTitle: t.channelTitle,
        thumbnailUrl: t.thumbnailUrl,
        embedUrl: `https://www.youtube.com/embed/${t.videoId}?autoplay=1&playsinline=1&rel=0&enablejsapi=1`,
      }));

    if (safeYtVideos.length > 0) {
      return {
        query: cleanQuery,
        provider: 'youtube',
        fallbackUsed: false,
        videos: safeYtVideos,
        searchLinks,
      };
    }
    needFallback = true;
  } catch (err: unknown) {
    if (err instanceof YouTubeSearchError) {
      // Fallback to Dailymotion when YouTube has no results, quota exceeded, key missing, or API errors
      needFallback = true;
    } else {
      needFallback = true;
    }
  }

  // 2. Fallback to Dailymotion API with family_filter=true
  if (needFallback) {
    try {
      const dmVideos = await searchSafeDailymotionVideos({
        query: cleanQuery,
        limit: 10,
        fetchImpl: options.fetchImpl,
      });

      if (dmVideos.length > 0) {
        return {
          query: cleanQuery,
          provider: 'dailymotion',
          fallbackUsed: true,
          videos: dmVideos,
          searchLinks,
        };
      }
    } catch {
      // Fall through cleanly so external safe search links remain available for safe queries
    }
  }

  return {
    query: cleanQuery,
    provider: 'none',
    fallbackUsed: true,
    videos: [],
    searchLinks,
  };
}

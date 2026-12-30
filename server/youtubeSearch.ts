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

const PLAYLIST_QUERY_EXPANSIONS: Array<{
  pattern: RegExp;
  labelAr: string;
  labelEn: string;
  queries: string[];
}> = [
  {
    pattern: /(?:هادئ[ةه]|هادي[ةه]?|رايق[ةه]|استرخاء|chill|calm|relax|soft|lofi|sleep)/i,
    labelAr: 'قائمة أغاني هادئة',
    labelEn: 'Chill & Calm Playlist',
    queries: ['Amr Diab Tamally Maak', 'Sherine', 'Fairuz', 'Cairokee'],
  },
  {
    pattern: /(?:رومانسي[ةه]?|حب|عشق|romantic|love)/i,
    labelAr: 'قائمة أغاني رومانسية',
    labelEn: 'Romantic Playlist',
    queries: ['Amr Diab', 'Elissa', 'Tamer Hosny', 'Wael Jassar'],
  },
  {
    pattern: /(?:طرب|كلاسيك|قديم[ةه]?|زمان|ام كلثوم|عبد الحليم|فيروز)/i,
    labelAr: 'قائمة طرب أصيل',
    labelEn: 'Classic Tarab Playlist',
    queries: ['Umm Kulthum', 'Abdel Halim Hafez', 'Fairuz', 'Warda'],
  },
  {
    pattern: /(?:مهرجان|مهرجانات|شعبي|حماسي[ةه]?|حماس|رياض[ةه]|workout|party)/i,
    labelAr: 'قائمة مهرجانات وحماس',
    labelEn: 'Mahraganat & Energy Playlist',
    queries: ['Ahmed Saad', 'Essam Sasa', 'Wegz', 'Hassan Shakosh'],
  },
  {
    pattern: /(?:احدث|جديد[ةه]?|ترند|trending|hits|top)/i,
    labelAr: 'أحدث الأغاني الرائجة',
    labelEn: 'Top Hits Playlist',
    queries: ['Amr Diab', 'Wegz', 'Ahmed Saad', 'Tamer Hosny'],
  },
];

function normalizePlaylistLookup(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function resolvePlaylistQueries(rawQuery: string): {
  queries: string[];
  playlistTitleAr?: string;
  playlistTitleEn?: string;
} {
  const clean = normalizeYouTubeQuery(rawQuery);
  const normalized = normalizePlaylistLookup(clean);
  for (const preset of PLAYLIST_QUERY_EXPANSIONS) {
    if (preset.pattern.test(normalized) || preset.pattern.test(clean)) {
      return {
        queries: preset.queries,
        playlistTitleAr: preset.labelAr,
        playlistTitleEn: preset.labelEn,
      };
    }
  }
  return { queries: [clean] };
}

interface ItunesResultItem {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  previewUrl?: string;
  trackViewUrl?: string;
  trackTimeMillis?: number;
}

interface AudiusTrackItem {
  id?: string;
  title?: string;
  duration?: number;
  permalink?: string;
  user?: {
    name?: string;
  };
}

async function fetchItunesMusicTracks(
  query: string,
  fetchFn: typeof fetch,
  limit = 8
): Promise<MusicAudioTrack[]> {
  try {
    const url = new URL('https://itunes.apple.com/search');
    url.searchParams.set('term', query);
    url.searchParams.set('media', 'music');
    url.searchParams.set('entity', 'song');
    url.searchParams.set('limit', String(limit));

    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(4500)
      : undefined;
    const res = await fetchFn(url.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as { results?: ItunesResultItem[] };
    const items = Array.isArray(data.results) ? data.results : [];
    const tracks: MusicAudioTrack[] = [];
    for (const item of items) {
      if (!item.previewUrl || !item.trackName) continue;
      const trackId = String(item.trackId ?? `${item.trackName}-${item.artistName ?? ''}`);
      tracks.push({
        id: `itunes:${trackId}`,
        title: item.trackName.trim(),
        artist: (item.artistName || 'Unknown Artist').trim(),
        audioUrl: item.previewUrl,
        externalUrl: item.trackViewUrl,
        // Official iTunes preview clips are ~30 seconds long
        durationSec: 30,
        isPreview: true,
        source: 'itunes',
      });
    }
    return tracks;
  } catch {
    return [];
  }
}

async function fetchAudiusMusicTracks(
  query: string,
  fetchFn: typeof fetch,
  limit = 6
): Promise<MusicAudioTrack[]> {
  try {
    const url = new URL('https://discoveryprovider.audius.co/v1/tracks/search');
    url.searchParams.set('query', query);
    url.searchParams.set('limit', String(limit));

    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(4500)
      : undefined;
    const res = await fetchFn(url.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) return [];
    const json = (await res.json().catch(() => ({}))) as { data?: AudiusTrackItem[] };
    const items = Array.isArray(json.data) ? json.data : [];
    const tracks: MusicAudioTrack[] = [];
    for (const item of items) {
      if (!item.id || !item.title) continue;
      tracks.push({
        id: `audius:${item.id}`,
        title: item.title.trim(),
        artist: (item.user?.name || 'Audius Artist').trim(),
        audioUrl: `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(item.id)}/stream`,
        externalUrl: item.permalink ? `https://audius.co${item.permalink}` : undefined,
        durationSec: typeof item.duration === 'number' && item.duration > 0 ? Math.round(item.duration) : undefined,
        isPreview: false,
        source: 'audius',
      });
    }
    return tracks;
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
  const resolvedPlaylist = resolvePlaylistQueries(cleanQuery);
  const subQueries = resolvedPlaylist.queries.slice(0, 4);

  const collected: MusicAudioTrack[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (track: MusicAudioTrack) => {
    const key = `${track.title.toLowerCase()}::${track.artist.toLowerCase()}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    collected.push(track);
  };

  if (subQueries.length === 1) {
    const [audiusTracks, itunesTracks] = await Promise.all([
      fetchAudiusMusicTracks(subQueries[0], fetchFn, 4),
      fetchItunesMusicTracks(subQueries[0], fetchFn, 8),
    ]);
    // Put full-length Audius matches when title strongly overlaps, then iTunes official tracks
    for (const t of itunesTracks) pushUnique(t);
    for (const t of audiusTracks) pushUnique(t);
  } else {
    const batches = await Promise.all(
      subQueries.map(async (q) => {
        const [au, it] = await Promise.all([
          fetchAudiusMusicTracks(q, fetchFn, 2),
          fetchItunesMusicTracks(q, fetchFn, 3),
        ]);
        return [...it.slice(0, 2), ...au.slice(0, 1)];
      })
    );
    for (const batch of batches) {
      for (const t of batch) pushUnique(t);
    }
  }

  // Optional YouTube Data API enrichment/fallback ONLY when YOUTUBE_API_KEY is configured
  const ytKey = (options.apiKey ?? process.env.YOUTUBE_API_KEY ?? '').trim();
  if (collected.length === 0 && ytKey && ytKey !== 'MY_YOUTUBE_API_KEY') {
    try {
      const ytRes = await searchEmbeddableYouTubeTracks({
        query: cleanQuery,
        language: lang,
        maxResults: 5,
        apiKey: ytKey,
        fetchImpl: fetchFn,
      });
      for (const yt of ytRes.tracks) {
        pushUnique({
          id: `youtube:${yt.videoId}`,
          title: yt.title,
          artist: yt.channelTitle || 'YouTube',
          youtubeVideoId: yt.videoId,
          externalUrl: `https://www.youtube.com/watch?v=${yt.videoId}`,
          source: 'youtube',
        });
      }
    } catch {
      // Keep clean error below if nothing found
    }
  }

  if (collected.length === 0) {
    throw new YouTubeSearchError(
      lang === 'ar'
        ? `لم نجد مقاطع صوتية متاحة للتشغيل لـ "${cleanQuery}" حالياً.`
        : `No playable audio tracks found for "${cleanQuery}" right now.`,
      404,
      'NO_AUDIO_RESULTS'
    );
  }

  const finalTracks = collected.slice(0, maxResults);
  const playlistTitle =
    lang === 'ar' ? resolvedPlaylist.playlistTitleAr : resolvedPlaylist.playlistTitleEn;

  return {
    query: cleanQuery,
    playlistTitle,
    tracks: finalTracks,
  };
}


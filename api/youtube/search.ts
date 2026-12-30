import 'dotenv/config';
import {
  searchEmbeddableYouTubeTracks,
  searchMusicTracks,
  YouTubeSearchError,
} from '../../server/youtubeSearch.ts';
import {
  enforceDeviceAndFeaturePolicy,
  extractDeviceIdFromHeaders,
} from '../../server/supabaseAdmin.ts';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const queryRaw =
    req.method === 'GET' ? req.query?.q ?? req.query?.query : req.body?.query ?? req.body?.q;
  const langRaw = req.method === 'GET' ? req.query?.language : req.body?.language;
  const modeRaw = req.method === 'GET' ? req.query?.mode : req.body?.mode;
  const language: 'ar' | 'en' = langRaw === 'en' ? 'en' : 'ar';

  const policy = await enforceDeviceAndFeaturePolicy({
    deviceId: extractDeviceIdFromHeaders(req.headers),
    feature: 'songs',
    language,
  });
  if (!policy.allowed) {
    res.status(policy.status).json({ error: policy.error, code: policy.code });
    return;
  }

  try {
    const cleanQuery = typeof queryRaw === 'string' ? queryRaw : '';
    const result =
      modeRaw === 'audio' || modeRaw === 'music'
        ? await searchMusicTracks({ query: cleanQuery, language })
        : await searchEmbeddableYouTubeTracks({ query: cleanQuery, language });
    res.status(200).json(result);
  } catch (err: unknown) {
    if (err instanceof YouTubeSearchError) {
      res.status(err.status).json({
        error: err.message,
        code: err.code,
      });
      return;
    }
    res.status(502).json({
      error: err instanceof Error ? err.message : 'YouTube search error',
      code: 'YOUTUBE_API_ERROR',
    });
  }
}

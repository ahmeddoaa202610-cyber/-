import 'dotenv/config';
import { searchEmbeddableYouTubeTracks, YouTubeSearchError } from '../../server/youtubeSearch.ts';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const queryRaw =
    req.method === 'GET' ? req.query?.q ?? req.query?.query : req.body?.query ?? req.body?.q;
  const langRaw = req.method === 'GET' ? req.query?.language : req.body?.language;
  const language: 'ar' | 'en' = langRaw === 'en' ? 'en' : 'ar';

  try {
    const result = await searchEmbeddableYouTubeTracks({
      query: typeof queryRaw === 'string' ? queryRaw : '',
      language,
    });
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

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decodeHtmlEntities,
  filterEmbeddableTracks,
  isValidYouTubeVideoId,
  parseDurationTextToSec,
  parseYouTubeHtmlTracks,
  searchEmbeddableYouTubeTracks,
  searchMusicTracks,
  YouTubeSearchError,
} from './youtubeSearch.ts';

test('isValidYouTubeVideoId validates strict 11-char YouTube IDs', () => {
  assert.equal(isValidYouTubeVideoId('dQw4w9WgXcQ'), true);
  assert.equal(isValidYouTubeVideoId('abc_123-XYZ'), true);
  assert.equal(isValidYouTubeVideoId('short'), false);
  assert.equal(isValidYouTubeVideoId('bad<script>id'), false);
  assert.equal(isValidYouTubeVideoId(null), false);
});

test('decodeHtmlEntities unescapes common YouTube snippet entities', () => {
  assert.equal(
    decodeHtmlEntities('Amr Diab &amp; Friends &quot;Live&#39; 2026'),
    'Amr Diab & Friends "Live\' 2026'
  );
});

test('filterEmbeddableTracks drops non-embeddable and non-public videos and deduplicates', () => {
  const searchItems = [
    { id: { videoId: 'vidBlocked1' }, snippet: { title: 'Blocked Song' } },
    { id: { videoId: 'vidPrivate2' }, snippet: { title: 'Private Song' } },
    { id: { videoId: 'vidGood0003' }, snippet: { title: 'Mahragan &amp; Hit', channelTitle: 'Artist 1' } },
    { id: { videoId: 'vidGood0003' }, snippet: { title: 'Duplicate Hit', channelTitle: 'Artist 1' } },
    { id: { videoId: 'vidGood0004' }, snippet: { title: 'Second Embeddable', channelTitle: 'Artist 2' } },
  ];
  const videoItems = [
    { id: 'vidBlocked1', status: { embeddable: false, privacyStatus: 'public' } },
    { id: 'vidPrivate2', status: { embeddable: true, privacyStatus: 'private' } },
    { id: 'vidGood0003', status: { embeddable: true, privacyStatus: 'public' } },
    { id: 'vidGood0004', status: { embeddable: true, privacyStatus: 'public' } },
  ];

  const tracks = filterEmbeddableTracks(searchItems, videoItems);
  assert.equal(tracks.length, 2);
  assert.equal(tracks[0].videoId, 'vidGood0003');
  assert.equal(tracks[0].title, 'Mahragan & Hit');
  assert.equal(tracks[1].videoId, 'vidGood0004');
});

test('searchEmbeddableYouTubeTracks throws 503 when YOUTUBE_API_KEY is missing', async () => {
  await assert.rejects(
    () =>
      searchEmbeddableYouTubeTracks({
        query: 'تملي معاك',
        language: 'ar',
        apiKey: '',
      }),
    (err: unknown) => {
      assert.ok(err instanceof YouTubeSearchError);
      assert.equal(err.status, 503);
      assert.equal(err.code, 'MISSING_YOUTUBE_API_KEY');
      return true;
    }
  );
});

test('searchEmbeddableYouTubeTracks calls YouTube Data API and returns embeddable tracks', async () => {
  const calls: string[] = [];
  const fakeFetch = (async (url: string | URL) => {
    const str = String(url);
    calls.push(str);
    if (str.includes('/youtube/v3/search')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: { videoId: 'trackNoEmb1' },
              snippet: { title: 'Restricted', channelTitle: 'Ch 1' },
            },
            {
              id: { videoId: 'trackPlay02' },
              snippet: {
                title: 'مهرجان إخواتي',
                channelTitle: 'Oka &amp; Ortega',
                thumbnails: { high: { url: 'https://i.ytimg.com/vi/trackPlay02/hqdefault.jpg' } },
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({
        items: [
          { id: 'trackNoEmb1', status: { embeddable: false, privacyStatus: 'public' } },
          { id: 'trackPlay02', status: { embeddable: true, privacyStatus: 'public' } },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  const result = await searchEmbeddableYouTubeTracks({
    query: 'مهرجان إخواتي',
    language: 'ar',
    apiKey: 'fake-youtube-key-123',
    fetchImpl: fakeFetch,
  });

  assert.equal(calls.length, 2);
  assert.ok(calls[0].includes('videoEmbeddable=true'));
  assert.ok(calls[0].includes('key=fake-youtube-key-123'));
  assert.equal(result.tracks.length, 1);
  assert.equal(result.tracks[0].videoId, 'trackPlay02');
  assert.equal(result.tracks[0].channelTitle, 'Oka & Ortega');
});

test('parseDurationTextToSec and parseYouTubeHtmlTracks extract full YouTube songs cleanly', () => {
  assert.equal(parseDurationTextToSec('4:20'), 260);
  assert.equal(parseDurationTextToSec('1:02:05'), 3725);
  assert.equal(parseDurationTextToSec('LIVE'), undefined);

  const sampleHtml = `<html><script>var ytInitialData = ${JSON.stringify({
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [
              {
                itemSectionRenderer: {
                  contents: [
                    {
                      videoRenderer: {
                        videoId: 'EgmXTmj62ic',
                        title: { runs: [{ text: 'عمرو دياب - تملي معاك' }] },
                        ownerText: { runs: [{ text: 'Amr Diab' }] },
                        lengthText: { simpleText: '4:20' },
                      },
                    },
                    {
                      videoRenderer: {
                        videoId: 'jt4n_lu_7Ck',
                        title: { simpleText: 'Tamally Maak (Official)' },
                        longBylineText: { runs: [{ text: 'Rotana' }] },
                        lengthText: { simpleText: '4:37' },
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
      },
    },
  })};</script></html>`;

  const tracks = parseYouTubeHtmlTracks(sampleHtml, 5);
  assert.equal(tracks.length, 2);
  assert.equal(tracks[0].source, 'youtube');
  assert.equal(tracks[0].youtubeVideoId, 'EgmXTmj62ic');
  assert.equal(tracks[0].title, 'عمرو دياب - تملي معاك');
  assert.equal(tracks[0].artist, 'Amr Diab');
  assert.equal(tracks[0].durationSec, 260);
  assert.equal(tracks[0].isPreview, false);
});

test('searchMusicTracks searches YouTube with user exact query without static playlists or iTunes', async () => {
  const requestedUrls: string[] = [];
  const fakeFetch = (async (url: string | URL) => {
    const str = String(url);
    requestedUrls.push(str);
    return new Response(
      `<script>var ytInitialData = ${JSON.stringify({
        contents: [
          {
            videoRenderer: {
              videoId: 'EgmXTmj62ic',
              title: { runs: [{ text: 'تملي معاك - عمرو دياب' }] },
              ownerText: { runs: [{ text: 'Amr Diab' }] },
              lengthText: { simpleText: '4:20' },
            },
          },
        ],
      })};</script>`,
      { status: 200, headers: { 'Content-Type': 'text/html' } }
    );
  }) as typeof fetch;

  const result = await searchMusicTracks({
    query: 'تملي معاك عمرو دياب',
    language: 'ar',
    apiKey: '',
    fetchImpl: fakeFetch,
  });

  assert.equal(requestedUrls.length, 1);
  assert.ok(requestedUrls[0].startsWith('https://www.youtube.com/results?'));
  assert.equal(new URL(requestedUrls[0]).searchParams.get('search_query'), 'تملي معاك عمرو دياب');
  assert.equal(result.query, 'تملي معاك عمرو دياب');
  assert.equal(result.playlistTitle, undefined);
  assert.equal(result.tracks.length, 1);
  assert.equal(result.tracks[0].source, 'youtube');
  assert.equal(result.tracks[0].youtubeVideoId, 'EgmXTmj62ic');
  assert.equal(result.tracks[0].isPreview, false);
});

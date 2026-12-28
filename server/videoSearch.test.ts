import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSafeExternalSearchLinks,
  checkVideoQuerySafety,
  searchSafeVideos,
  VideoSearchError,
} from './videoSearch.ts';

test('checkVideoQuerySafety blocks Arabic and English adult/sexual queries', () => {
  assert.equal(checkVideoQuerySafety('فيديو إباحي').allowed, false);
  assert.equal(checkVideoQuerySafety('مقطع سكس عربي').allowed, false);
  assert.equal(checkVideoQuerySafety('فيديو عاري للكبار فقط').allowed, false);
  assert.equal(checkVideoQuerySafety('hardcore porn video').allowed, false);
  assert.equal(checkVideoQuerySafety('nude sex clip').allowed, false);
  assert.equal(checkVideoQuerySafety('أهداف محمد صلاح في الدوري الإنجليزي').allowed, true);
  assert.equal(checkVideoQuerySafety('pasta recipe tutorial').allowed, true);
});

test('buildSafeExternalSearchLinks builds TikTok, Facebook, and Google safe=active URLs and returns null on unsafe queries', () => {
  const safe = buildSafeExternalSearchLinks('أهداف محمد صلاح');
  assert.ok(safe);
  assert.ok(safe.tiktok.startsWith('https://www.tiktok.com/search?q='));
  assert.ok(safe.facebook.startsWith('https://www.facebook.com/search/videos/?q='));
  assert.ok(safe.googleVideo.startsWith('https://www.google.com/search?tbm=vid&safe=active&q='));

  assert.equal(buildSafeExternalSearchLinks('porn video'), null);
  assert.equal(buildSafeExternalSearchLinks('فيديو سكس'), null);
});

test('searchSafeVideos rejects adult/sexual queries on the server with 400 and NO searchLinks', async () => {
  await assert.rejects(
    () =>
      searchSafeVideos({
        query: 'فيديو إباحي',
        language: 'ar',
        youtubeApiKey: 'test-key',
      }),
    (err: unknown) => {
      assert.ok(err instanceof VideoSearchError);
      assert.equal(err.status, 400);
      assert.equal(err.code, 'SAFETY_BLOCKED');
      return true;
    }
  );
});

test('searchSafeVideos uses YouTube safeSearch=strict first when results exist', async () => {
  const urls: string[] = [];
  const fakeFetch = (async (url: string | URL) => {
    const str = String(url);
    urls.push(str);
    if (str.includes('/youtube/v3/search')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: { videoId: 'vidSafe0001' },
              snippet: { title: 'Mohamed Salah Goals', channelTitle: 'Sports HD' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({
        items: [{ id: 'vidSafe0001', status: { embeddable: true, privacyStatus: 'public' } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  const res = await searchSafeVideos({
    query: 'أهداف محمد صلاح',
    language: 'ar',
    youtubeApiKey: 'yt-key',
    fetchImpl: fakeFetch,
  });

  assert.equal(res.provider, 'youtube');
  assert.equal(res.fallbackUsed, false);
  assert.ok(urls[0].includes('safeSearch=strict'));
  assert.equal(res.videos.length, 1);
  assert.equal(res.videos[0].videoId, 'vidSafe0001');
  assert.ok(res.searchLinks.googleVideo.includes('safe=active'));
});

test('searchSafeVideos falls back to Dailymotion family_filter=true when YouTube quota exceeded or empty', async () => {
  const urls: string[] = [];
  const fakeFetch = (async (url: string | URL) => {
    const str = String(url);
    urls.push(str);
    if (str.includes('/youtube/v3/search')) {
      return new Response(
        JSON.stringify({
          error: { code: 403, errors: [{ reason: 'quotaExceeded' }], message: 'Quota exceeded' },
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (str.includes('api.dailymotion.com/videos')) {
      return new Response(
        JSON.stringify({
          list: [
            {
              id: 'x8dm123',
              title: 'طريقة عمل المكرونة بالبشاميل',
              'owner.screenname': 'مطبخ سريعة',
              thumbnail_720_url: 'https://s2.dmcdn.net/v/test/x720',
              allow_embed: true,
            },
            {
              id: 'x8noemb',
              title: 'Disabled Embed',
              allow_embed: false,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error('Unexpected fetch URL: ' + str);
  }) as typeof fetch;

  const res = await searchSafeVideos({
    query: 'طريقة عمل المكرونة',
    language: 'ar',
    youtubeApiKey: 'yt-key',
    fetchImpl: fakeFetch,
  });

  assert.equal(res.provider, 'dailymotion');
  assert.equal(res.fallbackUsed, true);
  assert.equal(res.videos.length, 1);
  assert.equal(res.videos[0].videoId, 'x8dm123');
  assert.ok(res.videos[0].embedUrl.startsWith('https://www.dailymotion.com/embed/video/x8dm123'));
  const dmCall = urls.find((u) => u.includes('api.dailymotion.com/videos'));
  assert.ok(dmCall && dmCall.includes('family_filter=true'));
});

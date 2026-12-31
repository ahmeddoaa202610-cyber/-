import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  AVATAR_IDLE_VIDEO_URL,
  AVATAR_TALKING_VIDEO_URL,
  getAvatarMediaMode,
  isValidAvatarVideoResponse,
  probeAvatarVideoExists,
  probeDualAvatarVideos,
} from './avatarVideo.ts';

test('isValidAvatarVideoResponse accepts video/* 200/206 responses and rejects text/html SPA fallbacks', () => {
  assert.equal(
    isValidAvatarVideoResponse({
      ok: true,
      status: 200,
      headers: { get: (k) => (k.toLowerCase() === 'content-type' ? 'video/mp4' : null) },
    }),
    true
  );
  assert.equal(
    isValidAvatarVideoResponse({
      ok: true,
      status: 200,
      headers: { get: () => 'text/html; charset=utf-8' },
    }),
    false
  );
  assert.equal(
    isValidAvatarVideoResponse({
      ok: false,
      status: 404,
      headers: { get: () => 'video/mp4' },
    }),
    false
  );
});

test('probeDualAvatarVideos returns true only when both talking.mp4 and idle.mp4 return video/*', async () => {
  const bothOkFetch = (async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'video/mp4' }),
  })) as unknown as typeof fetch;
  assert.equal(await probeDualAvatarVideos(bothOkFetch), true);

  const partialFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    const isTalking = url.includes(AVATAR_TALKING_VIDEO_URL);
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': isTalking ? 'video/mp4' : 'text/html' }),
    };
  }) as unknown as typeof fetch;
  assert.equal(await probeDualAvatarVideos(partialFetch), false);

  const head405RangeFallbackFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'HEAD') {
      return { ok: false, status: 405, headers: new Headers() };
    }
    return {
      ok: true,
      status: 206,
      headers: new Headers({ 'content-type': 'video/mp4' }),
    };
  }) as unknown as typeof fetch;
  assert.equal(await probeAvatarVideoExists(AVATAR_IDLE_VIDEO_URL, head405RangeFallbackFetch), true);
});

test('getAvatarMediaMode uses video when videos exist without error, and falls back to canvas otherwise', () => {
  assert.equal(getAvatarMediaMode({ hasVideos: true, videoErrored: false }), 'video');
  assert.equal(getAvatarMediaMode({ hasVideos: true, videoErrored: true }), 'canvas');
  assert.equal(getAvatarMediaMode({ hasVideos: false, videoErrored: false }), 'canvas');
});

test('vite.config.ts excludes avatar videos from PWA precache and navigateFallback', () => {
  const viteConfigPath = path.resolve(process.cwd(), 'vite.config.ts');
  const viteConfig = fs.readFileSync(viteConfigPath, 'utf8');
  assert.match(viteConfig, /globIgnores:\s*\[[^\]]*avatar[^\]]*\.mp4/);
  assert.match(viteConfig, /navigateFallbackDenylist:\s*\[[^\]]*\\\/avatar\\\//);
});

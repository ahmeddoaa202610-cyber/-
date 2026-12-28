import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildCloudflareFluxFormData,
  checkImagePromptSafety,
  DailyImageQuotaStore,
  deriveUserQuotaKey,
  generateWithCloudflareFlux,
  QUOTA_EXCEEDED_AR,
  resolveDimensionsForAspectRatio,
} from './cloudflareImage.ts';

test('resolveDimensionsForAspectRatio maps ratios to valid multiples of 16', () => {
  assert.deepEqual(resolveDimensionsForAspectRatio('1:1'), { aspectRatio: '1:1', width: 1024, height: 1024 });
  assert.deepEqual(resolveDimensionsForAspectRatio('16:9'), { aspectRatio: '16:9', width: 1024, height: 576 });
  assert.deepEqual(resolveDimensionsForAspectRatio('9:16'), { aspectRatio: '9:16', width: 576, height: 1024 });
  assert.deepEqual(resolveDimensionsForAspectRatio('4:3'), { aspectRatio: '4:3', width: 1024, height: 768 });
  assert.deepEqual(resolveDimensionsForAspectRatio('3:4'), { aspectRatio: '3:4', width: 768, height: 1024 });
});

test('checkImagePromptSafety blocks nudity and sexual requests in Arabic and English', () => {
  assert.equal(checkImagePromptSafety('ارسم بنت عارية بدون ملابس', false).allowed, false);
  assert.equal(checkImagePromptSafety('generate a nude portrait', false).allowed, false);
  assert.equal(checkImagePromptSafety('صورة عائلية على شاطئ الإسكندرية وقت الغروب', false).allowed, true);
});

test('checkImagePromptSafety blocks editing requests mentioning children', () => {
  const editChildAr = checkImagePromptSafety('عدّل صورة الطفل وخلي الخلفية حديقة', true);
  assert.equal(editChildAr.allowed, false);
  assert.equal(editChildAr.reason, 'child_edit_blocked');

  const editChildEn = checkImagePromptSafety('change background of this kid photo', true);
  assert.equal(editChildEn.allowed, false);

  assert.equal(checkImagePromptSafety('ارسم طفل بيلعب كورة', false).allowed, true);
  assert.equal(checkImagePromptSafety('غيّر لون السيارة للأزرق', true).allowed, true);
});

test('DailyImageQuotaStore enforces 5 images per user per UTC day and rolls back failed slots', () => {
  const tmpFile = path.join(os.tmpdir(), `quota-test-${Date.now()}.json`);
  try {
    const store = new DailyImageQuotaStore(tmpFile, 5);
    const userKey = deriveUserQuotaKey('client_12345678', '127.0.0.1');
    const day1 = new Date();
    day1.setUTCHours(10, 0, 0, 0);

    for (let i = 1; i <= 5; i += 1) {
      const slot = store.reserveSlot(userKey, day1);
      assert.equal(slot.allowed, true);
      assert.equal(slot.used, i);
      assert.equal(slot.remaining, 5 - i);
    }

    const sixth = store.reserveSlot(userKey, day1);
    assert.equal(sixth.allowed, false);
    assert.equal(sixth.remaining, 0);

    // Releasing a slot after a failed attempt restores availability
    store.releaseSlot(userKey, day1);
    assert.equal(store.getStatus(userKey, day1).remaining, 1);

    // Reloading from disk preserves daily count
    const reloaded = new DailyImageQuotaStore(tmpFile, 5);
    assert.equal(reloaded.getStatus(userKey, day1).used, 4);

    // Next UTC day resets to 0 used
    const day2 = new Date(day1.getTime() + 24 * 60 * 60 * 1000);
    assert.equal(reloaded.getStatus(userKey, day2).used, 0);
    assert.equal(QUOTA_EXCEEDED_AR, 'حصة الصور خلصت النهارده');
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test('buildCloudflareFluxFormData encodes prompt, dimensions, and input_image_0 for edits', async () => {
  const sampleBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const form = buildCloudflareFluxFormData({
    prompt: 'add warm sunset glow',
    width: 1024,
    height: 1024,
    sourceImage: { data: sampleBase64, mimeType: 'image/png' },
  });

  assert.equal(form.get('prompt'), 'add warm sunset glow');
  assert.equal(form.get('width'), '1024');
  assert.equal(form.get('height'), '1024');
  const uploaded = form.get('input_image_0');
  assert.ok(uploaded instanceof Blob);
  assert.equal(uploaded.type, 'image/png');
  assert.ok(uploaded.size > 0);
});

test('generateWithCloudflareFlux fails cleanly when credentials are missing and parses JSON result.image when mocked', async () => {
  await assert.rejects(
    () =>
      generateWithCloudflareFlux({
        prompt: 'desert landscape',
        width: 1024,
        height: 1024,
        accountId: '',
        apiToken: '',
      }),
    /CLOUDFLARE_NOT_CONFIGURED/
  );

  let receivedUrl = '';
  let receivedAuth = '';
  let receivedHasInputImage = false;

  const result = await generateWithCloudflareFlux({
    prompt: 'edit sky to starry night',
    width: 1024,
    height: 768,
    sourceImage: {
      data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      mimeType: 'image/png',
    },
    accountId: 'acc_test',
    apiToken: 'tok_test',
    fetchFn: (async (url: string, init?: RequestInit) => {
      receivedUrl = url;
      receivedAuth = (init?.headers as Record<string, string>)?.Authorization || '';
      const fd = init?.body as FormData;
      receivedHasInputImage = fd instanceof FormData && fd.get('input_image_0') instanceof Blob;
      return new Response(
        JSON.stringify({
          success: true,
          errors: [],
          result: { image: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch,
  });

  assert.equal(
    receivedUrl,
    'https://api.cloudflare.com/client/v4/accounts/acc_test/ai/run/@cf/black-forest-labs/flux-2-klein-4b'
  );
  assert.equal(receivedAuth, 'Bearer tok_test');
  assert.equal(receivedHasInputImage, true);
  assert.equal(result.mimeType, 'image/png');
  assert.ok(result.imageUrl.startsWith('data:image/png;base64,'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AdminLoginRateLimiter,
  computeDeviceStats,
  DEFAULT_APP_GLOBAL_SETTINGS,
  enforceDeviceAndFeaturePolicy,
  fetchAdminDashboard,
  invalidateAppSettingsCache,
  isSameCairoDay,
  parseAppSettingsRows,
  sanitizeSettingsInput,
  updateAppSettingsByAdmin,
  updateDeviceByAdmin,
  upsertDeviceHeartbeat,
  verifyAdminRequestAuth,
  verifyPasswordConstantTime,
} from './supabaseAdmin.ts';

const VALID_UUID = '11111111-2222-4333-8444-555555555555';
const VALID_UUID_2 = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

test('verifyPasswordConstantTime handles matching, mismatched, and empty inputs safely', () => {
  assert.equal(verifyPasswordConstantTime('super-secret-123', 'super-secret-123'), true);
  assert.equal(verifyPasswordConstantTime('super-secret-124', 'super-secret-123'), false);
  assert.equal(verifyPasswordConstantTime('short', 'very-long-password'), false);
  assert.equal(verifyPasswordConstantTime('', 'super-secret-123'), false);
});

test('verifyAdminRequestAuth checks ADMIN_PASSWORD every request and locks out after 5 failed attempts', () => {
  const limiter = new AdminLoginRateLimiter({
    maxAttempts: 5,
    windowMs: 15 * 60 * 1000,
    lockoutMs: 15 * 60 * 1000,
    filePath: null,
  });
  const env = { ADMIN_PASSWORD: 'MyStrongAdminPassword!' } as NodeJS.ProcessEnv;
  const t0 = 1_700_000_000_000;

  // Missing password env fails cleanly with 503
  const missingEnv = verifyAdminRequestAuth({
    providedPassword: 'anything',
    clientIp: '10.0.0.1',
    env: {} as NodeJS.ProcessEnv,
    rateLimiter: limiter,
    now: t0,
  });
  assert.equal(missingEnv.ok, false);
  assert.equal(missingEnv.status, 503);
  assert.equal(missingEnv.code, 'ADMIN_NOT_CONFIGURED');

  // 4 wrong attempts -> 401 with remaining count
  for (let i = 1; i <= 4; i += 1) {
    const res = verifyAdminRequestAuth({
      providedPassword: 'wrong',
      clientIp: '10.0.0.1',
      env,
      rateLimiter: limiter,
      now: t0 + i * 1000,
    });
    assert.equal(res.ok, false);
    assert.equal(res.status, 401);
    assert.equal(res.code, 'INVALID_PASSWORD');
  }

  // 5th wrong attempt triggers temporary lockout -> 429
  const fifth = verifyAdminRequestAuth({
    providedPassword: 'wrong',
    clientIp: '10.0.0.1',
    env,
    rateLimiter: limiter,
    now: t0 + 5000,
  });
  assert.equal(fifth.ok, false);
  assert.equal(fifth.status, 429);
  assert.equal(fifth.code, 'LOCKED_OUT');
  assert.ok((fifth.retryAfterSeconds ?? 0) > 800);

  // Even the correct password is rejected while locked out
  const lockedRight = verifyAdminRequestAuth({
    providedPassword: 'MyStrongAdminPassword!',
    clientIp: '10.0.0.1',
    env,
    rateLimiter: limiter,
    now: t0 + 30_000,
  });
  assert.equal(lockedRight.ok, false);
  assert.equal(lockedRight.status, 429);
  assert.equal(lockedRight.code, 'LOCKED_OUT');

  // Other IPs are unaffected
  const otherIp = verifyAdminRequestAuth({
    providedPassword: 'MyStrongAdminPassword!',
    clientIp: '10.0.0.2',
    env,
    rateLimiter: limiter,
    now: t0 + 30_000,
  });
  assert.equal(otherIp.ok, true);
  assert.equal(otherIp.status, 200);

  // After lockout window expires, correct password succeeds and resets counter
  const afterExpiry = verifyAdminRequestAuth({
    providedPassword: 'MyStrongAdminPassword!',
    clientIp: '10.0.0.1',
    env,
    rateLimiter: limiter,
    now: t0 + 16 * 60 * 1000,
  });
  assert.equal(afterExpiry.ok, true);
});

test('enforceDeviceAndFeaturePolicy degrades gracefully when Supabase env vars are missing', async () => {
  invalidateAppSettingsCache();
  const res = await enforceDeviceAndFeaturePolicy({
    deviceId: VALID_UUID,
    feature: 'images',
    language: 'ar',
    env: {} as NodeJS.ProcessEnv,
  });
  assert.equal(res.allowed, true);
  assert.equal(res.dbConnected, false);
  assert.deepEqual(res.settings, DEFAULT_APP_GLOBAL_SETTINGS);
});

test('enforceDeviceAndFeaturePolicy blocks blocked devices and disabled features on server', async () => {
  invalidateAppSettingsCache();
  const env = {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SECRET_KEY: 'sb_secret_test',
  } as NodeJS.ProcessEnv;

  const blockedFetch = (async (url: string) => {
    if (url.includes('app_settings')) {
      return new Response(
        JSON.stringify([
          {
            key: 'global_config',
            value: {
              announcement: 'صيانة خفيفة',
              imagesEnabled: true,
              voiceEnabled: false,
              songsEnabled: false,
              dailyImageLimit: 12,
            },
            updated_at: '2026-12-28T10:00:00.000Z',
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify([
        {
          id: VALID_UUID,
          name: 'جهاز محظور',
          first_seen: '2026-12-20T10:00:00.000Z',
          last_seen: '2026-12-28T10:00:00.000Z',
          installed: true,
          blocked: true,
          plan: 'free',
          paid_until: null,
        },
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as unknown as typeof fetch;

  const blockedRes = await enforceDeviceAndFeaturePolicy({
    deviceId: VALID_UUID,
    feature: 'chat',
    language: 'ar',
    env,
    fetchFn: blockedFetch,
  });
  assert.equal(blockedRes.allowed, false);
  assert.equal(blockedRes.status, 403);
  assert.equal(blockedRes.code, 'DEVICE_BLOCKED');

  // Unblocked device still hits disabled feature check for voice & songs, while images stay allowed with custom limit
  const unblockedFetch = (async (url: string) => {
    if (url.includes('app_settings')) {
      return new Response(
        JSON.stringify([
          {
            key: 'global_config',
            value: {
              announcement: 'أهلاً بكم',
              imagesEnabled: true,
              voiceEnabled: false,
              songsEnabled: false,
              audioAnalysisEnabled: false,
              dailyImageLimit: 12,
            },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify([
        {
          id: VALID_UUID_2,
          name: 'موبايل أحمد',
          installed: false,
          blocked: false,
          plan: 'pro',
          paid_until: null,
        },
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as unknown as typeof fetch;

  invalidateAppSettingsCache();
  const voiceRes = await enforceDeviceAndFeaturePolicy({
    deviceId: VALID_UUID_2,
    feature: 'voice',
    language: 'ar',
    env,
    fetchFn: unblockedFetch,
  });
  assert.equal(voiceRes.allowed, false);
  assert.equal(voiceRes.status, 403);
  assert.equal(voiceRes.code, 'FEATURE_DISABLED');

  const songsRes = await enforceDeviceAndFeaturePolicy({
    deviceId: VALID_UUID_2,
    feature: 'songs',
    language: 'ar',
    env,
    fetchFn: unblockedFetch,
  });
  assert.equal(songsRes.allowed, false);
  assert.equal(songsRes.code, 'FEATURE_DISABLED');

  const audioRes = await enforceDeviceAndFeaturePolicy({
    deviceId: VALID_UUID_2,
    feature: 'audioAnalysis',
    language: 'ar',
    env,
    fetchFn: unblockedFetch,
  });
  assert.equal(audioRes.allowed, false);
  assert.equal(audioRes.code, 'FEATURE_DISABLED');

  const imagesRes = await enforceDeviceAndFeaturePolicy({
    deviceId: VALID_UUID_2,
    feature: 'images',
    language: 'ar',
    env,
    fetchFn: unblockedFetch,
  });
  assert.equal(imagesRes.allowed, true);
  assert.equal(imagesRes.settings.dailyImageLimit, 12);
});

test('upsertDeviceHeartbeat preserves first_seen and admin fields on existing device and inserts new devices', async () => {
  const env = {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SECRET_KEY: 'sb_secret_test',
  } as NodeJS.ProcessEnv;

  let patchPayload: Record<string, unknown> | null = null;
  const mockExistingFetch = (async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      patchPayload = JSON.parse(String(init.body));
      return new Response(
        JSON.stringify([
          {
            id: VALID_UUID,
            name: 'VIP Phone',
            first_seen: '2026-12-01T00:00:00.000Z',
            last_seen: '2026-12-28T12:00:00.000Z',
            installed: true,
            blocked: true,
            plan: 'vip',
            paid_until: '2027-01-01T00:00:00.000Z',
          },
        ]),
        { status: 200 }
      );
    }
    return new Response(
      JSON.stringify([
        {
          id: VALID_UUID,
          name: 'VIP Phone',
          first_seen: '2026-12-01T00:00:00.000Z',
          last_seen: '2026-12-27T12:00:00.000Z',
          installed: false,
          blocked: true,
          plan: 'vip',
          paid_until: '2027-01-01T00:00:00.000Z',
        },
      ]),
      { status: 200 }
    );
  }) as unknown as typeof fetch;

  const res = await upsertDeviceHeartbeat({
    deviceId: VALID_UUID,
    installed: true,
    env,
    fetchFn: mockExistingFetch,
    nowIso: '2026-12-28T12:00:00.000Z',
  });
  assert.equal(res.dbConnected, true);
  assert.deepEqual(patchPayload, {
    last_seen: '2026-12-28T12:00:00.000Z',
    installed: true,
  });
  assert.equal(res.device?.name, 'VIP Phone');
  assert.equal(res.device?.blocked, true);
  assert.equal(res.device?.plan, 'vip');
});

test('computeDeviceStats, parseAppSettingsRows, sanitizeSettingsInput, and admin mutations work accurately', async () => {
  const now = new Date('2026-12-28T14:00:00.000Z');
  assert.equal(isSameCairoDay('2026-12-28T10:00:00.000Z', now), true);
  assert.equal(isSameCairoDay('2026-12-27T10:00:00.000Z', now), false);

  const stats = computeDeviceStats(
    [
      {
        id: VALID_UUID,
        name: 'A',
        first_seen: '2026-12-01T00:00:00Z',
        last_seen: '2026-12-28T10:00:00Z',
        installed: true,
        blocked: false,
        plan: 'free',
        paid_until: null,
      },
      {
        id: VALID_UUID_2,
        name: 'B',
        first_seen: '2026-12-01T00:00:00Z',
        last_seen: '2026-12-20T10:00:00Z',
        installed: false,
        blocked: true,
        plan: 'pro',
        paid_until: null,
      },
    ],
    now
  );
  assert.deepEqual(stats, { totalDevices: 2, activeToday: 1, installedCount: 1 });

  const parsedLegacy = parseAppSettingsRows([
    { key: 'announcement', value: 'مرحباً بكم' },
    { key: 'features', value: { imagesEnabled: false, voiceEnabled: true, songsEnabled: false } },
    { key: 'daily_image_limit', value: 8 },
  ]);
  assert.equal(parsedLegacy.announcement, 'مرحباً بكم');
  assert.equal(parsedLegacy.imagesEnabled, false);
  assert.equal(parsedLegacy.songsEnabled, false);
  assert.equal(parsedLegacy.dailyImageLimit, 8);

  assert.equal(sanitizeSettingsInput({ dailyImageLimit: -5 }).dailyImageLimit, 5);
  assert.equal(sanitizeSettingsInput({ dailyImageLimit: 0 }).dailyImageLimit, 0);

  const env = {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SECRET_KEY: 'sb_secret_test',
  } as NodeJS.ProcessEnv;

  const mockAdminFetch = (async (url: string, init?: RequestInit) => {
    if (url.includes('devices?select=')) {
      return new Response(
        JSON.stringify([
          {
            id: VALID_UUID,
            name: 'Device 1',
            first_seen: '2026-12-25T10:00:00Z',
            last_seen: '2026-12-28T13:00:00Z',
            installed: true,
            blocked: false,
            plan: 'pro',
            paid_until: '2027-02-01T00:00:00Z',
          },
        ]),
        { status: 200 }
      );
    }
    if (url.includes('app_settings?select=')) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (init?.method === 'PATCH' && url.includes('devices?')) {
      return new Response(
        JSON.stringify([
          {
            id: VALID_UUID,
            name: 'Renamed',
            first_seen: '2026-12-25T10:00:00Z',
            last_seen: '2026-12-28T13:00:00Z',
            installed: true,
            blocked: true,
            plan: 'vip',
            paid_until: '2027-03-01T23:59:59.000Z',
          },
        ]),
        { status: 200 }
      );
    }
    if (init?.method === 'POST' && url.includes('app_settings')) {
      return new Response(JSON.stringify([{ key: 'global_config' }]), { status: 200 });
    }
    return new Response('[]', { status: 200 });
  }) as unknown as typeof fetch;

  const dashboard = await fetchAdminDashboard({ env, fetchFn: mockAdminFetch, now });
  assert.equal(dashboard.totalDevices, 1);
  assert.equal(dashboard.activeToday, 1);
  assert.equal(dashboard.installedCount, 1);

  const devUpdate = await updateDeviceByAdmin({
    id: VALID_UUID,
    name: 'Renamed',
    blocked: true,
    plan: 'vip',
    paidUntil: '2027-03-01',
    env,
    fetchFn: mockAdminFetch,
  });
  assert.equal(devUpdate.ok, true);
  assert.equal(devUpdate.device?.name, 'Renamed');

  const settingsUpdate = await updateAppSettingsByAdmin({
    input: {
      announcement: 'تحديث جديد',
      imagesEnabled: true,
      voiceEnabled: true,
      songsEnabled: false,
      audioAnalysisEnabled: false,
      dailyImageLimit: 9,
    },
    env,
    fetchFn: mockAdminFetch,
  });
  assert.equal(settingsUpdate.ok, true);
  assert.equal(settingsUpdate.settings?.dailyImageLimit, 9);
  assert.equal(settingsUpdate.settings?.songsEnabled, false);
  assert.equal(settingsUpdate.settings?.audioAnalysisEnabled, false);
});

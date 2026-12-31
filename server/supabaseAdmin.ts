import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface SupabaseConfig {
  url: string;
  secretKey: string;
}

export interface DeviceRecord {
  id: string;
  name: string | null;
  first_seen: string | null;
  last_seen: string | null;
  installed: boolean;
  blocked: boolean;
  plan: string;
  paid_until: string | null;
}

export interface AppGlobalSettings {
  announcement: string;
  imagesEnabled: boolean;
  voiceEnabled: boolean;
  songsEnabled: boolean;
  audioAnalysisEnabled: boolean;
  dailyImageLimit: number;
  updatedAt?: string | null;
}

export const DEFAULT_APP_GLOBAL_SETTINGS: AppGlobalSettings = {
  announcement: '',
  imagesEnabled: true,
  voiceEnabled: true,
  songsEnabled: true,
  audioAnalysisEnabled: true,
  dailyImageLimit: 5,
  updatedAt: null,
};

export type AppFeatureType = 'chat' | 'images' | 'voice' | 'songs' | 'video' | 'audioAnalysis';

export interface PolicyEnforcementResult {
  allowed: boolean;
  status: number;
  code?: 'DEVICE_BLOCKED' | 'FEATURE_DISABLED';
  error?: string;
  settings: AppGlobalSettings;
  device: DeviceRecord | null;
  dbConnected: boolean;
}

export interface AdminDashboardSummary {
  totalDevices: number;
  activeToday: number;
  installedCount: number;
  devices: DeviceRecord[];
  settings: AppGlobalSettings;
  dbConfigured: boolean;
  dbConnected: boolean;
  dbError?: string;
}

export interface AdminAuthCheckResult {
  ok: boolean;
  status: number;
  code: 'OK' | 'ADMIN_NOT_CONFIGURED' | 'INVALID_PASSWORD' | 'LOCKED_OUT';
  error?: string;
  retryAfterSeconds?: number;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUPABASE_FETCH_TIMEOUT_MS = 3500;
const SETTINGS_CACHE_TTL_MS = 10_000;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function normalizeDeviceId(value: unknown): string | null {
  if (!isValidUuid(value)) return null;
  return value.trim().toLowerCase();
}

export function getSupabaseConfig(env: NodeJS.ProcessEnv = process.env): SupabaseConfig | null {
  const url = typeof env.SUPABASE_URL === 'string' ? env.SUPABASE_URL.trim().replace(/\/+$/, '') : '';
  const secretKey =
    typeof env.SUPABASE_SECRET_KEY === 'string' ? env.SUPABASE_SECRET_KEY.trim() : '';
  if (!url || !secretKey || !/^https?:\/\//i.test(url)) {
    return null;
  }
  return { url, secretKey };
}

export function getAdminPassword(env: NodeJS.ProcessEnv = process.env): string {
  return typeof env.ADMIN_PASSWORD === 'string' ? env.ADMIN_PASSWORD.trim() : '';
}

export function verifyPasswordConstantTime(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const providedDigest = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

interface LockoutEntry {
  failures: number;
  firstFailureAt: number;
  lockedUntil: number;
}

export class AdminLoginRateLimiter {
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly lockoutMs: number;
  private readonly filePath: string | null;
  private readonly entries = new Map<string, LockoutEntry>();

  constructor({
    maxAttempts = 5,
    windowMs = 15 * 60 * 1000,
    lockoutMs = 15 * 60 * 1000,
    filePath = '/tmp/aan-admin-lockout.json',
  }: {
    maxAttempts?: number;
    windowMs?: number;
    lockoutMs?: number;
    filePath?: string | null;
  } = {}) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
    this.lockoutMs = lockoutMs;
    this.filePath = filePath;
    this.loadFromDisk();
  }

  private loadFromDisk() {
    if (!this.filePath) return;
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, LockoutEntry>;
      if (parsed && typeof parsed === 'object') {
        const now = Date.now();
        for (const [key, entry] of Object.entries(parsed)) {
          if (
            entry &&
            typeof entry.failures === 'number' &&
            typeof entry.firstFailureAt === 'number' &&
            typeof entry.lockedUntil === 'number' &&
            (entry.lockedUntil > now || now - entry.firstFailureAt < this.windowMs)
          ) {
            this.entries.set(key, entry);
          }
        }
      }
    } catch {
      // Ignore corrupt cache file
    }
  }

  private saveToDisk() {
    if (!this.filePath) return;
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const now = Date.now();
      const snapshot: Record<string, LockoutEntry> = {};
      for (const [key, entry] of this.entries.entries()) {
        if (entry.lockedUntil > now || now - entry.firstFailureAt < this.windowMs) {
          snapshot[key] = entry;
        }
      }
      const tmpPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(snapshot), 'utf8');
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      // Best-effort persistence
    }
  }

  checkLockout(clientKey: string, now = Date.now()): { locked: boolean; retryAfterSeconds: number } {
    const entry = this.entries.get(clientKey);
    if (!entry) return { locked: false, retryAfterSeconds: 0 };
    if (entry.lockedUntil > now) {
      return {
        locked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)),
      };
    }
    if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
      this.entries.delete(clientKey);
      this.saveToDisk();
    }
    return { locked: false, retryAfterSeconds: 0 };
  }

  recordFailure(clientKey: string, now = Date.now()): { locked: boolean; retryAfterSeconds: number; remainingAttempts: number } {
    const existing = this.entries.get(clientKey);
    let next: LockoutEntry;
    if (!existing || now - existing.firstFailureAt > this.windowMs) {
      next = { failures: 1, firstFailureAt: now, lockedUntil: 0 };
    } else {
      next = {
        failures: existing.failures + 1,
        firstFailureAt: existing.firstFailureAt,
        lockedUntil: existing.lockedUntil,
      };
    }

    if (next.failures >= this.maxAttempts) {
      next.lockedUntil = now + this.lockoutMs;
      this.entries.set(clientKey, next);
      this.saveToDisk();
      return {
        locked: true,
        retryAfterSeconds: Math.max(1, Math.ceil(this.lockoutMs / 1000)),
        remainingAttempts: 0,
      };
    }

    this.entries.set(clientKey, next);
    this.saveToDisk();
    return {
      locked: false,
      retryAfterSeconds: 0,
      remainingAttempts: Math.max(0, this.maxAttempts - next.failures),
    };
  }

  reset(clientKey: string): void {
    if (this.entries.delete(clientKey)) {
      this.saveToDisk();
    }
  }
}

export const sharedAdminRateLimiter = new AdminLoginRateLimiter();

export function deriveAdminClientKey(rawIp?: string): string {
  const cleanIp = typeof rawIp === 'string' && rawIp.trim() ? rawIp.trim() : 'unknown';
  return crypto.createHash('sha256').update(`admin-ip:${cleanIp}`).digest('hex').slice(0, 24);
}

export function verifyAdminRequestAuth({
  providedPassword,
  clientIp,
  env = process.env,
  rateLimiter = sharedAdminRateLimiter,
  now = Date.now(),
}: {
  providedPassword: string;
  clientIp?: string;
  env?: NodeJS.ProcessEnv;
  rateLimiter?: AdminLoginRateLimiter;
  now?: number;
}): AdminAuthCheckResult {
  const expectedPassword = getAdminPassword(env);
  if (!expectedPassword) {
    return {
      ok: false,
      status: 503,
      code: 'ADMIN_NOT_CONFIGURED',
      error: 'متغير ADMIN_PASSWORD غير مضبوط على السيرفر. أضفه في إعدادات البيئة أولاً.',
    };
  }

  const clientKey = deriveAdminClientKey(clientIp);
  const lockStatus = rateLimiter.checkLockout(clientKey, now);
  if (lockStatus.locked) {
    const mins = Math.max(1, Math.ceil(lockStatus.retryAfterSeconds / 60));
    return {
      ok: false,
      status: 429,
      code: 'LOCKED_OUT',
      retryAfterSeconds: lockStatus.retryAfterSeconds,
      error: `تم قفل الدخول مؤقتاً بسبب محاولات خاطئة متكررة. حاول مرة أخرى بعد ${mins} دقيقة.`,
    };
  }

  if (verifyPasswordConstantTime(providedPassword.trim(), expectedPassword)) {
    rateLimiter.reset(clientKey);
    return { ok: true, status: 200, code: 'OK' };
  }

  const failure = rateLimiter.recordFailure(clientKey, now);
  if (failure.locked) {
    const mins = Math.max(1, Math.ceil(failure.retryAfterSeconds / 60));
    return {
      ok: false,
      status: 429,
      code: 'LOCKED_OUT',
      retryAfterSeconds: failure.retryAfterSeconds,
      error: `تم تجاوز الحد المسموح للمحاولات. تم قفل الدخول مؤقتاً لمدة ${mins} دقيقة.`,
    };
  }

  return {
    ok: false,
    status: 401,
    code: 'INVALID_PASSWORD',
    error: `كلمة السر غير صحيحة (متبقي ${failure.remainingAttempts} محاولة قبل القفل المؤقت).`,
  };
}

export function sanitizeSettingsInput(raw: unknown): AppGlobalSettings {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const announcement =
    typeof src.announcement === 'string' ? src.announcement.trim().slice(0, 600) : '';
  const imagesEnabled = typeof src.imagesEnabled === 'boolean' ? src.imagesEnabled : true;
  const voiceEnabled = typeof src.voiceEnabled === 'boolean' ? src.voiceEnabled : true;
  const songsEnabled = typeof src.songsEnabled === 'boolean' ? src.songsEnabled : true;
  const audioAnalysisEnabled =
    typeof src.audioAnalysisEnabled === 'boolean' ? src.audioAnalysisEnabled : true;

  let dailyImageLimit = DEFAULT_APP_GLOBAL_SETTINGS.dailyImageLimit;
  const numericLimit = Number(src.dailyImageLimit);
  if (Number.isFinite(numericLimit) && numericLimit >= 0) {
    dailyImageLimit = Math.min(1000, Math.floor(numericLimit));
  }

  return {
    announcement,
    imagesEnabled,
    voiceEnabled,
    songsEnabled,
    audioAnalysisEnabled,
    dailyImageLimit,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : null,
  };
}

export function parseAppSettingsRows(
  rows: Array<{ key?: unknown; value?: unknown; updated_at?: unknown }>
): AppGlobalSettings {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { ...DEFAULT_APP_GLOBAL_SETTINGS };
  }

  const byKey = new Map<string, { value: unknown; updated_at?: string | null }>();
  for (const row of rows) {
    if (row && typeof row.key === 'string') {
      byKey.set(row.key, {
        value: row.value,
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : null,
      });
    }
  }

  const globalEntry = byKey.get('global_config') ?? byKey.get('config');
  if (globalEntry && globalEntry.value && typeof globalEntry.value === 'object') {
    const base = sanitizeSettingsInput(globalEntry.value);
    return {
      ...base,
      updatedAt: globalEntry.updated_at ?? base.updatedAt ?? null,
    };
  }

  const resolved: AppGlobalSettings = { ...DEFAULT_APP_GLOBAL_SETTINGS };
  const ann = byKey.get('announcement')?.value;
  if (typeof ann === 'string') {
    resolved.announcement = ann.trim().slice(0, 600);
  } else if (ann && typeof ann === 'object' && typeof (ann as { text?: unknown }).text === 'string') {
    resolved.announcement = String((ann as { text: string }).text).trim().slice(0, 600);
  }

  const features = byKey.get('features')?.value;
  if (features && typeof features === 'object') {
    const f = features as Record<string, unknown>;
    if (typeof f.imagesEnabled === 'boolean') resolved.imagesEnabled = f.imagesEnabled;
    if (typeof f.images === 'boolean') resolved.imagesEnabled = f.images;
    if (typeof f.voiceEnabled === 'boolean') resolved.voiceEnabled = f.voiceEnabled;
    if (typeof f.voice === 'boolean') resolved.voiceEnabled = f.voice;
    if (typeof f.songsEnabled === 'boolean') resolved.songsEnabled = f.songsEnabled;
    if (typeof f.songs === 'boolean') resolved.songsEnabled = f.songs;
    if (typeof f.audioAnalysisEnabled === 'boolean') {
      resolved.audioAnalysisEnabled = f.audioAnalysisEnabled;
    }
    if (typeof f.audioAnalysis === 'boolean') resolved.audioAnalysisEnabled = f.audioAnalysis;
  }

  const limitRow = byKey.get('daily_image_limit')?.value;
  if (typeof limitRow === 'number' && Number.isFinite(limitRow) && limitRow >= 0) {
    resolved.dailyImageLimit = Math.min(1000, Math.floor(limitRow));
  } else if (limitRow && typeof limitRow === 'object' && typeof (limitRow as { limit?: unknown }).limit === 'number') {
    const v = Number((limitRow as { limit: number }).limit);
    if (Number.isFinite(v) && v >= 0) resolved.dailyImageLimit = Math.min(1000, Math.floor(v));
  }

  return resolved;
}

export function normalizeDeviceRecord(raw: unknown): DeviceRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = normalizeDeviceId(r.id);
  if (!id) return null;
  return {
    id,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : null,
    first_seen: typeof r.first_seen === 'string' ? r.first_seen : null,
    last_seen: typeof r.last_seen === 'string' ? r.last_seen : null,
    installed: Boolean(r.installed),
    blocked: Boolean(r.blocked),
    plan: typeof r.plan === 'string' && r.plan.trim() ? r.plan.trim() : 'free',
    paid_until: typeof r.paid_until === 'string' && r.paid_until.trim() ? r.paid_until : null,
  };
}

export function isSameCairoDay(isoTimestamp: string | null | undefined, now = new Date()): boolean {
  if (!isoTimestamp) return false;
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return false;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(parsed) === formatter.format(now);
}

export function computeDeviceStats(devices: DeviceRecord[], now = new Date()): {
  totalDevices: number;
  activeToday: number;
  installedCount: number;
} {
  let activeToday = 0;
  let installedCount = 0;
  for (const device of devices) {
    if (isSameCairoDay(device.last_seen, now)) activeToday += 1;
    if (device.installed) installedCount += 1;
  }
  return {
    totalDevices: devices.length,
    activeToday,
    installedCount,
  };
}

let cachedSettingsSnapshot: { settings: AppGlobalSettings; expiresAt: number; dbConnected: boolean } | null = null;

export function invalidateAppSettingsCache(): void {
  cachedSettingsSnapshot = null;
}

async function supabaseRequest<T>(
  config: SupabaseConfig,
  relativePathWithQuery: string,
  init: RequestInit = {},
  fetchFn: typeof fetch = fetch
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SUPABASE_FETCH_TIMEOUT_MS);
  try {
    const headers = new Headers(init.headers);
    headers.set('apikey', config.secretKey);
    headers.set('Authorization', `Bearer ${config.secretKey}`);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetchFn(`${config.url}/rest/v1/${relativePathWithQuery}`, {
      ...init,
      headers,
      signal: controller.signal,
    });

    const text = await res.text();
    if (!res.ok) {
      let msg = `Supabase HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(text) as { message?: string; error?: string; hint?: string };
        msg = parsed.message || parsed.error || parsed.hint || msg;
      } catch {
        if (text) msg = `${msg}: ${text.slice(0, 180)}`;
      }
      throw new Error(msg);
    }

    if (!text.trim()) {
      return undefined as T;
    }
    return JSON.parse(text) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAppSettingsSafe({
  env = process.env,
  fetchFn = fetch,
  bypassCache = false,
}: {
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
  bypassCache?: boolean;
} = {}): Promise<{ settings: AppGlobalSettings; dbConfigured: boolean; dbConnected: boolean; error?: string }> {
  const config = getSupabaseConfig(env);
  if (!config) {
    return {
      settings: { ...DEFAULT_APP_GLOBAL_SETTINGS },
      dbConfigured: false,
      dbConnected: false,
    };
  }

  const now = Date.now();
  if (!bypassCache && cachedSettingsSnapshot && cachedSettingsSnapshot.expiresAt > now) {
    return {
      settings: cachedSettingsSnapshot.settings,
      dbConfigured: true,
      dbConnected: cachedSettingsSnapshot.dbConnected,
    };
  }

  try {
    const rows = await supabaseRequest<Array<{ key?: unknown; value?: unknown; updated_at?: unknown }>>(
      config,
      'app_settings?select=key,value,updated_at',
      { method: 'GET' },
      fetchFn
    );
    const settings = parseAppSettingsRows(rows || []);
    cachedSettingsSnapshot = {
      settings,
      expiresAt: now + SETTINGS_CACHE_TTL_MS,
      dbConnected: true,
    };
    return { settings, dbConfigured: true, dbConnected: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      settings: cachedSettingsSnapshot?.settings ?? { ...DEFAULT_APP_GLOBAL_SETTINGS },
      dbConfigured: true,
      dbConnected: false,
      error: msg,
    };
  }
}

export async function fetchDeviceByIdSafe({
  deviceId,
  env = process.env,
  fetchFn = fetch,
}: {
  deviceId: string | null;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<{ device: DeviceRecord | null; dbConnected: boolean }> {
  const cleanId = normalizeDeviceId(deviceId);
  if (!cleanId) return { device: null, dbConnected: false };

  const config = getSupabaseConfig(env);
  if (!config) return { device: null, dbConnected: false };

  try {
    const params = new URLSearchParams({
      id: `eq.${cleanId}`,
      select: 'id,name,first_seen,last_seen,installed,blocked,plan,paid_until',
      limit: '1',
    });
    const rows = await supabaseRequest<unknown[]>(
      config,
      `devices?${params.toString()}`,
      { method: 'GET' },
      fetchFn
    );
    const first = Array.isArray(rows) && rows.length > 0 ? normalizeDeviceRecord(rows[0]) : null;
    return { device: first, dbConnected: true };
  } catch {
    return { device: null, dbConnected: false };
  }
}

export async function upsertDeviceHeartbeat({
  deviceId,
  installed,
  env = process.env,
  fetchFn = fetch,
  nowIso = new Date().toISOString(),
}: {
  deviceId: string | null;
  installed: boolean;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
  nowIso?: string;
}): Promise<{ device: DeviceRecord | null; dbConfigured: boolean; dbConnected: boolean }> {
  const cleanId = normalizeDeviceId(deviceId);
  const config = getSupabaseConfig(env);
  if (!config) {
    return { device: null, dbConfigured: false, dbConnected: false };
  }
  if (!cleanId) {
    return { device: null, dbConfigured: true, dbConnected: true };
  }

  try {
    const existing = await fetchDeviceByIdSafe({ deviceId: cleanId, env, fetchFn });
    if (existing.device) {
      const params = new URLSearchParams({ id: `eq.${cleanId}` });
      const updatedRows = await supabaseRequest<unknown[]>(
        config,
        `devices?${params.toString()}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            last_seen: nowIso,
            installed: Boolean(installed || existing.device.installed),
          }),
        },
        fetchFn
      );
      const updated =
        Array.isArray(updatedRows) && updatedRows.length > 0
          ? normalizeDeviceRecord(updatedRows[0])
          : { ...existing.device, last_seen: nowIso, installed: Boolean(installed || existing.device.installed) };
      return { device: updated, dbConfigured: true, dbConnected: true };
    }

    const insertedRows = await supabaseRequest<unknown[]>(
      config,
      'devices?on_conflict=id',
      {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify({
          id: cleanId,
          name: null,
          first_seen: nowIso,
          last_seen: nowIso,
          installed: Boolean(installed),
          blocked: false,
          plan: 'free',
          paid_until: null,
        }),
      },
      fetchFn
    );
    const created =
      Array.isArray(insertedRows) && insertedRows.length > 0
        ? normalizeDeviceRecord(insertedRows[0])
        : null;
    return { device: created, dbConfigured: true, dbConnected: true };
  } catch {
    return { device: null, dbConfigured: true, dbConnected: false };
  }
}

export async function enforceDeviceAndFeaturePolicy({
  deviceId,
  feature,
  language = 'ar',
  env = process.env,
  fetchFn = fetch,
}: {
  deviceId: string | null;
  feature: AppFeatureType;
  language?: 'ar' | 'en';
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<PolicyEnforcementResult> {
  const [settingsRes, deviceRes] = await Promise.all([
    fetchAppSettingsSafe({ env, fetchFn }),
    deviceId ? fetchDeviceByIdSafe({ deviceId, env, fetchFn }) : Promise.resolve({ device: null, dbConnected: true }),
  ]);

  const settings = settingsRes.settings;
  const device = deviceRes.device;

  // Fail-open when DB is unavailable/unconfigured (e.g. inside AI Studio)
  if (!settingsRes.dbConfigured || (!settingsRes.dbConnected && !device)) {
    return {
      allowed: true,
      status: 200,
      settings,
      device: null,
      dbConnected: false,
    };
  }

  if (device?.blocked) {
    return {
      allowed: false,
      status: 403,
      code: 'DEVICE_BLOCKED',
      error:
        language === 'ar'
          ? 'تم إيقاف هذا الجهاز من قِبل الإدارة.'
          : 'This device has been blocked by the administrator.',
      settings,
      device,
      dbConnected: settingsRes.dbConnected,
    };
  }

  if (feature === 'images' && !settings.imagesEnabled) {
    return {
      allowed: false,
      status: 403,
      code: 'FEATURE_DISABLED',
      error:
        language === 'ar'
          ? 'تم إيقاف ميزة الصور مؤقتاً من قِبل الإدارة.'
          : 'Image generation is currently disabled by the administrator.',
      settings,
      device,
      dbConnected: settingsRes.dbConnected,
    };
  }

  if (feature === 'voice' && !settings.voiceEnabled) {
    return {
      allowed: false,
      status: 403,
      code: 'FEATURE_DISABLED',
      error:
        language === 'ar'
          ? 'تم إيقاف ميزة الصوت مؤقتاً من قِبل الإدارة.'
          : 'Voice features are currently disabled by the administrator.',
      settings,
      device,
      dbConnected: settingsRes.dbConnected,
    };
  }

  if (feature === 'songs' && !settings.songsEnabled) {
    return {
      allowed: false,
      status: 403,
      code: 'FEATURE_DISABLED',
      error:
        language === 'ar'
          ? 'تم إيقاف ميزة الأغاني مؤقتاً من قِبل الإدارة.'
          : 'Music features are currently disabled by the administrator.',
      settings,
      device,
      dbConnected: settingsRes.dbConnected,
    };
  }

  if (feature === 'audioAnalysis' && !settings.audioAnalysisEnabled) {
    return {
      allowed: false,
      status: 403,
      code: 'FEATURE_DISABLED',
      error:
        language === 'ar'
          ? 'تم إيقاف ميزة تحليل الصوت والمزيكا مؤقتاً من قِبل الإدارة.'
          : 'Audio analysis is currently disabled by the administrator.',
      settings,
      device,
      dbConnected: settingsRes.dbConnected,
    };
  }

  return {
    allowed: true,
    status: 200,
    settings,
    device,
    dbConnected: settingsRes.dbConnected,
  };
}

export async function fetchAdminDashboard({
  env = process.env,
  fetchFn = fetch,
  now = new Date(),
}: {
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
  now?: Date;
} = {}): Promise<AdminDashboardSummary> {
  const config = getSupabaseConfig(env);
  if (!config) {
    return {
      totalDevices: 0,
      activeToday: 0,
      installedCount: 0,
      devices: [],
      settings: { ...DEFAULT_APP_GLOBAL_SETTINGS },
      dbConfigured: false,
      dbConnected: false,
      dbError: 'متغيرات SUPABASE_URL و SUPABASE_SECRET_KEY غير مضبوطة على السيرفر.',
    };
  }

  try {
    const [devicesRaw, settingsRes] = await Promise.all([
      supabaseRequest<unknown[]>(
        config,
        'devices?select=id,name,first_seen,last_seen,installed,blocked,plan,paid_until&order=last_seen.desc.nullslast',
        { method: 'GET' },
        fetchFn
      ),
      fetchAppSettingsSafe({ env, fetchFn, bypassCache: true }),
    ]);

    const devices = (Array.isArray(devicesRaw) ? devicesRaw : [])
      .map(normalizeDeviceRecord)
      .filter((d): d is DeviceRecord => d !== null);

    const stats = computeDeviceStats(devices, now);
    return {
      totalDevices: stats.totalDevices,
      activeToday: stats.activeToday,
      installedCount: stats.installedCount,
      devices,
      settings: settingsRes.settings,
      dbConfigured: true,
      dbConnected: settingsRes.dbConnected,
      dbError: settingsRes.error,
    };
  } catch (err) {
    return {
      totalDevices: 0,
      activeToday: 0,
      installedCount: 0,
      devices: [],
      settings: { ...DEFAULT_APP_GLOBAL_SETTINGS },
      dbConfigured: true,
      dbConnected: false,
      dbError: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function updateDeviceByAdmin({
  id,
  name,
  blocked,
  plan,
  paidUntil,
  env = process.env,
  fetchFn = fetch,
}: {
  id: string;
  name?: string | null;
  blocked?: boolean;
  plan?: string;
  paidUntil?: string | null;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<{ ok: boolean; status: number; device?: DeviceRecord | null; error?: string }> {
  const cleanId = normalizeDeviceId(id);
  if (!cleanId) {
    return { ok: false, status: 400, error: 'معرّف الجهاز غير صالح.' };
  }

  const config = getSupabaseConfig(env);
  if (!config) {
    return {
      ok: false,
      status: 503,
      error: 'قاعدة بيانات Supabase غير مضبوطة على السيرفر.',
    };
  }

  const patch: Record<string, unknown> = {};
  if (name !== undefined) {
    patch.name = typeof name === 'string' && name.trim() ? name.trim().slice(0, 120) : null;
  }
  if (typeof blocked === 'boolean') {
    patch.blocked = blocked;
  }
  if (typeof plan === 'string' && plan.trim()) {
    patch.plan = plan.trim().slice(0, 40);
  }
  if (paidUntil !== undefined) {
    if (!paidUntil || (typeof paidUntil === 'string' && !paidUntil.trim())) {
      patch.paid_until = null;
    } else if (typeof paidUntil === 'string') {
      const dateStr = paidUntil.trim();
      const parsed = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
        ? new Date(`${dateStr}T23:59:59.000Z`)
        : new Date(dateStr);
      if (Number.isNaN(parsed.getTime())) {
        return { ok: false, status: 400, error: 'تاريخ انتهاء الاشتراك غير صالح.' };
      }
      patch.paid_until = parsed.toISOString();
    }
  }

  if (Object.keys(patch).length === 0) {
    return { ok: false, status: 400, error: 'لا توجد تعديلات لحفظها.' };
  }

  try {
    const params = new URLSearchParams({ id: `eq.${cleanId}` });
    const rows = await supabaseRequest<unknown[]>(
      config,
      `devices?${params.toString()}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(patch),
      },
      fetchFn
    );
    const updated = Array.isArray(rows) && rows.length > 0 ? normalizeDeviceRecord(rows[0]) : null;
    return { ok: true, status: 200, device: updated };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'فشل تحديث بيانات الجهاز في Supabase.',
    };
  }
}

export async function deleteDeviceById({
  id,
  env = process.env,
  fetchFn = fetch,
}: {
  id: string;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<{ ok: boolean; status: number; error?: string }> {
  const cleanId = normalizeDeviceId(id);
  if (!cleanId) {
    return { ok: false, status: 400, error: 'معرّف الجهاز غير صالح.' };
  }
  const config = getSupabaseConfig(env);
  if (!config) {
    return { ok: false, status: 503, error: 'قاعدة بيانات Supabase غير مضبوطة على السيرفر.' };
  }

  try {
    const params = new URLSearchParams({ id: `eq.${cleanId}` });
    await supabaseRequest(
      config,
      `devices?${params.toString()}`,
      { method: 'DELETE', headers: { Prefer: 'return=representation' } },
      fetchFn
    );
    return { ok: true, status: 200 };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'فشل حذف الجهاز من Supabase.',
    };
  }
}

export async function clearTestLogs({
  env = process.env,
  fetchFn = fetch,
}: {
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<{ ok: boolean; status: number; deletedCount?: number; error?: string }> {
  const config = getSupabaseConfig(env);
  if (!config) {
    return { ok: false, status: 503, error: 'قاعدة بيانات Supabase غير مضبوطة على السيرفر.' };
  }

  try {
    const params = new URLSearchParams({
      'or': '(name.is.null,name.eq.)',
      'blocked': 'eq.false',
      'plan': 'eq.free',
    });
    const rows = await supabaseRequest<unknown[]>(
      config,
      `devices?${params.toString()}`,
      { method: 'DELETE', headers: { Prefer: 'return=representation' } },
      fetchFn
    );
    const count = Array.isArray(rows) ? rows.length : 0;
    return { ok: true, status: 200, deletedCount: count };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'فشل مسح السجلات التجريبية في Supabase.',
    };
  }
}

export async function updateAppSettingsByAdmin({
  input,
  env = process.env,
  fetchFn = fetch,
  nowIso = new Date().toISOString(),
}: {
  input: unknown;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
  nowIso?: string;
}): Promise<{ ok: boolean; status: number; settings?: AppGlobalSettings; error?: string }> {
  const config = getSupabaseConfig(env);
  if (!config) {
    return {
      ok: false,
      status: 503,
      error: 'قاعدة بيانات Supabase غير مضبوطة على السيرفر.',
    };
  }

  const sanitized = sanitizeSettingsInput(input);
  const valuePayload = {
    announcement: sanitized.announcement,
    imagesEnabled: sanitized.imagesEnabled,
    voiceEnabled: sanitized.voiceEnabled,
    songsEnabled: sanitized.songsEnabled,
    audioAnalysisEnabled: sanitized.audioAnalysisEnabled,
    dailyImageLimit: sanitized.dailyImageLimit,
  };

  try {
    await supabaseRequest<unknown[]>(
      config,
      'app_settings?on_conflict=key',
      {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify({
          key: 'global_config',
          value: valuePayload,
          updated_at: nowIso,
        }),
      },
      fetchFn
    );
    invalidateAppSettingsCache();
    return {
      ok: true,
      status: 200,
      settings: { ...valuePayload, updatedAt: nowIso },
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'فشل حفظ الإعدادات في Supabase.',
    };
  }
}

export function extractDeviceIdFromHeaders(headers: Record<string, unknown> | undefined): string | null {
  if (!headers) return null;
  const rawDevice = headers['x-device-id'] ?? headers['X-Device-Id'];
  const devStr = Array.isArray(rawDevice) ? rawDevice[0] : rawDevice;
  const validDevice = normalizeDeviceId(devStr);
  if (validDevice) return validDevice;

  const rawClient = headers['x-client-id'] ?? headers['X-Client-Id'];
  const clientStr = Array.isArray(rawClient) ? rawClient[0] : rawClient;
  return normalizeDeviceId(clientStr);
}

export function extractClientIpFromRequest(req: {
  ip?: unknown;
  headers?: Record<string, unknown>;
  socket?: { remoteAddress?: string };
}): string {
  const xff = req?.headers?.['x-forwarded-for'];
  const xffStr = Array.isArray(xff) ? xff[0] : typeof xff === 'string' ? xff : '';
  if (xffStr.trim()) {
    return xffStr.split(',')[0].trim();
  }
  if (typeof req?.ip === 'string' && req.ip.trim()) {
    return req.ip.trim();
  }
  if (typeof req?.socket?.remoteAddress === 'string' && req.socket.remoteAddress.trim()) {
    return req.socket.remoteAddress.trim();
  }
  return 'unknown';
}

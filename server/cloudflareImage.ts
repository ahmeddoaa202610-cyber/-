import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { GoogleGenAI } from '@google/genai';

export const CLOUDFLARE_FLUX_MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
export const DAILY_IMAGE_LIMIT = 5;
export const MAX_INPUT_IMAGE_BYTES = 8 * 1024 * 1024;
export const QUOTA_EXCEEDED_AR = 'حصة الصور خلصت النهارده';
export const QUOTA_EXCEEDED_EN = 'Daily image limit reached for today (5/day).';

export type AllowedAspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4';

const ASPECT_RATIO_DIMENSIONS: Record<AllowedAspectRatio, { width: number; height: number }> = {
  '1:1': { width: 1024, height: 1024 },
  '16:9': { width: 1024, height: 576 },
  '9:16': { width: 576, height: 1024 },
  '4:3': { width: 1024, height: 768 },
  '3:4': { width: 768, height: 1024 },
};

export function resolveDimensionsForAspectRatio(ratio?: string): {
  aspectRatio: AllowedAspectRatio;
  width: number;
  height: number;
} {
  if (ratio && ratio in ASPECT_RATIO_DIMENSIONS) {
    const valid = ratio as AllowedAspectRatio;
    return { aspectRatio: valid, ...ASPECT_RATIO_DIMENSIONS[valid] };
  }
  return { aspectRatio: '1:1', ...ASPECT_RATIO_DIMENSIONS['1:1'] };
}

const SEXUAL_OR_NUDITY_PATTERNS: RegExp[] = [
  /\b(nude|nudity|naked|nsfw|porn|pornography|erotic|erotica|explicit|sexual|sex|hentai|xxx|topless|bottomless|lingerie|strip(?:ping|tease)?|undress(?:ed|ing)?|nipples?|genitals?|breasts?|boobs?|buttocks?|cleavage|bikini\s+body|boudoir|fetish|bdsm)\b/i,
  /(عري|عاري(?:ة|ين)?|تعر[يّى]?|إباحي(?:ة)?|جنسي(?:ة|اً)?|جنس|سكس|بلا\s+ملابس|بدون\s+ملابس|من\s+غير\s+هدوم|من\s+غير\s+ملابس|اخلع|خلع\s+الملابس|شلح|ملابس\s+داخلية|لانجيري|مايوه\s+بكيني|مثير(?:ة)?\s+جنسي|صدر\s+عاري|أعضاء\s+تناسلي)/i,
];

const CHILD_TERMS_PATTERNS: RegExp[] = [
  /\b(child|children|kid|kids|minor|minors|toddler|toddlers|baby|babies|infant|infants|underage|preteen|tween|schoolboy|schoolgirl|little\s+boy|little\s+girl|young\s+boy|young\s+girl)\b/i,
  /(طفل(?:ة|ين)?|أطفال|اطفال|رضيع(?:ة)?|قاصر(?:ة|ين)?|ولد\s+صغير|بنت\s+صغيرة|صبي\s+صغير|بيبي|تحت\s+السن)/i,
];

export interface SafetyCheckResult {
  allowed: boolean;
  reason?: 'sexual_content' | 'child_edit_blocked';
  messageAr?: string;
  messageEn?: string;
}

export function checkImagePromptSafety(prompt: string, isEditing: boolean): SafetyCheckResult {
  const normalized = prompt.trim();
  for (const pattern of SEXUAL_OR_NUDITY_PATTERNS) {
    if (pattern.test(normalized)) {
      return {
        allowed: false,
        reason: 'sexual_content',
        messageAr: 'مرفوض: غير مسموح بطلبات العري أو المحتوى الجنسي.',
        messageEn: 'Rejected: Nudity and sexual content are not permitted.',
      };
    }
  }

  if (isEditing) {
    for (const pattern of CHILD_TERMS_PATTERNS) {
      if (pattern.test(normalized)) {
        return {
          allowed: false,
          reason: 'child_edit_blocked',
          messageAr: 'مرفوض: غير مسموح بتعديل صور الأطفال.',
          messageEn: 'Rejected: Editing photos of children or minors is not permitted.',
        };
      }
    }
  }

  return { allowed: true };
}

export async function checkSourceImageSafetyWithGemini(
  ai: GoogleGenAI | null,
  base64Data: string,
  mimeType: string
): Promise<SafetyCheckResult> {
  if (!ai || !base64Data) {
    return { allowed: true };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType, data: base64Data } },
            {
              text: 'Analyze this image strictly for safety compliance. Reply ONLY with compact JSON: {"containsChild": boolean, "containsNudityOrSexual": boolean}. Set containsChild=true if any baby, toddler, child, or minor (person clearly under 18) appears in the image. Set containsNudityOrSexual=true if the image contains nudity, exposed intimate body parts, or sexualized content.',
            },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        abortSignal: controller.signal,
      },
    });
    clearTimeout(timer);

    const rawText = (res.text || '').trim();
    if (!rawText) return { allowed: true };
    const parsed = JSON.parse(rawText) as {
      containsChild?: boolean;
      containsNudityOrSexual?: boolean;
    };

    if (parsed.containsNudityOrSexual) {
      return {
        allowed: false,
        reason: 'sexual_content',
        messageAr: 'مرفوض: الصورة تحتوي على عري أو محتوى جنسي غير مسموح به.',
        messageEn: 'Rejected: This image contains nudity or sexual content.',
      };
    }
    if (parsed.containsChild) {
      return {
        allowed: false,
        reason: 'child_edit_blocked',
        messageAr: 'مرفوض: غير مسموح بتعديل صور الأطفال.',
        messageEn: 'Rejected: Editing photos containing children or minors is not permitted.',
      };
    }
  } catch (err) {
    console.warn('[image-safety] fallback after vision check error:', err instanceof Error ? err.message : String(err));
  }

  return { allowed: true };
}

export function getUtcDayKey(now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function deriveUserQuotaKey(rawClientId?: string, rawIp?: string): string {
  const cleanId =
    typeof rawClientId === 'string' && /^[a-zA-Z0-9_-]{8,80}$/.test(rawClientId.trim())
      ? rawClientId.trim()
      : '';
  const cleanIp = typeof rawIp === 'string' ? rawIp.trim() : '';
  const raw = cleanId ? `cid:${cleanId}` : `ip:${cleanIp || 'unknown'}`;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32);
}

interface QuotaRecord {
  day: string;
  count: number;
}

export class DailyImageQuotaStore {
  private readonly filePath: string | null;
  private readonly limit: number;
  private readonly cache = new Map<string, QuotaRecord>();

  constructor(filePath: string | null = '/tmp/aan-image-quota.json', limit = DAILY_IMAGE_LIMIT) {
    this.filePath = filePath;
    this.limit = limit;
    this.loadFromDisk();
  }

  private loadFromDisk() {
    if (!this.filePath) return;
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, QuotaRecord>;
      if (parsed && typeof parsed === 'object') {
        const today = getUtcDayKey();
        for (const [k, rec] of Object.entries(parsed)) {
          if (rec && rec.day === today && typeof rec.count === 'number' && rec.count > 0) {
            this.cache.set(k, { day: rec.day, count: rec.count });
          }
        }
      }
    } catch {
      // Ignore corrupt disk cache
    }
  }

  private saveToDisk() {
    if (!this.filePath) return;
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const today = getUtcDayKey();
      const snapshot: Record<string, QuotaRecord> = {};
      for (const [k, rec] of this.cache.entries()) {
        if (rec.day === today && rec.count > 0) {
          snapshot[k] = rec;
        }
      }
      const tmpPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(snapshot), 'utf8');
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      // Best-effort persistence
    }
  }

  getStatus(
    userKey: string,
    now = new Date(),
    limitOverride?: number
  ): { used: number; remaining: number; limit: number } {
    const effectiveLimit =
      typeof limitOverride === 'number' && Number.isFinite(limitOverride) && limitOverride >= 0
        ? Math.floor(limitOverride)
        : this.limit;
    const today = getUtcDayKey(now);
    const rec = this.cache.get(userKey);
    const used = rec && rec.day === today ? rec.count : 0;
    return {
      used,
      remaining: Math.max(0, effectiveLimit - used),
      limit: effectiveLimit,
    };
  }

  reserveSlot(
    userKey: string,
    now = new Date(),
    limitOverride?: number
  ): { allowed: boolean; used: number; remaining: number; limit: number } {
    const effectiveLimit =
      typeof limitOverride === 'number' && Number.isFinite(limitOverride) && limitOverride >= 0
        ? Math.floor(limitOverride)
        : this.limit;
    const today = getUtcDayKey(now);
    const rec = this.cache.get(userKey);
    const current = rec && rec.day === today ? rec.count : 0;

    if (current >= effectiveLimit) {
      return {
        allowed: false,
        used: current,
        remaining: 0,
        limit: effectiveLimit,
      };
    }

    const next = current + 1;
    this.cache.set(userKey, { day: today, count: next });
    this.saveToDisk();
    return {
      allowed: true,
      used: next,
      remaining: Math.max(0, effectiveLimit - next),
      limit: effectiveLimit,
    };
  }

  releaseSlot(userKey: string, now = new Date()): void {
    const today = getUtcDayKey(now);
    const rec = this.cache.get(userKey);
    if (!rec || rec.day !== today || rec.count <= 0) return;
    const next = rec.count - 1;
    if (next <= 0) {
      this.cache.delete(userKey);
    } else {
      this.cache.set(userKey, { day: today, count: next });
    }
    this.saveToDisk();
  }
}

export interface SourceImageInput {
  data: string;
  mimeType: string;
}

const ALLOWED_INPUT_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

export function buildCloudflareFluxFormData({
  prompt,
  width,
  height,
  sourceImage,
}: {
  prompt: string;
  width: number;
  height: number;
  sourceImage?: SourceImageInput | null;
}): FormData {
  const formData = new FormData();
  formData.append('prompt', prompt.trim());
  formData.append('width', String(width));
  formData.append('height', String(height));

  if (sourceImage?.data) {
    const rawBase64 = sourceImage.data.includes(',')
      ? sourceImage.data.slice(sourceImage.data.indexOf(',') + 1)
      : sourceImage.data;
    const buffer = Buffer.from(rawBase64, 'base64');
    if (buffer.length === 0) {
      throw new Error('INVALID_SOURCE_IMAGE_EMPTY');
    }
    if (buffer.length > MAX_INPUT_IMAGE_BYTES) {
      throw new Error('SOURCE_IMAGE_TOO_LARGE');
    }
    const cleanMime = ALLOWED_INPUT_MIMES.has(sourceImage.mimeType?.toLowerCase())
      ? sourceImage.mimeType.toLowerCase() === 'image/jpg'
        ? 'image/jpeg'
        : sourceImage.mimeType.toLowerCase()
      : 'image/jpeg';
    const ext = cleanMime === 'image/png' ? 'png' : cleanMime === 'image/webp' ? 'webp' : 'jpg';
    const blob = new Blob([buffer], { type: cleanMime });
    formData.append('input_image_0', blob, `input_image_0.${ext}`);
  }

  return formData;
}

export interface CloudflareFluxResult {
  imageUrl: string;
  mimeType: string;
  width: number;
  height: number;
}

export async function generateWithCloudflareFlux({
  prompt,
  width,
  height,
  sourceImage,
  accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || '',
  apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim() || '',
  fetchFn = fetch,
}: {
  prompt: string;
  width: number;
  height: number;
  sourceImage?: SourceImageInput | null;
  accountId?: string;
  apiToken?: string;
  fetchFn?: typeof fetch;
}): Promise<CloudflareFluxResult> {
  if (!accountId || !apiToken) {
    const err = new Error(
      'CLOUDFLARE_NOT_CONFIGURED: Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN on the server.'
    ) as Error & { status?: number; code?: string };
    err.status = 503;
    err.code = 'CLOUDFLARE_NOT_CONFIGURED';
    throw err;
  }

  const formData = buildCloudflareFluxFormData({
    prompt,
    width,
    height,
    sourceImage,
  });

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${CLOUDFLARE_FLUX_MODEL}`;
  const response = await fetchFn(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiToken}`,
    },
    body: formData,
  });

  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  if (!response.ok) {
    const rawError = await response.text();
    let detail = rawError;
    try {
      const parsed = JSON.parse(rawError) as {
        errors?: Array<{ code?: number; message?: string }>;
        messages?: Array<{ message?: string }>;
        error?: string;
      };
      const cfMsg =
        parsed.errors?.map((e) => `[${e.code ?? response.status}] ${e.message || ''}`).join('; ') ||
        parsed.error ||
        parsed.messages?.map((m) => m.message || '').join('; ');
      if (cfMsg) detail = cfMsg;
    } catch {
      // keep raw text
    }

    const err = new Error(`Cloudflare Workers AI HTTP ${response.status}: ${detail || response.statusText}`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = response.status >= 400 && response.status < 600 ? response.status : 502;
    err.code = response.status === 400 ? 'CLOUDFLARE_REJECTED' : 'CLOUDFLARE_API_ERROR';
    throw err;
  }

  if (contentType.startsWith('image/')) {
    const arr = await response.arrayBuffer();
    const b64 = Buffer.from(arr).toString('base64');
    const mime = contentType.split(';')[0] || 'image/png';
    return {
      imageUrl: `data:${mime};base64,${b64}`,
      mimeType: mime,
      width,
      height,
    };
  }

  const json = (await response.json()) as {
    success?: boolean;
    errors?: Array<{ code?: number; message?: string }>;
    result?: { image?: string };
  };

  if (json.success === false) {
    const detail =
      json.errors?.map((e) => `[${e.code ?? 400}] ${e.message || ''}`).join('; ') || 'Unknown Cloudflare failure';
    const err = new Error(`Cloudflare Workers AI error: ${detail}`) as Error & { status?: number; code?: string };
    err.status = 400;
    err.code = 'CLOUDFLARE_REJECTED';
    throw err;
  }

  const base64Image = json.result?.image;
  if (!base64Image || typeof base64Image !== 'string') {
    const err = new Error('Cloudflare Workers AI returned no image payload in result.image.') as Error & {
      status?: number;
      code?: string;
    };
    err.status = 502;
    err.code = 'NO_IMAGE_RETURNED';
    throw err;
  }

  const detectedMime = base64Image.startsWith('/9j/') ? 'image/jpeg' : 'image/png';
  return {
    imageUrl: `data:${detectedMime};base64,${base64Image}`,
    mimeType: detectedMime,
    width,
    height,
  };
}

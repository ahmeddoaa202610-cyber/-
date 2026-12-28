import 'dotenv/config';
import {
  checkImagePromptSafety,
  checkSourceImageSafetyWithGemini,
  DailyImageQuotaStore,
  deriveUserQuotaKey,
  generateWithCloudflareFlux,
  QUOTA_EXCEEDED_AR,
  QUOTA_EXCEEDED_EN,
  resolveDimensionsForAspectRatio,
} from '../server/cloudflareImage.ts';
import { getAiClient } from '../serverUtils.ts';
import {
  enforceDeviceAndFeaturePolicy,
  extractDeviceIdFromHeaders,
} from '../server/supabaseAdmin.ts';

const quotaStore = new DailyImageQuotaStore();

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const {
    prompt,
    aspectRatio = '1:1',
    sourceImage,
    language = 'ar',
  } = req.body ?? {};
  const lang: 'ar' | 'en' = language === 'en' ? 'en' : 'ar';

  const deviceId = extractDeviceIdFromHeaders(req.headers);
  const policy = await enforceDeviceAndFeaturePolicy({ deviceId, feature: 'images', language: lang });
  if (!policy.allowed) {
    res.status(policy.status).json({ error: policy.error, code: policy.code });
    return;
  }

  if (typeof prompt !== 'string' || !prompt.trim()) {
    res.status(400).json({
      error: lang === 'ar' ? 'يرجى كتابة وصف الصورة المطلوبة.' : 'Please enter an image description.',
      code: 'EMPTY_PROMPT',
    });
    return;
  }

  const isEditing = Boolean(
    sourceImage && typeof sourceImage.data === 'string' && sourceImage.data.trim().length > 0
  );

  const promptSafety = checkImagePromptSafety(prompt, isEditing);
  if (!promptSafety.allowed) {
    res.status(400).json({
      error: lang === 'ar' ? promptSafety.messageAr : promptSafety.messageEn,
      code: promptSafety.reason === 'child_edit_blocked' ? 'CHILD_EDIT_BLOCKED' : 'SAFETY_BLOCKED',
    });
    return;
  }

  if (isEditing && sourceImage?.data) {
    const rawBase64 = sourceImage.data.includes(',')
      ? sourceImage.data.slice(sourceImage.data.indexOf(',') + 1)
      : sourceImage.data;
    const visionSafety = await checkSourceImageSafetyWithGemini(
      getAiClient(),
      rawBase64,
      typeof sourceImage.mimeType === 'string' ? sourceImage.mimeType : 'image/jpeg'
    );
    if (!visionSafety.allowed) {
      res.status(400).json({
        error: lang === 'ar' ? visionSafety.messageAr : visionSafety.messageEn,
        code: visionSafety.reason === 'child_edit_blocked' ? 'CHILD_EDIT_BLOCKED' : 'SAFETY_BLOCKED',
      });
      return;
    }
  }

  const headerClientId = typeof req.headers?.['x-client-id'] === 'string' ? req.headers['x-client-id'] : '';
  const userKey = deriveUserQuotaKey(headerClientId || deviceId || undefined, req.ip || req.socket?.remoteAddress);
  const dailyLimit = policy.settings.dailyImageLimit;
  const slot = quotaStore.reserveSlot(userKey, new Date(), dailyLimit);
  if (!slot.allowed) {
    res.status(429).json({
      error:
        lang === 'ar'
          ? QUOTA_EXCEEDED_AR
          : dailyLimit === 5
            ? QUOTA_EXCEEDED_EN
            : `Daily image limit reached for today (${dailyLimit}/day).`,
      code: 'DAILY_QUOTA_EXCEEDED',
      limit: slot.limit,
      used: slot.used,
      remaining: 0,
    });
    return;
  }

  const { aspectRatio: safeRatio, width, height } = resolveDimensionsForAspectRatio(aspectRatio);

  try {
    const generated = await generateWithCloudflareFlux({
      prompt: prompt.trim(),
      width,
      height,
      sourceImage: isEditing ? sourceImage : null,
    });

    res.status(200).json({
      imageUrl: generated.imageUrl,
      mimeType: generated.mimeType,
      prompt: prompt.trim(),
      aspectRatio: safeRatio,
      width: generated.width,
      height: generated.height,
      quota: {
        limit: slot.limit,
        used: slot.used,
        remaining: slot.remaining,
      },
    });
  } catch (err) {
    quotaStore.releaseSlot(userKey);
    const status = (err as { status?: number })?.status ?? 502;
    const code = (err as { code?: string })?.code ?? 'CLOUDFLARE_IMAGE_ERROR';
    const message = err instanceof Error ? err.message : String(err);
    res.status(status).json({
      error: message,
      code,
    });
  }
}

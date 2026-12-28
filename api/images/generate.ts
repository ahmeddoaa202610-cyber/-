import 'dotenv/config';
import {
  getAiClient,
  formatGeminiError,
} from '../../serverUtils.ts';
import {
  enforceDeviceAndFeaturePolicy,
  extractDeviceIdFromHeaders,
} from '../../server/supabaseAdmin.ts';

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

  const policy = await enforceDeviceAndFeaturePolicy({
    deviceId: extractDeviceIdFromHeaders(req.headers),
    feature: 'images',
    language: lang,
  });
  if (!policy.allowed) {
    res.status(policy.status).json({ error: policy.error, code: policy.code });
    return;
  }

  if (typeof prompt !== 'string' || !prompt.trim()) {
    res.status(400).json({
      error: lang === 'ar' ? 'يرجى كتابة وصف الصورة المطلوبة.' : 'Please enter an image description.',
    });
    return;
  }

  const ai = getAiClient();
  if (!ai) {
    res.status(503).json({
      error:
        lang === 'ar'
          ? 'متغير GEMINI_API_KEY غير مضبوط على الخادم. يرجى إضافته في Settings > Secrets لإنشاء الصور.'
          : 'GEMINI_API_KEY is not configured on the server. Please add it in Settings > Secrets to generate images.',
      code: 'MISSING_API_KEY',
    });
    return;
  }

  const allowedRatios = new Set(['1:1', '16:9', '9:16', '4:3', '3:4']);
  const safeRatio = allowedRatios.has(aspectRatio) ? aspectRatio : '1:1';

  try {
    let input: unknown = prompt.trim();

    if (sourceImage && typeof sourceImage.data === 'string' && typeof sourceImage.mimeType === 'string') {
      const editInstruction =
        lang === 'ar'
          ? `عدّل الصورة المرفوعة وفق الطلب التالي مع الحفاظ قدر الإمكان على جميع العناصر والأشخاص والإضاءة والخلفية التي لم يُطلب تغييرها:\n${prompt.trim()}`
          : `Edit the provided image according to the following instruction while preserving all unmentioned elements, subjects, lighting, and background as faithfully as possible:\n${prompt.trim()}`;
      input = [
        {
          type: 'image',
          data: sourceImage.data,
          mime_type: sourceImage.mimeType,
        },
        {
          type: 'text',
          text: editInstruction,
        },
      ];
    }

    const interaction = await ai.interactions.create({
      model: 'gemini-3.1-flash-lite-image',
      input: input as never,
      response_format: {
        type: 'image',
        aspect_ratio: safeRatio,
      } as never,
      store: false,
    });

    const img = interaction.output_image;
    if (!img?.data) {
      res.status(502).json({
        error:
          lang === 'ar'
            ? 'لم تُرجع الخدمة صورة لهذا الوصف. جرّب تعديل الوصف والمحاولة مرة أخرى.'
            : 'The image service did not return an image for this prompt. Try adjusting your description.',
        code: 'NO_IMAGE_RETURNED',
      });
      return;
    }

    const mimeType = img.mime_type || 'image/png';
    res.status(200).json({
      imageUrl: `data:${mimeType};base64,${img.data}`,
      mimeType,
      prompt: prompt.trim(),
      aspectRatio: safeRatio,
    });
  } catch (err) {
    const formatted = formatGeminiError(err, lang);
    res.status(formatted.status).json({
      error:
        formatted.code === 'RESOURCE_EXHAUSTED'
          ? lang === 'ar'
            ? 'إنشاء الصور باستخدام gemini-3.1-flash-lite-image غير متاح في الباقة المجانية (الحد 0 صورة يومياً). يرجى اختيار مفتاح API مفعّل للفوترة (Paid Tier) في Settings > Secrets لتفعيل إنشاء الصور الحقيقية.'
            : 'Image generation with gemini-3.1-flash-lite-image is not available on the Free Tier (0 requests/day). Please select a billing-enabled (paid) API key in Settings > Secrets to enable real image generation.'
          : formatted.message,
      code: formatted.code,
    });
  }
}

import type { Attachment, ChatMessage, ComposerMode } from '../types';

export type ChatImageIntent =
  | { action: 'edit'; source: 'attached' | 'history' }
  | { action: 'generate' }
  | { action: 'chat' };

const ARABIC_DIACRITICS_AND_TATWEEL_RE = /[\u064B-\u065F\u0670\u0640]/g;

function normalizeForMatch(raw: string): string {
  return raw
    .replace(ARABIC_DIACRITICS_AND_TATWEEL_RE, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/\s+/g, ' ')
    .trim();
}

const QUESTION_ABOUT_HOW_RE =
  /^(?:\s)*(?:ازاي|كيف|ما\s+هو|ما\s+هي|ليه|لماذا|هل\s+يمكن|how\s+(?:to|do|can)|what\s+is|why\b)/i;

// Questions asking to understand/read/translate/identify content of an attached image -> keep in chat
const VISION_ANALYSIS_WITH_ATTACHMENT_RE =
  /(?:ايه\s+(?:اللي\s+)?في\s+الصور|ايه\s+(?:ده|دي|دول|اللي\s+مكتوب|المكتوب|معنى)|ما\s+(?:هذا|هذه|في\s+الصور)|اشرح|شرح(?:\s+ال)?صور|اوصف|وصف(?:\s+ال)?صور|حلل|تحليل|اقرا|قراء[ةه]|قراي[ةه]|استخرج|ترجم(?:ة|ه|لي|ها)?|لخص|تلخيص|كم\s+عدد|مين\s+(?:ده|دي|دول|اللي\s+في|في\s+الصور)|من\s+(?:هذا|هذه|في\s+الصور)|مكتوب\s+ايه|بتقول\s+ايه|يقول\s+ايه|معناه\s+ايه|what(?:'s|\s+is)\s+(?:in|this)|who\s+(?:is|are)\s+(?:this|in)|describe|explain|analyze|read\s+(?:the\s+|this\s+)?(?:text|image|photo|it)?|ocr|transcribe|translate|identify|summarize|how\s+many)/i;

const EDIT_ACTION_VERB_RE =
  /(?:^|\s)(?:[اي]?غير(?:ها|ه|ي|وا|لي|هالي)?|تغيير|[اي]?عدل(?:ها|ه|ي|وا|لي|هالي)?|تعديل|بدل(?:ها|ه|ي|لي)?|شيل(?:ها|ه|ي|لي|هالي)?|تشيل(?:ها|ه)?|احذف(?:ها|ه|لي)?|امسح(?:ها|ه|لي)?|حط(?:ها|ه|لي)?|اضف|ضيف(?:ها|ه|لي)?|زود|قلل|كبر|صغر|حول(?:ها|ه|لي)?|خلي(?:ها|ه|ني|لي)?|البس(?:ني|ها|ه)?|لبس(?:ني|ها|ه)?|اعمل(?:ها|ه|هالي)?|اجعل(?:ها|ه)?|لون(?:ها|ه|لي)?|ظبط(?:ها|ه|لي)?|حسن(?:ها|ه|لي)?|افتح|غمق|edit|change|modify|replace|remove|delete|add|put|make\s+(?:it|this|the|me)|wear|dress(?:\s+me)?|turn\s+(?:it|this)\s+into|transform|recolor|retouch|fix|crop|enhance|adjust|blur|brighten|darken)(?=$|\s)/i;

// Egyptian / Arabic follow-up edit patterns that clearly target an existing/previous image even without repeating the word "صورة"
const EGYPTIAN_FOLLOWUP_EDIT_RE =
  /(?:^|\s)(?:(?:ممكن|تقدر|ينفع)\s+(?:تعدل(?:لي|\s+لي)?|تغير(?:لي|\s+لي)?|تشيل(?:لي|\s+لي)?|تمسح(?:لي|\s+لي)?|تحط(?:لي|\s+لي)?|تضيف(?:لي|\s+لي)?|تلبسني|تخلي(?:ني|ها|ه))|(?:غيرلي|غيرهالي|غير\s+لي|عدلهالي|عدلها\s+لي|عدل\s+لي|عدللي|شيللي|شيلهالي|شيل\s+لي|امسحلي|امسحهالي|احذفلي|حطلي|ضيفلي|ظبطلي|ظبطهالي|حسنلي|حسنهالي)|(?:البسني|لبسني|خليني\s+(?:لابس|لابسة|في\s+)|خليه\s+لابس|خليها\s+لابسة)|(?:غيرها|غيره|عدلها|عدله|شيلها|شيله|امسحها|امسحه|احذفها|احذفه|حطها|حطه|خليها|خليه|اعملها|اعملهالي|حولها|لونها|ظبطها|حسنها))(?=$|\s)/i;

const HISTORY_IMAGE_REFERENCE_RE =
  /(?:الصور[ةه]|عليها|فيها|اللي\s+فاتت|الاخير[ةه]|تاني|مرة\s+تاني[ةه]|image|photo|picture|it|again)/i;

const GENERATE_IMAGE_PHRASE_RE =
  /(?:اعمل(?:لي|ي)?\s+صور[ةه]|اصنع(?:لي|ي)?\s+صور[ةه]|انشئ\s+صور[ةه]|ولد(?:لي|ي)?\s+صور[ةه]|ارسم(?:لي|ي)?|صمم(?:لي|ي)?\s+صور[ةه]|تخيل\s+صور[ةه]|عايز\s+صور[ةه]|عاوز\s+صور[ةه]|ممكن\s+(?:تعمل(?:لي|ي)?\s+)?صور[ةه]|هات\s+صور[ةه]|صور[ةه]\s+(?:لـ|ل|عن|في)|generate\s+(?:an?\s+)?(?:image|picture|photo|art)|create\s+(?:an?\s+)?(?:image|picture|photo|illustration)|draw\s+(?:me\s+)?(?:an?\s+)?|make\s+(?:me\s+)?(?:an?\s+)?(?:image|picture|photo)|paint\s+(?:me\s+)?(?:an?\s+)?)/i;

export function findLatestImageInMessages(messages: ChatMessage[]): ChatMessage | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.type === 'image' && msg.imageUrl) {
      return msg;
    }
    const attachedImg = msg.attachments?.find((a) => a.kind === 'image' && (a.previewUrl || a.data));
    if (attachedImg) {
      const dataUrl =
        attachedImg.previewUrl ||
        `data:${attachedImg.mimeType || 'image/jpeg'};base64,${attachedImg.data}`;
      return {
        ...msg,
        imageUrl: dataUrl,
        imageMimeType: attachedImg.mimeType || 'image/jpeg',
      };
    }
  }
  return null;
}

export function attachmentToSourceMessage(att: Attachment): ChatMessage {
  const mimeType = att.mimeType || 'image/jpeg';
  const imageUrl = att.previewUrl || `data:${mimeType};base64,${att.data}`;
  return {
    id: att.id,
    role: 'user',
    type: 'image',
    content: att.name,
    imagePrompt: att.name,
    imageUrl,
    imageMimeType: mimeType,
    createdAt: Date.now(),
  };
}

export function detectChatImageIntent({
  text,
  mode,
  attachments,
  editingImage,
  historyMessages,
}: {
  text: string;
  mode: ComposerMode;
  attachments: Attachment[];
  editingImage: ChatMessage | null;
  historyMessages: ChatMessage[];
}): ChatImageIntent {
  const trimmed = text.trim();
  const normalized = normalizeForMatch(trimmed);
  const hasAttachedImage = attachments.some((a) => a.kind === 'image' && (a.previewUrl || a.data));

  if (mode === 'image') {
    if (editingImage || hasAttachedImage) {
      return { action: 'edit', source: 'attached' };
    }
    return { action: 'generate' };
  }

  if (!normalized) {
    return { action: 'chat' };
  }

  // 1. If an image is attached, treat ANY request as an edit UNLESS it is a question about the image's content
  // (describe, explain, read, translate, who is this, etc.)
  if (hasAttachedImage) {
    if (VISION_ANALYSIS_WITH_ATTACHMENT_RE.test(normalized)) {
      return { action: 'chat' };
    }
    return { action: 'edit', source: 'attached' };
  }

  if (QUESTION_ABOUT_HOW_RE.test(normalized)) {
    return { action: 'chat' };
  }

  // 2. Natural-language new image generation ("اعمل صورة ...", "ارسم ...")
  // Check explicit generate requests unless user explicitly says to edit a prior image ("غيرلي الصورة", "عدل الصورة")
  const hasPriorImage = findLatestImageInMessages(historyMessages) !== null;
  if (
    hasPriorImage &&
    (EGYPTIAN_FOLLOWUP_EDIT_RE.test(normalized) ||
      (EDIT_ACTION_VERB_RE.test(normalized) && HISTORY_IMAGE_REFERENCE_RE.test(normalized)))
  ) {
    return { action: 'edit', source: 'history' };
  }

  if (GENERATE_IMAGE_PHRASE_RE.test(normalized)) {
    return { action: 'generate' };
  }

  return { action: 'chat' };
}

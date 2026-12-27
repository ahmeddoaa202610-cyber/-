import type { Attachment, ChatMessage, ComposerMode } from '../types';

export type ChatImageIntent =
  | { action: 'edit'; source: 'attached' | 'history' }
  | { action: 'generate' }
  | { action: 'chat' };

const QUESTION_ABOUT_HOW_RE =
  /^(?:\s)*(?:ازاي|إزاي|كيف|ما\s+هو|ما\s+هي|ليه|لماذا|هل\s+يمكن|how\s+(?:to|do|can)|what\s+is|why\b)/i;

const VISION_ANALYSIS_WITH_ATTACHMENT_RE =
  /(?:ايه\s+(?:اللي\s+)?في\s+الصور|إيه\s+(?:اللي\s+)?في\s+الصور|ما\s+(?:هذا|هذه|في\s+الصورة)|اشرح|اوصف|وصف\s+الصور|حلل|اقر[أا]|استخرج|ترجم|كم\s+عدد|مين\s+ده|مين\s+دي|what(?:'s|\s+is)\s+(?:in|this)|describe|explain|analyze|read\s+(?:the\s+)?text|ocr|transcribe|translate|identify)/i;

const EDIT_ACTION_VERB_RE =
  /(?:^|\s)(?:[أا]?غي[ّي]?ر(?:ها|ه|ي|وا)?|تغيير|تغير|[أا]?عد[ّي]?ل(?:ها|ه|ي|وا)?|تعديل|بد[ّي]?ل(?:ها|ه|ي)?|شيل(?:ها|ه)?|احذف(?:ها|ه)?|امسح(?:ها|ه)?|حط(?:ها|ه)?|[أا]ضف|اضف|ضيف(?:ها|ه)?|زو[ّو]?د|قل[ّي]?ل|كب[ّي]?ر|صغ[ّي]?ر|حو[ّو]?ل(?:ها|ه)?|خل[ّي]?ي(?:ها|ه)?|اعمل(?:ها|ه)|اجعل(?:ها|ه)?|لو[ّو]?ن(?:ها|ه)?|ظب[ّي]?ط(?:ها|ه)?|حس[ّي]?ن(?:ها|ه)?|افتح|غم[ّي]?ق|edit|change|modify|replace|remove|delete|add|put|make\s+(?:it|this|the)|turn\s+(?:it|this)\s+into|transform|recolor|retouch|fix|crop|enhance|adjust|blur|brighten|darken)(?:\s|$)/i;

const HISTORY_IMAGE_REFERENCE_RE =
  /(?:الصورة|الصوره|عليها|فيها|اللي\s+فاتت|الأخيرة|الاخيرة|تاني|مرة\s+تانية|image|photo|picture|it|again)/i;

const GENERATE_IMAGE_PHRASE_RE =
  /(?:اعمل(?:لي|ي)?\s+صور[ةه]|اصنع(?:لي|ي)?\s+صور[ةه]|انشئ\s+صور[ةه]|أنشئ\s+صور[ةه]|ول[ّي]?د(?:لي|ي)?\s+صور[ةه]|ارسم(?:لي|ي)?|صم[ّي]?م(?:لي|ي)?\s+صور[ةه]|تخيل\s+صور[ةه]|عايز\s+صور[ةه]|عاوز\s+صور[ةه]|ممكن\s+(?:تعمل(?:لي|ي)?\s+)?صور[ةه]|هات\s+صور[ةه]|صور[ةه]\s+(?:لـ|ل|عن|في)|generate\s+(?:an?\s+)?(?:image|picture|photo|art)|create\s+(?:an?\s+)?(?:image|picture|photo|illustration)|draw\s+(?:me\s+)?(?:an?\s+)?|make\s+(?:me\s+)?(?:an?\s+)?(?:image|picture|photo)|paint\s+(?:me\s+)?(?:an?\s+)?)/i;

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
  const hasAttachedImage = attachments.some((a) => a.kind === 'image' && (a.previewUrl || a.data));

  if (mode === 'image') {
    if (editingImage || hasAttachedImage) {
      return { action: 'edit', source: 'attached' };
    }
    return { action: 'generate' };
  }

  if (!trimmed) {
    return { action: 'chat' };
  }

  // 1. User attached an image in normal chat and asked to change/edit it
  if (hasAttachedImage) {
    if (VISION_ANALYSIS_WITH_ATTACHMENT_RE.test(trimmed) && !EDIT_ACTION_VERB_RE.test(trimmed)) {
      return { action: 'chat' };
    }
    if (EDIT_ACTION_VERB_RE.test(trimmed)) {
      return { action: 'edit', source: 'attached' };
    }
    return { action: 'chat' };
  }

  if (QUESTION_ABOUT_HOW_RE.test(trimmed)) {
    return { action: 'chat' };
  }

  // 2. Sequential edit on the latest image in the conversation via natural language
  const hasPriorImage = findLatestImageInMessages(historyMessages) !== null;
  if (hasPriorImage && EDIT_ACTION_VERB_RE.test(trimmed) && HISTORY_IMAGE_REFERENCE_RE.test(trimmed)) {
    return { action: 'edit', source: 'history' };
  }

  // 3. Natural-language image generation request ("اعمل صورة ...", "ارسم ...", etc.)
  if (GENERATE_IMAGE_PHRASE_RE.test(trimmed)) {
    return { action: 'generate' };
  }

  return { action: 'chat' };
}

export type VideoCommand =
  | { type: 'search'; query: string }
  | { type: 'none' };

const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670\u0640]/g;

function normalizeText(raw: string): string {
  return raw
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[.,،!؟?;:"'()\[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const AR_VIDEO_COMMAND_RE =
  /^(?:من\s+فضلك\s+|لو\s+سمحت\s+|ممكن\s+|عايز\s+|عاوز\s+|ابعتلي\s+)?(?:هات|هاتلي|شغل|شغلي|شغللي|ابحث\s+عن|دور\s+على|اعرض|وريني|جيب|جيبلي)\s+(?:لي\s+|لنا\s+)?(?:ال)?(?:فيديو(?:هات)?|مقطع\s+فيديو|كليب\s+فيديو)\s+(?:عن\s+|لـ\s*|ل\s+|بتاع\s+)?(.+)$/;

const EN_VIDEO_COMMAND_RE =
  /^(?:please\s+)?(?:find|search|get|show|fetch|play|watch)\s+(?:me\s+)?(?:a\s+|the\s+|some\s+)?(?:videos?|video\s+clips?|clips?)\s+(?:of\s+|about\s+|for\s+|on\s+)?(.+)$/i;

export function parseVideoCommand(rawText: string): VideoCommand {
  const trimmed = rawText.trim();
  if (!trimmed) return { type: 'none' };

  const cleanedRaw = trimmed.replace(/[.,،!؟?]+$/g, '').trim();
  const normalized = normalizeText(cleanedRaw);
  if (!normalized) return { type: 'none' };

  // Never intercept image generation/edit prompts
  if (/^(?:اعمل\s+صور[ةه]|انشئ\s+صور[ةه]|ارسم|صمم\s+صور[ةه]|عدل\s+(?:ال)?صور[ةه])/.test(normalized)) {
    return { type: 'none' };
  }

  const arMatch = normalized.match(AR_VIDEO_COMMAND_RE);
  if (arMatch) {
    // Re-extract query cleanly from original text preserving Arabic/English casing/spelling
    const origAr = cleanedRaw
      .replace(ARABIC_DIACRITICS_RE, '')
      .match(
        /^(?:من\s+فضلك\s+|لو\s+سمحت\s+|ممكن\s+|عايز\s+|عاوز\s+|ابعتلي\s+)?(?:هات|هاتلي|شغل|شغلي|شغللي|ابحث\s+عن|دور\s+على|اعرض|وريني|جيب|جيبلي)\s+(?:لي\s+|لى\s+|لنا\s+)?(?:ال)?(?:فيديو(?:هات)?|مقطع\s+فيديو|كليب\s+فيديو)\s+(?:عن\s+|لـ\s*|ل\s+|بتاع\s+)?(.+)$/i
      );
    const query = (origAr?.[1] || arMatch[1]).trim();
    if (query.length >= 2) {
      return { type: 'search', query };
    }
  }

  const enMatch = cleanedRaw.match(EN_VIDEO_COMMAND_RE);
  if (enMatch) {
    const query = enMatch[1].trim();
    if (query.length >= 2) {
      return { type: 'search', query };
    }
  }

  return { type: 'none' };
}

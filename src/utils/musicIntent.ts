export type MusicCommand =
  | { type: 'play'; query: string }
  | { type: 'pause' }
  | { type: 'next' }
  | { type: 'none' };

export interface ParseMusicCommandOptions {
  hasActiveTrack?: boolean;
}

const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670\u0640]/g;

function normalizeForMatch(text: string): string {
  return text
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[.,،!؟?;:"'()\[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const NEXT_EXACT_ACTIVE_RE =
  /^(?:اللي\s+بعد[هها]?|الي\s+بعد[هها]?|اللى\s+بعد[هها]?|التالي(?:ة)?|هات\s+اللي\s+بعد[هها]?|شغل\s+اللي\s+بعد[هها]?|غيرها|هات\s+غيرها|هات\s+تاني|هات\s+اغنية\s+تانية|الاغنية\s+اللي\s+بعدها|المهرجان\s+اللي\s+بعده|next(?:\s+(?:song|track|one))?|skip(?:\s+(?:song|track|this))?)$/;

const NEXT_EXPLICIT_RE =
  /^(?:هات\s+الاغنية\s+اللي\s+بعدها|الاغنية\s+اللي\s+بعدها|شغل\s+اللي\s+بعد[هها]?|المهرجان\s+اللي\s+بعده|next\s+(?:song|track)|skip\s+(?:song|track))$/;

const PAUSE_EXACT_ACTIVE_RE =
  /^(?:وقف|اوقف|ايقاف|اقفل|اسكت|بس|كفاية|كفايه|ستوب|وقف\s+الاغنية|وقف\s+الاغنيه|وقف\s+المهرجان|وقف\s+الموسيقي|وقف\s+المزيكا|اقفل\s+الاغنية|اقفل\s+المهرجان|اقفل\s+المزيكا|stop(?:\s+(?:music|song|track|playing|it))?|pause(?:\s+(?:music|song|track|it))?)$/;

const PAUSE_EXPLICIT_RE =
  /^(?:وقف\s+(?:الاغنية|الاغنيه|المهرجان|الموسيقي|المزيكا)|اقفل\s+(?:الاغنية|الاغنيه|المهرجان|المزيكا)|stop\s+(?:music|song|track)|pause\s+(?:music|song|track))$/;

const NON_MUSIC_PLAY_AR_RE =
  /^(?:دماغك|عقلك|فكر\s+بعمق|المايك|الميكروفون|الصوت|الكاميرا|الإشعارات|الاشعارات|الوضع|الكود|السيرفر|البرنامج|التطبيق|الجهاز|النور|اللمبة|الموتور|التكييف|الغسالة|التلفزيون|(?:ال)?فيديو(?:هات)?|مقطع\s+فيديو|كليب\s+فيديو|كلمات|شرح|ترجمة|معني|تفسير|تحليل)(?=$|\s)/;

const NON_MUSIC_PLAY_EN_RE =
  /^(?:a\s+game|games|chess|football|soccer|basketball|cards|poker|tennis|role|pretend|dumb|hard|around|it\s+cool|with\s+me|videos?|clips?|lyrics|explanation)\b/i;

const INFO_OR_LYRICS_QUERY_RE =
  /(?:^|\s)(?:اشرح|شرح|وضح|توضيح|فسر|تفسير|حلل|تحليل|ترجم|ترجمة|كلمات|معني|تاريخ|معلومات|قصة|احكي|اذكر|مين\s+(?:اللي\s+)?غني|من\s+(?:اللي\s+)?غني|امتي\s+نزل|ليه|لماذا|ازاي|كيف|lyrics|explain|meaning|translate|who\s+sang)(?=$|\s)/i;

const LEADING_VOCATIVE_AR_RE =
  /^(?:(?:من\s+فضلك|لو\s+سمحت|بعد\s+اذنك)\s+)*(?:(?:يا\s+)?(?:احمد(?:\s+ابو\s+النيل)?|ابو\s+النيل|صاحبي|باشا|كابتن|معلم|برنس)\s+)*(?:(?:من\s+فضلك|لو\s+سمحت|بعد\s+اذنك)\s+)*/;

const AR_REQUEST_INTENT_PREFIX =
  '(?:(?:ممكن|تقدر|ينفع)\\s+)?(?:(?:عايز|عاوز|نفسي|محتاج|حابب)\\s+(?:اسمع\\s+|تسمعني\\s+|تشغل(?:لي|ي)?\\s+|تبعت(?:لي)?\\s+|تجيب(?:لي)?\\s+|في\\s+)?|(?:(?:عايز|عاوز|نفسي|محتاج|حابب)\\s+(?:اسمع\\s+|تسمعني\\s+)?)?(?:شغل|تشغل|شغلي|تشغلي|شغللي|تشغللي|سمعني|تسمعني|سمعنا|اسمع|هات|هاتلي|هاتلنا|ابعت|ابعتلي|ابعتلنا|بعتلي|جيب|جيبلي|حط|حطلي|دور(?:لي)?\\s+علي)\\s+)';

const EXPLICIT_AR_MUSIC_RE = new RegExp(
  `^${AR_REQUEST_INTENT_PREFIX}(?:(?:لي|ليا|لنا)\\s+)?(اغنية|اغنيه|اغاني|الاغاني|مهرجان|مهرجانات|المهرجانات|تراك|تراكات|موسيقي|مزيكا|انشودة|اناشيد|سورة|تلاوة|كليب)(?:\\s+(.+))?$`
);

const BARE_AR_PLAY_RE =
  /^(?:(?:ممكن|تقدر|ينفع)\s+)?(?:شغل|تشغل|شغلي|تشغلي|شغللي|تشغللي|سمعني|تسمعني|سمعنا)\s+(?:لي\s+|ليا\s+|لنا\s+)?(.+)$/;

const EXPLICIT_EN_PLAY_RE =
  /^(?:please\s+)?(?:play|put\s+on)\s+(?:the\s+|a\s+)?(?:(song|track|music|mahragan)\s+)?(.+)$/i;

const KEEP_CATEGORY_PREFIXES = new Set([
  'مهرجان',
  'مهرجانات',
  'المهرجانات',
  'موسيقي',
  'مزيكا',
  'انشودة',
  'اناشيد',
  'سورة',
  'تلاوة',
]);

function getDefaultQueryForCategory(categoryNorm: string): string {
  if (
    categoryNorm === 'مهرجان' ||
    categoryNorm === 'مهرجانات' ||
    categoryNorm === 'المهرجانات'
  ) {
    return 'أحدث مهرجانات';
  }
  if (categoryNorm === 'تراك' || categoryNorm === 'تراكات') {
    return 'أحدث تراكات';
  }
  if (categoryNorm === 'موسيقي' || categoryNorm === 'مزيكا') {
    return 'أحدث موسيقى';
  }
  if (categoryNorm === 'انشودة' || categoryNorm === 'اناشيد') {
    return 'أحدث أناشيد';
  }
  if (categoryNorm === 'سورة' || categoryNorm === 'تلاوة') {
    return 'تلاوة قرآن كريم';
  }
  return 'أحدث أغاني';
}

function stripLeadingVocativeRaw(raw: string): string {
  let out = raw.trim();
  const vocativeRawRe =
    /^(?:(?:من\s+فضلك|لو\s+سمحت|بعد\s+[إا]ذنك)[،,\s]+)*(?:(?:يا\s+)?(?:[أا]حمد(?:\s+[أا]بو\s+النيل)?|[أا]بو\s+النيل|صاحبي|باشا|كابتن|معلم|برنس)[،,\s]+)*(?:(?:من\s+فضلك|لو\s+سمحت|بعد\s+[إا]ذنك)[،,\s]+)*/i;
  out = out.replace(vocativeRawRe, '').trim();
  return out;
}

export function parseMusicCommand(
  rawText: string,
  options: ParseMusicCommandOptions = {}
): MusicCommand {
  const trimmed = rawText.trim();
  if (!trimmed) return { type: 'none' };

  const normalizedFull = normalizeForMatch(trimmed);
  if (!normalizedFull) return { type: 'none' };

  // Never treat image generation/editing intents as music commands
  if (/^(?:اعمل\s+صور[ةه]|انشئ\s+صور[ةه]|ارسم|صمم\s+صور[ةه]|عدل\s+(?:ال)?صور[ةه]|غير\s+في\s+الصور[ةه])/i.test(normalizedFull)) {
    return { type: 'none' };
  }

  // Strip optional vocatives like "يا أحمد ..." or "لو سمحت ..."
  const normalized = normalizedFull.replace(LEADING_VOCATIVE_AR_RE, '').trim();
  if (!normalized) return { type: 'none' };

  if (options.hasActiveTrack) {
    if (NEXT_EXACT_ACTIVE_RE.test(normalized)) {
      return { type: 'next' };
    }
    if (PAUSE_EXACT_ACTIVE_RE.test(normalized)) {
      return { type: 'pause' };
    }
  } else {
    if (NEXT_EXPLICIT_RE.test(normalized)) {
      return { type: 'next' };
    }
    if (PAUSE_EXPLICIT_RE.test(normalized)) {
      return { type: 'pause' };
    }
  }

  // Never hijack informational/lyrics/explanation questions like "اشرح لي كلمات المهرجان"
  if (INFO_OR_LYRICS_QUERY_RE.test(normalized)) {
    return { type: 'none' };
  }

  // Strip trailing punctuation and leading vocatives from original trimmed text to preserve natural Arabic spelling
  const cleanedRaw = stripLeadingVocativeRaw(trimmed.replace(/[.,،!؟?]+$/g, '').trim());
  const normalizedClean = normalizeForMatch(cleanedRaw);

  // Explicit Arabic music/mahragan command (with or without title)
  const explicitAr = normalizedClean.match(EXPLICIT_AR_MUSIC_RE);
  if (explicitAr) {
    const category = explicitAr[1];
    const queryNorm = (explicitAr[2] || '').trim();

    if (!queryNorm) {
      return { type: 'play', query: getDefaultQueryForCategory(category) };
    }

    if (queryNorm.length >= 2 && !NON_MUSIC_PLAY_AR_RE.test(queryNorm)) {
      const origMatch = cleanedRaw
        .replace(ARABIC_DIACRITICS_RE, '')
        .match(
          /^(?:(?:ممكن|تقدر|ينفع)\s+)?(?:(?:عايز|عاوز|نفسي|محتاج|حابب)\s+(?:أسمع\s+|اسمع\s+|تسمعني\s+|تشغل(?:لي|ي)?\s+|تبعت(?:لي)?\s+|تجيب(?:لي)?\s+)?)?(?:شغل|تشغل|شغلي|تشغلي|شغللي|تشغللي|سمعني|تسمعني|سمعنا|اسمع|هات|هاتلي|هاتلنا|ابعت|ابعتلي|ابعتلنا|بعتلي|جيب|جيبلي|حط|حطلي|دور(?:لي)?\s+عل[ىي])?\s*(?:لي|لى|ليا|لنا)?\s*(أغنية|اغنية|اغنيه|أغاني|اغاني|الأغاني|الاغاني|مهرجان|مهرجانات|المهرجانات|تراك|تراكات|موسيقى|موسيقي|مزيكا|أنشودة|انشودة|أناشيد|اناشيد|سورة|تلاوة|كليب)(?:\s+(.+))?$/i
        );
      const origCategory = origMatch?.[1] || category;
      const origRest = (origMatch?.[2] || queryNorm).trim();
      const searchQuery = KEEP_CATEGORY_PREFIXES.has(category)
        ? `${category.startsWith('مهرجان') ? 'مهرجان' : origCategory} ${origRest}`.trim()
        : origRest;
      return { type: 'play', query: searchQuery };
    }
  }

  // Bare Arabic "شغّل <artist/song>" / "يا أحمد شغل <artist/song>" without category word
  const bareAr = normalizedClean.match(BARE_AR_PLAY_RE);
  if (bareAr) {
    const restNorm = bareAr[1].trim();
    if (restNorm.length >= 2 && !NON_MUSIC_PLAY_AR_RE.test(restNorm)) {
      const origBare = cleanedRaw
        .replace(ARABIC_DIACRITICS_RE, '')
        .match(
          /^(?:(?:ممكن|تقدر|ينفع)\s+)?(?:شغل|تشغل|شغلي|تشغلي|شغللي|تشغللي|سمعني|تسمعني|سمعنا)\s+(?:لي|لى|ليا|لنا\s+)?(.+)$/i
        );
      const query = (origBare?.[1] || restNorm).trim();
      if (query.length >= 2) {
        return { type: 'play', query };
      }
    }
  }

  // English explicit: "play song ...", "play مهرجان ..."
  const enMatch = cleanedRaw.match(EXPLICIT_EN_PLAY_RE);
  if (enMatch) {
    const enCategory = enMatch[1]?.toLowerCase() || '';
    const rest = enMatch[2].trim();
    if (rest.length >= 2 && !NON_MUSIC_PLAY_EN_RE.test(rest)) {
      const query = enCategory === 'mahragan' ? `مهرجان ${rest}` : rest;
      return { type: 'play', query };
    }
  }

  return { type: 'none' };
}

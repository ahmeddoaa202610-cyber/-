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
  /^(?:دماغك|عقلك|فكر\s+بعمق|المايك|الميكروفون|الصوت|الكاميرا|الإشعارات|الاشعارات|الوضع|الكود|السيرفر|البرنامج|التطبيق|الجهاز|النور|(?:ال)?فيديو(?:هات)?|مقطع\s+فيديو|كليب\s+فيديو)(?=$|\s)/;

const NON_MUSIC_PLAY_EN_RE =
  /^(?:a\s+game|games|chess|football|soccer|basketball|cards|poker|tennis|role|pretend|dumb|hard|around|it\s+cool|with\s+me|videos?|clips?)\b/i;

const EXPLICIT_AR_MUSIC_RE =
  /^(?:من\s+فضلك\s+|لو\s+سمحت\s+|ممكن\s+|عايز\s+اسمع\s+|عاوز\s+اسمع\s+)?(?:شغل|شغلي|شغللي|سمعني|سمعنا|اسمع|هات|هاتلي)\s+(?:لي\s+|لنا\s+)?(اغنية|اغنيه|مهرجان|تراك|موسيقي|مزيكا|انشودة|سورة|تلاوة|كليب)\s+(.+)$/;

const BARE_AR_PLAY_RE =
  /^(?:ممكن\s+|لو\s+سمحت\s+)?(?:شغل|شغلي|شغللي|سمعني|سمعنا)\s+(?:لي\s+)?(.+)$/;

const EXPLICIT_EN_PLAY_RE =
  /^(?:please\s+)?(?:play|put\s+on)\s+(?:the\s+|a\s+)?(?:(song|track|music|mahragan)\s+)?(.+)$/i;

const KEEP_CATEGORY_PREFIXES = new Set(['مهرجان', 'موسيقي', 'مزيكا', 'انشودة', 'سورة', 'تلاوة']);

export function parseMusicCommand(
  rawText: string,
  options: ParseMusicCommandOptions = {}
): MusicCommand {
  const trimmed = rawText.trim();
  if (!trimmed) return { type: 'none' };

  const normalized = normalizeForMatch(trimmed);
  if (!normalized) return { type: 'none' };

  // Never treat image generation/editing intents as music commands
  if (/^(?:اعمل\s+صور[ةه]|انشئ\s+صور[ةه]|ارسم|صمم\s+صور[ةه]|عدل\s+(?:ال)?صور[ةه]|غير\s+في\s+الصورة)/i.test(normalized)) {
    return { type: 'none' };
  }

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

  // Strip trailing punctuation from original trimmed text to preserve natural casing/Arabic spelling for query
  const cleanedRaw = trimmed.replace(/[.,،!؟?]+$/g, '').trim();

  // Explicit Arabic: "شغّل أغنية ..." / "شغل مهرجان ..."
  const explicitAr = normalizeForMatch(cleanedRaw).match(EXPLICIT_AR_MUSIC_RE);
  if (explicitAr) {
    const category = explicitAr[1];
    const queryNorm = explicitAr[2].trim();
    if (queryNorm.length >= 2) {
      // Extract clean segment from original text after the category keyword when possible
      const origMatch = cleanedRaw
        .replace(ARABIC_DIACRITICS_RE, '')
        .match(
          /^(?:من\s+فضلك\s+|لو\s+سمحت\s+|ممكن\s+|عايز\s+أسمع\s+|عاوز\s+أسمع\s+|عايز\s+اسمع\s+|عاوز\s+اسمع\s+)?(?:شغل|شغلي|شغللي|سمعني|سمعنا|اسمع|هات|هاتلي)\s+(?:لي\s+|لى\s+|لنا\s+)?(أغنية|اغنية|اغنيه|مهرجان|تراك|موسيقى|موسيقي|مزيكا|أنشودة|انشودة|سورة|تلاوة|كليب)\s+(.+)$/i
        );
      const origCategory = origMatch?.[1] || category;
      const origRest = (origMatch?.[2] || queryNorm).trim();
      const searchQuery = KEEP_CATEGORY_PREFIXES.has(category)
        ? `${origCategory} ${origRest}`.trim()
        : origRest;
      return { type: 'play', query: searchQuery };
    }
  }

  // Bare Arabic "شغّل <artist/song>" without category word
  const bareAr = normalizeForMatch(cleanedRaw).match(BARE_AR_PLAY_RE);
  if (bareAr) {
    const restNorm = bareAr[1].trim();
    if (restNorm.length >= 2 && !NON_MUSIC_PLAY_AR_RE.test(restNorm)) {
      const origBare = cleanedRaw
        .replace(ARABIC_DIACRITICS_RE, '')
        .match(/^(?:ممكن\s+|لو\s+سمحت\s+)?(?:شغل|شغلي|شغللي|سمعني|سمعنا)\s+(?:لي\s+|لى\s+)?(.+)$/i);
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

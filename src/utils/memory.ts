export interface UserMemory {
  userName: string | null;
  lastTopic: string | null;
  lastSummary: string | null;
  preferences: string[];
  updatedAt: number;
}

export const MEMORY_STORAGE_KEY = 'aan_ai_memory_v1';
const MAX_PREFERENCES = 12;

export const EMPTY_MEMORY: UserMemory = {
  userName: null,
  lastTopic: null,
  lastSummary: null,
  preferences: [],
  updatedAt: 0,
};

const SENSITIVE_PATTERNS: RegExp[] = [
  /كلمة\s*(?:ال)?سر/i,
  /كلمة\s*(?:ال)?مرور/i,
  /الباسورد/i,
  /باسوورد/i,
  /رمز\s*(?:ال)?تحقق/i,
  /كود\s*(?:ال)?تحقق/i,
  /الرقم\s*القومي/i,
  /بطاقة\s*(?:ائتمان|بنكية|دفع)/i,
  /رقم\s*(?:ال)?بطاقة/i,
  /رقم\s*(?:ال)?فيزا/i,
  /password/i,
  /passcode/i,
  /\bpin\s*code\b/i,
  /\bapi[\s_-]*key\b/i,
  /\bsecret[\s_-]*key\b/i,
  /\baccess[\s_-]*token\b/i,
  /\bcvv\b/i,
  /\botp\b/i,
  /\bssn\b/i,
  /\b\d{13,19}\b/, // Credit card / long sensitive digit sequences
];

const GREETING_ONLY_RE =
  /^(?:أهلا|اهلا|أهلاً|اهلاً|مرحبا|مرحباً|السلام\s*عليكم|هاي|هلو|هلا|ازيك|إزيك|عامل\s*ايه|عامل\s*إيه|صباح\s*الخير|مساء\s*الخير|hi|hello|hey|good\s*(?:morning|evening|afternoon)|thanks|thank\s*you|شكرا|شكراً|تمام|أوك|اوك|ok|okay|yes|no|نعم|لا)[\s!.؟?❤️]*$/i;

const META_IDENTITY_RE =
  /(?:مين\s*(?:اللي\s*)?(?:عملك|صممك|طورك|مطورك|صاحب\s*التطبيق)|من\s*(?:المطور|مطورك|صاحب\s*التطبيق)|who\s*(?:made|created|built|developed)\s*you)/i;

export function containsSensitiveInfo(text: string): boolean {
  if (!text) return false;
  return SENSITIVE_PATTERNS.some((re) => re.test(text));
}

function cleanNameCandidate(raw: string): string | null {
  const cleaned = raw
    .replace(/[،,.;:!؟?"'()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;

  // Reject overly long phrases or sensitive strings
  const words = cleaned.split(' ').slice(0, 2);
  const candidate = words.join(' ').trim();
  if (candidate.length < 2 || candidate.length > 28) return null;

  const stopNames = new Set([
    'إيه',
    'ايه',
    'مين',
    'أحمد أبو النيل',
    'احمد ابو النيل',
    'what',
    'who',
    'here',
    'not',
    'no',
  ]);
  if (stopNames.has(candidate.toLowerCase())) return null;
  if (containsSensitiveInfo(candidate)) return null;
  if (/\d/.test(candidate)) return null;
  return candidate;
}

/**
 * Extracts user's name from natural Arabic (Egyptian/MSA) or English introductions & corrections.
 */
export function extractNameFromText(text: string): string | null {
  const input = text.trim();
  if (!input || containsSensitiveInfo(input)) return null;

  const arabicPatterns = [
    /(?:اسمي\s+(?:بقى|أصبح|صار|هو|هي)\s+|صحح\s+اسمي\s+(?:لـ?|إلى|الى)\s+|غير\s+اسمي\s+(?:لـ?|إلى|الى)\s+)([\u0600-\u06FFa-zA-Z]{2,20}(?:\s+[\u0600-\u06FFa-zA-Z]{2,20})?)/i,
    /(?:^|[\s،,.])(?:اسمي|إسمي|انا\s+اسمي|أنا\s+اسمي|ناديني(?:\s+يا)?|ممكن\s+تناديني(?:\s+يا)?)\s+([\u0600-\u06FFa-zA-Z]{2,20})/i,
  ];

  for (const re of arabicPatterns) {
    const match = input.match(re);
    if (match?.[1]) {
      return cleanNameCandidate(match[1]);
    }
  }

  const englishPatterns = [
    /(?:my\s+name\s+is|call\s+me|change\s+my\s+name\s+to)\s+([a-zA-Z]{2,20})/i,
    /\bi'?m\s+([A-Z][a-zA-Z]{1,19})\b/,
  ];

  for (const re of englishPatterns) {
    const match = input.match(re);
    if (match?.[1]) {
      return cleanNameCandidate(match[1]);
    }
  }

  return null;
}

/**
 * Extracts concise, non-sensitive preferences & personal facts the user chooses to share.
 */
export function extractPreferencesFromText(text: string): string[] {
  const input = text.trim();
  if (!input || containsSensitiveInfo(input)) return [];

  const found: string[] = [];
  const patterns: Array<{ re: RegExp; prefix: string }> = [
    { re: /(?:بحب|بفضل|أحب|أفضل|افضل)\s+([^.!؟?\n،,]{3,65})/i, prefix: 'يفضّل ' },
    { re: /(?:بدرس|أدرس|ادرس|في\s+كلية|طالب\s+في|طالبة\s+في)\s+([^.!؟?\n،,]{3,65})/i, prefix: 'الدراسة: ' },
    { re: /(?:بشتغل|أعمل|اعمل|شغال)\s+([^.!؟?\n،,]{3,65})/i, prefix: 'العمل: ' },
    { re: /(?:ساكن\s+في|عايش\s+في|أعيش\s+في|من\s+محافظة)\s+([^.!؟?\n،,]{3,45})/i, prefix: 'المكان: ' },
    { re: /\bi\s+(?:prefer|like|love)\s+([^.!?\n,]{3,65})/i, prefix: 'Prefers ' },
    { re: /\bi\s+(?:study|work\s+as|live\s+in)\s+([^.!?\n,]{3,65})/i, prefix: '' },
  ];

  for (const { re, prefix } of patterns) {
    const match = input.match(re);
    if (match?.[1]) {
      const value = match[1].replace(/\s+/g, ' ').trim();
      if (value.length >= 3 && !containsSensitiveInfo(value)) {
        found.push(`${prefix}${value}`.trim());
      }
    }
  }

  return found;
}

/**
 * Derives a short topic summary from a meaningful user prompt (skipping simple greetings or identity questions).
 */
export function deriveTopicFromMessage(text: string): string | null {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 6) return null;
  if (containsSensitiveInfo(cleaned)) return null;
  if (GREETING_ONLY_RE.test(cleaned)) return null;
  if (META_IDENTITY_RE.test(cleaned)) return null;

  // Skip pure name introductions with nothing else
  if (/^(?:اسمي|إسمي|أنا\s+اسمي|انا\s+اسمي|my\s+name\s+is|call\s+me)\s+\S+(?:\s+\S+)?[.!؟?]*$/i.test(cleaned)) {
    return null;
  }

  if (cleaned.length <= 64) return cleaned;
  return `${cleaned.slice(0, 64).trim()}...`;
}

export function updateMemoryFromUserTurn(
  current: UserMemory,
  userText: string,
  now = Date.now()
): UserMemory {
  const text = userText.trim();
  if (!text) return current;

  let changed = false;
  let userName = current.userName;
  let lastTopic = current.lastTopic;
  let lastSummary = current.lastSummary;
  const preferences = [...current.preferences];

  const extractedName = extractNameFromText(text);
  if (extractedName && extractedName !== userName) {
    userName = extractedName;
    changed = true;
  }

  const newPrefs = extractPreferencesFromText(text);
  for (const pref of newPrefs) {
    const normalized = pref.toLowerCase();
    if (!preferences.some((p) => p.toLowerCase() === normalized)) {
      preferences.unshift(pref);
      changed = true;
    }
  }

  const topic = deriveTopicFromMessage(text);
  if (topic) {
    lastTopic = topic;
    lastSummary = text.length > 180 ? `${text.slice(0, 180).trim()}...` : text;
    changed = true;
  }

  if (!changed) return current;

  return {
    userName,
    lastTopic,
    lastSummary,
    preferences: preferences.slice(0, MAX_PREFERENCES),
    updatedAt: now,
  };
}

export function sanitizeMemoryForServer(memory: UserMemory | null | undefined): UserMemory | null {
  if (!memory) return null;
  const userName =
    memory.userName && !containsSensitiveInfo(memory.userName) && !/\d/.test(memory.userName)
      ? memory.userName.slice(0, 40)
      : null;
  const lastTopic = memory.lastTopic && !containsSensitiveInfo(memory.lastTopic) ? memory.lastTopic.slice(0, 120) : null;
  const lastSummary =
    memory.lastSummary && !containsSensitiveInfo(memory.lastSummary) ? memory.lastSummary.slice(0, 240) : null;
  const preferences = Array.isArray(memory.preferences)
    ? memory.preferences
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0 && !containsSensitiveInfo(p))
        .slice(0, MAX_PREFERENCES)
        .map((p) => p.slice(0, 100))
    : [];

  if (!userName && !lastTopic && !lastSummary && preferences.length === 0) {
    return null;
  }

  return {
    userName,
    lastTopic,
    lastSummary,
    preferences,
    updatedAt: Number(memory.updatedAt) || 0,
  };
}

export function buildMemoryPromptBlock(memory: UserMemory | null | undefined, language: 'ar' | 'en'): string {
  const safe = sanitizeMemoryForServer(memory);
  if (!safe) return '';

  const lines: string[] = [];
  if (language === 'ar') {
    lines.push('ذاكرة طويلة المدى عن المستخدم (استخدمها بلطف وطبيعية دون تغيير هويتك أبداً):');
    if (safe.userName) lines.push(`- اسم المستخدم: ${safe.userName} (نادِه باسمه بود وطبيعية).`);
    if (safe.lastTopic) lines.push(`- آخر موضوع دار بينكما في الجلسة السابقة: ${safe.lastTopic}`);
    if (safe.lastSummary && safe.lastSummary !== safe.lastTopic) {
      lines.push(`- ملخص مختصر: ${safe.lastSummary}`);
    }
    if (safe.preferences.length > 0) {
      lines.push(`- معلومات وتفضيلات شاركها المستخدم: ${safe.preferences.join(' | ')}`);
    }
    lines.push('- لو سألك المستخدم كنا بنتكلم عن إيه، أو رحبت به في بداية جلسة جديدة، اذكر آخر موضوع بوضوح واقترح تكملة الحديث من حيث توقفتم.');
  } else {
    lines.push('Long-term user memory (use naturally without ever changing your own identity):');
    if (safe.userName) lines.push(`- User name: ${safe.userName} (address them warmly by name).`);
    if (safe.lastTopic) lines.push(`- Previous session topic: ${safe.lastTopic}`);
    if (safe.lastSummary && safe.lastSummary !== safe.lastTopic) {
      lines.push(`- Brief summary: ${safe.lastSummary}`);
    }
    if (safe.preferences.length > 0) {
      lines.push(`- User preferences/facts: ${safe.preferences.join(' | ')}`);
    }
    lines.push('- If the user asks what you talked about or starts a fresh session, reference the previous topic naturally and offer to continue.');
  }

  return lines.join('\n');
}

export function buildWelcomeBackSubtitle(
  memory: UserMemory | null | undefined,
  language: 'ar' | 'en'
): string | null {
  const safe = sanitizeMemoryForServer(memory);
  if (!safe) return null;

  if (language === 'ar') {
    if (safe.userName && safe.lastTopic) {
      return `أهلاً يا ${safe.userName}، آخر مرة كنا بنتكلم عن «${safe.lastTopic}»، تحب نكمل من حيث توقفنا؟`;
    }
    if (safe.userName) {
      return `أهلاً يا ${safe.userName}، منورني تاني! تحب نتكلم في إيه النهارده؟`;
    }
    if (safe.lastTopic) {
      return `أهلاً بيك تاني! آخر مرة كنا بنتكلم عن «${safe.lastTopic}»، تحب نكمل من حيث توقفنا؟`;
    }
    return null;
  }

  if (safe.userName && safe.lastTopic) {
    return `Welcome back, ${safe.userName}! Last time we talked about "${safe.lastTopic}". Would you like to continue?`;
  }
  if (safe.userName) {
    return `Welcome back, ${safe.userName}! What would you like to talk about today?`;
  }
  if (safe.lastTopic) {
    return `Welcome back! Last time we talked about "${safe.lastTopic}". Would you like to continue?`;
  }
  return null;
}

export function loadUserMemory(): UserMemory {
  try {
    const raw = localStorage.getItem(MEMORY_STORAGE_KEY);
    if (!raw) return EMPTY_MEMORY;
    const parsed = JSON.parse(raw) as Partial<UserMemory>;
    const sanitized = sanitizeMemoryForServer({
      userName: parsed.userName ?? null,
      lastTopic: parsed.lastTopic ?? null,
      lastSummary: parsed.lastSummary ?? null,
      preferences: Array.isArray(parsed.preferences) ? parsed.preferences : [],
      updatedAt: Number(parsed.updatedAt) || 0,
    });
    return sanitized ?? EMPTY_MEMORY;
  } catch {
    return EMPTY_MEMORY;
  }
}

export function saveUserMemory(memory: UserMemory): void {
  try {
    const sanitized = sanitizeMemoryForServer(memory);
    if (!sanitized) {
      localStorage.removeItem(MEMORY_STORAGE_KEY);
      return;
    }
    localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearUserMemoryStorage(): void {
  try {
    localStorage.removeItem(MEMORY_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

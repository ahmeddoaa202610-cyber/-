import type {
  AppSettings,
  AssistantPersonality,
  ChatMessage,
  Conversation,
  ImageAspectRatio,
  Language,
  Theme,
  VoiceEngine,
} from '../types';
import type { UserMemory } from './memory';

// Synchronized verbatim with firebase-blueprint.json & firestore.rules
export const BLUEPRINT_LIMITS = {
  idPattern: /^[a-zA-Z0-9_\-]+$/,
  idMax: 128,
  displayNameMax: 80,
  emailMax: 160,
  geminiVoiceMax: 40,
  customInstructionMax: 2000,
  speechRateMin: 0.6,
  speechRateMax: 1.8,
  memoryUserNameMax: 60,
  memoryLastTopicMax: 140,
  memoryLastSummaryMax: 300,
  memoryPreferencesMaxCount: 12,
  memoryPreferenceItemMax: 120,
  conversationTitleMax: 120,
  messageContentMax: 40000,
  attachmentNamesMaxCount: 10,
  attachmentNameMax: 160,
  imageUrlMax: 500000,
  imageMimeTypeMax: 80,
  imagePromptMax: 2000,
} as const;

const VALID_LANGUAGES = new Set<Language>(['ar', 'en']);
const VALID_THEMES = new Set<Theme>(['dark', 'light']);
const VALID_ENGINES = new Set<VoiceEngine>(['gemini', 'browser']);
const VALID_PERSONALITIES = new Set<AssistantPersonality>([
  'friendly',
  'formal',
  'concise',
  'creative',
]);
const VALID_ASPECT_RATIOS = new Set<string>(['1:1', '16:9', '9:16', '4:3', '3:4', '']);

export function isValidFirestoreId(id: string): boolean {
  return (
    typeof id === 'string' &&
    id.length >= 1 &&
    id.length <= BLUEPRINT_LIMITS.idMax &&
    BLUEPRINT_LIMITS.idPattern.test(id)
  );
}

export function sanitizeFirestoreId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, BLUEPRINT_LIMITS.idMax);
  return cleaned || `id_${Date.now()}`;
}

export function clampString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.length > maxLen ? value.slice(0, maxLen) : value;
}

export function buildUserProfileWriteData(
  uid: string,
  settings: AppSettings,
  fallbackEmail = '',
  fallbackDisplayName = ''
) {
  const language: Language = VALID_LANGUAGES.has(settings.language) ? settings.language : 'ar';
  const theme: Theme = VALID_THEMES.has(settings.theme) ? settings.theme : 'dark';
  const voiceEngine: VoiceEngine = VALID_ENGINES.has(settings.voiceEngine)
    ? settings.voiceEngine
    : 'gemini';
  const assistantPersonality: AssistantPersonality = VALID_PERSONALITIES.has(
    settings.assistantPersonality
  )
    ? settings.assistantPersonality
    : 'friendly';

  const rawRate = Number(settings.speechRate);
  const speechRate = Number.isFinite(rawRate)
    ? Math.min(
        BLUEPRINT_LIMITS.speechRateMax,
        Math.max(BLUEPRINT_LIMITS.speechRateMin, Number(rawRate.toFixed(2)))
      )
    : 1;

  return {
    uid: sanitizeFirestoreId(uid),
    displayName: clampString(
      (settings.displayName || fallbackDisplayName).trim(),
      BLUEPRINT_LIMITS.displayNameMax
    ),
    email: clampString(
      (settings.email || fallbackEmail).trim(),
      BLUEPRINT_LIMITS.emailMax
    ),
    language,
    theme,
    speechRate,
    autoSpeak: Boolean(settings.autoSpeak),
    voiceEngine,
    geminiVoice: clampString(
      settings.geminiVoice || 'ar-eg-concierge-1',
      BLUEPRINT_LIMITS.geminiVoiceMax
    ),
    customInstruction: clampString(
      settings.customInstruction || '',
      BLUEPRINT_LIMITS.customInstructionMax
    ),
    assistantPersonality,
    memoryEnabled: Boolean(settings.memoryEnabled),
    notificationsEnabled: Boolean(settings.notificationsEnabled),
    soundEffectsEnabled: Boolean(settings.soundEffectsEnabled),
    saveChatHistory: Boolean(settings.saveChatHistory),
  };
}

export function buildUserMemoryWriteData(uid: string, memory: UserMemory) {
  const prefs = Array.isArray(memory.preferences)
    ? memory.preferences
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        .slice(0, BLUEPRINT_LIMITS.memoryPreferencesMaxCount)
        .map((p) => clampString(p.trim(), BLUEPRINT_LIMITS.memoryPreferenceItemMax))
    : [];

  return {
    ownerId: sanitizeFirestoreId(uid),
    userName: clampString(memory.userName || '', BLUEPRINT_LIMITS.memoryUserNameMax),
    lastTopic: clampString(memory.lastTopic || '', BLUEPRINT_LIMITS.memoryLastTopicMax),
    lastSummary: clampString(memory.lastSummary || '', BLUEPRINT_LIMITS.memoryLastSummaryMax),
    preferences: prefs,
  };
}

export function buildConversationWriteData(uid: string, conv: Conversation) {
  const convId = sanitizeFirestoreId(conv.id);
  const title = clampString(
    conv.title?.trim() || 'محادثة جديدة',
    BLUEPRINT_LIMITS.conversationTitleMax
  );
  const createdAtMs = Number(conv.createdAt) > 0 ? Number(conv.createdAt) : Date.now();
  const updatedAtMs = Number(conv.updatedAt) > 0 ? Number(conv.updatedAt) : createdAtMs;

  return {
    ownerId: sanitizeFirestoreId(uid),
    id: convId,
    title: title || 'محادثة جديدة',
    createdAtMs,
    updatedAtMs,
  };
}

export function buildChatMessageWriteData(
  uid: string,
  conversationId: string,
  msg: ChatMessage
) {
  const convId = sanitizeFirestoreId(conversationId);
  const msgId = sanitizeFirestoreId(msg.id);
  const role: 'user' | 'assistant' = msg.role === 'user' ? 'user' : 'assistant';
  const type: 'text' | 'image' = msg.type === 'image' ? 'image' : 'text';

  const attachmentNames = Array.isArray(msg.attachments)
    ? msg.attachments
        .map((att) => clampString(att.name || 'file', BLUEPRINT_LIMITS.attachmentNameMax))
        .filter(Boolean)
        .slice(0, BLUEPRINT_LIMITS.attachmentNamesMaxCount)
    : [];

  const rawImageUrl = typeof msg.imageUrl === 'string' ? msg.imageUrl : '';
  const imageUrl =
    rawImageUrl.length <= BLUEPRINT_LIMITS.imageUrlMax ? rawImageUrl : '';

  const aspectRatio: ImageAspectRatio | '' =
    msg.aspectRatio && VALID_ASPECT_RATIOS.has(msg.aspectRatio) ? msg.aspectRatio : '';

  const feedback: 'like' | 'dislike' | 'none' =
    msg.feedback === 'like' || msg.feedback === 'dislike' ? msg.feedback : 'none';

  return {
    ownerId: sanitizeFirestoreId(uid),
    conversationId: convId,
    id: msgId,
    role,
    type,
    content: clampString(msg.content || '', BLUEPRINT_LIMITS.messageContentMax),
    createdAtMs: Number(msg.createdAt) > 0 ? Number(msg.createdAt) : Date.now(),
    attachmentNames,
    imageUrl,
    imageMimeType: clampString(msg.imageMimeType || '', BLUEPRINT_LIMITS.imageMimeTypeMax),
    imagePrompt: clampString(msg.imagePrompt || '', BLUEPRINT_LIMITS.imagePromptMax),
    aspectRatio,
    error: Boolean(msg.error),
    feedback,
  };
}

export function translateFirebaseAuthError(error: unknown, language: Language = 'ar'): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: string }).code || '')
      : '';
  const message =
    error instanceof Error ? error.message.toLowerCase() : String(error || '').toLowerCase();

  const isAr = language !== 'en';

  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found' ||
    message.includes('invalid-credential')
  ) {
    return isAr
      ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة.'
      : 'Incorrect email or password.';
  }

  if (code === 'auth/invalid-email') {
    return isAr ? 'صيغة البريد الإلكتروني غير صحيحة.' : 'Please enter a valid email address.';
  }

  if (code === 'auth/email-already-in-use') {
    return isAr
      ? 'هذا البريد الإلكتروني مسجّل بالفعل. جرّب تسجيل الدخول.'
      : 'This email is already registered. Try signing in instead.';
  }

  if (code === 'auth/weak-password') {
    return isAr
      ? 'كلمة المرور ضعيفة جداً (يجب أن لا تقل عن 6 أحرف).'
      : 'Password must be at least 6 characters long.';
  }

  if (code === 'auth/too-many-requests') {
    return isAr
      ? 'تم إرسال محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.'
      : 'Too many attempts. Please wait a moment and try again.';
  }

  if (code === 'auth/network-request-failed') {
    return isAr
      ? 'تعذّر الاتصال بالإنترنت. تحقق من الشبكة وأعد المحاولة.'
      : 'Network error. Check your internet connection and try again.';
  }

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return isAr
      ? 'تم إغلاق نافذة تسجيل الدخول بجوجل قبل إكمال العملية.'
      : 'Google sign-in popup was closed before completing.';
  }

  if (code === 'auth/popup-blocked') {
    return isAr
      ? 'المتصفح منع فتح نافذة جوجل. اسمح بالنوافذ المنبثقة ثم حاول مجدداً.'
      : 'Popup was blocked by the browser. Please allow popups and try again.';
  }

  if (code === 'auth/user-disabled') {
    return isAr
      ? 'تم تعطيل هذا الحساب. تواصل مع الدعم الفني.'
      : 'This account has been disabled.';
  }

  if (code === 'auth/operation-not-allowed') {
    return isAr
      ? 'تسجيل الدخول بالإيميل وكلمة المرور غير مفعّل حالياً في إعدادات Firebase (Authentication > Sign-in method > Email/Password).'
      : 'Email/Password sign-in is not enabled yet in Firebase Console (Authentication > Sign-in method > Email/Password).';
  }

  if (code === 'auth/unauthorized-domain') {
    return isAr
      ? 'هذا النطاق غير مضاف في Authorized domains داخل إعدادات Firebase Authentication.'
      : 'This domain is not authorized in Firebase Authentication settings.';
  }

  return isAr
    ? 'حدث خطأ أثناء تسجيل الدخول. حاول مرة أخرى.'
    : 'An authentication error occurred. Please try again.';
}

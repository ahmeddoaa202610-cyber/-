import type { AppSettings, AssistantPersonality, ChatMessage, Conversation, Language } from '../types';

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'ar',
  theme: 'dark',
  speechRate: 1,
  autoSpeak: false,
  voiceEngine: 'gemini',
  geminiVoice: 'ar-eg-concierge-1',
  voicePreset: 'natural',
  voiceProfileV3: true,
  displayName: '',
  email: '',
  accountAvatar: '',
  customInstruction: '',
  assistantPersonality: 'friendly',
  memoryEnabled: true,
  notificationsEnabled: false,
  soundEffectsEnabled: true,
  saveChatHistory: true,
  isSignedOut: true,
};

export function getPersonalityPromptNote(
  personality: AssistantPersonality | undefined,
  language: Language
): string {
  switch (personality) {
    case 'formal':
      return language === 'ar'
        ? 'أسلوب الشخصية المختار: تحدّث بأسلوب رسمي ومهني ومنظم وواضح.'
        : 'Selected personality style: Speak in a formal, professional, well-structured tone.';
    case 'concise':
      return language === 'ar'
        ? 'أسلوب الشخصية المختار: أجب باختصار شديد ومباشر في صلب الموضوع بدون إطالة.'
        : 'Selected personality style: Be very concise and direct without unnecessary elaboration.';
    case 'creative':
      return language === 'ar'
        ? 'أسلوب الشخصية المختار: أجب بأسلوب إبداعي ملهم مع تشبيهات وأفكار مبتكرة.'
        : 'Selected personality style: Respond creatively and inspiringly with vivid ideas.';
    case 'friendly':
    default:
      return '';
  }
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function deriveConversationTitle(text: string, fallback = 'محادثة جديدة'): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  if (cleaned.length <= 42) return cleaned;
  return `${cleaned.slice(0, 42).trim()}...`;
}

export function createConversation(title = 'محادثة جديدة'): Conversation {
  const now = Date.now();
  return {
    id: generateId(),
    title,
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

export function addMessageToConversation(
  conversations: Conversation[],
  conversationId: string,
  message: ChatMessage,
  autoTitleFromPrompt = false
): Conversation[] {
  return conversations
    .map((conv) => {
      if (conv.id !== conversationId) return conv;
      const shouldUpdateTitle =
        autoTitleFromPrompt && conv.messages.length === 0 && message.role === 'user' && message.content.trim().length > 0;
      return {
        ...conv,
        title: shouldUpdateTitle ? deriveConversationTitle(message.content, conv.title) : conv.title,
        updatedAt: message.createdAt,
        messages: [...conv.messages, message],
      };
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function renameConversation(
  conversations: Conversation[],
  conversationId: string,
  newTitle: string
): Conversation[] {
  const trimmed = newTitle.trim();
  if (!trimmed) return conversations;
  return conversations.map((conv) =>
    conv.id === conversationId ? { ...conv, title: trimmed, updatedAt: Date.now() } : conv
  );
}

export function deleteConversation(conversations: Conversation[], conversationId: string): Conversation[] {
  return conversations.filter((conv) => conv.id !== conversationId);
}

export function filterConversations(conversations: Conversation[], query: string): Conversation[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return conversations;
  return conversations.filter((conv) => {
    if (conv.title.toLowerCase().includes(normalized)) return true;
    return conv.messages.some(
      (msg) =>
        msg.content.toLowerCase().includes(normalized) ||
        (msg.imagePrompt ? msg.imagePrompt.toLowerCase().includes(normalized) : false)
    );
  });
}

export function groupConversationsByDate(
  conversations: Conversation[],
  nowMs = Date.now()
): { today: Conversation[]; yesterday: Conversation[]; earlier: Conversation[] } {
  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;

  const today: Conversation[] = [];
  const yesterday: Conversation[] = [];
  const earlier: Conversation[] = [];

  for (const conv of conversations) {
    if (conv.updatedAt >= startOfToday) {
      today.push(conv);
    } else if (conv.updatedAt >= startOfYesterday) {
      yesterday.push(conv);
    } else {
      earlier.push(conv);
    }
  }

  return { today, yesterday, earlier };
}

/**
 * Strips Markdown formatting and code blocks into clean natural prose for TTS reading.
 */
export function stripMarkdownForSpeech(input: string): string {
  return input
    // Replace fenced code blocks with a brief spoken cue
    .replace(/```[\s\S]*?```/g, ' ')
    // Inline code backticks
    .replace(/`([^`]+)`/g, '$1')
    // Images ![alt](url) -> alt
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    // Links [text](url) -> text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // Headings
    .replace(/^#{1,6}\s+/gm, '')
    // Bold / italic / strikethrough
    .replace(/(\*\*|__|\*|_|~~)/g, '')
    // Blockquotes
    .replace(/^\s*>\s?/gm, '')
    // List markers
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    // Table pipes & divider lines
    .replace(/\|/g, ' ')
    .replace(/^[\s:-]+$/gm, '')
    // Collapse whitespace
    .replace(/\s+/g, ' ')
    .trim();
}

export function isSafeUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function sanitizeConversationsForStorage(conversations: Conversation[]): Conversation[] {
  return conversations.map((conv) => ({
    ...conv,
    messages: conv.messages.map((msg) => ({
      ...msg,
      isStreaming: false,
      attachments: msg.attachments?.map((att) => ({
        ...att,
        audioObjectUrl: undefined,
        // Drop large raw base64 payloads for documents/images/audio after save while keeping lightweight metadata & fileUri
        data: att.data && att.data.length > 120_000 ? '' : att.data,
      })),
    })),
  }));
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Extracts one line (or smooth phrase boundary) from a streaming text buffer
 * so multi-line chunks appear gradually line-by-line instead of dumping all at once.
 */
export function takeNextStreamSlice(buffer: string): { slice: string; rest: string } {
  if (!buffer) return { slice: '', rest: '' };
  const nlIdx = buffer.indexOf('\n');
  if (nlIdx !== -1) {
    const end = nlIdx + 1;
    return { slice: buffer.slice(0, end), rest: buffer.slice(end) };
  }
  if (buffer.length > 56) {
    const spaceIdx = buffer.lastIndexOf(' ', 56);
    const cut = spaceIdx > 16 ? spaceIdx + 1 : 48;
    return { slice: buffer.slice(0, cut), rest: buffer.slice(cut) };
  }
  return { slice: buffer, rest: '' };
}

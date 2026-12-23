import type { Language } from '../types';

export interface UiStrings {
  brandName: string;
  brandEn: string;
  welcomeTitle: string;
  welcomeSubtitle: string;
  newChat: string;
  searchPlaceholder: string;
  noConversations: string;
  noSearchResults: string;
  rename: string;
  delete: string;
  confirmDelete: string;
  save: string;
  cancel: string;
  settings: string;
  chatPlaceholder: string;
  imagePlaceholder: string;
  chatMode: string;
  imageMode: string;
  send: string;
  stopGenerating: string;
  retry: string;
  busyRetryMessage: string;
  copy: string;
  copied: string;
  share: string;
  shared: string;
  speak: string;
  pauseSpeech: string;
  resumeSpeech: string;
  stopSpeech: string;
  like: string;
  dislike: string;
  moreOptions: string;
  deleteMessage: string;
  copyPlainText: string;
  readingAloud: string;
  preparingAudio: string;
  speechPaused: string;
  micStart: string;
  micStop: string;
  micUnsupported: string;
  voiceChatMode: string;
  voiceChatActive: string;
  attachFile: string;
  generateImage: string;
  generatingImage: string;
  downloadImage: string;
  editImage: string;
  regenerateImage: string;
  aspectRatio: string;
  thinking: string;
  copyCode: string;
  codeCopied: string;
  removeAttachment: string;
  sidebarOpen: string;
  sidebarClose: string;
  toggleTheme: string;
  darkMode: string;
  lightMode: string;
  today: string;
  yesterday: string;
  earlier: string;
  settingsTitle: string;
  tabGeneral: string;
  tabVoice: string;
  tabAccount: string;
  tabPrivacy: string;
  languageLabel: string;
  themeLabel: string;
  customInstructionLabel: string;
  customInstructionHint: string;
  voiceEngineLabel: string;
  voiceEngineBrowser: string;
  voiceEngineGemini: string;
  speechRateLabel: string;
  autoSpeakLabel: string;
  geminiVoiceLabel: string;
  displayNameLabel: string;
  emailLabel: string;
  exportChats: string;
  clearAllChats: string;
  clearAllConfirm: string;
  privacyNote: string;
  messagesCount: string;
  quickPrompts: string[];
  imagePrompts: string[];
  fileTooLarge: string;
  unsupportedFile: string;
  editingImageLabel: string;
  cancelEditImage: string;
  memoryTitle: string;
  memoryNote: string;
  memoryNameLabel: string;
  memoryTopicLabel: string;
  memoryPrefsLabel: string;
  memoryEmpty: string;
  clearMemory: string;
  clearMemoryConfirm: string;
  memoryCleared: string;
}

const AR: UiStrings = {
  brandName: 'أحمد أبو النيل',
  brandEn: 'Ahmed Abou El Nile AI',
  welcomeTitle: 'مرحباً في تطبيق أحمد أبو النيل ❤️',
  welcomeSubtitle: 'أنا مساعدك الذكي، اسألني عن أي شيء وسأحاول مساعدتك.',
  newChat: 'محادثة جديدة',
  searchPlaceholder: 'ابحث في المحادثات...',
  noConversations: 'لا توجد محادثات محفوظة بعد',
  noSearchResults: 'لا توجد نتائج مطابقة للبحث',
  rename: 'إعادة تسمية',
  delete: 'حذف',
  confirmDelete: 'هل تريد حذف هذه المحادثة؟',
  save: 'حفظ',
  cancel: 'إلغاء',
  settings: 'الإعدادات',
  chatPlaceholder: 'اكتب رسالتك هنا...',
  imagePlaceholder: 'صِف الصورة التي تريد إنشاءها (مثال: مدينة مستقبلية في الليل)...',
  chatMode: 'محادثة',
  imageMode: 'إنشاء صورة',
  send: 'إرسال',
  stopGenerating: 'إيقاف التوليد',
  retry: 'إعادة المحاولة',
  busyRetryMessage: 'في ضغط دلوقتي، جرّب تاني بعد شوية',
  copy: 'نسخ',
  copied: 'تم النسخ',
  share: 'مشاركة',
  shared: 'تم النسخ للمشاركة',
  speak: 'قراءة صوتية',
  pauseSpeech: 'إيقاف مؤقت',
  resumeSpeech: 'استكمال القراءة',
  stopSpeech: 'إيقاف الصوت',
  like: 'إعجاب',
  dislike: 'عدم إعجاب',
  moreOptions: 'المزيد من الخيارات',
  deleteMessage: 'حذف الرد',
  copyPlainText: 'نسخ بدون تنسيق',
  readingAloud: 'جاري قراءة الرد بالصوت...',
  preparingAudio: 'جاري تجهيز الصوت...',
  speechPaused: 'تم إيقاف القراءة مؤقتاً',
  micStart: 'التحدث بالميكروفون',
  micStop: 'إيقاف التسجيل',
  micUnsupported: 'المتصفح الحالي لا يدعم تحويل الكلام إلى نص.',
  voiceChatMode: 'محادثة صوتية',
  voiceChatActive: 'القراءة التلقائية مفعّلة',
  attachFile: 'إرفاق صورة أو ملف',
  generateImage: 'إنشاء صورة',
  generatingImage: 'جاري إنشاء الصورة بالذكاء الاصطناعي...',
  downloadImage: 'حفظ الصورة',
  editImage: 'طلب تعديل',
  regenerateImage: 'نسخة جديدة',
  aspectRatio: 'الأبعاد',
  thinking: 'جاري التفكير...',
  copyCode: 'نسخ الكود',
  codeCopied: 'تم نسخ الكود',
  removeAttachment: 'إزالة المرفق',
  sidebarOpen: 'فتح قائمة المحادثات',
  sidebarClose: 'إغلاق قائمة المحادثات',
  toggleTheme: 'تبديل الوضع الداكن والفاتح',
  darkMode: 'داكن',
  lightMode: 'فاتح',
  today: 'اليوم',
  yesterday: 'أمس',
  earlier: 'سابقاً',
  settingsTitle: 'الإعدادات',
  tabGeneral: 'عام',
  tabVoice: 'الصوت والمايك',
  tabAccount: 'الحساب',
  tabPrivacy: 'الخصوصية والبيانات',
  languageLabel: 'لغة الواجهة',
  themeLabel: 'المظهر',
  customInstructionLabel: 'تعليمات مخصصة للمساعد',
  customInstructionHint: 'مثال: أجب بإيجاز دائماً، أو فضّل الشرح المبسط مع أمثلة عملية.',
  voiceEngineLabel: 'محرك قراءة الإجابات',
  voiceEngineBrowser: 'صوت المتصفح (سريع وفوري)',
  voiceEngineGemini: 'صوت طبيعي (Gemini TTS)',
  speechRateLabel: 'سرعة القراءة',
  autoSpeakLabel: 'قراءة الإجابات الجديدة تلقائياً',
  geminiVoiceLabel: 'نبرة الصوت (Gemini)',
  displayNameLabel: 'الاسم الظاهر',
  emailLabel: 'البريد الإلكتروني',
  exportChats: 'تصدير جميع المحادثات (JSON)',
  clearAllChats: 'حذف جميع المحادثات',
  clearAllConfirm: 'هل أنت متأكد من حذف جميع المحادثات المحفوظة نهائياً؟',
  privacyNote:
    'يتم حفظ محادثاتك وإعداداتك محلياً في متصفحك فقط، وتُرسل الرسائل بشكل آمن عبر الخادم دون الاحتفاظ بها على خوادم الذكاء الاصطناعي.',
  messagesCount: 'رسالة',
  quickPrompts: [
    'اشرح لي نظرية النسبية بأسلوب مبسط مع مثال',
    'اكتب لي مقالاً قصيراً عن مستقبل الذكاء الاصطناعي',
    'اكتب كود Python لتحليل بيانات CSV بسرعة',
    'ترجم وأعد صياغة هذه الفقرة بأسلوب رسمي',
  ],
  imagePrompts: [
    'مدينة مستقبلية في الليل مع أضواء هادئة وانعكاسات على النيل',
    'منظر طبيعي خلاب للصحراء المصرية وقت الغروب بجودة سينمائية',
    'مكتبة كلاسيكية فخمة بإضاءة دافئة وتفاصيل معمارية دقيقة',
  ],
  fileTooLarge: 'حجم الملف كبير جداً (الحد الأقصى 10 ميجابايت).',
  unsupportedFile: 'نوع الملف غير مدعوم. يمكنك رفع صور أو PDF أو ملفات نصية وبرمجية.',
  editingImageLabel: 'تعديل الصورة المحددة:',
  cancelEditImage: 'إلغاء التعديل',
  memoryTitle: 'الذاكرة الذكية طويلة المدى',
  memoryNote:
    'يتم حفظ اسمك وملخص آخر موضوع وتفضيلاتك العامة بشكل دائم ومستقل عن رسائل الشات. لا تُحفظ كلمات المرور أو المعلومات الحساسة، وعند إغلاق التطبيق تبدأ محادثة جديدة ونظيفة مع احتفاظ أحمد أبو النيل بهذه الذاكرة.',
  memoryNameLabel: 'الاسم المحفوظ',
  memoryTopicLabel: 'آخر موضوع',
  memoryPrefsLabel: 'التفضيلات المحفوظة',
  memoryEmpty: 'لا توجد بيانات محفوظة في الذاكرة بعد.',
  clearMemory: 'حذف الذاكرة الشخصية بالكامل',
  clearMemoryConfirm: 'هل تريد حذف اسمك وآخر موضوع وجميع تفضيلاتك المحفوظة نهائياً؟',
  memoryCleared: 'تم حذف الذاكرة الشخصية بالكامل.',
};

const EN: UiStrings = {
  brandName: 'Ahmed Abou El Nile',
  brandEn: 'Ahmed Abou El Nile AI',
  welcomeTitle: 'Welcome to Ahmed Abou El Nile AI ❤️',
  welcomeSubtitle: "I'm your intelligent assistant. Ask me anything and I'll do my best to help.",
  newChat: 'New Chat',
  searchPlaceholder: 'Search conversations...',
  noConversations: 'No saved conversations yet',
  noSearchResults: 'No matching conversations found',
  rename: 'Rename',
  delete: 'Delete',
  confirmDelete: 'Delete this conversation?',
  save: 'Save',
  cancel: 'Cancel',
  settings: 'Settings',
  chatPlaceholder: 'Message Ahmed Abou El Nile AI...',
  imagePlaceholder: 'Describe the image you want to create (e.g., futuristic city at night)...',
  chatMode: 'Chat',
  imageMode: 'Create Image',
  send: 'Send',
  stopGenerating: 'Stop generating',
  retry: 'Retry',
  busyRetryMessage: 'Things are busy right now, please try again in a moment.',
  copy: 'Copy',
  copied: 'Copied',
  share: 'Share',
  shared: 'Copied to share',
  speak: 'Read aloud',
  pauseSpeech: 'Pause',
  resumeSpeech: 'Resume',
  stopSpeech: 'Stop audio',
  like: 'Like',
  dislike: 'Dislike',
  moreOptions: 'More options',
  deleteMessage: 'Delete reply',
  copyPlainText: 'Copy plain text',
  readingAloud: 'Reading reply aloud...',
  preparingAudio: 'Preparing audio...',
  speechPaused: 'Audio paused',
  micStart: 'Speak with microphone',
  micStop: 'Stop recording',
  micUnsupported: 'Speech recognition is not supported in this browser.',
  voiceChatMode: 'Voice Mode',
  voiceChatActive: 'Auto-read enabled',
  attachFile: 'Attach image or file',
  generateImage: 'Generate Image',
  generatingImage: 'Generating image with AI...',
  downloadImage: 'Save Image',
  editImage: 'Edit Image',
  regenerateImage: 'New Variation',
  aspectRatio: 'Aspect Ratio',
  thinking: 'Thinking...',
  copyCode: 'Copy code',
  codeCopied: 'Copied',
  removeAttachment: 'Remove attachment',
  sidebarOpen: 'Open conversations sidebar',
  sidebarClose: 'Close conversations sidebar',
  toggleTheme: 'Toggle light and dark theme',
  darkMode: 'Dark',
  lightMode: 'Light',
  today: 'Today',
  yesterday: 'Yesterday',
  earlier: 'Earlier',
  settingsTitle: 'Settings',
  tabGeneral: 'General',
  tabVoice: 'Voice & Mic',
  tabAccount: 'Account',
  tabPrivacy: 'Privacy & Data',
  languageLabel: 'Interface Language',
  themeLabel: 'Appearance',
  customInstructionLabel: 'Custom Assistant Instructions',
  customInstructionHint: 'Example: Keep answers concise, or always include practical examples.',
  voiceEngineLabel: 'Speech Engine',
  voiceEngineBrowser: 'Browser Voice (Instant)',
  voiceEngineGemini: 'Natural Neural Voice (Gemini TTS)',
  speechRateLabel: 'Reading Speed',
  autoSpeakLabel: 'Auto-read new assistant replies',
  geminiVoiceLabel: 'Voice Tone (Gemini)',
  displayNameLabel: 'Display Name',
  emailLabel: 'Email',
  exportChats: 'Export all conversations (JSON)',
  clearAllChats: 'Delete all conversations',
  clearAllConfirm: 'Are you sure you want to permanently delete all saved conversations?',
  privacyNote:
    'Your conversations and settings are saved locally in your browser. Messages are sent securely through the server without server-side retention.',
  messagesCount: 'messages',
  quickPrompts: [
    'Explain quantum computing simply with an everyday analogy',
    'Write a short article about the future of AI',
    'Write clean Python code to analyze a CSV file',
    'Compare React and Vue for a new web application',
  ],
  imagePrompts: [
    'A futuristic city at night with subtle lights reflecting on the Nile',
    'Cinematic wide-angle sunset over the Egyptian desert dunes',
    'Classic luxury library with warm lighting and intricate architecture',
  ],
  fileTooLarge: 'File is too large (maximum 10 MB).',
  unsupportedFile: 'Unsupported file type. Upload images, PDFs, or text/code files.',
  editingImageLabel: 'Editing selected image:',
  cancelEditImage: 'Cancel edit',
  memoryTitle: 'Long-Term Smart Memory',
  memoryNote:
    'Your name, last topic summary, and general preferences are saved persistently and separately from chat transcripts. Passwords and sensitive data are never stored. Reopening the app starts a clean chat while preserving this memory.',
  memoryNameLabel: 'Saved name',
  memoryTopicLabel: 'Last topic',
  memoryPrefsLabel: 'Saved preferences',
  memoryEmpty: 'No personal memory saved yet.',
  clearMemory: 'Delete all personal memory',
  clearMemoryConfirm: 'Permanently delete your saved name, last topic, and all preferences?',
  memoryCleared: 'All personal memory has been deleted.',
};

export function getStrings(language: Language): UiStrings {
  return language === 'en' ? EN : AR;
}

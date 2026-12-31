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
  handsFreeStart: string;
  handsFreeStop: string;
  handsFreeListening: string;
  handsFreePausedForSpeech: string;
  handsFreeProcessing: string;
  handsFreeUnsupported: string;
  voiceChatMode: string;
  voiceChatActive: string;
  attachFile: string;
  cameraOption: string;
  photosOption: string;
  filesOption: string;
  filesSubtitle: string;
  audioAnalysisOption: string;
  audioAnalysisSubtitle: string;
  audioRetryUpload: string;
  audioPreparing: string;
  audioReady: string;
  audioPartialBadge: string;
  audioAnalyzingProgress: string;
  deepThinkOption: string;
  deepThinkOn: string;
  deepThinkOff: string;
  generateImage: string;
  generatingImage: string;
  editingImageProgress: string;
  downloadImage: string;
  shareImage: string;
  imageShared: string;
  editImage: string;
  editAgain: string;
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
  privacyDeviceNote: string;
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
  back: string;
  settingsSubtitle: string;
  sectionAccount: string;
  sectionAppearance: string;
  sectionLanguage: string;
  sectionVoice: string;
  sectionPersonality: string;
  sectionCustomInstruction: string;
  sectionMemory: string;
  sectionNotifications: string;
  sectionPrivacy: string;
  sectionDeleteChats: string;
  sectionHelp: string;
  sectionLogout: string;
  personalityFriendly: string;
  personalityFriendlyDesc: string;
  personalityFormal: string;
  personalityFormalDesc: string;
  personalityConcise: string;
  personalityConciseDesc: string;
  personalityCreative: string;
  personalityCreativeDesc: string;
  memoryToggleLabel: string;
  memoryToggleDesc: string;
  notificationsToggleLabel: string;
  notificationsToggleDesc: string;
  soundEffectsLabel: string;
  soundEffectsDesc: string;
  saveHistoryLabel: string;
  saveHistoryDesc: string;
  testVoiceLabel: string;
  testVoiceSample: string;
  helpFaq1Q: string;
  helpFaq1A: string;
  helpFaq2Q: string;
  helpFaq2A: string;
  helpFaq3Q: string;
  helpFaq3A: string;
  testConnectionLabel: string;
  connectionOkLabel: string;
  connectionFailLabel: string;
  logoutTitle: string;
  logoutDesc: string;
  logoutConfirm: string;
  loginTitle: string;
  loginSubtitle: string;
  loginButton: string;
  continueGuest: string;
  settingsSaved: string;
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
  imageMode: 'أنشئ صورة',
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
  handsFreeStart: 'أحمد، اسمعني',
  handsFreeStop: 'إيقاف الاستماع',
  handsFreeListening: 'جاري الاستماع إليك باستمرار...',
  handsFreePausedForSpeech: 'الاستماع متوقف مؤقتاً أثناء كلام أحمد',
  handsFreeProcessing: 'جاري تنفيذ طلبك...',
  handsFreeUnsupported: 'الاستماع المستمر غير مدعوم أو لم يتم منح صلاحية الميكروفون.',
  voiceChatMode: 'محادثة صوتية',
  voiceChatActive: 'القراءة التلقائية مفعّلة',
  attachFile: 'إرفاق صورة أو ملف',
  cameraOption: 'الكاميرا',
  photosOption: 'الصور',
  filesOption: 'الملفات',
  filesSubtitle: 'PDF و TXT',
  audioAnalysisOption: 'تحليل صوت/مزيكا',
  audioAnalysisSubtitle: 'MP3, M4A, WAV...',
  audioRetryUpload: 'إعادة المحاولة',
  audioPreparing: 'جاري تجهيز الصوت...',
  audioReady: 'جاهز للتحليل',
  audioPartialBadge: 'تحليل جزئي (تم قص الملف)',
  audioAnalyzingProgress: 'جاري تحليل الصوت والمزيكا...',
  deepThinkOption: 'فكّر بعمق',
  deepThinkOn: 'مفعّل',
  deepThinkOff: 'متوقف',
  generateImage: 'أنشئ صورة',
  generatingImage: 'جاري إنشاء الصورة...',
  editingImageProgress: 'جاري تعديل الصورة...',
  downloadImage: 'تحميل',
  shareImage: 'مشاركة',
  imageShared: 'تمت المشاركة',
  editImage: 'عدّل صورة',
  editAgain: 'عدّل تاني',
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
    'محادثاتك وإعداداتك وذاكرتك محفوظة على جهازك بس (في تخزين المتصفح المحلي) ولا تُحفظ في حساب سحابي، ويمكنك تصديرها أو حذفها بالكامل في أي وقت.',
  privacyDeviceNote:
    'لتشغيل الخدمة وحمايتها، يُسجَّل على السيرفر معرّف عشوائي للجهاز (UUID) وآخر ظهور وحالة تثبيت التطبيق فقط، وممنوع تماماً تسجيل محتوى محادثاتك.',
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
  back: 'رجوع',
  settingsSubtitle: 'خصّص الحساب، الصوت، شخصية المساعد، والخصوصية',
  sectionAccount: 'الحساب',
  sectionAppearance: 'المظهر',
  sectionLanguage: 'اللغة',
  sectionVoice: 'إعدادات الصوت',
  sectionPersonality: 'شخصية المساعد',
  sectionCustomInstruction: 'تعليمات مخصصة',
  sectionMemory: 'الذاكرة',
  sectionNotifications: 'الإشعارات',
  sectionPrivacy: 'الخصوصية',
  sectionDeleteChats: 'حذف المحادثات',
  sectionHelp: 'المساعدة',
  sectionLogout: 'تسجيل الخروج',
  personalityFriendly: 'ودود ومصري طبيعي',
  personalityFriendlyDesc: 'يتكلم بالعامية المصرية الدافئة والأسلوب القريب.',
  personalityFormal: 'رسمي ومهني',
  personalityFormalDesc: 'لغة مرتبة وواضحة ومناسبة للعمل والدراسة.',
  personalityConcise: 'مختصر ومباشر',
  personalityConciseDesc: 'إجابات سريعة في صلب الموضوع بدون إطالة.',
  personalityCreative: 'إبداعي ومُلهم',
  personalityCreativeDesc: 'أفكار جديدة وتشبيهات ذكية وأسلوب حيوي.',
  memoryToggleLabel: 'تفعيل الذاكرة الذكية',
  memoryToggleDesc: 'تذكّر اسمك وتفضيلاتك العامة لتحسين الردود تلقائياً.',
  notificationsToggleLabel: 'إشعارات الردود الجديدة',
  notificationsToggleDesc: 'إرسال تنبيه عند اكتمال الرد أثناء وجودك في تبويب آخر.',
  soundEffectsLabel: 'المؤثرات الصوتية الخفيفة',
  soundEffectsDesc: 'تشغيل نغمة هادئة عند بدء التسجيل أو وصول الإشعارات.',
  saveHistoryLabel: 'حفظ سجل المحادثات على الجهاز',
  saveHistoryDesc: 'الاحتفاظ بمحادثاتك محفوظة على جهازك بس للرجوع إليها عند عودتك.',
  testVoiceLabel: 'تجربة الصوت الحالي',
  testVoiceSample: 'أهلاً بيك، أنا أحمد أبو النيل وجاهز أساعدك دلوقتي.',
  helpFaq1Q: 'كيف تعمل المكالمة الصوتية المباشرة؟',
  helpFaq1A: 'اضغط على زر الموجات الصوتية بجانب مربع الكتابة لبدء مكالمة مباشرة، وإذا تعذّر الاتصال المباشر يتحول تلقائياً للوضع البديل بدون توقف.',
  helpFaq2Q: 'كيف أتحكم في أسلوب المساعد؟',
  helpFaq2A: 'يمكنك اختيار شخصية المساعد وكتابة تعليمات مخصصة من صفحة الإعدادات لتطبيقها فوراً على المحادثات الكتابية والصوتية.',
  helpFaq3Q: 'أين تُحفظ بياناتي؟',
  helpFaq3A: 'محادثاتك وإعداداتك وذاكرتك محفوظة على جهازك بس داخل المتصفح، ويمكنك حذفها بالكامل في أي وقت.',
  testConnectionLabel: 'فحص الاتصال بالخادم',
  connectionOkLabel: 'الخادم متصل ومفاتيح التشغيل جاهزة',
  connectionFailLabel: 'تعذّر الوصول للخادم حالياً',
  logoutTitle: 'تسجيل الخروج من الحساب',
  logoutDesc: 'سيتم إنهاء جلستك الحالية ومسح المحادثات المفتوحة مع إمكانية تسجيل الدخول مجدداً في أي وقت.',
  logoutConfirm: 'هل تريد تسجيل الخروج الآن؟',
  loginTitle: 'تسجيل الدخول إلى أحمد أبو النيل',
  loginSubtitle: 'أدخل اسمك وبريدك الإلكتروني للمتابعة وحفظ تفضيلاتك.',
  loginButton: 'تسجيل الدخول',
  continueGuest: 'المتابعة كضيف',
  settingsSaved: 'تم حفظ الإعدادات',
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
  handsFreeStart: 'Ahmed, listen',
  handsFreeStop: 'Stop listening',
  handsFreeListening: 'Listening continuously...',
  handsFreePausedForSpeech: 'Paused while Ahmed speaks',
  handsFreeProcessing: 'Processing your request...',
  handsFreeUnsupported: 'Continuous listening is unsupported or microphone access was denied.',
  voiceChatMode: 'Voice Mode',
  voiceChatActive: 'Auto-read enabled',
  attachFile: 'Attach image or file',
  cameraOption: 'Camera',
  photosOption: 'Photos',
  filesOption: 'Files',
  filesSubtitle: 'PDF & TXT',
  audioAnalysisOption: 'Analyze Audio/Music',
  audioAnalysisSubtitle: 'MP3, M4A, WAV...',
  audioRetryUpload: 'Retry',
  audioPreparing: 'Preparing audio...',
  audioReady: 'Ready for analysis',
  audioPartialBadge: 'Partial (trimmed)',
  audioAnalyzingProgress: 'Analyzing audio & music...',
  deepThinkOption: 'Think Deeply',
  deepThinkOn: 'On',
  deepThinkOff: 'Off',
  generateImage: 'Create Image',
  generatingImage: 'Generating image...',
  editingImageProgress: 'Editing image...',
  downloadImage: 'Download',
  shareImage: 'Share',
  imageShared: 'Shared',
  editImage: 'Edit Image',
  editAgain: 'Edit Again',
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
    'Your conversations, settings, and memory are stored locally on your device only (in browser storage) and are not saved to a cloud account. You can export or delete them anytime.',
  privacyDeviceNote:
    'To operate and protect the service, only a random device identifier (UUID), last active timestamp, and app install status are recorded on the server; your conversation content is never logged.',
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
  back: 'Back',
  settingsSubtitle: 'Customize your account, voice, assistant persona, and privacy',
  sectionAccount: 'Account',
  sectionAppearance: 'Appearance',
  sectionLanguage: 'Language',
  sectionVoice: 'Voice & Speed',
  sectionPersonality: 'Assistant Personality',
  sectionCustomInstruction: 'Custom Instructions',
  sectionMemory: 'Memory',
  sectionNotifications: 'Notifications',
  sectionPrivacy: 'Privacy',
  sectionDeleteChats: 'Delete Conversations',
  sectionHelp: 'Help',
  sectionLogout: 'Log Out',
  personalityFriendly: 'Warm & Natural Egyptian',
  personalityFriendlyDesc: 'Friendly, conversational tone with natural warmth.',
  personalityFormal: 'Formal & Professional',
  personalityFormalDesc: 'Clear, structured tone suited for work and study.',
  personalityConcise: 'Concise & Direct',
  personalityConciseDesc: 'Brief, straight-to-the-point answers.',
  personalityCreative: 'Creative & Inspiring',
  personalityCreativeDesc: 'Fresh ideas, vivid examples, and expressive phrasing.',
  memoryToggleLabel: 'Enable Smart Memory',
  memoryToggleDesc: 'Remember your name and general preferences automatically.',
  notificationsToggleLabel: 'Reply Notifications',
  notificationsToggleDesc: 'Notify when a response completes while in another tab.',
  soundEffectsLabel: 'Subtle Sound Effects',
  soundEffectsDesc: 'Play a gentle chime when notifications or voice events fire.',
  saveHistoryLabel: 'Save Chat History on Device',
  saveHistoryDesc: 'Keep your conversations stored locally on your device only across sessions.',
  testVoiceLabel: 'Test Selected Voice',
  testVoiceSample: 'Hello! I am Ahmed Abou El Nile AI, ready to help you right now.',
  helpFaq1Q: 'How does Live Voice Call work?',
  helpFaq1A: 'Tap the audio wave button next to the composer to start a live call. If live WebSocket is unavailable, it automatically switches to HTTP fallback.',
  helpFaq2Q: 'How do I customize assistant behavior?',
  helpFaq2A: 'Choose an Assistant Personality and write Custom Instructions in Settings; both apply immediately to text and voice chats.',
  helpFaq3Q: 'Where is my data stored?',
  helpFaq3A: 'Your conversations, preferences, and memory are stored locally on your device only inside browser storage, and you can delete them anytime.',
  testConnectionLabel: 'Test Server Connection',
  connectionOkLabel: 'Server is reachable and ready',
  connectionFailLabel: 'Unable to reach server right now',
  logoutTitle: 'Log Out of Account',
  logoutDesc: 'Signs out of your current session and clears open chats. You can sign back in anytime.',
  logoutConfirm: 'Log out now?',
  loginTitle: 'Sign in to Ahmed Abou El Nile AI',
  loginSubtitle: 'Enter your name and email to continue with your saved preferences.',
  loginButton: 'Sign In',
  continueGuest: 'Continue as Guest',
  settingsSaved: 'Settings saved',
};

export function getStrings(language: Language): UiStrings {
  return language === 'en' ? EN : AR;
}

export type WsFailureCategory = 'api_key' | 'model' | 'quota' | 'network' | 'unknown';

export interface DiagnosedWsFailure {
  category: WsFailureCategory;
  titleAr: string;
  titleEn: string;
  reasonAr: string;
  reasonEn: string;
  technicalDetail: string;
}

export interface HealthProbeResult {
  reachable: boolean;
  geminiConfigured?: boolean;
  liveModel?: string;
}

export function classifyServerErrorString(rawError: string): WsFailureCategory {
  const lower = (rawError || '').toLowerCase();

  if (
    lower.includes('missing_api_key') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('permission_denied') ||
    lower.includes('401') ||
    lower.includes('403')
  ) {
    return 'api_key';
  }

  if (
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('429')
  ) {
    return 'quota';
  }

  if (
    lower.includes('not_found') ||
    lower.includes('404') ||
    lower.includes('invalid_argument') ||
    lower.includes('1007') ||
    (lower.includes('model') && (lower.includes('not found') || lower.includes('unsupported')))
  ) {
    return 'model';
  }

  if (
    lower.includes('econnrefused') ||
    lower.includes('enotfound') ||
    lower.includes('etimedout') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed') ||
    lower.includes('network') ||
    lower.includes('timeout') ||
    lower.includes('offline')
  ) {
    return 'network';
  }

  return 'unknown';
}

export function diagnoseWsFailure(params: {
  serverCategory?: WsFailureCategory;
  closeCode?: number;
  closeReason?: string;
  errorDetail?: string;
  isOnline?: boolean;
  health?: HealthProbeResult | null;
}): DiagnosedWsFailure {
  const rawCombined = `${params.closeReason || ''} ${params.errorDetail || ''}`.trim();
  let category: WsFailureCategory =
    params.serverCategory && params.serverCategory !== 'unknown'
      ? params.serverCategory
      : classifyServerErrorString(rawCombined);

  if (category === 'unknown') {
    if (params.isOnline === false) {
      category = 'network';
    } else if (params.health && params.health.reachable && params.health.geminiConfigured === false) {
      category = 'api_key';
    } else if (params.health && !params.health.reachable) {
      category = 'network';
    } else if (params.closeCode === 1006 || params.closeCode === 1005 || params.closeCode === 1011) {
      category = 'network';
    }
  }

  switch (category) {
    case 'api_key':
      return {
        category,
        titleAr: 'السبب: مشكلة في مفتاح Gemini API',
        titleEn: 'Cause: Gemini API Key issue',
        reasonAr: 'مفتاح الـ API غير مضبوط أو غير صالح أو لا يملك صلاحية Live API.',
        reasonEn: 'API key is missing, invalid, or lacks Live API permission.',
        technicalDetail: rawCombined || 'API key error',
      };
    case 'model':
      return {
        category,
        titleAr: 'السبب: مشكلة في اسم الموديل أو إعداد الجلسة',
        titleEn: 'Cause: Model name or session configuration issue',
        reasonAr: 'موديل الصوت المباشر غير مدعوم أو تم رفض إعدادات الجلسة.',
        reasonEn: 'Live model was not found or session config was rejected.',
        technicalDetail: rawCombined || 'Model/config error',
      };
    case 'quota':
      return {
        category,
        titleAr: 'السبب: انتهاء الحصة أو ضغط الطلبات (Quota)',
        titleEn: 'Cause: Quota / Rate limit reached',
        reasonAr: 'تم استهلاك الحد المسموح حالياً للمحادثة المباشرة، وتم التحويل للوضع البديل.',
        reasonEn: 'Rate limit or quota reached for Live API; switched to HTTP fallback.',
        technicalDetail: rawCombined || 'Quota exceeded (429)',
      };
    case 'network':
      return {
        category,
        titleAr:
          params.health?.reachable && params.health?.geminiConfigured
            ? 'السبب: حظر اتصال WebSocket عبر الشبكة أو البروكسي'
            : 'السبب: مشكلة في الشبكة أو الوصول للخادم',
        titleEn:
          params.health?.reachable && params.health?.geminiConfigured
            ? 'Cause: Network/proxy blocked WebSocket upgrade'
            : 'Cause: Network or server unreachable',
        reasonAr:
          params.isOnline === false
            ? 'الجهاز غير متصل بالإنترنت حالياً.'
            : params.health?.reachable
              ? 'الخادم يعمل بشكل سليم لكن الشبكة أو التطبيق منع فتح قناة WebSocket، وتم التحويل تلقائياً لطلب HTTP العادي.'
              : 'تعذّر الوصول إلى الخادم عبر الشبكة الحالية.',
        reasonEn:
          params.isOnline === false
            ? 'Device is currently offline.'
            : params.health?.reachable
              ? 'Server HTTP is reachable, but WebSocket upgrade was blocked; switched cleanly to HTTP.'
              : 'Unable to reach server over the current network.',
        technicalDetail: rawCombined || `WebSocket code ${params.closeCode ?? 1006}`,
      };
    default:
      return {
        category: 'unknown',
        titleAr: 'السبب: تعذّر استقرار اتصال WebSocket',
        titleEn: 'Cause: WebSocket connection unstable',
        reasonAr: 'فشل الاتصال بعد عدة محاولات تلقائية، وتم التحويل للوضع البديل بنجاح.',
        reasonEn: 'Connection failed after automatic retries; switched to HTTP fallback.',
        technicalDetail: rawCombined || `WebSocket code ${params.closeCode ?? 'unknown'}`,
      };
  }
}

export function getNextWsRetryDelayMs(retryIndex: number): number {
  const schedule = [600, 1200, 2000];
  return schedule[Math.min(Math.max(0, retryIndex), schedule.length - 1)];
}

export function shouldBypassWebSocketForHost(hostname?: string | null): boolean {
  const cleanHost = (hostname || '').trim().toLowerCase().split(':')[0];
  return cleanHost === 'vercel.app' || cleanHost.endsWith('.vercel.app');
}

export function formatVoiceRequestError(params: {
  status?: number;
  code?: string;
  message?: string;
  language: 'ar' | 'en';
  isOnline?: boolean;
}): string {
  const { status, code, message, language, isOnline } = params;
  const cleanCode = code?.trim() || '';
  let cleanMsg = message?.trim() || '';
  const hasStatus = typeof status === 'number' && status > 0;

  const lowerMsg = cleanMsg.toLowerCase();
  const isRawFetchFailure =
    lowerMsg.includes('failed to fetch') ||
    lowerMsg.includes('load failed') ||
    lowerMsg.includes('networkerror') ||
    lowerMsg.includes('network request failed');

  if (isRawFetchFailure) {
    const offline =
      typeof isOnline === 'boolean'
        ? !isOnline
        : typeof navigator !== 'undefined' && navigator.onLine === false;
    if (language === 'ar') {
      return offline
        ? 'الجهاز غير متصل بالإنترنت حالياً. تأكد من الاتصال ثم اضغط إعادة المحاولة.'
        : 'تعذّر الوصول إلى خادم الصوت عبر الشبكة الحالية. تأكد من اتصال الإنترنت أو أعد المحاولة.';
    }
    return offline
      ? 'You appear to be offline. Please check your internet connection and retry.'
      : 'Unable to reach the voice server over the current network. Please check your connection and retry.';
  }

  if (language === 'ar') {
    const labelParts: string[] = [];
    if (hasStatus) labelParts.push(`رقم الخطأ ${status}`);
    if (cleanCode && cleanCode !== 'TypeError') {
      labelParts.push(hasStatus ? `(${cleanCode})` : `كود الخطأ: ${cleanCode}`);
    }
    const prefix = labelParts.length > 0 ? labelParts.join(' ') : 'خطأ في الاتصال';
    return cleanMsg ? `${prefix}: ${cleanMsg}` : `${prefix}: تعذر إكمال الطلب.`;
  }

  const labelParts: string[] = [];
  if (hasStatus) labelParts.push(`Error ${status}`);
  if (cleanCode && cleanCode !== 'TypeError') {
    labelParts.push(hasStatus ? `(${cleanCode})` : `Error code ${cleanCode}`);
  }
  const prefix = labelParts.length > 0 ? labelParts.join(' ') : 'Request error';
  return cleanMsg ? `${prefix}: ${cleanMsg}` : `${prefix}: Request failed.`;
}


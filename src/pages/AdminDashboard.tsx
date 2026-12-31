import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  Megaphone,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Volume2,
  AudioLines,
  Music,
  Image as ImageIcon,
  Trash2,
} from 'lucide-react';
import { getFullServerUrl } from '../utils/apiConfig';

interface AdminDevice {
  id: string;
  name: string | null;
  first_seen: string | null;
  last_seen: string | null;
  installed: boolean;
  blocked: boolean;
  plan: string;
  paid_until: string | null;
}

interface AdminSettings {
  announcement: string;
  imagesEnabled: boolean;
  voiceEnabled: boolean;
  songsEnabled: boolean;
  audioAnalysisEnabled: boolean;
  dailyImageLimit: number;
  updatedAt?: string | null;
}

interface DashboardResponse {
  ok: boolean;
  totalDevices: number;
  activeToday: number;
  installedCount: number;
  devices: AdminDevice[];
  settings: AdminSettings;
  dbConfigured: boolean;
  dbConnected: boolean;
  dbError?: string;
}

interface DeviceDraft {
  name: string;
  plan: string;
  paidUntilDate: string;
}

const DEFAULT_SETTINGS_STATE: AdminSettings = {
  announcement: '',
  imagesEnabled: true,
  voiceEnabled: true,
  songsEnabled: true,
  audioAnalysisEnabled: true,
  dailyImageLimit: 5,
};

function formatArabicDateTime(iso: string | null | undefined): string {
  if (!iso) return 'غير معروف';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'غير معروف';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

function formatArabicDateOnly(iso: string | null | undefined): string {
  if (!iso) return 'بدون';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'بدون';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      dateStyle: 'medium',
    }).format(date);
  } catch {
    return iso.slice(0, 10);
  }
}

function isCairoToday(iso: string | null | undefined): boolean {
  if (!iso) return false;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return false;
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return fmt.format(parsed) === fmt.format(new Date());
  } catch {
    return false;
  }
}

export default function AdminDashboard() {
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  // Session password kept strictly in React state memory (never localStorage or client code)
  const [activePassword, setActivePassword] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [loadingDashboard, setLoadingDashboard] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Settings form draft
  const [settingsDraft, setSettingsDraft] = useState<AdminSettings>(DEFAULT_SETTINGS_STATE);
  const [savingSettings, setSavingSettings] = useState(false);

  // Per-device drafts & loading flags
  const [deviceDrafts, setDeviceDrafts] = useState<Record<string, DeviceDraft>>({});
  const [savingDeviceId, setSavingDeviceId] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'today' | 'installed' | 'blocked'>('all');

  useEffect(() => {
    document.documentElement.lang = 'ar';
    document.documentElement.dir = 'rtl';
    document.title = 'لوحة التحكم - أحمد أبو النيل';
  }, []);

  const hydrateFromDashboard = useCallback((data: DashboardResponse) => {
    setDashboard(data);
    setSettingsDraft({
      announcement: data.settings?.announcement ?? '',
      imagesEnabled: data.settings?.imagesEnabled ?? true,
      voiceEnabled: data.settings?.voiceEnabled ?? true,
      songsEnabled: data.settings?.songsEnabled ?? true,
      audioAnalysisEnabled: data.settings?.audioAnalysisEnabled ?? true,
      dailyImageLimit:
        typeof data.settings?.dailyImageLimit === 'number' ? data.settings.dailyImageLimit : 5,
      updatedAt: data.settings?.updatedAt ?? null,
    });
    const drafts: Record<string, DeviceDraft> = {};
    for (const dev of data.devices || []) {
      drafts[dev.id] = {
        name: dev.name || '',
        plan: dev.plan || 'free',
        paidUntilDate: dev.paid_until ? dev.paid_until.slice(0, 10) : '',
      };
    }
    setDeviceDrafts(drafts);
  }, []);

  const fetchDashboardWithPassword = useCallback(
    async (pwd: string, isInitialLogin = false): Promise<boolean> => {
      if (isInitialLogin) {
        setAuthLoading(true);
        setAuthError(null);
      } else {
        setLoadingDashboard(true);
      }
      try {
        const res = await fetch(getFullServerUrl('/api/admin?action=dashboard'), {
          method: 'GET',
          headers: {
            'X-Admin-Password': pwd,
          },
        });
        const data = (await res.json().catch(() => ({}))) as DashboardResponse & {
          error?: string;
          code?: string;
        };
        if (!res.ok) {
          const msg = data.error || `تعذّر التحقق (${res.status})`;
          if (isInitialLogin) {
            setAuthError(msg);
          } else {
            setActionFeedback({ type: 'error', text: msg });
            if (res.status === 401 || res.status === 429) {
              setActivePassword(null);
              setAuthError(msg);
            }
          }
          return false;
        }
        hydrateFromDashboard(data);
        setActivePassword(pwd);
        setAuthError(null);
        return true;
      } catch {
        const netMsg = 'تعذّر الاتصال بالخادم حالياً.';
        if (isInitialLogin) setAuthError(netMsg);
        else setActionFeedback({ type: 'error', text: netMsg });
        return false;
      } finally {
        setAuthLoading(false);
        setLoadingDashboard(false);
      }
    },
    [hydrateFromDashboard]
  );

  const isOnlineDevice = useCallback((lastSeenIso: string | null | undefined): boolean => {
    if (!lastSeenIso) return false;
    const time = new Date(lastSeenIso).getTime();
    if (Number.isNaN(time)) return false;
    return Date.now() - time < 2 * 60 * 1000;
  }, []);

  const onlineNowCount = useMemo(() => {
    return (dashboard?.devices || []).filter((d) => isOnlineDevice(d.last_seen)).length;
  }, [dashboard?.devices, isOnlineDevice]);

  const fetchDashboardSilent = useCallback(async (pwd: string) => {
    try {
      const res = await fetch(getFullServerUrl('/api/admin?action=dashboard'), {
        method: 'GET',
        headers: { 'X-Admin-Password': pwd },
      });
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({}))) as DashboardResponse;
      if (data.ok) {
        setDashboard(data);
        setDeviceDrafts((prev) => {
          const next = { ...prev };
          for (const dev of data.devices || []) {
            if (!next[dev.id]) {
              next[dev.id] = {
                name: dev.name || '',
                plan: dev.plan || 'free',
                paidUntilDate: dev.paid_until ? dev.paid_until.slice(0, 10) : '',
              };
            }
          }
          return next;
        });
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (!activePassword) return;
    const interval = setInterval(() => {
      void fetchDashboardSilent(activePassword);
    }, 30000);
    return () => clearInterval(interval);
  }, [activePassword, fetchDashboardSilent]);

  const handleDeleteDevice = async (deviceId: string) => {
    if (!activePassword) return;
    if (!window.confirm('هل تريد حقاً حذف هذا الجهاز؟')) return;
    try {
      const res = await fetch(getFullServerUrl(`/api/admin?action=delete_device&id=${deviceId}`), {
        method: 'POST',
        headers: { 'X-Admin-Password': activePassword },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionFeedback({ type: 'error', text: data.error || 'تعذّر حذف الجهاز.' });
        return;
      }
      setDashboard((prev) =>
        prev
          ? {
              ...prev,
              devices: prev.devices.filter((d) => d.id !== deviceId),
              totalDevices: Math.max(0, prev.totalDevices - 1),
            }
          : prev
      );
      setActionFeedback({ type: 'success', text: 'تم حذف الجهاز بنجاح.' });
    } catch {
      setActionFeedback({ type: 'error', text: 'حدث خطأ أثناء الاتصال بالخادم.' });
    }
  };

  const handleClearTestLogs = async () => {
    if (!activePassword) return;
    if (!window.confirm('هل تريد حقاً مسح السجلات التجريبية (غير المسمّاة، غير المحظورة، وخطة مجانية)؟')) return;
    try {
      const res = await fetch(getFullServerUrl('/api/admin?action=clear_test_logs'), {
        method: 'POST',
        headers: { 'X-Admin-Password': activePassword },
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        deletedCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setActionFeedback({ type: 'error', text: data.error || 'تعذّر مسح السجلات التجريبية.' });
        return;
      }
      await fetchDashboardWithPassword(activePassword, false);
      setActionFeedback({
        type: 'success',
        text: `تم مسح السجلات التجريبية بنجاح (${data.deletedCount ?? 0} جهاز).`,
      });
    } catch {
      setActionFeedback({ type: 'error', text: 'حدث خطأ أثناء الاتصال بالخادم.' });
    }
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!passwordInput.trim() || authLoading) return;
    await fetchDashboardWithPassword(passwordInput, true);
  };

  const handleLogout = () => {
    setActivePassword(null);
    setPasswordInput('');
    setDashboard(null);
    setAuthError(null);
    setActionFeedback(null);
  };

  const handleSaveGlobalSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!activePassword || savingSettings) return;
    setSavingSettings(true);
    setActionFeedback(null);
    try {
      const res = await fetch(getFullServerUrl('/api/admin?action=update_settings'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Password': activePassword,
        },
        body: JSON.stringify({
          settings: {
            announcement: settingsDraft.announcement.trim(),
            imagesEnabled: settingsDraft.imagesEnabled,
            voiceEnabled: settingsDraft.voiceEnabled,
            songsEnabled: settingsDraft.songsEnabled,
            audioAnalysisEnabled: settingsDraft.audioAnalysisEnabled,
            dailyImageLimit: Math.max(0, Math.min(1000, Math.floor(Number(settingsDraft.dailyImageLimit) || 0))),
          },
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        settings?: AdminSettings;
        error?: string;
      };
      if (!res.ok) {
        if (res.status === 401 || res.status === 429) {
          setActivePassword(null);
          setAuthError(data.error || 'انتهت صلاحية الجلسة.');
        }
        setActionFeedback({ type: 'error', text: data.error || 'تعذّر حفظ الإعدادات.' });
        return;
      }
      if (data.settings) {
        setSettingsDraft(data.settings);
        setDashboard((prev) => (prev ? { ...prev, settings: data.settings! } : prev));
      }
      setActionFeedback({ type: 'success', text: 'تم حفظ الإعدادات العامة بنجاح.' });
    } catch {
      setActionFeedback({ type: 'error', text: 'حدث خطأ أثناء الاتصال بالخادم.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveDevice = async (
    device: AdminDevice,
    overrides?: Partial<{ blocked: boolean }>
  ) => {
    if (!activePassword || savingDeviceId) return;
    const draft = deviceDrafts[device.id] ?? {
      name: device.name || '',
      plan: device.plan || 'free',
      paidUntilDate: device.paid_until ? device.paid_until.slice(0, 10) : '',
    };
    setSavingDeviceId(device.id);
    setActionFeedback(null);
    try {
      const res = await fetch(getFullServerUrl('/api/admin?action=update_device'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Password': activePassword,
        },
        body: JSON.stringify({
          id: device.id,
          name: draft.name.trim() || null,
          blocked: overrides?.blocked !== undefined ? overrides.blocked : device.blocked,
          plan: draft.plan,
          paid_until: draft.paidUntilDate ? draft.paidUntilDate : null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        device?: AdminDevice | null;
        error?: string;
      };
      if (!res.ok) {
        if (res.status === 401 || res.status === 429) {
          setActivePassword(null);
          setAuthError(data.error || 'انتهت صلاحية الجلسة.');
        }
        setActionFeedback({ type: 'error', text: data.error || 'تعذّر تحديث بيانات الجهاز.' });
        return;
      }

      if (data.device) {
        setDashboard((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            devices: prev.devices.map((d) => (d.id === device.id ? data.device! : d)),
          };
        });
      }
      setActionFeedback({
        type: 'success',
        text:
          overrides?.blocked !== undefined
            ? overrides.blocked
              ? 'تم حظر الجهاز بنجاح.'
              : 'تم فك حظر الجهاز بنجاح.'
            : 'تم حفظ بيانات الجهاز بنجاح.',
      });
    } catch {
      setActionFeedback({ type: 'error', text: 'حدث خطأ أثناء الاتصال بالخادم.' });
    } finally {
      setSavingDeviceId(null);
    }
  };

  const filteredDevices = useMemo(() => {
    const all = dashboard?.devices ?? [];
    const q = searchQuery.trim().toLowerCase();
    return all.filter((dev) => {
      if (filterTab === 'today' && !isCairoToday(dev.last_seen)) return false;
      if (filterTab === 'installed' && !dev.installed) return false;
      if (filterTab === 'blocked' && !dev.blocked) return false;
      if (!q) return true;
      return (
        dev.id.toLowerCase().includes(q) ||
        (dev.name || '').toLowerCase().includes(q) ||
        (dev.plan || '').toLowerCase().includes(q)
      );
    });
  }, [dashboard?.devices, filterTab, searchQuery]);

  // Login screen when unauthenticated
  if (!activePassword || !dashboard) {
    return (
      <div
        dir="rtl"
        className="min-h-dvh w-full bg-zinc-50 px-4 py-8 text-zinc-900 dark:bg-[#0B0C10] dark:text-zinc-100 flex flex-col items-center justify-center"
      >
        <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-[#14151B]">
          <div className="flex items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-white dark:bg-sky-500/15 dark:text-sky-400">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-base font-bold text-zinc-950 dark:text-white">لوحة التحكم</h1>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">أحمد أبو النيل AI</p>
              </div>
            </div>
            <a
              href="/"
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ArrowRight className="h-3.5 w-3.5" />
              <span>التطبيق</span>
            </a>
          </div>

          <form onSubmit={handleLoginSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="admin-password-input"
                className="mb-1.5 block text-xs font-semibold text-zinc-700 dark:text-zinc-300"
              >
                كلمة سر الإدارة
              </label>
              <div className="relative">
                <input
                  id="admin-password-input"
                  data-testid="admin-password-input"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="أدخل كلمة سر الإدارة..."
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50 py-3 pe-11 ps-3.5 text-sm text-zinc-900 outline-none focus:border-sky-500 focus:bg-white dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}
                  className="absolute inset-y-0 end-0 flex w-10 items-center justify-center text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {authError && (
              <div
                role="alert"
                data-testid="admin-auth-error"
                className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs leading-5 text-red-800 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-200"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{authError}</span>
              </div>
            )}

            <button
              type="submit"
              data-testid="admin-login-submit"
              disabled={authLoading || !passwordInput.trim()}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <Lock className="h-4 w-4" />
              <span>{authLoading ? 'جاري التحقق...' : 'دخول للوحة التحكم'}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div
      dir="rtl"
      className="min-h-dvh w-full overflow-x-hidden bg-zinc-50 text-zinc-900 dark:bg-[#0B0C10] dark:text-zinc-100"
    >
      {/* Compact Sticky Header */}
      <header className="sticky top-0 z-20 border-b border-zinc-200 bg-white/95 backdrop-blur-md dark:border-zinc-800 dark:bg-[#111218]/95">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-white dark:bg-sky-500/15 dark:text-sky-400">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold text-zinc-950 dark:text-white sm:text-base">
                لوحة التحكم
              </h1>
              <p className="hidden text-[11px] text-zinc-500 dark:text-zinc-400 sm:block">
                إدارة الأجهزة والإعدادات العامة
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => fetchDashboardWithPassword(activePassword, false)}
              disabled={loadingDashboard}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingDashboard ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">تحديث</span>
            </button>
            <a
              href="/"
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ArrowRight className="h-3.5 w-3.5" />
              <span>التطبيق</span>
            </a>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:bg-zinc-900 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">خروج</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-3 py-5 sm:px-6 sm:py-6">
        {/* DB Connectivity Notice if unconfigured */}
        {(!dashboard.dbConfigured || !dashboard.dbConnected) && (
          <div
            role="status"
            data-testid="admin-db-warning"
            className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs leading-5 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-bold">قاعدة بيانات Supabase غير متصلة حالياً</p>
              <p className="mt-0.5">
                {dashboard.dbError ||
                  'تأكد من إضافة SUPABASE_URL و SUPABASE_SECRET_KEY في إعدادات البيئة الخاصة بالسيرفر.'}
              </p>
            </div>
          </div>
        )}

        {/* Action Feedback Banner */}
        {actionFeedback && (
          <div
            role="status"
            data-testid="admin-action-feedback"
            className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
              actionFeedback.type === 'success'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                : 'border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {actionFeedback.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>{actionFeedback.text}</span>
            </div>
          </div>
        )}

        {/* KPI Cards */}
        <section
          aria-label="ملخص الأجهزة"
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 sm:gap-4"
        >
          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-[#14151B]">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">عدد الأجهزة الكلي</p>
            <p
              data-testid="metric-total-devices"
              className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-zinc-950 tabular-nums dark:text-white"
            >
              {dashboard.totalDevices}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-[#14151B]">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">أونلاين دلوقتي</p>
            <p
              data-testid="metric-online-now"
              className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-emerald-600 tabular-nums dark:text-emerald-400 flex items-center gap-2"
            >
              <span className="h-3 w-3 rounded-full bg-emerald-500 animate-pulse" />
              <span>{onlineNowCount}</span>
            </p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-[#14151B]">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">نشط النهارده</p>
            <p
              data-testid="metric-active-today"
              className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-sky-600 tabular-nums dark:text-sky-400"
            >
              {dashboard.activeToday}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-[#14151B]">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">المتثبتين (PWA)</p>
            <p
              data-testid="metric-installed-devices"
              className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-emerald-600 tabular-nums dark:text-emerald-400"
            >
              {dashboard.installedCount}
            </p>
          </div>
        </section>

        {/* Global App Settings Panel */}
        <section className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5 dark:border-zinc-800 dark:bg-[#14151B]">
          <div className="mb-4 flex items-center gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800">
            <Sparkles className="h-4 w-4 text-sky-500" />
            <h2 className="text-sm font-bold text-zinc-950 dark:text-white">إعدادات التطبيق العامة</h2>
          </div>

          <form onSubmit={handleSaveGlobalSettings} className="space-y-4">
            {/* Announcement Banner Text */}
            <div>
              <label
                htmlFor="admin-announcement"
                className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300"
              >
                <Megaphone className="h-3.5 w-3.5 text-sky-500" />
                <span>رسالة إعلان تظهر للكل</span>
              </label>
              <textarea
                id="admin-announcement"
                rows={2}
                value={settingsDraft.announcement}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({ ...prev, announcement: e.target.value }))
                }
                placeholder="اتركه فارغاً لإخفاء الإعلان..."
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 outline-none focus:border-sky-500 focus:bg-white dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
              />
            </div>

            {/* Feature Toggles + Daily Image Limit */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-3 dark:border-zinc-800 dark:bg-zinc-900/60">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  <ImageIcon className="h-4 w-4 text-sky-500" />
                  <span>الصور</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settingsDraft.imagesEnabled}
                  onClick={() =>
                    setSettingsDraft((prev) => ({ ...prev, imagesEnabled: !prev.imagesEnabled }))
                  }
                  className={`min-h-[34px] min-w-[64px] rounded-lg border px-2.5 text-xs font-bold transition-colors ${
                    settingsDraft.imagesEnabled
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'border-zinc-300 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  {settingsDraft.imagesEnabled ? 'مفعّل' : 'متوقف'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-3 dark:border-zinc-800 dark:bg-zinc-900/60">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  <Volume2 className="h-4 w-4 text-sky-500" />
                  <span>الصوت</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settingsDraft.voiceEnabled}
                  onClick={() =>
                    setSettingsDraft((prev) => ({ ...prev, voiceEnabled: !prev.voiceEnabled }))
                  }
                  className={`min-h-[34px] min-w-[64px] rounded-lg border px-2.5 text-xs font-bold transition-colors ${
                    settingsDraft.voiceEnabled
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'border-zinc-300 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  {settingsDraft.voiceEnabled ? 'مفعّل' : 'متوقف'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-3 dark:border-zinc-800 dark:bg-zinc-900/60">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  <Music className="h-4 w-4 text-sky-500" />
                  <span>الأغاني</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settingsDraft.songsEnabled}
                  onClick={() =>
                    setSettingsDraft((prev) => ({ ...prev, songsEnabled: !prev.songsEnabled }))
                  }
                  className={`min-h-[34px] min-w-[64px] rounded-lg border px-2.5 text-xs font-bold transition-colors ${
                    settingsDraft.songsEnabled
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'border-zinc-300 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  {settingsDraft.songsEnabled ? 'مفعّل' : 'متوقف'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-3 dark:border-zinc-800 dark:bg-zinc-900/60">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  <AudioLines className="h-4 w-4 text-sky-500" />
                  <span>تحليل الصوت والمزيكا</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  data-testid="admin-toggle-audio-analysis"
                  aria-checked={settingsDraft.audioAnalysisEnabled}
                  onClick={() =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      audioAnalysisEnabled: !prev.audioAnalysisEnabled,
                    }))
                  }
                  className={`min-h-[34px] min-w-[64px] rounded-lg border px-2.5 text-xs font-bold transition-colors ${
                    settingsDraft.audioAnalysisEnabled
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'border-zinc-300 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  {settingsDraft.audioAnalysisEnabled ? 'مفعّل' : 'متوقف'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/60">
                <label
                  htmlFor="admin-daily-image-limit"
                  className="text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                >
                  حد الصور اليومي
                </label>
                <input
                  id="admin-daily-image-limit"
                  type="number"
                  min={0}
                  max={1000}
                  value={settingsDraft.dailyImageLimit}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      dailyImageLimit: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-20 rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-center font-mono text-sm font-bold text-zinc-900 tabular-nums outline-none focus:border-sky-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                data-testid="admin-save-settings"
                disabled={savingSettings || !dashboard.dbConnected}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-zinc-900 px-5 py-2 text-xs font-bold text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                <Save className="h-4 w-4" />
                <span>{savingSettings ? 'جاري الحفظ...' : 'حفظ الإعدادات'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Devices List Section */}
        <section className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5 dark:border-zinc-800 dark:bg-[#14151B]">
          <div className="mb-4 flex flex-col gap-3 border-b border-zinc-200 pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-sky-500" />
              <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                الأجهزة المسجلة (مرتبة بآخر ظهور)
              </h2>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:flex-wrap">
              <button
                type="button"
                onClick={handleClearTestLogs}
                className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-xs font-bold text-orange-700 hover:bg-orange-100 dark:border-orange-900/60 dark:bg-orange-950/40 dark:text-orange-300"
                title="مسح السجلات غير المسمّاة وغير المحظورة على الخطة المجانية"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>مسح السجلات التجريبية</span>
              </button>

              <div className="relative">
                <Search className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث بالاسم أو المعرّف..."
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 py-2 pe-3 ps-8 text-xs text-zinc-900 outline-none focus:border-sky-500 sm:w-56 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                />
              </div>

              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: 'all', label: 'الكل' },
                    { id: 'today', label: 'نشط النهارده' },
                    { id: 'installed', label: 'المتثبتين' },
                    { id: 'blocked', label: 'المحظورين' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      filterTab === tab.id
                        ? 'border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredDevices.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              {dashboard.devices.length === 0
                ? 'لا توجد أجهزة مسجلة حتى الآن.'
                : 'لا توجد أجهزة مطابقة للبحث.'}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredDevices.map((dev) => {
                const draft = deviceDrafts[dev.id] ?? {
                  name: dev.name || '',
                  plan: dev.plan || 'free',
                  paidUntilDate: dev.paid_until ? dev.paid_until.slice(0, 10) : '',
                };
                const isSavingThis = savingDeviceId === dev.id;
                const isOnline = isOnlineDevice(dev.last_seen);

                return (
                  <div
                    key={dev.id}
                    data-testid={`admin-device-row-${dev.id}`}
                    className={`rounded-xl border p-3.5 sm:p-4 transition-colors ${
                      dev.blocked
                        ? 'border-red-300/80 bg-red-50/40 dark:border-red-900/60 dark:bg-red-950/15'
                        : 'border-zinc-200 bg-zinc-50/50 dark:border-zinc-800 dark:bg-zinc-900/40'
                    }`}
                  >
                    {/* Metadata summary line */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 pb-2.5 dark:border-zinc-800">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-bold text-zinc-950 dark:text-white">
                            {dev.name || 'جهاز بدون اسم'}
                          </span>
                          <span
                            className={`font-semibold ${
                              dev.blocked
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {dev.blocked ? 'محظور' : 'مسموح'}
                          </span>
                          {isOnline && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                              <span>أونلاين</span>
                            </span>
                          )}
                        </div>
                        <p className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                          {dev.id}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                        <span>آخر ظهور: {formatArabicDateTime(dev.last_seen)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{dev.installed ? 'متثبت PWA' : 'متصفح'}</span>
                        <span aria-hidden="true">·</span>
                        <span>أول ظهور: {formatArabicDateOnly(dev.first_seen)}</span>
                      </div>
                    </div>

                    {/* Editable controls (mobile responsive grid) */}
                    <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                          تسمية الجهاز
                        </label>
                        <input
                          type="text"
                          value={draft.name}
                          onChange={(e) =>
                            setDeviceDrafts((prev) => ({
                              ...prev,
                              [dev.id]: { ...draft, name: e.target.value },
                            }))
                          }
                          placeholder="مثال: موبايل أحمد"
                          className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-900 outline-none focus:border-sky-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                          الخطة
                        </label>
                        <select
                          value={draft.plan}
                          onChange={(e) =>
                            setDeviceDrafts((prev) => ({
                              ...prev,
                              [dev.id]: { ...draft, plan: e.target.value },
                            }))
                          }
                          className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-900 outline-none focus:border-sky-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                        >
                          <option value="free">مجانية (Free)</option>
                          <option value="pro">احترافية (Pro)</option>
                          <option value="vip">VIP</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                          انتهاء الاشتراك
                        </label>
                        <input
                          type="date"
                          value={draft.paidUntilDate}
                          onChange={(e) =>
                            setDeviceDrafts((prev) => ({
                              ...prev,
                              [dev.id]: { ...draft, paidUntilDate: e.target.value },
                            }))
                          }
                          className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-2 font-mono text-xs text-zinc-900 outline-none [color-scheme:light] focus:border-sky-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:[color-scheme:dark]"
                        />
                      </div>

                      <div className="flex items-end gap-2">
                        <button
                          type="button"
                          disabled={isSavingThis}
                          onClick={() => handleSaveDevice(dev)}
                          className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-2 text-xs font-bold text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>{isSavingThis ? 'حفظ...' : 'حفظ'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isSavingThis}
                          onClick={() => handleSaveDevice(dev, { blocked: !dev.blocked })}
                          className={`inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg border px-3 py-2 text-xs font-bold transition-colors disabled:opacity-50 ${
                            dev.blocked
                              ? 'border-emerald-300 bg-white text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-zinc-900 dark:text-emerald-300'
                              : 'border-red-300 bg-white text-red-700 hover:bg-red-50 dark:border-red-900 dark:bg-zinc-900 dark:text-red-400'
                          }`}
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>{dev.blocked ? 'فك حظر' : 'حظر'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isSavingThis}
                          onClick={() => handleDeleteDevice(dev.id)}
                          className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-2 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/60 dark:bg-zinc-900 dark:text-red-400"
                          title="حذف الجهاز"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

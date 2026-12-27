import { useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, Lock, Mail, User, UserPlus, LogIn } from 'lucide-react';
import { auth } from '../firebase';
import type { Language } from '../types';
import { translateFirebaseAuthError } from '../utils/userDataValidation';
import { AHMED_AVATAR_URL } from './BrandLogo';

type AuthViewMode = 'signin' | 'signup' | 'forgot';

interface AuthGateProps {
  language?: Language;
  onAudioUnlock?: () => void;
}

export function AuthGate({ language = 'ar', onAudioUnlock }: AuthGateProps) {
  const [mode, setMode] = useState<AuthViewMode>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const isAr = language !== 'en';

  const switchMode = (nextMode: AuthViewMode) => {
    setMode(nextMode);
    setErrorMsg(null);
    setInfoMsg(null);
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    onAudioUnlock?.();
    setErrorMsg(null);
    setInfoMsg(null);

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMsg(isAr ? 'يرجى إدخال البريد الإلكتروني.' : 'Please enter your email.');
      return;
    }

    if (mode === 'forgot') {
      setIsSubmitting(true);
      try {
        await sendPasswordResetEmail(auth, cleanEmail);
        setInfoMsg(
          isAr
            ? 'تم إرسال رابط استعادة كلمة السر إلى بريدك الإلكتروني. راجع صندوق الوارد أو الرسائل غير المرغوب فيها.'
            : 'Password reset link sent to your email. Please check your inbox or spam folder.'
        );
      } catch (err) {
        setErrorMsg(translateFirebaseAuthError(err, language));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!password) {
      setErrorMsg(isAr ? 'يرجى إدخال كلمة السر.' : 'Please enter your password.');
      return;
    }

    if (mode === 'signup') {
      if (password.length < 6) {
        setErrorMsg(
          isAr
            ? 'كلمة السر يجب أن لا تقل عن 6 أحرف أو أرقام.'
            : 'Password must be at least 6 characters.'
        );
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg(
          isAr ? 'كلمتا السر غير متطابقتين.' : 'Passwords do not match.'
        );
        return;
      }

      setIsSubmitting(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        const cleanName = displayName.trim();
        if (cleanName) {
          await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
        }
      } catch (err) {
        setErrorMsg(translateFirebaseAuthError(err, language));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // Sign In
    setIsSubmitting(true);
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, password);
    } catch (err) {
      setErrorMsg(translateFirebaseAuthError(err, language));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      data-testid="login-screen"
      className="relative flex min-h-dvh w-full flex-col items-center justify-center overflow-y-auto bg-[#09090D] px-4 py-8 text-white"
    >
      {/* Ambient subtle sky glow matching brand accent */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-72 opacity-25 blur-3xl"
        style={{
          background:
            'radial-gradient(circle at 50% 0%, #38bdf8 0%, #2563eb 38%, transparent 75%)',
        }}
      />

      <main className="relative z-10 w-full max-w-[420px] space-y-6 rounded-3xl border border-zinc-800/90 bg-[#121218]/95 p-6 shadow-2xl backdrop-blur-md sm:p-7">
        {/* Brand Header */}
        <header className="flex flex-col items-center text-center space-y-3">
          <div
            className="flex h-20 w-20 items-center justify-center rounded-full p-[3px] shadow-lg"
            style={{
              background:
                'linear-gradient(135deg, #ffffff 0%, #bae6fd 35%, #38bdf8 70%, #2563eb 100%)',
            }}
          >
            <img
              src={AHMED_AVATAR_URL}
              alt="أحمد أبو النيل"
              className="h-full w-full rounded-full object-cover object-[28%_18%]"
            />
          </div>
          <div className="space-y-1">
            <h1 className="text-xl font-bold tracking-tight text-white">
              {mode === 'signup'
                ? 'إنشاء حساب جديد'
                : mode === 'forgot'
                  ? 'استعادة كلمة السر'
                  : 'مرحباً بك في أحمد أبو النيل'}
            </h1>
            <p className="text-xs leading-5 text-zinc-400">
              {mode === 'signup'
                ? 'أنشئ حسابك الشخصي لحفظ محادثاتك وإعداداتك بأمان.'
                : mode === 'forgot'
                  ? 'أدخل بريدك الإلكتروني لإرسال رابط إعادة تعيين كلمة السر.'
                  : 'سجّل الدخول للمتابعة إلى محادثاتك الشخصية وذاكرة المساعد.'}
            </p>
          </div>
        </header>

        {/* Sign In / Create Account Mode Switcher (ChatGPT clean segmented bar with white buttons) */}
        {mode !== 'forgot' && (
          <div
            role="tablist"
            aria-label="طريقة المصادقة"
            className="grid grid-cols-2 gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-1.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              data-testid="auth-tab-signin"
              onClick={() => switchMode('signin')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border bg-white px-3 py-2 text-xs font-bold text-zinc-900 transition-all hover:bg-zinc-100 ${
                mode === 'signin'
                  ? 'border-sky-500 ring-2 ring-sky-400/60 shadow-xs'
                  : 'border-zinc-200 opacity-85'
              }`}
            >
              <LogIn className="h-3.5 w-3.5 shrink-0 text-zinc-900" />
              <span>تسجيل الدخول</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              data-testid="auth-tab-signup"
              onClick={() => switchMode('signup')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border bg-white px-3 py-2 text-xs font-bold text-zinc-900 transition-all hover:bg-zinc-100 ${
                mode === 'signup'
                  ? 'border-sky-500 ring-2 ring-sky-400/60 shadow-xs'
                  : 'border-zinc-200 opacity-85'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5 shrink-0 text-zinc-900" />
              <span>إنشاء حساب</span>
            </button>
          </div>
        )}

        {/* Status Feedback */}
        {errorMsg && (
          <div
            role="alert"
            data-testid="auth-error-banner"
            className="rounded-xl border border-red-500/40 bg-red-950/60 px-3.5 py-2.5 text-xs leading-5 text-red-200"
          >
            {errorMsg}
          </div>
        )}

        {infoMsg && (
          <div
            role="status"
            data-testid="auth-info-banner"
            className="flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/60 px-3.5 py-2.5 text-xs leading-5 text-emerald-200"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span>{infoMsg}</span>
          </div>
        )}

        {/* Email & Password Form */}
        <form onSubmit={handleEmailSubmit} className="space-y-3.5" noValidate>
          {mode === 'signup' && (
            <div className="space-y-1.5">
              <label htmlFor="auth-name" className="block text-xs font-semibold text-zinc-300">
                الاسم الظاهر (اختياري)
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute top-1/2 start-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="مثال: أحمد"
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-900/90 py-2.5 ps-10 pe-3.5 text-sm text-white placeholder-zinc-500 outline-none transition-colors focus:border-sky-400"
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="auth-email" className="block text-xs font-semibold text-zinc-300">
              البريد الإلكتروني
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 start-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                id="auth-email"
                type="email"
                dir="ltr"
                autoComplete="email"
                required
                maxLength={160}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className={`w-full rounded-xl border border-zinc-700 bg-zinc-900/90 py-2.5 text-sm text-white placeholder-zinc-500 outline-none transition-colors focus:border-sky-400 ${
                  isAr ? 'pl-3.5 pr-10 text-left' : 'pl-10 pr-3.5 text-left'
                }`}
              />
            </div>
          </div>

          {mode !== 'forgot' && (
            <div className="space-y-1.5">
              <label htmlFor="auth-password" className="block text-xs font-semibold text-zinc-300">
                كلمة السر
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 start-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className={`w-full rounded-xl border border-zinc-700 bg-zinc-900/90 py-2.5 text-sm text-white placeholder-zinc-500 outline-none transition-colors focus:border-sky-400 ${
                    isAr ? 'pl-12 pr-10 text-left' : 'pl-10 pr-12 text-left'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}
                  className="absolute top-1/2 end-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
                >
                  {showPassword ? (
                    <EyeOff className="h-3.5 w-3.5 text-zinc-900" />
                  ) : (
                    <Eye className="h-3.5 w-3.5 text-zinc-900" />
                  )}
                </button>
              </div>
            </div>
          )}

          {mode === 'signup' && (
            <div className="space-y-1.5">
              <label
                htmlFor="auth-confirm-password"
                className="block text-xs font-semibold text-zinc-300"
              >
                تأكيد كلمة السر
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 start-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <input
                  id="auth-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className={`w-full rounded-xl border border-zinc-700 bg-zinc-900/90 py-2.5 text-sm text-white placeholder-zinc-500 outline-none transition-colors focus:border-sky-400 ${
                    isAr ? 'pl-3.5 pr-10 text-left' : 'pl-10 pr-3.5 text-left'
                  }`}
                />
              </div>
            </div>
          )}

          {mode === 'signin' && (
            <div className="flex justify-end">
              <button
                type="button"
                data-testid="forgot-password-button"
                onClick={() => switchMode('forgot')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
              >
                <KeyRound className="h-3.5 w-3.5 text-zinc-900" />
                <span>نسيت كلمة السر؟</span>
              </button>
            </div>
          )}

          <button
            type="submit"
            data-testid="auth-submit-button"
            disabled={isSubmitting}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-bold text-zinc-900 shadow-sm transition-colors hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-900/30 border-t-zinc-900" />
            ) : mode === 'signup' ? (
              <UserPlus className="h-4 w-4 shrink-0 text-zinc-900" />
            ) : mode === 'forgot' ? (
              <Mail className="h-4 w-4 shrink-0 text-zinc-900" />
            ) : (
              <LogIn className="h-4 w-4 shrink-0 text-zinc-900" />
            )}
            <span>
              {mode === 'signup'
                ? 'إنشاء الحساب والدخول'
                : mode === 'forgot'
                  ? 'إرسال رابط إعادة التعيين'
                  : 'تسجيل الدخول بالإيميل'}
            </span>
          </button>

          {mode === 'forgot' && (
            <button
              type="button"
              data-testid="back-to-signin-button"
              onClick={() => switchMode('signin')}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-2xl border border-zinc-200 bg-white px-4 py-2 text-xs font-semibold text-zinc-900 shadow-xs transition-colors hover:bg-zinc-100"
            >
              <ArrowRight className="h-4 w-4 shrink-0 text-zinc-900" />
              <span>العودة لتسجيل الدخول</span>
            </button>
          )}
        </form>
      </main>
    </div>
  );
}

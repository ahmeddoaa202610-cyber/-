import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import type { Language } from '../types';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { shouldShowInstallButton } from '../utils/pwaInstall';

interface PWAInstallButtonProps {
  language: Language;
}

export function PWAInstallButton({ language }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (!shouldShowInstallButton(isInstalled)) {
    return null;
  }

  const label = language === 'ar' ? 'تثبيت التطبيق' : 'Install App';

  const handleClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome !== 'unavailable') return;
    }
    setShowGuideModal(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label={label}
        title={label}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-purple-500/40 bg-purple-600/90 px-3 text-xs font-medium text-white shadow-sm transition-colors hover:bg-purple-500 whitespace-nowrap"
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>{label}</span>
      </button>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={label}
        >
          <div className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-[#141418]">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-zinc-950 dark:text-white">{label}</h3>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label={language === 'ar' ? 'إغلاق' : 'Close'}
                className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-3 space-y-2 text-sm leading-6 text-zinc-700 dark:text-zinc-300">
                <li className="flex items-center gap-2">
                  <span>1.</span>
                  <span>
                    {language === 'ar' ? 'اضغط على زر المشاركة' : 'Tap the Share button'}
                  </span>
                  <Share className="inline h-4 w-4 shrink-0 text-purple-500" />
                  <span>{language === 'ar' ? 'في أسفل المتصفح.' : 'in Safari.'}</span>
                </li>
                <li>
                  {language === 'ar'
                    ? '2. اختر "إضافة إلى الشاشة الرئيسية" (Add to Home Screen).'
                    : '2. Scroll down and tap "Add to Home Screen".'}
                </li>
              </ol>
            ) : (
              <p className="mt-3 text-sm leading-6 text-zinc-700 dark:text-zinc-300">
                {language === 'ar'
                  ? 'افتح قائمة المتصفح أو اضغط على أيقونة التثبيت في شريط العنوان، ثم اختر "تثبيت التطبيق" لإضافة أحمد أبو النيل إلى شاشتك الرئيسية.'
                  : 'Open your browser menu or click the install icon in the address bar and select "Install App".'}
              </p>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="mt-4 w-full rounded-xl bg-purple-600 py-2.5 text-sm font-medium text-white transition-colors hover:bg-purple-500"
            >
              {language === 'ar' ? 'حسناً' : 'Got it'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

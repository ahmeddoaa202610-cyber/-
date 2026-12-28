import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import AdminDashboard from './pages/AdminDashboard.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

const SW_CACHE_VERSION = 'aan-sw-v5-admin';
const SW_VERSION_STORAGE_KEY = 'aan_sw_cache_version';

async function refreshOutdatedServiceWorkerCaches(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const prevVersion = window.localStorage.getItem(SW_VERSION_STORAGE_KEY);
    if (prevVersion !== SW_CACHE_VERSION) {
      if ('caches' in window) {
        const names = await window.caches.keys();
        await Promise.all(names.map((name) => window.caches.delete(name)));
      }
      window.localStorage.setItem(SW_VERSION_STORAGE_KEY, SW_CACHE_VERSION);
    }
  } catch {
    // Ignore storage/cache errors in restricted WebViews
  }
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  void refreshOutdatedServiceWorkerCaches().then(() => {
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        updateSW(true);
      },
    });
    navigator.serviceWorker.ready
      .then((registration) => {
        registration.update().catch(() => {});
      })
      .catch(() => {});
  });
}

const isAdminRoute =
  typeof window !== 'undefined' && /^\/admin(\/|$)/.test(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    {isAdminRoute ? <AdminDashboard /> : <App />}
  </ErrorBoundary>
);

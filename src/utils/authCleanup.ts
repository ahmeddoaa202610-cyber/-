const PRESERVED_APP_KEYS = new Set([
  'aan_ai_conversations_v1',
  'aan_ai_settings_v1',
  'aan_ai_memory_v1',
  'aan_sw_cache_version',
]);

const KNOWN_AUTH_IDB_NAMES = ['firebaseLocalStorageDb'];

export function isAuthStorageKey(key: string): boolean {
  if (!key || PRESERVED_APP_KEYS.has(key)) return false;
  const lower = key.toLowerCase();
  return (
    lower.startsWith('firebase:') ||
    lower.includes('firebase:authuser') ||
    lower.includes('firebase:redirectuser') ||
    lower.includes('firebase:pendingredirect') ||
    lower.includes('firebaselocalstorage') ||
    lower.startsWith('g_state') ||
    lower.startsWith('gapi:') ||
    lower.includes('oauth2')
  );
}

export function isAuthIndexedDbName(name: string): boolean {
  if (!name) return false;
  const lower = name.toLowerCase();
  if (lower.includes('aan_ai')) return false;
  return (
    lower === 'firebaselocalstoragedb' ||
    (lower.includes('firebase') && (lower.includes('auth') || lower.includes('localstorage')))
  );
}

/**
 * Removes legacy Firebase Auth / OAuth session entries from localStorage & IndexedDB
 * without ever touching conversations, settings, or user memory.
 */
export async function clearLegacyAuthStorage(): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && isAuthStorageKey(k)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage access restrictions
  }

  try {
    const ss = window.sessionStorage;
    if (ss) {
      const ssKeys: string[] = [];
      for (let i = 0; i < ss.length; i += 1) {
        const k = ss.key(i);
        if (k && isAuthStorageKey(k)) {
          ssKeys.push(k);
        }
      }
      for (const k of ssKeys) {
        ss.removeItem(k);
      }
    }
  } catch {
    // Ignore
  }

  if (typeof indexedDB === 'undefined') return;

  const targetDbNames = new Set<string>(KNOWN_AUTH_IDB_NAMES);
  try {
    const idbAny = indexedDB as IDBFactory & {
      databases?: () => Promise<Array<{ name?: string }>>;
    };
    if (typeof idbAny.databases === 'function') {
      const dbs = await idbAny.databases();
      for (const db of dbs) {
        if (db?.name && isAuthIndexedDbName(db.name)) {
          targetDbNames.add(db.name);
        }
      }
    }
  } catch {
    // databases() is not supported on all WebViews; fallback set still covers firebaseLocalStorageDb
  }

  await Promise.all(
    Array.from(targetDbNames).map(
      (dbName) =>
        new Promise<void>((resolve) => {
          try {
            const req = indexedDB.deleteDatabase(dbName);
            req.onsuccess = () => resolve();
            req.onerror = () => resolve();
            req.onblocked = () => resolve();
          } catch {
            resolve();
          }
        })
    )
  );
}

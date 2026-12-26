/**
 * Full URL resolvers for API endpoints and WebSockets.
 * Ensures the mobile installed PWA / WebAPK / WebView (and desktop) always resolves
 * full server URLs with proper https:// and wss:// schemes — never file:// or bare localhost.
 */

export const PUBLISHED_SERVER_ORIGIN =
  'https://ais-pre-wndjs5pjw2ipc6lclnzxze-744487182746.europe-west2.run.app';

export interface LocationLike {
  protocol?: string;
  hostname?: string;
  port?: string;
  host?: string;
  origin?: string;
}

export function resolveOriginFromLocation(loc?: LocationLike | null, envApiOrigin?: string): string {
  const configuredOrigin = envApiOrigin?.trim().replace(/\/+$/, '');
  if (configuredOrigin && (configuredOrigin.startsWith('https://') || configuredOrigin.startsWith('http://'))) {
    return configuredOrigin;
  }

  if (!loc) {
    return PUBLISHED_SERVER_ORIGIN;
  }

  const protocol = (loc.protocol || '').toLowerCase();
  const hostname = (loc.hostname || '').toLowerCase();
  const port = loc.port || '';
  const origin = loc.origin || '';

  // Allow local Node/Vite dev & Playwright server on port 3000
  const isLocalDevContainer =
    (hostname === 'localhost' || hostname === '127.0.0.1') && port === '3000';
  if (isLocalDevContainer && origin && origin !== 'null') {
    return origin;
  }

  // Packaged apps / WebViews / Capacitor / file:// / localhost wrappers must hit the published HTTPS domain
  const isPackagedOrLocalWrapper =
    !origin ||
    origin === 'null' ||
    protocol === 'file:' ||
    protocol === 'capacitor:' ||
    protocol === 'ionic:' ||
    protocol === 'app:' ||
    hostname === '' ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0';

  if (isPackagedOrLocalWrapper) {
    return PUBLISHED_SERVER_ORIGIN;
  }

  // Running on an actual deployed HTTPS host (ais-pre-... or ais-dev-... or custom domain)
  if (protocol === 'https:' || protocol === 'http:') {
    return origin;
  }

  return PUBLISHED_SERVER_ORIGIN;
}

export function getServerOrigin(): string {
  const envOrigin =
    typeof import.meta !== 'undefined' && (import.meta as unknown as { env?: Record<string, string> }).env
      ? (import.meta as unknown as { env: Record<string, string> }).env.VITE_API_ORIGIN
      : undefined;

  if (typeof window !== 'undefined' && window.location) {
    return resolveOriginFromLocation(window.location, envOrigin);
  }
  return resolveOriginFromLocation(null, envOrigin);
}

export function getFullServerUrl(endpointPath: string): string {
  if (endpointPath.startsWith('http://') || endpointPath.startsWith('https://')) {
    return endpointPath;
  }
  const origin = getServerOrigin();
  const cleanPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
  return `${origin}${cleanPath}`;
}

export function buildWebSocketUrlFromOrigin(
  serverOrigin: string,
  endpointPath: string,
  queryParams?: Record<string, string | number | boolean | undefined | null>
): string {
  const cleanPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;

  const cleanParams: Record<string, string> = {};
  if (queryParams) {
    for (const [k, v] of Object.entries(queryParams)) {
      if (v !== undefined && v !== null) {
        cleanParams[k] = String(v);
      }
    }
  }
  const qs = Object.keys(cleanParams).length > 0 ? `?${new URLSearchParams(cleanParams).toString()}` : '';

  const parsed = new URL(serverOrigin);
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  // Enforce wss:// on all remote hosts; allow ws:// only for http://localhost:3000 local testing
  const wsProto = !isLocal || parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${parsed.host}${cleanPath}${qs}`;
}

export function getFullWebSocketUrl(
  endpointPath: string,
  queryParams?: Record<string, string | number | boolean | undefined | null>
): string {
  return buildWebSocketUrlFromOrigin(getServerOrigin(), endpointPath, queryParams);
}

/**
 * Full URL resolvers for API endpoints and WebSockets.
 * Ensures the mobile installed PWA (and desktop) always resolves
 * full server URLs with proper http(s) and ws(s) schemes.
 */

export function getServerOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
    return window.location.origin;
  }
  return '';
}

export function getFullServerUrl(endpointPath: string): string {
  if (endpointPath.startsWith('http://') || endpointPath.startsWith('https://')) {
    return endpointPath;
  }
  const origin = getServerOrigin();
  const cleanPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
  return origin ? `${origin}${cleanPath}` : cleanPath;
}

export function getFullWebSocketUrl(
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

  if (typeof window !== 'undefined' && window.location) {
    const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.host || 'localhost:3000';
    return `${wsProto}//${host}${cleanPath}${qs}`;
  }

  return `ws://localhost:3000${cleanPath}${qs}`;
}

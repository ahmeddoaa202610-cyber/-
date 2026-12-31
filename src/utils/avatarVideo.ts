export const AVATAR_TALKING_VIDEO_URL = '/avatar/talking.mp4';
export const AVATAR_IDLE_VIDEO_URL = '/avatar/idle.mp4';

export interface AvatarProbeResponse {
  ok?: boolean;
  status?: number;
  headers?: {
    get?: (name: string) => string | null;
  } | null;
}

export function isValidAvatarVideoResponse(
  res: AvatarProbeResponse | null | undefined
): boolean {
  if (!res || !res.ok) return false;
  const contentType = String(res.headers?.get?.('content-type') || '').trim().toLowerCase();
  return contentType.startsWith('video/');
}

export async function probeAvatarVideoExists(
  url: string,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  try {
    const headRes = await fetchImpl(url, {
      method: 'HEAD',
      cache: 'no-store',
    });
    if (isValidAvatarVideoResponse(headRes)) {
      return true;
    }
    if (headRes.status === 405) {
      const rangeRes = await fetchImpl(url, {
        method: 'GET',
        headers: { Range: 'bytes=0-0' },
        cache: 'no-store',
      });
      return isValidAvatarVideoResponse(rangeRes);
    }
    return false;
  } catch {
    return false;
  }
}

export async function probeDualAvatarVideos(
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  const [hasTalking, hasIdle] = await Promise.all([
    probeAvatarVideoExists(AVATAR_TALKING_VIDEO_URL, fetchImpl),
    probeAvatarVideoExists(AVATAR_IDLE_VIDEO_URL, fetchImpl),
  ]);
  return hasTalking && hasIdle;
}

export function getAvatarMediaMode(opts: {
  hasVideos: boolean;
  videoErrored: boolean;
}): 'video' | 'canvas' {
  return opts.hasVideos && !opts.videoErrored ? 'video' : 'canvas';
}

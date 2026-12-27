const CLIENT_ID_STORAGE_KEY = 'aan_ai_client_id_v1';

export function computeTargetInputDimensions(
  srcWidth: number,
  srcHeight: number,
  minDim = 256,
  maxDim = 1024
): { width: number; height: number } {
  if (!Number.isFinite(srcWidth) || !Number.isFinite(srcHeight) || srcWidth <= 0 || srcHeight <= 0) {
    return { width: maxDim, height: maxDim };
  }

  let scale = 1;
  const maxSide = Math.max(srcWidth, srcHeight);
  const minSide = Math.min(srcWidth, srcHeight);

  if (maxSide > maxDim) {
    scale = maxDim / maxSide;
  } else if (minSide < minDim) {
    scale = Math.min(maxDim / maxSide, minDim / minSide);
  }

  const snap16 = (val: number) => {
    const rounded = Math.round((val) / 16) * 16;
    return Math.max(minDim, Math.min(maxDim, rounded));
  };

  return {
    width: snap16(srcWidth * scale),
    height: snap16(srcHeight * scale),
  };
}

export async function resizeImageDataUrlForFlux(
  dataUrl: string,
  preferredMimeType = 'image/jpeg'
): Promise<{ dataUrl: string; data: string; mimeType: string; width: number; height: number }> {
  if (typeof document === 'undefined') {
    const commaIdx = dataUrl.indexOf(',');
    return {
      dataUrl,
      data: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
      mimeType: preferredMimeType,
      width: 1024,
      height: 1024,
    };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Failed to decode image for resizing'));
    el.src = dataUrl;
  });

  const { width, height } = computeTargetInputDimensions(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  ctx.drawImage(img, 0, 0, width, height);

  const outMime = preferredMimeType === 'image/png' ? 'image/png' : 'image/jpeg';
  const resizedDataUrl = canvas.toDataURL(outMime, 0.9);
  const commaIdx = resizedDataUrl.indexOf(',');
  return {
    dataUrl: resizedDataUrl,
    data: commaIdx >= 0 ? resizedDataUrl.slice(commaIdx + 1) : resizedDataUrl,
    mimeType: outMime,
    width,
    height,
  };
}

export function getOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem(CLIENT_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,80}$/.test(existing)) {
      return existing;
    }
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `cid_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(CLIENT_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return `cid_session_${Date.now()}`;
  }
}

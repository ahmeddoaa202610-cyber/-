import { useState } from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
  variant?: 'default' | 'splash';
}

export const APP_LOGO_URL = '/assets/logo.svg';

/**
 * Custom geometric logo for Ahmed Abou El Nile AI:
 * A clean monogram blending an architectural "A" arch with a flowing Nile curve.
 */
export function BrandLogo({ size = 32, className = '', variant = 'default' }: BrandLogoProps) {
  const isSplash = variant === 'splash';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect
        width="40"
        height="40"
        rx="11"
        className={isSplash ? 'fill-white' : 'fill-zinc-900 dark:fill-zinc-100'}
      />
      <path
        d="M20 8L30.5 30H25.7L20 17.5L14.3 30H9.5L20 8Z"
        className={isSplash ? 'fill-zinc-950' : 'fill-white dark:fill-zinc-950'}
      />
      <path
        d="M11 25.5C14.2 22.8 17.1 22.8 20 24.4C22.9 26 25.8 26 29 23.3"
        stroke="#10B981"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Compressed project-bundled portrait photo of Ahmed Abou El Nile (served from /assets/).
 * Preserves the exact original photo framing without redrawing or distorting features.
 */
export const AHMED_AVATAR_URL = '/assets/ahmed-avatar.webp';

let assetsPreloaded = false;
export function preloadCoreBrandAssets(): void {
  if (assetsPreloaded || typeof window === 'undefined') return;
  assetsPreloaded = true;

  for (const src of [AHMED_AVATAR_URL, APP_LOGO_URL]) {
    const img = new Image();
    img.decoding = 'async';
    img.src = src;
    if (typeof img.decode === 'function') {
      img.decode().catch(() => {});
    }
  }
}

interface AhmedAvatarProps {
  size?: number;
  className?: string;
  alt?: string;
}

export function AhmedAvatar({
  size = 34,
  className = '',
  alt = 'أحمد أبو النيل',
}: AhmedAvatarProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span
        aria-label={alt}
        style={{ width: size, height: size }}
        className={`flex shrink-0 items-center justify-center rounded-full bg-zinc-800 text-xs font-bold text-white ring-1 ring-zinc-700 ${className}`}
      >
        أ
      </span>
    );
  }

  return (
    <img
      src={AHMED_AVATAR_URL}
      alt={alt}
      width={size}
      height={size}
      loading="eager"
      decoding="sync"
      fetchPriority="high"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      style={{ width: size, height: size }}
      className={`shrink-0 select-none rounded-full object-cover object-[35%_22%] ring-1 ring-zinc-300/80 dark:ring-zinc-700/80 ${className}`}
    />
  );
}

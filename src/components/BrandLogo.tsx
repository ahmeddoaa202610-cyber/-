interface BrandLogoProps {
  size?: number;
  className?: string;
  variant?: 'default' | 'splash';
}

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
 * Exact portrait photo attached by the user — never altered or regenerated.
 */
export const AHMED_AVATAR_URL =
  '/assets/aistudio/file_000000004f7482109dcf8961adb654ed_73190b89.png';

interface AhmedAvatarProps {
  size?: number;
  className?: string;
  alt?: string;
}

export function AhmedAvatar({
  size = 32,
  className = '',
  alt = 'أحمد أبو النيل',
}: AhmedAvatarProps) {
  return (
    <img
      src={AHMED_AVATAR_URL}
      alt={alt}
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      style={{ width: size, height: size }}
      className={`shrink-0 rounded-full object-cover object-[50%_38%] ring-1 ring-zinc-300/80 dark:ring-zinc-700/80 ${className}`}
    />
  );
}


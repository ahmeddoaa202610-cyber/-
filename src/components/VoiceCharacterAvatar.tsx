import type { VoicePresetId } from '../types';

interface VoiceCharacterAvatarProps {
  presetId: VoicePresetId;
  alt: string;
  className?: string;
}

export function VoiceCharacterAvatar({
  presetId,
  alt,
  className = 'h-12 w-12 sm:h-15 sm:w-15',
}: VoiceCharacterAvatarProps) {
  if (presetId === 'female') {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`relative shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#F472B6] via-[#EC4899] to-[#DB2777] shadow-inner ${className}`}
      >
        <svg viewBox="0 0 80 80" className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id="vg-female-bg" cx="50%" cy="35%" r="65%">
              <stop offset="0%" stopColor="#F9A8D4" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#BE185D" stopOpacity="0.15" />
            </radialGradient>
          </defs>
          <rect width="80" height="80" fill="url(#vg-female-bg)" />
          {/* Flowing dark brown hair back */}
          <path
            d="M19 42 C18 20, 29 12, 40 12 C52 12, 62 21, 61 44 C61 56, 56 64, 52 66 L28 66 C23 63, 19 54, 19 42 Z"
            fill="#2B1A16"
          />
          {/* Soft pink sweater/top */}
          <path d="M18 80 C20 62, 29 56, 40 56 C51 56, 60 62, 62 80 Z" fill="#FBCFE8" />
          <path d="M32 56 Q40 65 48 56" fill="#E8B8A2" />
          {/* Neck */}
          <rect x="34" y="48" width="12" height="11" rx="5" fill="#F1C3AE" />
          {/* Face */}
          <ellipse cx="40" cy="36" rx="13.5" ry="15.5" fill="#F6CEBB" />
          {/* Rosy cheeks */}
          <ellipse cx="31.5" cy="40" rx="3.2" ry="1.8" fill="#F472B6" opacity="0.28" />
          <ellipse cx="48.5" cy="40" rx="3.2" ry="1.8" fill="#F472B6" opacity="0.28" />
          {/* Eyes & Brows */}
          <path d="M31.5 31.5 Q34.5 29.8 37.2 31.2" stroke="#3B231E" strokeWidth="1.6" fill="none" strokeLinecap="round" />
          <path d="M42.8 31.2 Q45.5 29.8 48.5 31.5" stroke="#3B231E" strokeWidth="1.6" fill="none" strokeLinecap="round" />
          <circle cx="34.5" cy="35" r="2.1" fill="#2A1814" />
          <circle cx="45.5" cy="35" r="2.1" fill="#2A1814" />
          <circle cx="35.1" cy="34.3" r="0.65" fill="#FFFFFF" />
          <circle cx="46.1" cy="34.3" r="0.65" fill="#FFFFFF" />
          {/* Nose & warm smile */}
          <path d="M40 36.5 Q39.2 39.8 40.5 40.5" stroke="#D99F86" strokeWidth="1.2" fill="none" strokeLinecap="round" />
          <path d="M35.5 44 Q40 47.2 44.5 44" stroke="#B85D66" strokeWidth="1.8" fill="none" strokeLinecap="round" />
          {/* Hair bangs wave */}
          <path
            d="M25 32 C26 20, 35 16, 42 16 C48 16, 55 21, 54 33 C51 25, 45 22, 39 23 C33 24, 28 27, 25 32 Z"
            fill="#3A241E"
          />
        </svg>
      </div>
    );
  }

  if (presetId === 'robot') {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`relative shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#38BDF8] via-[#2563EB] to-[#1D4ED8] shadow-inner ${className}`}
      >
        <svg viewBox="0 0 80 80" className="h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id="vg-robot-shell" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#CBD5E1" />
            </linearGradient>
          </defs>
          {/* Body */}
          <path d="M22 80 C22 62, 30 57, 40 57 C50 57, 58 62, 58 80 Z" fill="url(#vg-robot-shell)" />
          <rect x="34" y="65" width="12" height="5" rx="2.5" fill="#38BDF8" opacity="0.85" />
          {/* Neck */}
          <rect x="35" y="51" width="10" height="8" rx="3" fill="#64748B" />
          {/* Headband arc */}
          <path d="M18 39 C18 16, 62 16, 62 39" stroke="#1E40AF" strokeWidth="4.5" fill="none" strokeLinecap="round" />
          {/* Side headphones */}
          <rect x="13" y="30" width="8" height="17" rx="4" fill="#38BDF8" stroke="#0F172A" strokeWidth="1.2" />
          <rect x="59" y="30" width="8" height="17" rx="4" fill="#38BDF8" stroke="#0F172A" strokeWidth="1.2" />
          {/* Rounded robot head */}
          <rect x="19" y="20" width="42" height="33" rx="15" fill="url(#vg-robot-shell)" />
          {/* Dark screen visor */}
          <rect x="24" y="26" width="32" height="21" rx="9" fill="#0B1220" />
          {/* Glowing cyan eyes */}
          <circle cx="33" cy="36.5" r="3.6" fill="#38BDF8" />
          <circle cx="47" cy="36.5" r="3.6" fill="#38BDF8" />
          <circle cx="34.1" cy="35.4" r="1.2" fill="#E0F2FE" />
          <circle cx="48.1" cy="35.4" r="1.2" fill="#E0F2FE" />
          {/* Subtle digital smile */}
          <path d="M36 42.2 Q40 44.5 44 42.2" stroke="#38BDF8" strokeWidth="1.4" fill="none" strokeLinecap="round" />
        </svg>
      </div>
    );
  }

  if (presetId === 'natural') {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`relative shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#FB923C] via-[#F97316] to-[#EA580C] shadow-inner ${className}`}
      >
        <svg viewBox="0 0 80 80" className="h-full w-full" aria-hidden="true">
          {/* Black hoodie */}
          <path d="M16 80 C18 61, 28 56, 40 56 C52 56, 62 61, 64 80 Z" fill="#18181B" />
          <path d="M31 56 Q40 66 49 56" fill="#27272A" />
          <line x1="35" y1="62" x2="35" y2="76" stroke="#52525B" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="45" y1="62" x2="45" y2="76" stroke="#52525B" strokeWidth="1.5" strokeLinecap="round" />
          {/* Neck */}
          <rect x="34" y="48" width="12" height="11" rx="5" fill="#E5B194" />
          {/* Ears */}
          <circle cx="25.5" cy="37" r="3" fill="#E5B194" />
          <circle cx="54.5" cy="37" r="3" fill="#E5B194" />
          {/* Face */}
          <path d="M26 33 C26 22, 54 22, 54 33 L53.5 41 C53 49, 46 53, 40 53 C34 53, 27 49, 26.5 41 Z" fill="#ECC0A6" />
          {/* Thick natural dark hair */}
          <path
            d="M24 34 C23 19, 32 13, 40 13 C49 13, 57 20, 56 34 C54 27, 49 23, 40 23 C31 23, 26 27, 24 34 Z"
            fill="#1F1715"
          />
          <path d="M29 22 Q35 16 42 18 Q48 16 52 23" stroke="#1F1715" strokeWidth="3.2" fill="none" strokeLinecap="round" />
          {/* Eyebrows & warm eyes */}
          <path d="M30.5 32 Q34 30.2 37 31.8" stroke="#1F1715" strokeWidth="1.8" fill="none" strokeLinecap="round" />
          <path d="M43 31.8 Q46 30.2 49.5 32" stroke="#1F1715" strokeWidth="1.8" fill="none" strokeLinecap="round" />
          <circle cx="34" cy="35.5" r="2" fill="#1C1412" />
          <circle cx="46" cy="35.5" r="2" fill="#1C1412" />
          <circle cx="34.6" cy="34.9" r="0.6" fill="#FFFFFF" />
          <circle cx="46.6" cy="34.9" r="0.6" fill="#FFFFFF" />
          {/* Nose & confident friendly smile */}
          <path d="M40 36.5 L39.3 40.8 L41 41.2" stroke="#C98F73" strokeWidth="1.3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M35 45 Q40 48.2 45 45" stroke="#9B5849" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        </svg>
      </div>
    );
  }

  if (presetId === 'child') {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`relative shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#4ADE80] via-[#22C55E] to-[#16A34A] shadow-inner ${className}`}
      >
        <svg viewBox="0 0 80 80" className="h-full w-full" aria-hidden="true">
          {/* Bright blue hoodie */}
          <path d="M18 80 C20 63, 29 58, 40 58 C51 58, 60 63, 62 80 Z" fill="#1D4ED8" />
          <path d="M31 58 Q40 66 49 58" fill="#1E40AF" />
          {/* Neck */}
          <rect x="35" y="50" width="10" height="10" rx="4" fill="#F1C2AC" />
          {/* Ears */}
          <circle cx="25.5" cy="39" r="3" fill="#F1C2AC" />
          <circle cx="54.5" cy="39" r="3" fill="#F1C2AC" />
          {/* Round kid face */}
          <circle cx="40" cy="38" r="14.5" fill="#F7CEBB" />
          {/* Playful curly dark hair */}
          <path
            d="M25 35 C24 21, 32 16, 40 16 C48 16, 56 21, 55 35 C52 28, 46 25, 40 26 C34 25, 28 28, 25 35 Z"
            fill="#3B231A"
          />
          <circle cx="33" cy="21" r="4" fill="#3B231A" />
          <circle cx="41" cy="19" r="4.5" fill="#3B231A" />
          <circle cx="48" cy="22" r="3.8" fill="#3B231A" />
          {/* Bright eyes */}
          <circle cx="34" cy="37" r="2.2" fill="#231612" />
          <circle cx="46" cy="37" r="2.2" fill="#231612" />
          <circle cx="34.7" cy="36.2" r="0.75" fill="#FFFFFF" />
          <circle cx="46.7" cy="36.2" r="0.75" fill="#FFFFFF" />
          {/* Rosy cheeks */}
          <ellipse cx="30" cy="41.5" rx="2.8" ry="1.6" fill="#FB7185" opacity="0.28" />
          <ellipse cx="50" cy="41.5" rx="2.8" ry="1.6" fill="#FB7185" opacity="0.28" />
          {/* Big cheerful smile */}
          <path d="M33.5 44 Q40 50.5 46.5 44 Z" fill="#FFFFFF" stroke="#B95D5D" strokeWidth="1.2" />
        </svg>
      </div>
    );
  }

  // 'mature'
  return (
    <div
      role="img"
      aria-label={alt}
      className={`relative shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#C084FC] via-[#A855F7] to-[#7E22CE] shadow-inner ${className}`}
    >
      <svg viewBox="0 0 80 80" className="h-full w-full" aria-hidden="true">
        {/* Black hijab & modest shawl */}
        <path
          d="M17 80 C18 62, 22 42, 23 32 C24 18, 32 13, 40 13 C48 13, 56 18, 57 32 C58 42, 62 62, 63 80 Z"
          fill="#18181B"
        />
        {/* Subtle hijab drape lines */}
        <path d="M22 60 Q40 69 58 60" stroke="#3F3F46" strokeWidth="1.4" fill="none" />
        <path d="M24 68 Q40 76 56 68" stroke="#27272A" strokeWidth="1.3" fill="none" />
        {/* Warm mature face inside hijab */}
        <ellipse cx="40" cy="36.5" rx="12.5" ry="14" fill="#EFC3AC" />
        {/* Subtle hairline wrap */}
        <path d="M27.5 31 Q40 23 52.5 31" stroke="#27272A" strokeWidth="2.5" fill="none" />
        {/* Gentle eyebrows & warm kind eyes */}
        <path d="M32 32.5 Q34.8 31 37.5 32.2" stroke="#44332E" strokeWidth="1.4" fill="none" strokeLinecap="round" />
        <path d="M42.5 32.2 Q45.2 31 48 32.5" stroke="#44332E" strokeWidth="1.4" fill="none" strokeLinecap="round" />
        <circle cx="34.8" cy="35.8" r="1.9" fill="#2A1C18" />
        <circle cx="45.2" cy="35.8" r="1.9" fill="#2A1C18" />
        <circle cx="35.3" cy="35.2" r="0.6" fill="#FFFFFF" />
        <circle cx="45.7" cy="35.2" r="0.6" fill="#FFFFFF" />
        {/* Soft smile lines & gentle smile */}
        <path d="M40 37 Q39.3 40 40.5 40.5" stroke="#C89378" strokeWidth="1.2" fill="none" strokeLinecap="round" />
        <path d="M35.5 44.2 Q40 47 44.5 44.2" stroke="#A65E5A" strokeWidth="1.7" fill="none" strokeLinecap="round" />
      </svg>
    </div>
  );
}

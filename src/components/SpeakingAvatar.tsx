import { useEffect, useRef, useState } from 'react';
import { computeSpeakingMouthState, stepLipOpenness } from '../utils/lipSync';
import { AHMED_AVATAR_URL } from './BrandLogo';

interface SpeakingAvatarProps {
  /** Normalized audio output amplitude [0..1] driven by real Web Audio AnalyserNode when speaking */
  audioLevel: number;
  /** True only while assistant audio is actively playing */
  isSpeaking: boolean;
  /** True while listening or thinking (controls gentle sky-blue halo scale) */
  isListening?: boolean;
  /** Optional tap handler (e.g. interrupt speech / unlock audio) */
  onTap?: () => void;
  ariaLabel: string;
}

// Portrait geometry constants matched to /assets/ahmed-avatar.webp (900x1200)
const SRC_CROP_X = 0;
const SRC_CROP_Y = 0;
const SRC_CROP_SIZE = 610;

// Exact mouth parting line & jaw bounds inside the 610x610 source crop
const MOUTH_LEFT_RATIO_X = 216 / SRC_CROP_SIZE; // ~0.354
const MOUTH_RIGHT_RATIO_X = 328 / SRC_CROP_SIZE; // ~0.538
const MOUTH_CENTER_RATIO_X = 274 / SRC_CROP_SIZE; // ~0.449
const MOUTH_LEFT_RATIO_Y = 426 / SRC_CROP_SIZE; // ~0.698
const MOUTH_RIGHT_RATIO_Y = 448 / SRC_CROP_SIZE; // ~0.734
const MOUTH_CENTER_RATIO_Y = 439 / SRC_CROP_SIZE; // ~0.720
const JAW_END_RATIO_Y = 582 / SRC_CROP_SIZE; // ~0.954 (includes chin + subtle neck feather)

export function SpeakingAvatar({
  audioLevel,
  isSpeaking,
  isListening = false,
  onTap,
  ariaLabel,
}: SpeakingAvatarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [imageReady, setImageReady] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [mouthOpenness, setMouthOpenness] = useState(0);

  const opennessRef = useRef(0);
  const targetLevelRef = useRef(0);
  const isSpeakingRef = useRef(false);

  targetLevelRef.current = isSpeaking ? Math.min(1, Math.max(0, audioLevel)) : 0;
  isSpeakingRef.current = isSpeaking;

  // Load portrait image once
  useEffect(() => {
    let active = true;
    const img = new Image();
    img.decoding = 'sync';
    img.src = AHMED_AVATAR_URL;
    img.onload = () => {
      if (!active) return;
      imgRef.current = img;
      setImageReady(true);
    };
    img.onerror = () => {
      if (!active) return;
      setImageFailed(true);
    };
    return () => {
      active = false;
    };
  }, []);

  // Animate real-time lip-sync envelope smoothly at 60fps when speaking, stopping cleanly on silence
  useEffect(() => {
    let rafId: number | null = null;
    let lastTs = performance.now();

    const drawFrame = (openness: number) => {
      const canvas = canvasRef.current;
      const img = imgRef.current;
      if (!canvas || !img) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const size = canvas.width;
      ctx.clearRect(0, 0, size, size);

      const mouthState = computeSpeakingMouthState(openness);

      // Draw full portrait slightly scaled on loud syllables for natural micro head motion
      ctx.save();
      if (mouthState.headScale > 1) {
        ctx.translate(size / 2, size / 2);
        ctx.scale(mouthState.headScale, mouthState.headScale);
        ctx.translate(-size / 2, -size / 2);
      }

      ctx.drawImage(
        img,
        SRC_CROP_X,
        SRC_CROP_Y,
        SRC_CROP_SIZE,
        SRC_CROP_SIZE,
        0,
        0,
        size,
        size
      );

      // When silent or mouth closed, keep original photo completely untouched
      if (mouthState.openness <= 0.01) {
        ctx.restore();
        return;
      }

      const mouthLeftX = MOUTH_LEFT_RATIO_X * size;
      const mouthRightX = MOUTH_RIGHT_RATIO_X * size;
      const mouthCenterX = MOUTH_CENTER_RATIO_X * size;
      const mouthLeftY = MOUTH_LEFT_RATIO_Y * size;
      const mouthRightY = MOUTH_RIGHT_RATIO_Y * size;
      const mouthCenterY = MOUTH_CENTER_RATIO_Y * size;
      const jawEndY = JAW_END_RATIO_Y * size;

      const maxJawDropPx = Math.max(1.2, mouthState.jawDropRatio * size);

      // 1. Subtle natural dark oral cavity shading along the anatomical lip line
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(mouthLeftX + 2, mouthLeftY);
      ctx.quadraticCurveTo(mouthCenterX, mouthCenterY - 1.5, mouthRightX - 2, mouthRightY);
      ctx.quadraticCurveTo(
        mouthCenterX,
        mouthCenterY + maxJawDropPx * 1.15,
        mouthLeftX + 2,
        mouthLeftY
      );
      ctx.closePath();
      ctx.fillStyle = `rgba(34, 12, 14, ${mouthState.cavityAlpha.toFixed(3)})`;
      ctx.filter = 'blur(1.2px)';
      ctx.fill();
      ctx.restore();

      // 2. Smooth lower-lip + chin pixel articulation (deforms actual photo pixels downward)
      const bandTopX = Math.max(0, Math.floor(mouthLeftX - size * 0.045));
      const bandWidth = Math.min(size - bandTopX, Math.ceil(mouthRightX - mouthLeftX + size * 0.09));
      const bandStartY = Math.floor(Math.min(mouthLeftY, mouthRightY));
      const bandEndY = Math.min(size, Math.ceil(jawEndY));
      const bandHeight = bandEndY - bandStartY;

      if (bandWidth > 4 && bandHeight > 6) {
        const srcScale = SRC_CROP_SIZE / size;
        const cols = 14;
        const rows = 10;
        const colW = bandWidth / cols;
        const rowH = bandHeight / rows;

        for (let r = 0; r < rows; r += 1) {
          const vNorm = (r + 0.5) / rows; // 0 at lip line -> 1 below chin
          // Rises rapidly right under lip parting (0.15) then eases smoothly to 0 below chin
          const verticalWeight = Math.sin(Math.PI * Math.pow(vNorm, 0.72));

          for (let c = 0; c < cols; c += 1) {
            const uNorm = (c + 0.5) / cols; // 0..1 across mouth width
            const horizontalWeight = Math.sin(Math.PI * uNorm);

            const dy = maxJawDropPx * verticalWeight * horizontalWeight;
            const destX = bandTopX + c * colW;
            const destY = bandStartY + r * rowH + dy;

            const srcX = SRC_CROP_X + destX * srcScale;
            const srcY = SRC_CROP_Y + (bandStartY + r * rowH) * srcScale;
            const srcW = colW * srcScale;
            const srcH = rowH * srcScale;

            ctx.drawImage(
              img,
              srcX,
              srcY,
              srcW,
              srcH,
              destX - 0.3,
              destY,
              colW + 0.6,
              rowH + 0.8
            );
          }
        }
      }

      ctx.restore();
    };

    const tick = (now: number) => {
      const dt = now - lastTs;
      lastTs = now;

      const nextOpen = stepLipOpenness({
        currentOpenness: opennessRef.current,
        targetOpenness: targetLevelRef.current,
        dtMs: dt,
        isSpeaking: isSpeakingRef.current,
      });

      const changed = Math.abs(nextOpen - opennessRef.current) > 0.004 || nextOpen !== opennessRef.current;
      opennessRef.current = nextOpen;

      if (changed || nextOpen > 0) {
        drawFrame(nextOpen);
        setMouthOpenness((prev) => (Math.abs(prev - nextOpen) > 0.03 || (nextOpen === 0 && prev !== 0) ? nextOpen : prev));
      } else if (imageReady) {
        drawFrame(0);
      }

      if (isSpeakingRef.current || nextOpen > 0) {
        rafId = requestAnimationFrame(tick);
      }
    };

    if (imageReady) {
      drawFrame(opennessRef.current);
    }

    if (isSpeaking || opennessRef.current > 0) {
      rafId = requestAnimationFrame(tick);
    } else if (opennessRef.current !== 0) {
      opennessRef.current = 0;
      setMouthOpenness(0);
      if (imageReady) drawFrame(0);
    }

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [imageReady, isSpeaking, audioLevel]);

  const haloScale = isSpeaking
    ? 1.06 + audioLevel * 0.14
    : isListening
      ? 1.02 + audioLevel * 0.08
      : 1;

  const haloOpacity = isSpeaking ? 0.65 + audioLevel * 0.3 : isListening ? 0.42 + audioLevel * 0.25 : 0.3;

  return (
    <div
      data-testid="live-speaking-avatar"
      data-speaking={isSpeaking ? 'true' : 'false'}
      data-mouth-open={mouthOpenness.toFixed(2)}
      className="relative flex h-[250px] w-[250px] items-center justify-center sm:h-[290px] sm:w-[290px]"
    >
      {/* Outer Sky-Blue, Blue, and White Gradient Halo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-full transition-transform duration-100 ease-out"
        style={{
          background:
            'radial-gradient(circle, rgba(255,255,255,0.85) 0%, rgba(125,211,252,0.75) 38%, rgba(37,99,235,0.58) 65%, rgba(0,0,0,0) 78%)',
          filter: 'blur(34px)',
          opacity: haloOpacity,
          transform: `scale(${haloScale * 1.14})`,
        }}
      />

      {/* Circular Frame Ring (Sky-Blue / Blue / White Gradient) */}
      <div
        role="button"
        tabIndex={0}
        onClick={onTap}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onTap?.();
          }
        }}
        aria-label={ariaLabel}
        className="relative flex h-[204px] w-[204px] cursor-pointer items-center justify-center rounded-full p-[5px] transition-transform duration-150 ease-out focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-300 sm:h-[236px] sm:w-[236px]"
        style={{
          transform: `scale(${isSpeaking ? 1 + audioLevel * 0.045 : 1 + audioLevel * 0.02})`,
          background:
            'linear-gradient(135deg, #ffffff 0%, #bae6fd 28%, #38bdf8 62%, #2563eb 100%)',
          boxShadow:
            '0 0 48px rgba(56, 189, 248, 0.45), 0 0 90px rgba(37, 99, 235, 0.35), inset 0 0 18px rgba(255, 255, 255, 0.75)',
        }}
      >
        <div className="relative h-full w-full overflow-hidden rounded-full bg-zinc-900 ring-2 ring-white/85">
          {!imageFailed && (
            <img
              src={AHMED_AVATAR_URL}
              alt="أحمد أبو النيل"
              draggable={false}
              referrerPolicy="no-referrer"
              className={`h-full w-full object-cover object-[28%_18%] select-none ${
                imageReady ? 'opacity-0' : 'opacity-100'
              }`}
            />
          )}
          {!imageFailed && (
            <canvas
              ref={canvasRef}
              width={440}
              height={440}
              aria-hidden="true"
              className={`absolute inset-0 h-full w-full transition-opacity duration-150 ${
                imageReady ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}
          {imageFailed && (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-white via-sky-200 to-blue-600 text-4xl font-bold text-zinc-900">
              أ
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

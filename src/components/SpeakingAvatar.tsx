import { useEffect, useRef, useState, useCallback } from 'react';
import {
  computeBlinkProgress,
  computeListeningPose,
  computeSpeakingMouthState,
  computeSpeechGesture,
  stepLipOpenness,
  AHMED_PORTRAIT_LANDMARKS,
} from '../utils/lipSync';

export const AHMED_LIVE_PORTRAIT_URL = '/assets/ahmed-live-portrait.png';
export const AHMED_AVATAR_FALLBACK_URL = '/assets/ahmed-avatar.webp';

export interface SpeakingAvatarProps {
  /** Normalized audio output amplitude [0..1] driven by real Web Audio AnalyserNode when speaking */
  audioLevel: number;
  /** True only while assistant audio is actively playing */
  isSpeaking: boolean;
  /** True while listening or thinking */
  isListening?: boolean;
  /** Call status */
  status?: 'connecting' | 'listening' | 'thinking' | 'speaking' | 'muted';
  /** Optional tap handler (e.g. interrupt speech / unlock audio) */
  onTap?: () => void;
  ariaLabel: string;
  /** Whether to fill the call stage in full video-call mode */
  fullScreen?: boolean;
  className?: string;
}

export function SpeakingAvatar({
  audioLevel,
  isSpeaking,
  isListening = false,
  status = 'listening',
  onTap,
  ariaLabel,
  fullScreen = true,
  className = '',
}: SpeakingAvatarProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const [imageReady, setImageReady] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [mouthOpenness, setMouthOpenness] = useState(0);

  // References for 60fps render loop
  const opennessRef = useRef(0);
  const targetLevelRef = useRef(0);
  const isSpeakingRef = useRef(false);
  const isListeningRef = useRef(false);
  const statusRef = useRef(status);

  targetLevelRef.current = isSpeaking ? Math.min(1, Math.max(0, audioLevel)) : 0;
  isSpeakingRef.current = isSpeaking;
  isListeningRef.current = isListening;
  statusRef.current = status;

  // Eye blinking state management
  const nextBlinkTimeRef = useRef(performance.now() + 2500);
  const lastBlinkStartRef = useRef(0);
  const isDoubleBlinkRef = useRef(false);

  // Load portrait image with fallback
  useEffect(() => {
    let active = true;
    const img = new Image();
    img.decoding = 'sync';
    img.crossOrigin = 'anonymous';
    img.src = AHMED_LIVE_PORTRAIT_URL;

    img.onload = () => {
      if (!active) return;
      imgRef.current = img;
      setImageReady(true);
    };

    img.onerror = () => {
      if (!active) return;
      // Fallback to secondary asset if needed
      const fallbackImg = new Image();
      fallbackImg.src = AHMED_AVATAR_FALLBACK_URL;
      fallbackImg.onload = () => {
        if (!active) return;
        imgRef.current = fallbackImg;
        setImageReady(true);
      };
      fallbackImg.onerror = () => {
        if (!active) return;
        setImageFailed(true);
      };
    };

    return () => {
      active = false;
    };
  }, []);

  // Main 60fps render & animation loop
  useEffect(() => {
    let rafId: number | null = null;
    let lastTs = performance.now();

    const render = (now: number, openness: number) => {
      const canvas = canvasRef.current;
      const img = imgRef.current;
      if (!canvas || !img || !img.naturalWidth) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const cw = canvas.width;
      const ch = canvas.height;
      if (cw === 0 || ch === 0) return;

      const timeSec = now / 1000;
      const timeMs = now;

      // Handle eye blinking schedule
      if (timeMs >= nextBlinkTimeRef.current && lastBlinkStartRef.current === 0) {
        lastBlinkStartRef.current = timeMs;
        isDoubleBlinkRef.current = Math.random() < 0.22;
      }

      let blinkProgress = 0;
      if (lastBlinkStartRef.current > 0) {
        const blinkState = computeBlinkProgress(timeMs, lastBlinkStartRef.current, 170);
        if (blinkState.isBlinking) {
          blinkProgress = blinkState.blinkProgress;
        } else {
          // Blink finished
          if (isDoubleBlinkRef.current) {
            // Schedule immediate second blink
            isDoubleBlinkRef.current = false;
            lastBlinkStartRef.current = timeMs + 110;
          } else {
            lastBlinkStartRef.current = 0;
            // Next blink in 3.2 to 5.4 seconds
            nextBlinkTimeRef.current = timeMs + 3200 + Math.random() * 2200;
          }
        }
      }

      // Compute motion states
      const mouthState = computeSpeakingMouthState(openness);
      const listeningPose = computeListeningPose(timeSec, isListeningRef.current && !isSpeakingRef.current);
      const speechGesture = computeSpeechGesture(timeSec, openness);

      ctx.clearRect(0, 0, cw, ch);

      // Compute framing: fill canvas while keeping Ahmed centered and upright
      const imgW = img.naturalWidth;
      const imgH = img.naturalHeight;
      const scale = Math.max(cw / imgW, ch / imgH);
      const renderW = imgW * scale;
      const renderH = imgH * scale;
      // Center focal point around Ahmed's upper chest / head
      const renderX = (cw - renderW) / 2;
      // Keep head nicely positioned in upper 35% of the frame
      const renderY = Math.min(0, Math.max(ch - renderH, (ch * 0.32) - (renderH * 0.28)));

      ctx.save();

      // 1. Gentle upper body breathing displacement
      const breathingY = listeningPose.breathingOffsetPx * (scale * 0.85);

      // 2. Head motion (micro-tilt, conversational nod, listening tilt)
      const headPivotX = renderX + AHMED_PORTRAIT_LANDMARKS.headPivot.x * renderW;
      const headPivotY = renderY + AHMED_PORTRAIT_LANDMARKS.headPivot.y * renderH;

      let totalTilt = listeningPose.headTiltRad;
      let totalNod = listeningPose.nodOffsetPx;

      if (isSpeakingRef.current) {
        totalTilt += Math.sin(timeSec * 3.2) * (openness * 0.014);
        totalNod += speechGesture.speechNodPx;
      } else if (statusRef.current === 'thinking') {
        totalTilt = -0.015;
      }

      // Apply subtle head transform around pivot
      ctx.translate(headPivotX, headPivotY);
      if (Math.abs(totalTilt) > 0.0001) {
        ctx.rotate(totalTilt);
      }
      if (speechGesture.headScale > 1) {
        ctx.scale(speechGesture.headScale, speechGesture.headScale);
      }
      ctx.translate(-headPivotX, -headPivotY + totalNod + breathingY * 0.3);

      // Draw base portrait
      ctx.drawImage(img, renderX, renderY, renderW, renderH);

      // 3. Realistic Eye Blinking
      if (blinkProgress > 0.02) {
        const leftEyeX = renderX + AHMED_PORTRAIT_LANDMARKS.eyeLeft.x * renderW;
        const leftEyeY = renderY + AHMED_PORTRAIT_LANDMARKS.eyeLeft.y * renderH;
        const leftEyeW = AHMED_PORTRAIT_LANDMARKS.eyeLeft.w * renderW;
        const leftEyeH = AHMED_PORTRAIT_LANDMARKS.eyeLeft.h * renderH;

        const rightEyeX = renderX + AHMED_PORTRAIT_LANDMARKS.eyeRight.x * renderW;
        const rightEyeY = renderY + AHMED_PORTRAIT_LANDMARKS.eyeRight.y * renderH;
        const rightEyeW = AHMED_PORTRAIT_LANDMARKS.eyeRight.w * renderW;
        const rightEyeH = AHMED_PORTRAIT_LANDMARKS.eyeRight.h * renderH;

        const drawEyelid = (cx: number, cy: number, w: number, h: number, blink: number) => {
          ctx.save();
          const halfW = w / 2;
          const eyeOpenH = h * (1 - blink * 0.88);
          const lidDrop = h * blink;

          // Upper eyelid fold sweep
          ctx.beginPath();
          ctx.moveTo(cx - halfW, cy);
          ctx.quadraticCurveTo(cx, cy - h * 0.65, cx + halfW, cy);
          ctx.quadraticCurveTo(cx, cy + lidDrop * 0.85, cx - halfW, cy);
          ctx.closePath();

          // Natural warm skin tone matching portrait eyelid
          const skinGrad = ctx.createLinearGradient(cx, cy - h * 0.6, cx, cy + lidDrop);
          skinGrad.addColorStop(0, '#be8f79');
          skinGrad.addColorStop(0.5, '#ce9e88');
          skinGrad.addColorStop(1, '#dfb39d');
          ctx.fillStyle = skinGrad;
          ctx.fill();

          // Eyelash crease line along bottom edge of falling eyelid
          ctx.beginPath();
          ctx.moveTo(cx - halfW + 1, cy);
          ctx.quadraticCurveTo(cx, cy + lidDrop * 0.85, cx + halfW - 1, cy);
          ctx.strokeStyle = `rgba(38, 20, 22, ${Math.min(0.9, blink * 0.95)})`;
          ctx.lineWidth = Math.max(1.2, scale * 1.5);
          ctx.stroke();

          ctx.restore();
        };

        drawEyelid(leftEyeX, leftEyeY, leftEyeW, leftEyeH, blinkProgress);
        drawEyelid(rightEyeX, rightEyeY, rightEyeW, rightEyeH, blinkProgress);
      }

      // 4. Real-Time Lip Sync & Jaw Articulation
      if (mouthState.openness > 0.01) {
        const mouthLX = renderX + AHMED_PORTRAIT_LANDMARKS.mouth.leftX * renderW;
        const mouthLY = renderY + AHMED_PORTRAIT_LANDMARKS.mouth.leftY * renderH;
        const mouthRX = renderX + AHMED_PORTRAIT_LANDMARKS.mouth.rightX * renderW;
        const mouthRY = renderY + AHMED_PORTRAIT_LANDMARKS.mouth.rightY * renderH;
        const mouthCX = renderX + AHMED_PORTRAIT_LANDMARKS.mouth.centerX * renderW;
        const partingY = renderY + AHMED_PORTRAIT_LANDMARKS.mouth.partingY * renderH;
        const lowerLipY = renderY + AHMED_PORTRAIT_LANDMARKS.mouth.lowerLipY * renderH;
        const chinY = renderY + AHMED_PORTRAIT_LANDMARKS.mouth.chinY * renderH;

        // Jaw drop in destination canvas pixels
        const maxJawDropPx = Math.max(1.5, mouthState.jawDropRatio * renderH * 1.4);

        // A. Natural oral cavity shading inside the lip opening
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(mouthLX + 2, mouthLY);
        ctx.quadraticCurveTo(mouthCX, partingY - 1, mouthRX - 2, mouthRY);
        ctx.quadraticCurveTo(
          mouthCX,
          partingY + maxJawDropPx * 1.25,
          mouthLX + 2,
          mouthLY
        );
        ctx.closePath();

        // Dark warm velvet cavity tone with subtle depth
        const cavityGrad = ctx.createLinearGradient(mouthCX, partingY, mouthCX, partingY + maxJawDropPx);
        cavityGrad.addColorStop(0, `rgba(22, 8, 10, ${mouthState.cavityAlpha.toFixed(3)})`);
        cavityGrad.addColorStop(0.55, `rgba(45, 14, 18, ${(mouthState.cavityAlpha * 0.88).toFixed(3)})`);
        cavityGrad.addColorStop(1, `rgba(28, 9, 12, ${mouthState.cavityAlpha.toFixed(3)})`);
        ctx.fillStyle = cavityGrad;
        ctx.fill();

        // Subtle upper teeth line hint (visible in natural speech on vowels)
        if (mouthState.openness > 0.18) {
          ctx.beginPath();
          ctx.moveTo(mouthLX + (mouthRX - mouthLX) * 0.2, partingY + 0.5);
          ctx.quadraticCurveTo(
            mouthCX,
            partingY + Math.min(2.8, maxJawDropPx * 0.28),
            mouthRX - (mouthRX - mouthLX) * 0.2,
            partingY + 1
          );
          ctx.strokeStyle = `rgba(245, 240, 235, ${(Math.min(0.85, mouthState.openness * 0.85)).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.0, scale * 1.4);
          ctx.stroke();
        }

        ctx.restore();

        // B. Dynamic lower lip and chin pixel deformation (moves actual photo skin/stubble downward)
        const bandLeftX = Math.max(0, Math.floor(mouthLX - renderW * 0.035));
        const bandWidth = Math.min(cw - bandLeftX, Math.ceil(mouthRX - mouthLX + renderW * 0.07));
        const bandStartY = Math.floor(Math.min(mouthLY, mouthRY));
        const bandEndY = Math.min(ch, Math.ceil(chinY + renderH * 0.02));
        const bandHeight = bandEndY - bandStartY;

        if (bandWidth > 8 && bandHeight > 10) {
          const cols = 16;
          const rows = 12;
          const colW = bandWidth / cols;
          const rowH = bandHeight / rows;

          for (let r = 0; r < rows; r += 1) {
            const vNorm = (r + 0.5) / rows;
            // Peaks at lower lip line, then eases down to 0 at bottom of chin
            const verticalWeight = Math.sin(Math.PI * Math.pow(vNorm, 0.72));

            for (let c = 0; c < cols; c += 1) {
              const uNorm = (c + 0.5) / cols;
              // Smooth bell curve across mouth width (anchored at corners)
              const horizontalWeight = Math.sin(Math.PI * uNorm);

              const dy = maxJawDropPx * verticalWeight * horizontalWeight;
              const destX = bandLeftX + c * colW;
              const destY = bandStartY + r * rowH + dy;

              // Map back to source image coordinates
              const srcX = (destX - renderX) / scale;
              const srcY = (bandStartY + r * rowH - renderY) / scale;
              const srcW = colW / scale;
              const srcH = rowH / scale;

              if (srcX >= 0 && srcY >= 0 && srcX + srcW <= imgW && srcY + srcH <= imgH) {
                ctx.drawImage(
                  img,
                  srcX,
                  srcY,
                  srcW,
                  srcH,
                  destX - 0.25,
                  destY,
                  colW + 0.5,
                  rowH + 0.65
                );
              }
            }
          }
        }
      }

      // 5. Foreground Conversational Hand Motion
      // When speaking, the hand in the lower-left has a subtle expressive conversational float
      if (isSpeakingRef.current && Math.abs(speechGesture.handOffsetPx) > 0.1) {
        const handMinX = renderX + AHMED_PORTRAIT_LANDMARKS.handBox.minX * renderW;
        const handMaxX = renderX + AHMED_PORTRAIT_LANDMARKS.handBox.maxX * renderW;
        const handMinY = renderY + AHMED_PORTRAIT_LANDMARKS.handBox.minY * renderH;
        const handMaxY = renderY + AHMED_PORTRAIT_LANDMARKS.handBox.maxY * renderH;
        const handW = handMaxX - handMinX;
        const handH = handMaxY - handMinY;

        ctx.save();
        ctx.beginPath();
        // Soft rounded clip over the hand region
        ctx.ellipse(
          handMinX + handW * 0.5,
          handMinY + handH * 0.5,
          handW * 0.52,
          handH * 0.52,
          0,
          0,
          Math.PI * 2
        );
        ctx.clip();

        // Subtle conversational gesture translation and rotation
        const handDy = speechGesture.handOffsetPx * (scale * 0.9);
        const handRot = speechGesture.handRotationRad;
        ctx.translate(handMinX + handW * 0.5, handMinY + handH * 0.8);
        ctx.rotate(handRot);
        ctx.translate(-(handMinX + handW * 0.5), -(handMinY + handH * 0.8) + handDy);

        const srcHX = (handMinX - renderX) / scale;
        const srcHY = (handMinY - renderY) / scale;
        const srcHW = handW / scale;
        const srcHH = handH / scale;

        ctx.drawImage(img, srcHX, srcHY, srcHW, srcHH, handMinX, handMinY, handW, handH);
        ctx.restore();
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

      opennessRef.current = nextOpen;
      render(now, nextOpen);

      if (Math.abs(mouthOpenness - nextOpen) > 0.04 || (nextOpen === 0 && mouthOpenness !== 0)) {
        setMouthOpenness(nextOpen);
      }

      rafId = requestAnimationFrame(tick);
    };

    if (imageReady) {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [imageReady, mouthOpenness]);

  // Resize canvas according to container dimensions and devicePixelRatio
  const updateCanvasSize = useCallback(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const rect = container.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
  }, []);

  useEffect(() => {
    updateCanvasSize();
    window.addEventListener('resize', updateCanvasSize);
    return () => {
      window.removeEventListener('resize', updateCanvasSize);
    };
  }, [updateCanvasSize]);

  const haloScale = isSpeaking
    ? 1.05 + audioLevel * 0.12
    : isListening
      ? 1.02 + audioLevel * 0.06
      : 1.0;

  const haloOpacity = isSpeaking
    ? 0.5 + audioLevel * 0.4
    : isListening
      ? 0.35 + audioLevel * 0.2
      : 0.2;

  // Status badge text
  const statusBadgeLabel =
    status === 'speaking'
      ? 'أحمد أبو النيل يتحدث...'
      : status === 'thinking'
        ? 'أحمد أبو النيل يفكر...'
        : status === 'listening'
          ? 'أحمد أبو النيل يستمع إليك...'
          : status === 'muted'
            ? 'الميكروفون مكتوم'
            : 'أحمد أبو النيل';

  return (
    <div
      ref={containerRef}
      data-testid="live-speaking-avatar"
      data-speaking={isSpeaking ? 'true' : 'false'}
      data-mouth-open={mouthOpenness.toFixed(2)}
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
      className={`relative select-none overflow-hidden ${
        fullScreen
          ? 'absolute inset-0 h-full w-full bg-black'
          : 'flex h-[250px] w-[250px] items-center justify-center rounded-2xl sm:h-[290px] sm:w-[290px]'
      } ${className}`}
    >
      {/* Real-Time Animated Canvas Avatar */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 h-full w-full object-cover transition-opacity duration-300"
        style={{
          opacity: imageReady ? 1 : 0,
        }}
      />

      {/* Fallback image while loading */}
      {!imageFailed && !imageReady && (
        <img
          src={AHMED_LIVE_PORTRAIT_URL}
          alt="أحمد أبو النيل"
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}

      {/* Error fallback */}
      {imageFailed && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950 text-white">
          <div className="flex h-24 w-24 items-center justify-center rounded-full bg-amber-500/20 text-3xl font-bold text-amber-400">
            أ
          </div>
          <p className="mt-3 text-sm text-zinc-300">أحمد أبو النيل</p>
        </div>
      )}

      {/* Audio Reactive Glow Halo along the perimeter */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-opacity duration-150 ease-out"
        style={{
          boxShadow: isSpeaking
            ? `inset 0 0 65px rgba(56, 189, 248, ${haloOpacity * 0.6}), inset 0 0 120px rgba(37, 99, 235, ${haloOpacity * 0.4})`
            : isListening
              ? `inset 0 0 45px rgba(56, 189, 248, ${haloOpacity * 0.4})`
              : 'none',
          transform: `scale(${haloScale})`,
        }}
      />

      {/* Subtle Top & Bottom Gradient Vignettes for call UI contrast */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-black/80 via-black/35 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/90 via-black/45 to-transparent"
      />

      {/* Floating Status Pill Indicator */}
      <div className="pointer-events-none absolute top-18 inset-x-0 flex justify-center px-4">
        <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/55 px-3.5 py-1 text-xs font-medium text-white backdrop-blur-md shadow-lg transition-all">
          <span
            className={`h-2 w-2 rounded-full ${
              isSpeaking
                ? 'animate-pulse bg-emerald-400 shadow-[0_0_8px_#34d399]'
                : isListening
                  ? 'bg-sky-400 shadow-[0_0_8px_#38bdf8]'
                  : status === 'thinking'
                    ? 'animate-ping bg-amber-400'
                    : 'bg-zinc-400'
            }`}
          />
          <span>{statusBadgeLabel}</span>
        </div>
      </div>
    </div>
  );
}

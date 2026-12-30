import { useEffect, useRef, useState, useCallback, type MutableRefObject } from 'react';
import {
  AHMED_PORTRAIT_LANDMARKS,
  REST_VISEME_STATE,
  computeBlinkProgress,
  computeListeningPose,
  computeSpeechGesture,
  computeVisemeFromSpectrum,
  stepVisemeState,
  visemeIdToTarget,
  type VisemeId,
  type VisemeTarget,
} from '../utils/lipSync';

export const AHMED_LIVE_PORTRAIT_URL = '/assets/ahmed-live-portrait.png';
export const AHMED_AVATAR_FALLBACK_URL = '/assets/ahmed-avatar.webp';

export interface SpeakingAvatarProps {
  /** Normalized audio output amplitude [0..1] driven by Web Audio AnalyserNode or speech synthesis */
  audioLevel: number;
  /** True only while assistant audio is actively playing */
  isSpeaking: boolean;
  /** True while listening or thinking */
  isListening?: boolean;
  /** Live Web Audio AnalyserNode ref for zero-latency 60fps formant/viseme tracking */
  analyserNodeRef?: MutableRefObject<AnalyserNode | null>;
  /** Current active text-aligned viseme override (used when browser SpeechSynthesis runs) */
  textVisemeRef?: MutableRefObject<VisemeId | null>;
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
  analyserNodeRef,
  textVisemeRef,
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

  // Refs updated every render without restarting the 60fps animation loop
  const visemeStateRef = useRef<VisemeTarget>({ ...REST_VISEME_STATE });
  const targetLevelRef = useRef(0);
  const isSpeakingRef = useRef(false);
  const isListeningRef = useRef(false);
  const statusRef = useRef(status);

  targetLevelRef.current = isSpeaking ? Math.min(1, Math.max(0, audioLevel)) : 0;
  isSpeakingRef.current = isSpeaking;
  isListeningRef.current = isListening;
  statusRef.current = status;

  // Pre-allocated FFT / time-domain buffers (zero GC allocation in 60fps loop)
  const freqBufRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const timeBufRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

  // Eye blinking state management
  const nextBlinkTimeRef = useRef(performance.now() + 2400);
  const lastBlinkStartRef = useRef(0);
  const isDoubleBlinkRef = useRef(false);

  // Load portrait image once with fallback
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

  // Main 60fps render & animation loop (mounted once when image is ready — zero React state churn!)
  useEffect(() => {
    if (!imageReady) return;

    let rafId: number | null = null;
    let lastTs = performance.now();

    const render = (now: number, vState: VisemeTarget) => {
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

      // Eye blinking schedule
      if (timeMs >= nextBlinkTimeRef.current && lastBlinkStartRef.current === 0) {
        lastBlinkStartRef.current = timeMs;
        isDoubleBlinkRef.current = Math.random() < 0.22;
      }

      let blinkProgress = 0;
      if (lastBlinkStartRef.current > 0) {
        const blinkState = computeBlinkProgress(timeMs, lastBlinkStartRef.current, 170);
        if (blinkState.isBlinking) {
          blinkProgress = blinkState.blinkProgress;
        } else if (isDoubleBlinkRef.current) {
          isDoubleBlinkRef.current = false;
          lastBlinkStartRef.current = timeMs + 110;
        } else {
          lastBlinkStartRef.current = 0;
          nextBlinkTimeRef.current = timeMs + 3100 + Math.random() * 2300;
        }
      }

      const listeningPose = computeListeningPose(timeSec, isListeningRef.current && !isSpeakingRef.current);
      const speechGesture = computeSpeechGesture(timeSec, vState.openness);

      ctx.clearRect(0, 0, cw, ch);

      // Compute framing: fill canvas while keeping Ahmed centered and upright
      const imgW = img.naturalWidth;
      const imgH = img.naturalHeight;
      const scale = Math.max(cw / imgW, ch / imgH);
      const renderW = imgW * scale;
      const renderH = imgH * scale;
      const renderX = (cw - renderW) / 2;
      const renderY = Math.min(0, Math.max(ch - renderH, ch * 0.40 - renderH * 0.35));

      ctx.save();

      // 1. Subtle breathing displacement
      const breathingY = listeningPose.breathingOffsetPx * (scale * 0.85);

      // 2. Head motion (micro-tilt, conversational nod, attentive listening pose)
      const headPivotX = renderX + AHMED_PORTRAIT_LANDMARKS.headPivot.x * renderW;
      const headPivotY = renderY + AHMED_PORTRAIT_LANDMARKS.headPivot.y * renderH;

      let totalTilt = listeningPose.headTiltRad;
      let totalNod = listeningPose.nodOffsetPx;

      if (isSpeakingRef.current) {
        totalTilt += Math.sin(timeSec * 3.1) * (vState.openness * 0.013);
        totalNod += speechGesture.speechNodPx;
      } else if (statusRef.current === 'thinking') {
        totalTilt = -0.014;
      }

      ctx.translate(headPivotX, headPivotY);
      if (Math.abs(totalTilt) > 0.0001) {
        ctx.rotate(totalTilt);
      }
      if (vState.headScale > 1) {
        ctx.scale(vState.headScale, vState.headScale);
      }
      ctx.translate(-headPivotX, -headPivotY + totalNod + breathingY * 0.3);

      // Draw base portrait
      ctx.drawImage(img, renderX, renderY, renderW, renderH);

      // 3. Realistic Eye Blinking aligned to exact eye tilt
      if (blinkProgress > 0.02) {
        const leftEyeX = renderX + AHMED_PORTRAIT_LANDMARKS.eyeLeft.x * renderW;
        const leftEyeY = renderY + AHMED_PORTRAIT_LANDMARKS.eyeLeft.y * renderH;
        const leftEyeW = AHMED_PORTRAIT_LANDMARKS.eyeLeft.w * renderW;
        const leftEyeH = AHMED_PORTRAIT_LANDMARKS.eyeLeft.h * renderH;

        const rightEyeX = renderX + AHMED_PORTRAIT_LANDMARKS.eyeRight.x * renderW;
        const rightEyeY = renderY + AHMED_PORTRAIT_LANDMARKS.eyeRight.y * renderH;
        const rightEyeW = AHMED_PORTRAIT_LANDMARKS.eyeRight.w * renderW;
        const rightEyeH = AHMED_PORTRAIT_LANDMARKS.eyeRight.h * renderH;

        const drawEyelid = (cx: number, cy: number, w: number, h: number, tilt: number, blink: number) => {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(tilt);

          const halfW = w * 0.52;
          const upperArch = h * 0.72;
          const lidDrop = h * (-0.55 + blink * 1.55);

          ctx.beginPath();
          ctx.moveTo(-halfW, 0);
          ctx.quadraticCurveTo(0, -upperArch, halfW, 0);
          ctx.quadraticCurveTo(0, lidDrop, -halfW, 0);
          ctx.closePath();

          const skinGrad = ctx.createLinearGradient(0, -upperArch, 0, Math.max(2, lidDrop));
          skinGrad.addColorStop(0, '#c89b86');
          skinGrad.addColorStop(0.55, '#d6ab96');
          skinGrad.addColorStop(1, '#e3beaa');
          ctx.fillStyle = skinGrad;
          ctx.fill();

          ctx.beginPath();
          ctx.moveTo(-halfW + 1, 0);
          ctx.quadraticCurveTo(0, lidDrop, halfW - 1, 0);
          ctx.strokeStyle = `rgba(38, 22, 22, ${Math.min(0.86, blink * 0.9)})`;
          ctx.lineWidth = Math.max(1.2, scale * 1.45);
          ctx.stroke();
          ctx.restore();
        };

        drawEyelid(leftEyeX, leftEyeY, leftEyeW, leftEyeH, AHMED_PORTRAIT_LANDMARKS.eyeLeft.tiltRad, blinkProgress);
        drawEyelid(rightEyeX, rightEyeY, rightEyeW, rightEyeH, AHMED_PORTRAIT_LANDMARKS.eyeRight.tiltRad, blinkProgress);
      }

      // 4. Real-Time Viseme Lip Sync & Jaw Articulation (seam-free & tilted to match portrait mouth)
      const mouthLX = renderX + AHMED_PORTRAIT_LANDMARKS.mouth.leftX * renderW;
      const mouthLY = renderY + AHMED_PORTRAIT_LANDMARKS.mouth.leftY * renderH;
      const mouthRX = renderX + AHMED_PORTRAIT_LANDMARKS.mouth.rightX * renderW;
      const mouthRY = renderY + AHMED_PORTRAIT_LANDMARKS.mouth.rightY * renderH;
      const mouthCX = renderX + AHMED_PORTRAIT_LANDMARKS.mouth.centerX * renderW;
      const partingY = renderY + AHMED_PORTRAIT_LANDMARKS.mouth.partingY * renderH;
      const chinY = renderY + AHMED_PORTRAIT_LANDMARKS.mouth.chinY * renderH;
      const mouthTilt = AHMED_PORTRAIT_LANDMARKS.mouth.tiltRad;
      const mouthSpan = Math.hypot(mouthRX - mouthLX, mouthRY - mouthLY);

      // Bilabial closure ('mbp': م / ب / پ): press upper & lower lips gently closed along mouth tilt
      if (vState.lipSeal > 0.08) {
        ctx.save();
        ctx.translate(mouthCX, partingY + scale * 2.2);
        ctx.rotate(mouthTilt);

        ctx.beginPath();
        ctx.ellipse(
          0,
          0,
          mouthSpan * 0.49,
          Math.max(3, scale * 7.2 * vState.lipSeal),
          0,
          0,
          Math.PI * 2
        );
        ctx.fillStyle = `rgba(196, 128, 118, ${Math.min(0.94, vState.lipSeal * 0.92).toFixed(3)})`;
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(-mouthSpan * 0.45, 0);
        ctx.quadraticCurveTo(0, scale * 1.5, mouthSpan * 0.45, 0);
        ctx.strokeStyle = `rgba(105, 52, 48, ${Math.min(0.78, vState.lipSeal * 0.78).toFixed(3)})`;
        ctx.lineWidth = Math.max(1.2, scale * 1.6);
        ctx.stroke();
        ctx.restore();
      } else if (vState.openness > 0.015) {
        const baseHalfW = mouthSpan * 0.40;
        const scaledHalfW = baseHalfW * vState.widthScale;
        const maxJawDropPx = Math.max(1.5, vState.jawDropRatio * renderH * 1.15);
        const cavityCenterY = partingY + scale * 7.5;

        // A. Feathered two-pass lower-lip & soft-chin warp (stops cleanly above chin beard -> zero edge step)
        const bandLeftX = Math.max(0, Math.floor(mouthLX - renderW * 0.016));
        const bandRightX = Math.min(cw, Math.ceil(mouthRX + renderW * 0.016));
        const bandWidth = bandRightX - bandLeftX;
        const bandStartY = Math.floor(cavityCenterY - scale * 1.5);
        const bandEndY = Math.min(ch, Math.floor(chinY - renderH * 0.012));
        const bandHeight = bandEndY - bandStartY;

        if (bandWidth > 12 && bandHeight > 12) {
          const rows = 24;
          const rowH = bandHeight / rows;
          const renderWarpedPass = (radiusScale: number, alpha: number) => {
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.beginPath();
            ctx.ellipse(
              mouthCX,
              bandStartY + bandHeight * 0.45,
              bandWidth * 0.48 * radiusScale,
              bandHeight * 0.50 * radiusScale + maxJawDropPx * 0.35,
              mouthTilt * 0.6,
              0,
              Math.PI * 2
            );
            ctx.clip();

            for (let r = 0; r < rows; r += 1) {
              const v0 = r / rows;
              const v1 = (r + 1) / rows;
              const w0 = Math.sin(Math.PI * Math.pow(v0, 0.68));
              const w1 = Math.sin(Math.PI * Math.pow(v1, 0.68));

              const dy0 = maxJawDropPx * w0;
              const dy1 = maxJawDropPx * w1;

              const destY = bandStartY + r * rowH + dy0;
              const nextDestY = bandStartY + (r + 1) * rowH + dy1;
              const destH = Math.max(1.5, nextDestY - destY + 1.2);

              const srcX = (bandLeftX - renderX) / scale;
              const srcY = (bandStartY + r * rowH - renderY) / scale;
              const srcW = bandWidth / scale;
              const srcH = rowH / scale;

              if (srcX >= 0 && srcY >= 0 && srcX + srcW <= imgW && srcY + srcH <= imgH) {
                ctx.drawImage(img, srcX, srcY, srcW, srcH, bandLeftX, destY, bandWidth, destH);
              }
            }
            ctx.restore();
          };

          renderWarpedPass(1.0, 0.55);
          renderWarpedPass(0.76, 1.0);
        }

        // B. Natural tilted oral cavity positioned strictly BELOW his real upper teeth
        ctx.save();
        ctx.translate(mouthCX, cavityCenterY);
        ctx.rotate(mouthTilt);

        ctx.beginPath();
        ctx.moveTo(-scaledHalfW, 0);
        ctx.quadraticCurveTo(0, scale * 1.4, scaledHalfW, 0);
        ctx.quadraticCurveTo(0, maxJawDropPx * 1.25, -scaledHalfW, 0);
        ctx.closePath();

        const cavityGrad = ctx.createRadialGradient(
          0,
          maxJawDropPx * 0.42,
          scale * 2,
          0,
          maxJawDropPx * 0.42,
          scaledHalfW
        );
        cavityGrad.addColorStop(0, `rgba(26, 9, 12, ${Math.min(0.88, vState.cavityAlpha * 0.92).toFixed(3)})`);
        cavityGrad.addColorStop(0.68, `rgba(68, 22, 26, ${Math.min(0.76, vState.cavityAlpha * 0.78).toFixed(3)})`);
        cavityGrad.addColorStop(1, 'rgba(95, 38, 40, 0.08)');
        ctx.fillStyle = cavityGrad;
        ctx.fill();
        ctx.restore();
      }

      // 5. Foreground Conversational Hand Motion
      if (isSpeakingRef.current && Math.abs(speechGesture.handOffsetPx) > 0.1) {
        const handMinX = renderX + AHMED_PORTRAIT_LANDMARKS.handBox.minX * renderW;
        const handMaxX = renderX + AHMED_PORTRAIT_LANDMARKS.handBox.maxX * renderW;
        const handMinY = renderY + AHMED_PORTRAIT_LANDMARKS.handBox.minY * renderH;
        const handMaxY = renderY + AHMED_PORTRAIT_LANDMARKS.handBox.maxY * renderH;
        const handW = handMaxX - handMinX;
        const handH = handMaxY - handMinY;

        ctx.save();
        ctx.beginPath();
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

      // Compute exact target viseme directly from live Web Audio AnalyserNode when available
      let targetViseme: VisemeTarget = REST_VISEME_STATE;
      if (isSpeakingRef.current) {
        const analyser = analyserNodeRef?.current;
        if (analyser && analyser.frequencyBinCount > 0) {
          const binCount = analyser.frequencyBinCount;
          if (!freqBufRef.current || freqBufRef.current.length !== binCount) {
            freqBufRef.current = new Uint8Array(new ArrayBuffer(binCount));
            timeBufRef.current = new Uint8Array(new ArrayBuffer(binCount));
          }
          const freqBuf = freqBufRef.current;
          const timeBuf = timeBufRef.current!;
          analyser.getByteFrequencyData(freqBuf);
          analyser.getByteTimeDomainData(timeBuf);
          const sampleRate = analyser.context?.sampleRate || 48000;
          targetViseme = computeVisemeFromSpectrum(freqBuf, timeBuf, sampleRate);
        }

        // If SpeechSynthesis fallback is playing (analyser silent), use text-boundary viseme + level
        if (targetViseme.viseme === 'rest' && targetLevelRef.current > 0.02) {
          const fallbackViseme = textVisemeRef?.current || 'aa';
          targetViseme = visemeIdToTarget(fallbackViseme, targetLevelRef.current);
        }
      }

      const nextState = stepVisemeState(
        visemeStateRef.current,
        targetViseme,
        dt,
        isSpeakingRef.current
      );
      visemeStateRef.current = nextState;

      // Expose attributes directly on container DOM element for inspection without React re-renders
      if (containerRef.current) {
        containerRef.current.dataset.mouthOpen = nextState.openness.toFixed(2);
        containerRef.current.dataset.viseme = nextState.viseme;
      }

      render(now, nextState);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [imageReady, analyserNodeRef, textVisemeRef]);

  // Resize canvas according to container dimensions and devicePixelRatio
  const updateCanvasSize = useCallback(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const rect = container.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(rect.width * dpr));
    const targetH = Math.max(1, Math.round(rect.height * dpr));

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
    ? 1.04 + audioLevel * 0.1
    : isListening
      ? 1.02 + audioLevel * 0.05
      : 1.0;

  const haloOpacity = isSpeaking
    ? 0.48 + audioLevel * 0.36
    : isListening
      ? 0.32 + audioLevel * 0.2
      : 0.18;

  const statusBadgeLabel =
    status === 'speaking'
      ? 'أحمد أبو النيل يتحدث...'
      : status === 'thinking'
        ? 'أحمد أبو النيل يفكر...'
        : status === 'listening'
          ? 'أحمد أبو النيل يستمع إليك...'
          : status === 'muted'
            ? 'الميكروفون مكتوم'
            : 'جاري الاتصال بأحمد أبو النيل...';

  return (
    <div
      ref={containerRef}
      data-testid="live-speaking-avatar"
      data-speaking={isSpeaking ? 'true' : 'false'}
      data-mouth-open="0.00"
      data-viseme="rest"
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
      className={`select-none overflow-hidden ${
        fullScreen
          ? 'absolute inset-0 h-full w-full bg-black'
          : 'relative flex h-[250px] w-[250px] items-center justify-center rounded-2xl sm:h-[290px] sm:w-[290px]'
      } ${className}`}
    >
      {/* Real-Time 60fps Viseme Animated Canvas Avatar */}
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

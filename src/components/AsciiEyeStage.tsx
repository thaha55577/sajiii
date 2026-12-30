import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Pause, Play, Sparkles } from 'lucide-react';
import type {
  AnimationSettings,
  AsciiSettings,
  AsciiStyleId,
  EyeRegionData,
} from '../types/artwork';
import {
  buildGridFromAsciiText,
  generateAsciiFromImage,
  loadImageElement,
  type AsciiGridResult,
} from '../engine/asciiEngine';
import { buildAnimatedAsciiFrame, computeEyePose } from '../engine/eyeAnimator';
import { defaultCenteredEyes } from '../engine/eyeDetector';

interface AsciiEyeStageProps {
  asciiText: string;
  originalImageUrl?: string;
  asciiStyle: AsciiStyleId;
  asciiSettings?: AsciiSettings;
  animationSettings: AnimationSettings;
  eyeRegion: EyeRegionData | null;
  /** When true, shows original photo softly beneath or toggled alongside */
  showControls?: boolean;
  className?: string;
  preComputedGrid?: AsciiGridResult | null;
  maxHeightClass?: string;
  glowBorder?: boolean;
}

export function AsciiEyeStage({
  asciiText,
  originalImageUrl,
  asciiStyle,
  asciiSettings,
  animationSettings,
  eyeRegion,
  showControls = true,
  className = '',
  preComputedGrid = null,
  maxHeightClass = 'max-h-[68vh]',
  glowBorder = true,
}: AsciiEyeStageProps) {
  const [grid, setGrid] = useState<AsciiGridResult | null>(preComputedGrid);
  const [isPlaying, setIsPlaying] = useState(animationSettings.enabled && animationSettings.mode !== 'static');
  const [manualBlinkAt, setManualBlinkAt] = useState<number | null>(null);
  const [poseLabel, setPoseLabel] = useState<'Open' | 'Blinking' | 'Gazing'>('Open');
  const preRef = useRef<HTMLPreElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [fontSizePx, setFontSizePx] = useState(7.5);

  const effectiveEyes = useMemo(
    () => eyeRegion || defaultCenteredEyes(),
    [eyeRegion]
  );

  // Sync play state when admin changes enabled/mode
  useEffect(() => {
    setIsPlaying(animationSettings.enabled && animationSettings.mode !== 'static');
  }, [animationSettings.enabled, animationSettings.mode]);

  // Build accurate luminance grid from original image if available, otherwise from asciiText
  useEffect(() => {
    if (preComputedGrid) {
      setGrid(preComputedGrid);
      return;
    }
    let cancelled = false;
    if (originalImageUrl && asciiSettings) {
      loadImageElement(originalImageUrl)
        .then((img) => {
          if (cancelled) return;
          const built = generateAsciiFromImage(img, asciiStyle, asciiSettings, effectiveEyes);
          setGrid(built);
        })
        .catch(() => {
          if (cancelled) return;
          if (asciiText) setGrid(buildGridFromAsciiText(asciiText, asciiStyle));
        });
    } else if (asciiText) {
      setGrid(buildGridFromAsciiText(asciiText, asciiStyle));
    }
    return () => {
      cancelled = true;
    };
  }, [originalImageUrl, asciiText, asciiStyle, asciiSettings, effectiveEyes, preComputedGrid]);

  // Responsive font size calculation so ASCII portrait ALWAYS fits perfectly inside its frame
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !grid) return;
    const calc = () => {
      const w = el.clientWidth - 28;
      const cols = Math.max(1, grid.cols);
      // Monospace advance width ≈ 0.602 * fontSize
      const fitW = w / (cols * 0.602);
      const scale = asciiSettings?.fontSizeScale || 1;
      const clamped = Math.max(3.6, Math.min(13.5, fitW * scale));
      setFontSizePx(clamped);
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(el);
    return () => ro.disconnect();
  }, [grid, asciiSettings?.fontSizeScale]);

  // High-smoothness animation loop updating <pre>.textContent directly (zero React re-render overhead!)
  useEffect(() => {
    const preEl = preRef.current;
    if (!preEl || !grid) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (!isPlaying || prefersReduced || animationSettings.mode === 'static') {
      if (manualBlinkAt === null) {
        preEl.textContent = grid.asciiText;
        setPoseLabel('Open');
        return;
      }
    }

    let raf = 0;
    const start = performance.now();
    let lastPoseTag: 'Open' | 'Blinking' | 'Gazing' = 'Open';
    let lastFrameTime = 0;

    const loop = (now: number) => {
      // Target ~30 fps for silky organic eyelid motion with ultra-low CPU
      if (now - lastFrameTime >= 32) {
        lastFrameTime = now;
        const elapsed = (now - start) / 1000;

        let manualProgress = 0;
        if (manualBlinkAt !== null) {
          const mp = (now - manualBlinkAt) / 380;
          if (mp >= 1) {
            setManualBlinkAt(null);
          } else {
            manualProgress = mp;
          }
        }

        const pose =
          !isPlaying && manualBlinkAt !== null
            ? { openness: Math.max(0.02, 1 - Math.sin(manualProgress * Math.PI)), gazeX: 0 }
            : computeEyePose(elapsed, animationSettings, manualProgress);

        const nextTag: 'Open' | 'Blinking' | 'Gazing' =
          pose.openness < 0.72 ? 'Blinking' : Math.abs(pose.gazeX) > 0.2 ? 'Gazing' : 'Open';
        if (nextTag !== lastPoseTag) {
          lastPoseTag = nextTag;
          setPoseLabel(nextTag);
        }

        const lines = buildAnimatedAsciiFrame(
          grid,
          asciiStyle,
          effectiveEyes,
          pose,
          animationSettings.intensity ?? 1,
          prefersReduced ? 0 : elapsed
        );
        preEl.textContent = lines.join('\n');
      }

      if (isPlaying || manualBlinkAt !== null) {
        raf = requestAnimationFrame(loop);
      }
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [
    grid,
    asciiStyle,
    effectiveEyes,
    animationSettings,
    isPlaying,
    manualBlinkAt,
  ]);

  const bg = asciiSettings?.backgroundColor || (asciiStyle === 'matrix' ? '#020807' : '#05050a');
  const fg = asciiSettings?.foregroundColor || (asciiStyle === 'matrix' ? '#5ef2c0' : '#ece9ff');

  return (
    <div
      className={`relative rounded-2xl overflow-hidden ${glowBorder ? 'glow-border' : 'border border-white/10'} ${className}`}
      style={{ backgroundColor: bg }}
    >
      {/* Subtle eye-aligned atmospheric halo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 ambient-breathe"
        style={{
          background:
            asciiStyle === 'matrix'
              ? `radial-gradient(ellipse 48% 36% at ${((effectiveEyes.leftEye.cx + effectiveEyes.rightEye.cx) / 2) * 100}% ${((effectiveEyes.leftEye.cy + effectiveEyes.rightEye.cy) / 2) * 100}%, rgba(16,185,129,0.18), transparent 70%)`
              : `radial-gradient(ellipse 52% 38% at ${((effectiveEyes.leftEye.cx + effectiveEyes.rightEye.cx) / 2) * 100}% ${((effectiveEyes.leftEye.cy + effectiveEyes.rightEye.cy) / 2) * 100}%, rgba(139,92,246,0.19), rgba(56,189,248,0.06) 45%, transparent 72%)`,
        }}
      />

      <div
        ref={containerRef}
        className={`relative flex items-center justify-center overflow-auto p-3 sm:p-5 ${maxHeightClass}`}
      >
        <pre
          ref={preRef}
          className="font-mono-ascii whitespace-pre select-text leading-[1.08] tracking-normal"
          style={{
            color: fg,
            fontSize: `${fontSizePx}px`,
            letterSpacing: `${asciiSettings?.letterSpacing ?? 0}px`,
            textShadow:
              asciiStyle === 'matrix'
                ? '0 0 8px rgba(94, 242, 192, 0.42)'
                : asciiStyle === 'dotted'
                  ? '0 0 6px rgba(167, 139, 250, 0.28)'
                  : '0 0 4px rgba(255, 255, 255, 0.14)',
          }}
        >
          {asciiText}
        </pre>
      </div>

      {/* Accessible Pause/Play & Eye Trigger Controls (WCAG 2.2.2) */}
      {showControls && (
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-black/45 px-3.5 py-2 backdrop-blur-md">
          <div className="flex items-center gap-2 text-[11px] font-mono-ascii text-zinc-400">
            <span
              className={`inline-block h-1.5 w-1.5 rounded-full ${
                isPlaying ? 'bg-violet-400 shadow-[0_0_8px_#a78bfa]' : 'bg-zinc-600'
              }`}
            />
            <span>
              {animationSettings.engine === 'external-ai'
                ? 'AI Video Engine'
                : 'Local ASCII Eye Engine'}
            </span>
            <span className="text-zinc-600">•</span>
            <span className="text-zinc-300">{isPlaying ? poseLabel : 'Paused'}</span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setManualBlinkAt(performance.now())}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-zinc-200 transition hover:border-violet-400/50 hover:bg-violet-500/15"
              title="Trigger a natural blink"
            >
              <Eye className="h-3.5 w-3.5 text-violet-300" />
              <span>Blink</span>
            </button>
            <button
              type="button"
              onClick={() => setIsPlaying((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-zinc-200 transition hover:border-sky-400/50 hover:bg-sky-500/15"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5 text-sky-300" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 text-violet-300" />
                  <span>Play</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {!grid && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/70">
          <Sparkles className="h-5 w-5 animate-pulse text-violet-400" />
        </div>
      )}
    </div>
  );
}

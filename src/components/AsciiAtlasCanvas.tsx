import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Eye,
  Pause,
  Play,
  RotateCcw,
  ZoomIn,
  ZoomOut,
  Sun,
  Moon,
} from 'lucide-react';
import type {
  AnimationSettings,
  AsciiSettings,
  AsciiStyleId,
  EyeRegionData,
} from '../types/artwork';
import { DEFAULT_ASCII_SETTINGS } from '../types/artwork';
import {
  applyPoseToFrameBuffer,
  buildParticleSeeds,
  drawAsciiAtlasFrame,
  getGlyphAtlas,
  sampleSourceToAsciiFrame,
  type FrameBuffer,
  type ParticleSeed,
} from '../engine/asciiAtlasEngine';
import { computeEyePose } from '../engine/eyeAnimator';
import { loadImageElement } from '../engine/asciiEngine';
import { defaultCenteredEyes } from '../engine/eyeDetector';

interface AsciiAtlasCanvasProps {
  originalImageUrl?: string;
  /** Optional real eye video (.mp4 / .webm) rendered LIVE frame-by-frame into ASCII! */
  originalVideoUrl?: string;
  asciiText?: string;
  asciiStyle: AsciiStyleId;
  asciiSettings?: Partial<AsciiSettings>;
  animationSettings: AnimationSettings;
  eyeRegion: EyeRegionData | null;
  showControls?: boolean;
  /** Enable keyboard shortcuts: D/B darkness, Z/X zoom, Arrows pan, R replay, Space pause */
  enableHotkeys?: boolean;
  /** Play the signature 2.7s flying-particle intro from the reference video */
  autoPlayIntro?: boolean;
  className?: string;
  heightClass?: string;
  onSettingsQuickChange?: (patch: Partial<AsciiSettings>) => void;
}

const WAIT_SEC = 0.25; // Crisp dark pause before stardust particles launch
const INTRO_SEC = 2.6; // Eye-first flying-particle convergence duration
const SCAN_SEC = 0.75; // Horizontal iris-wake digital scan sweep

export function AsciiAtlasCanvas({
  originalImageUrl,
  originalVideoUrl,
  asciiText,
  asciiStyle,
  asciiSettings,
  animationSettings,
  eyeRegion,
  showControls = true,
  enableHotkeys = true,
  autoPlayIntro = true,
  className = '',
  heightClass = 'aspect-[16/10] sm:aspect-[16/9]',
  onSettingsQuickChange,
}: AsciiAtlasCanvasProps) {
  const settings = useMemo<AsciiSettings>(
    () => ({ ...DEFAULT_ASCII_SETTINGS, ...(asciiSettings || {}) }),
    [asciiSettings]
  );

  // Interactive live adjustments (matching reference video D/B/Z/X/Arrow keys!)
  const [darkness, setDarkness] = useState(settings.darkness ?? 1.45);
  const [zoom, setZoom] = useState(settings.zoom ?? 0.78);
  const [panX, setPanX] = useState(settings.panX ?? 0.5);
  const [panY, setPanY] = useState(settings.panY ?? 0.49);
  const [isPlaying, setIsPlaying] = useState(
    animationSettings.enabled && animationSettings.mode !== 'static'
  );
  const [webcamActive, setWebcamActive] = useState(false);
  const [introRunId, setIntroRunId] = useState(0);
  const [manualBlinkAt, setManualBlinkAt] = useState<number | null>(null);
  const [showHud, setShowHud] = useState(true);
  const [sourceError, setSourceError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const scratchRef = useRef<HTMLCanvasElement | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [size, setSize] = useState({ w: 960, h: 540 });

  // Sync when parent admin sliders change
  useEffect(() => {
    setDarkness(settings.darkness ?? 1.45);
    setZoom(settings.zoom ?? 0.78);
    setPanX(settings.panX ?? 0.5);
    setPanY(settings.panY ?? 0.49);
  }, [settings.darkness, settings.zoom, settings.panX, settings.panY]);

  useEffect(() => {
    setIsPlaying(animationSettings.enabled && animationSettings.mode !== 'static');
  }, [animationSettings.enabled, animationSettings.mode]);

  // Measure responsive canvas container (capped DPI for razor-sharp 60 FPS)
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        setSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load image source
  useEffect(() => {
    if (!originalImageUrl || originalVideoUrl || webcamActive) return;
    let cancelled = false;
    setSourceError(null);
    loadImageElement(originalImageUrl)
      .then((img) => {
        if (!cancelled) setImgEl(img);
      })
      .catch(() => {
        if (!cancelled) setSourceError('Unable to load original image.');
      });
    return () => {
      cancelled = true;
    };
  }, [originalImageUrl, originalVideoUrl, webcamActive]);

  // Manage live webcam stream cleanup
  const stopWebcam = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setWebcamActive(false);
  }, []);

  const toggleWebcam = useCallback(async () => {
    if (webcamActive) {
      stopWebcam();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoElRef.current) {
        videoElRef.current.srcObject = stream;
        await videoElRef.current.play();
      }
      setWebcamActive(true);
      setIntroRunId((n) => n + 1);
      setSourceError(null);
    } catch {
      setSourceError('Camera permission denied or unavailable.');
    }
  }, [webcamActive, stopWebcam]);

  useEffect(() => stopWebcam, [stopWebcam]);

  // Replay flying-particle intro when source changes
  const replayIntro = useCallback(() => {
    setIntroRunId((n) => n + 1);
  }, []);

  const adjustDarkness = useCallback(
    (delta: number) => {
      setDarkness((d) => {
        const next = Number(Math.max(0.6, Math.min(4.0, d + delta)).toFixed(2));
        onSettingsQuickChange?.({ darkness: next });
        return next;
      });
    },
    [onSettingsQuickChange]
  );

  const adjustZoom = useCallback(
    (delta: number) => {
      setZoom((z) => {
        const next = Number(Math.max(0.25, Math.min(1.0, z + delta)).toFixed(2));
        onSettingsQuickChange?.({ zoom: next });
        return next;
      });
    },
    [onSettingsQuickChange]
  );

  // Exact keyboard shortcuts from `ascii_eyes.py` in the reference video!
  useEffect(() => {
    if (!enableHotkeys) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const k = e.key.toLowerCase();
      if (k === 'd') adjustDarkness(0.18);
      else if (k === 'b') adjustDarkness(-0.18);
      else if (k === 'z') adjustZoom(-0.06);
      else if (k === 'x') adjustZoom(0.06);
      else if (k === 'r') replayIntro();
      else if (e.key === 'ArrowLeft') setPanX((p) => Math.max(0, p - 0.03));
      else if (e.key === 'ArrowRight') setPanX((p) => Math.min(1, p + 0.03));
      else if (e.key === 'ArrowUp') setPanY((p) => Math.max(0, p - 0.03));
      else if (e.key === 'ArrowDown') setPanY((p) => Math.min(1, p + 0.03));
      else if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enableHotkeys, adjustDarkness, adjustZoom, replayIntro]);

  // Core 60 FPS Glyph-Atlas Canvas Renderer (supports Photo + Particle Intro + Video + Live Webcam!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!scratchRef.current) {
      scratchRef.current = document.createElement('canvas');
    }
    const scratch = scratchRef.current;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const destW = Math.round(size.w * dpr);
    const destH = Math.round(size.h * dpr);
    canvas.width = destW;
    canvas.height = destH;

    // Exact reference cell dimensions scaled cleanly for crisp Retina sharpness
    const cw = Math.max(4, Math.min(14, settings.cellW || 6));
    const ch = Math.max(5, Math.min(18, settings.cellH || 8));
    const desiredCols = Math.max(
      90,
      Math.min(260, Math.round(Math.min(settings.density || 184, size.w / (cw * 0.72))))
    );
    const cellAspect = cw / ch;
    const rows = Math.max(48, Math.round((desiredCols * cellAspect) / (size.w / Math.max(1, size.h))));

    const bg = settings.backgroundColor || (asciiStyle === 'matrix' ? '#020605' : '#000000');
    const fg = settings.foregroundColor || (asciiStyle === 'matrix' ? '#5ef2c0' : '#ffffff');
    const atlas = getGlyphAtlas(asciiStyle, cw * dpr, ch * dpr, fg, bg);

    const liveSettings: AsciiSettings = {
      ...settings,
      darkness,
      zoom,
      panX,
      panY,
      cellW: cw,
      cellH: ch,
    };

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const playIntro = autoPlayIntro && settings.particleIntro !== false && !prefersReduced;
    const effectiveEyes = eyeRegion || defaultCenteredEyes();

    // Case 1: Live Video or Webcam stream -> real-time video-to-ASCII!
    const isVideoMode = webcamActive || Boolean(originalVideoUrl);
    if (isVideoMode && videoElRef.current) {
      const vEl = videoElRef.current;
      let raf = 0;
      const start = performance.now();
      let particles: ParticleSeed[] | null = null;

      const loopVideo = (now: number) => {
        if (vEl.readyState >= 2) {
          const fb = sampleSourceToAsciiFrame(
            vEl,
            desiredCols,
            rows,
            asciiStyle,
            liveSettings,
            null,
            scratch,
            webcamActive // mirror webcam naturally!
          );
          let pProg = 1;
          if (playIntro) {
            const elapsed = (now - start) / 1000;
            if (elapsed < WAIT_SEC) pProg = 0;
            else if (elapsed < WAIT_SEC + INTRO_SEC) {
              pProg = (elapsed - WAIT_SEC) / INTRO_SEC;
              if (!particles) particles = buildParticleSeeds(fb, destW, destH);
            }
          }
          drawAsciiAtlasFrame(ctx, atlas, desiredCols, rows, fb.indices, destW, destH, pProg, particles);
        }
        raf = requestAnimationFrame(loopVideo);
      };
      raf = requestAnimationFrame(loopVideo);
      return () => cancelAnimationFrame(raf);
    }

    // Case 2: High-res Photo mode (with particle intro + organic real-pixel eye animation!)
    if (imgEl) {
      const fb: FrameBuffer = sampleSourceToAsciiFrame(
        imgEl,
        desiredCols,
        rows,
        asciiStyle,
        liveSettings,
        effectiveEyes,
        scratch,
        false
      );
      const particles = playIntro ? buildParticleSeeds(fb, destW, destH) : null;
      const start = performance.now();
      let raf = 0;
      let lastFrame = 0;

      const loopPhoto = (now: number) => {
        const elapsed = (now - start) / 1000;
        let pProg = 1;
        let scanProg = 1;
        if (playIntro) {
          if (elapsed < WAIT_SEC) {
            pProg = 0;
            scanProg = 0;
          } else if (elapsed < WAIT_SEC + INTRO_SEC) {
            pProg = (elapsed - WAIT_SEC) / INTRO_SEC;
            scanProg = 0;
          } else if (elapsed < WAIT_SEC + INTRO_SEC + SCAN_SEC) {
            pProg = 1;
            scanProg = (elapsed - (WAIT_SEC + INTRO_SEC)) / SCAN_SEC;
          } else {
            pProg = 1;
            scanProg = 1;
          }
        }

        const stillForming = pProg < 1 || scanProg < 1;
        const shouldAnimateEyes =
          !stillForming &&
          ((isPlaying && !prefersReduced && animationSettings.mode !== 'static') ||
            manualBlinkAt !== null);

        if (stillForming || shouldAnimateEyes || lastFrame === 0) {
          if (now - lastFrame >= (stillForming ? 16 : 30) || lastFrame === 0) {
            lastFrame = now;
            let manualP = 0;
            if (manualBlinkAt !== null) {
              const mp = (now - manualBlinkAt) / 360;
              if (mp >= 1) setManualBlinkAt(null);
              else manualP = mp;
            }
            const pose =
              stillForming
                ? { openness: 1, gazeX: 0 }
                : !isPlaying && manualBlinkAt !== null
                  ? { openness: Math.max(0.02, 1 - Math.sin(manualP * Math.PI)), gazeX: 0 }
                  : computeEyePose(elapsed, animationSettings, manualP);

            const indices = applyPoseToFrameBuffer(
              fb,
              imgEl,
              liveSettings,
              effectiveEyes,
              pose,
              atlas.chars.length,
              animationSettings.intensity ?? 1
            );

            drawAsciiAtlasFrame(
              ctx,
              atlas,
              desiredCols,
              rows,
              indices,
              destW,
              destH,
              pProg,
              particles,
              scanProg
            );
          }
        }

        if (stillForming || (isPlaying && !prefersReduced) || manualBlinkAt !== null) {
          raf = requestAnimationFrame(loopPhoto);
        }
      };

      raf = requestAnimationFrame(loopPhoto);
      return () => cancelAnimationFrame(raf);
    }

    // Fallback when original image is hidden by admin: render saved asciiText cleanly on canvas!
    if (asciiText) {
      const lines = asciiText.split('\n');
      const rCount = lines.length;
      const cCount = Math.max(1, lines[0]?.length || 1);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, destW, destH);
      ctx.fillStyle = fg;
      const fSize = Math.min(destW / (cCount * 0.62), destH / (rCount * 1.15));
      ctx.font = `700 ${fSize}px Consolas, "JetBrains Mono", monospace`;
      ctx.textBaseline = 'top';
      const totalH = rCount * fSize * 1.05;
      const yOff = Math.max(0, (destH - totalH) / 2);
      for (let r = 0; r < rCount; r++) {
        ctx.fillText(lines[r], 8, yOff + r * fSize * 1.05);
      }
    }
  }, [
    size,
    imgEl,
    asciiText,
    asciiStyle,
    settings,
    darkness,
    zoom,
    panX,
    panY,
    eyeRegion,
    animationSettings,
    isPlaying,
    manualBlinkAt,
    webcamActive,
    originalVideoUrl,
    introRunId,
    autoPlayIntro,
  ]);

  return (
    <div
      ref={wrapRef}
      onMouseEnter={() => setShowHud(true)}
      className={`group relative w-full overflow-hidden rounded-2xl border border-white/12 bg-black shadow-[0_24px_80px_rgba(0,0,0,0.85)] ${heightClass} ${className}`}
    >
      {/* Hidden video element powering real-time video/webcam-to-ASCII */}
      <video
        ref={videoElRef}
        src={!webcamActive ? originalVideoUrl : undefined}
        autoPlay
        loop
        muted
        playsInline
        crossOrigin="anonymous"
        className="hidden"
      />

      {/* Full-bleed stark white-on-black 6x8 Glyph-Atlas Canvas */}
      <canvas
        ref={canvasRef}
        className="block h-full w-full"
        aria-label="Live ASCII eyes canvas artwork"
      />

      {sourceError && (
        <div className="pointer-events-none absolute top-3 left-3 rounded-lg border border-rose-500/40 bg-black/80 px-3 py-1.5 font-mono-ascii text-[11px] text-rose-200 backdrop-blur-md">
          {sourceError}
        </div>
      )}

      {/* Whisper-minimal floating bottom HUD matching reference video hotkeys */}
      {showControls && (
        <div
          className={`absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-2 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-3.5 pb-3 pt-10 transition-opacity duration-300 ${
            showHud ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <HudBtn onClick={replayIntro} title="Replay flying-particle intro (R)">
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Intro</span>
            </HudBtn>

            <HudBtn
              onClick={() => setManualBlinkAt(performance.now())}
              title="Trigger natural blink"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Blink</span>
            </HudBtn>

            <HudBtn
              onClick={() => setIsPlaying((p) => !p)}
              title="Play or Pause eye animation (Space)"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  <span>Play</span>
                </>
              )}
            </HudBtn>

            <HudBtn
              onClick={toggleWebcam}
              active={webcamActive}
              title="Live webcam-to-ASCII mode"
            >
              {webcamActive ? (
                <>
                  <CameraOff className="h-3.5 w-3.5" />
                  <span>Stop Cam</span>
                </>
              ) : (
                <>
                  <Camera className="h-3.5 w-3.5" />
                  <span>Live Cam</span>
                </>
              )}
            </HudBtn>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 font-mono-ascii text-[10px]">
            <HudBtn onClick={() => adjustDarkness(0.18)} title="Darker (D key)">
              <Moon className="h-3 w-3" />
              <span>D {darkness.toFixed(1)}</span>
            </HudBtn>
            <HudBtn onClick={() => adjustDarkness(-0.18)} title="Brighter (B key)">
              <Sun className="h-3 w-3" />
              <span>B</span>
            </HudBtn>
            <HudBtn onClick={() => adjustZoom(-0.07)} title="Zoom in on eyes (Z key)">
              <ZoomIn className="h-3 w-3" />
              <span>{Math.round(zoom * 100)}%</span>
            </HudBtn>
            <HudBtn onClick={() => adjustZoom(0.07)} title="Zoom out (X key)">
              <ZoomOut className="h-3 w-3" />
              <span>X</span>
            </HudBtn>
          </div>
        </div>
      )}
    </div>
  );
}

function HudBtn({
  children,
  onClick,
  title,
  active = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  title: string;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium backdrop-blur-md transition ${
        active
          ? 'border-white bg-white text-black'
          : 'border-white/20 bg-black/70 text-zinc-200 hover:border-white/60 hover:bg-white/15 hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}

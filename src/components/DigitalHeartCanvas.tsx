import { useEffect, useRef } from 'react';

const HEART_GLYPHS = '@#%*=+:-.';

interface HeartParticle {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  ch: string;
  delay: number;
  alpha: number;
  isCore: boolean;
  phase: number;
}

function generateHeartParticles(): HeartParticle[] {
  const list: HeartParticle[] = [];
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const shells = [
    { scale: 1.0, count: 420, glyphPool: '@#%*', alphaBase: 1.0, isCore: false },
    { scale: 0.9, count: 280, glyphPool: '#%*=+', alphaBase: 0.88, isCore: false },
    { scale: 0.78, count: 260, glyphPool: '%*+=:', alphaBase: 0.78, isCore: true },
    { scale: 0.64, count: 220, glyphPool: '*+=-:', alphaBase: 0.7, isCore: true },
    { scale: 0.48, count: 180, glyphPool: '+=:-.', alphaBase: 0.62, isCore: true },
    { scale: 0.32, count: 130, glyphPool: '=:-..', alphaBase: 0.55, isCore: true },
  ];

  for (const shell of shells) {
    for (let i = 0; i < shell.count; i++) {
      const t = (i / shell.count) * Math.PI * 2 + (rand() - 0.5) * 0.04;
      const hx = 16 * Math.pow(Math.sin(t), 3);
      const hy = -(
        13 * Math.cos(t) -
        5 * Math.cos(2 * t) -
        2 * Math.cos(3 * t) -
        Math.cos(4 * t)
      );

      const jitter = shell.scale === 1.0 ? 0.015 : 0.055;
      const tx = (hx / 18) * shell.scale + (rand() - 0.5) * jitter;
      const ty = (hy / 18) * shell.scale + (rand() - 0.5) * jitter;

      const launchAngle = rand() * Math.PI * 2;
      const launchDist = 1.45 + rand() * 1.4;
      const sx = Math.cos(launchAngle) * launchDist;
      const sy = Math.sin(launchAngle) * launchDist;

      const ch = shell.glyphPool[Math.floor(rand() * shell.glyphPool.length)];
      const delay = (1 - shell.scale) * 0.28 + rand() * 0.16;

      list.push({
        sx,
        sy,
        tx,
        ty,
        ch,
        delay,
        alpha: Math.min(1, shell.alphaBase * (0.78 + rand() * 0.32)),
        isCore: shell.isCore,
        phase: rand() * Math.PI * 2,
      });
    }
  }

  for (let i = 0; i < 140; i++) {
    const a = rand() * Math.PI * 2;
    const d = 1.12 + rand() * 0.95;
    list.push({
      sx: Math.cos(a) * (d + 0.9),
      sy: Math.sin(a) * (d + 0.9),
      tx: Math.cos(a) * d,
      ty: Math.sin(a) * d * 0.85,
      ch: HEART_GLYPHS[6 + Math.floor(rand() * 3)],
      delay: 0.2 + rand() * 0.35,
      alpha: 0.18 + rand() * 0.28,
      isCore: false,
      phase: rand() * Math.PI * 2,
    });
  }

  return list;
}

interface DigitalHeartCanvasProps {
  /** If true, particles fly in and form the heart. If false, starts already formed and pulses continuously. */
  animateIntro?: boolean;
  /** Overall opacity multiplier (e.g. 1.0 for intro screen, 0.58 for login background) */
  opacity?: number;
  /** Vertical center ratio (0.44 for intro, 0.5 for full background) */
  centerYRatio?: number;
  /** Optional progress callback during intro */
  onProgress?: (pct: number, elapsed: number) => void;
  className?: string;
}

export function DigitalHeartCanvas({
  animateIntro = false,
  opacity = 1,
  centerYRatio = 0.48,
  onProgress,
  className = '',
}: DigitalHeartCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const particles = generateHeartParticles();
    let raf = 0;
    const start = performance.now();
    const formDur = !animateIntro || prefersReduced ? 0.001 : 2.35;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
    };
    resize();
    window.addEventListener('resize', resize);

    const draw = (now: number) => {
      const elapsed = (now - start) / 1000;
      const formP = !animateIntro || prefersReduced ? 1 : Math.min(1, elapsed / formDur);
      onProgressRef.current?.(Math.min(100, Math.round((elapsed / 3.9) * 100)), elapsed);

      const w = canvas.width;
      const h = canvas.height;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cx = w * 0.5;
      const cy = h * centerYRatio;
      const heartScale = Math.min(w, h) * (animateIntro ? 0.255 : 0.285);

      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);

      // Continuous realistic lub-dub heartbeat once formed!
      const beatCycle = (elapsed * 1.05) % 1;
      const lub =
        !prefersReduced && formP >= 0.8
          ? Math.exp(-Math.pow((beatCycle - 0.12) / 0.06, 2)) * 0.062 +
            Math.exp(-Math.pow((beatCycle - 0.28) / 0.08, 2)) * 0.036
          : 0;
      const pulse = 1 + lub;

      // Subtle atmospheric blush-white halo
      const glowAlpha = (0.08 + formP * 0.14 + lub * 1.9) * opacity;
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, heartScale * 1.75);
      grad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(0.24, glowAlpha * 0.72)})`);
      grad.addColorStop(0.35, `rgba(244, 114, 182, ${Math.min(0.18, glowAlpha * 0.58)})`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      const fontSize = Math.max(9, Math.round(11.5 * dpr));
      ctx.font = `700 ${fontSize}px "JetBrains Mono", Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const local = !animateIntro
          ? 1
          : Math.max(0, Math.min(1, (formP - p.delay) / (1 - p.delay)));
        const ease = 1 - Math.pow(1 - local, 3.3);

        // Gentle continuous breathing drift on ambient dust motes
        const driftX =
          !prefersReduced && p.alpha < 0.46 ? Math.sin(elapsed * 0.7 + p.phase) * 0.025 : 0;
        const driftY =
          !prefersReduced && p.alpha < 0.46 ? Math.cos(elapsed * 0.6 + p.phase) * 0.025 : 0;

        const curX = cx + (p.sx + (p.tx * pulse + driftX - p.sx) * ease) * heartScale;
        const curY = cy + (p.sy + (p.ty * pulse + driftY - p.sy) * ease) * heartScale;

        const twinkle = prefersReduced ? 1 : 0.84 + 0.16 * Math.sin(elapsed * 3.8 + p.phase);
        const alpha = p.alpha * (0.28 + 0.72 * local) * twinkle * opacity;

        if (p.isCore && local > 0.55) {
          ctx.fillStyle = `rgba(255, 214, 232, ${alpha})`;
        } else {
          ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
        }

        const charToDraw =
          local < 0.6
            ? HEART_GLYPHS[(i + Math.floor(elapsed * 18)) % HEART_GLYPHS.length]
            : p.ch;

        ctx.fillText(charToDraw, curX, curY);
      }

      if (!prefersReduced) {
        raf = requestAnimationFrame(draw);
      }
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [animateIntro, opacity, centerYRatio]);

  return (
    <canvas
      ref={canvasRef}
      className={`pointer-events-none fixed inset-0 block h-full w-full ${className}`}
      aria-hidden="true"
    />
  );
}

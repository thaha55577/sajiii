import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';

interface SorryHeartFallProps {
  onComplete: () => void;
}

interface FallingHeart {
  x: number;
  y: number;
  size: number;
  speedY: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  rot: number;
  rotSpeed: number;
  alpha: number;
  tint: 'white' | 'pink' | 'rose' | 'soft';
  kind: 'solid' | 'outline' | 'ascii';
}

function drawHeartPath(ctx: CanvasRenderingContext2D, size: number) {
  const s = size;
  ctx.beginPath();
  ctx.moveTo(0, s * 0.35);
  ctx.bezierCurveTo(0, s * 0.05, -s * 0.5, -s * 0.3, -s * 0.5, s * 0.05);
  ctx.bezierCurveTo(-s * 0.5, s * 0.38, -s * 0.15, s * 0.62, 0, s * 0.85);
  ctx.bezierCurveTo(s * 0.15, s * 0.62, s * 0.5, s * 0.38, s * 0.5, s * 0.05);
  ctx.bezierCurveTo(s * 0.5, -s * 0.3, 0, s * 0.05, 0, s * 0.35);
  ctx.closePath();
}

export function SorryHeartFall({ onComplete }: SorryHeartFallProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const doneRef = useRef(false);

  const finishNow = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    onComplete();
  };

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const timer = window.setTimeout(finishNow, prefersReduced ? 1800 : 4800);

    const canvas = canvasRef.current;
    if (!canvas) return () => window.clearTimeout(timer);
    const ctx = canvas.getContext('2d');
    if (!ctx) return () => window.clearTimeout(timer);

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
    };
    resize();
    window.addEventListener('resize', resize);

    const count = prefersReduced ? 42 : 120;
    const hearts: FallingHeart[] = [];
    const tints: FallingHeart['tint'][] = ['white', 'pink', 'rose', 'soft'];
    const kinds: FallingHeart['kind'][] = ['solid', 'solid', 'outline', 'ascii'];

    for (let i = 0; i < count; i++) {
      const depth = 0.45 + Math.random() * 0.95; // parallax scale & speed
      hearts.push({
        x: Math.random() * canvas.width,
        // Stagger above and across screen for instant lush fullscreen rain!
        y: -Math.random() * canvas.height * 1.15 - 20 * dpr,
        size: (11 + Math.random() * 20) * depth * dpr,
        speedY: (85 + Math.random() * 145) * depth * dpr,
        swayAmp: (14 + Math.random() * 28) * dpr,
        swayFreq: 0.9 + Math.random() * 1.3,
        phase: Math.random() * Math.PI * 2,
        rot: (Math.random() - 0.5) * 0.5,
        rotSpeed: (Math.random() - 0.5) * 0.85,
        alpha: Math.min(0.95, 0.3 + depth * 0.55),
        tint: tints[i % tints.length],
        kind: kinds[i % kinds.length],
      });
    }

    const colorFor = (tint: FallingHeart['tint'], a: number) => {
      switch (tint) {
        case 'pink':
          return `rgba(255, 182, 213, ${a})`;
        case 'rose':
          return `rgba(244, 114, 182, ${a})`;
        case 'soft':
          return `rgba(255, 228, 240, ${a})`;
        default:
          return `rgba(255, 255, 255, ${a})`;
      }
    };

    let raf = 0;
    let last = performance.now();
    const start = last;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const elapsed = (now - start) / 1000;

      const w = canvas.width;
      const h = canvas.height;

      // Smooth pitch-black backdrop with soft radial blush glow
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);

      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.55);
      grad.addColorStop(0, 'rgba(244, 114, 182, 0.16)');
      grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.04)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Update & draw fullscreen falling hearts
      for (let i = 0; i < hearts.length; i++) {
        const ht = hearts[i];
        if (!prefersReduced) {
          ht.y += ht.speedY * dt;
          ht.rot += ht.rotSpeed * dt;
        }
        const swayX = prefersReduced ? 0 : Math.sin(elapsed * ht.swayFreq + ht.phase) * ht.swayAmp;
        const px = ht.x + swayX;
        const py = ht.y;

        // Loop back smoothly to top once below screen
        if (py > h + ht.size * 2) {
          ht.y = -ht.size * 2;
          ht.x = Math.random() * w;
        }

        const color = colorFor(ht.tint, ht.alpha);
        ctx.save();
        ctx.translate(px, py - ht.size * 0.35);
        ctx.rotate(ht.rot);

        if (ht.kind === 'ascii') {
          ctx.font = `700 ${Math.round(ht.size * 0.95)}px "JetBrains Mono", Consolas, monospace`;
          ctx.fillStyle = color;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('♥', 0, 0);
        } else if (ht.kind === 'outline') {
          drawHeartPath(ctx, ht.size);
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(1.2, 1.8 * dpr);
          ctx.stroke();
        } else {
          ctx.shadowColor = colorFor('rose', ht.alpha * 0.55);
          ctx.shadowBlur = 10 * dpr;
          drawHeartPath(ctx, ht.size);
          ctx.fillStyle = color;
          ctx.fill();
        }

        ctx.restore();
      }

      if (!prefersReduced) {
        raf = requestAnimationFrame(frame);
      }
    };

    raf = requestAnimationFrame(frame);

    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const words = 'SORRY SAJII MAA'.split('');

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.45 } }}
      exit={{ opacity: 0, transition: { duration: 0.75, ease: 'easeInOut' } }}
      onClick={finishNow}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black cursor-pointer select-none px-6"
      role="status"
      aria-label="SORRY SAJII MAA"
    >
      <canvas ref={canvasRef} className="fixed inset-0 block h-full w-full" aria-hidden="true" />

      <div className="relative z-10 flex flex-col items-center text-center">
        {/* Soft glowing digital heart emblem above text */}
        <motion.span
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: [0.6, 1.15, 1], opacity: 1 }}
          transition={{ duration: 0.9, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="mb-5 font-mono-ascii text-3xl sm:text-4xl text-pink-200"
          style={{ textShadow: '0 0 28px rgba(244,114,182,0.85)' }}
          aria-hidden="true"
        >
          ♥
        </motion.span>

        {/* Letter-by-letter luminous cinematic reveal */}
        <h1
          className="flex flex-wrap items-center justify-center font-display text-3xl sm:text-5xl md:text-6xl font-semibold tracking-[0.22em] text-white"
          style={{ textShadow: '0 0 36px rgba(244,114,182,0.55), 0 0 14px rgba(255,255,255,0.35)' }}
        >
          {words.map((ch, i) => (
            <motion.span
              key={`${ch}-${i}`}
              initial={{ opacity: 0, y: 18, filter: 'blur(8px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              transition={{
                duration: 0.55,
                delay: 0.35 + i * 0.065,
                ease: [0.22, 1, 0.36, 1],
              }}
              className={ch === ' ' ? 'w-3 sm:w-5' : 'inline-block'}
            >
              {ch === ' ' ? '\u00A0' : ch}
            </motion.span>
          ))}
        </h1>

        <motion.span
          initial={{ opacity: 0 }}
          animate={{ opacity: 0.55 }}
          transition={{ duration: 0.8, delay: 2.0 }}
          className="mt-10 font-mono-ascii text-[10px] uppercase tracking-[0.28em] text-zinc-400"
        >
          Tap anywhere to continue
        </motion.span>
      </div>
    </motion.div>
  );
}

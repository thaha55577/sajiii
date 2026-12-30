import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { DigitalHeartCanvas } from './DigitalHeartCanvas';

interface AsciiLoadingScreenProps {
  onComplete: () => void;
}

export function AsciiLoadingScreen({ onComplete }: AsciiLoadingScreenProps) {
  const doneRef = useRef(false);
  const [progress, setProgress] = useState(0);

  const finishNow = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    onComplete();
  };

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const ms = prefersReduced ? 950 : 3850;
    const t = window.setTimeout(finishNow, ms);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <motion.div
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.6, ease: 'easeInOut' } }}
      onClick={finishNow}
      className="fixed inset-0 z-50 flex flex-col items-center justify-end bg-black pb-12 sm:pb-16 cursor-pointer select-none"
      role="status"
      aria-label="Opening SAJIIII — FOR YOU SAJII"
    >
      <DigitalHeartCanvas
        animateIntro
        opacity={1}
        centerYRatio={0.44}
        onProgress={(pct) => setProgress(pct)}
      />

      <div className="relative z-10 flex flex-col items-center text-center px-6">
        <motion.p
          initial={{ opacity: 0, y: 12, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 0.9, delay: 1.15, ease: [0.22, 1, 0.36, 1] }}
          className="font-mono-ascii text-xs sm:text-sm uppercase tracking-[0.42em] text-pink-200/90"
          style={{ textShadow: '0 0 18px rgba(244,114,182,0.45)' }}
        >
          FOR YOU SAJII
        </motion.p>

        <motion.h1
          initial={{ opacity: 0, y: 14, letterSpacing: '0.22em' }}
          animate={{ opacity: 1, y: 0, letterSpacing: '0.34em' }}
          transition={{ duration: 1.0, delay: 1.5, ease: [0.22, 1, 0.36, 1] }}
          className="mt-2 font-display text-3xl sm:text-5xl font-semibold text-white pl-[0.34em]"
          style={{ textShadow: '0 0 28px rgba(255,255,255,0.28)' }}
        >
          SAJIIII
        </motion.h1>

        <div className="mt-6 h-[1.5px] w-44 overflow-hidden rounded-full bg-white/12">
          <div
            className="h-full bg-gradient-to-r from-white/50 via-pink-200 to-white transition-[width] duration-100"
            style={{ width: `${progress}%` }}
          />
        </div>
        <span className="mt-3 font-mono-ascii text-[10px] tracking-[0.26em] text-zinc-500">
          TAP ANYWHERE TO ENTER
        </span>
      </div>
    </motion.div>
  );
}

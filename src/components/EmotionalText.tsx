import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import type { TextSettings } from '../types/artwork';

interface EmotionalTextProps {
  title: string;
  message: string;
  textSettings: TextSettings;
  compact?: boolean;
  /** Increment to replay the reveal animation */
  replayKey?: number;
}

const FONT_CLASS_MAP: Record<TextSettings['fontFamily'], string> = {
  cormorant: 'font-cormorant',
  playfair: 'font-playfair',
  space: 'font-display',
  inter: 'font-sans',
  mono: 'font-ibm-mono',
};

const ALIGN_CLASS_MAP: Record<TextSettings['alignment'], string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
};

export function EmotionalText({
  title,
  message,
  textSettings,
  compact = false,
  replayKey = 0,
}: EmotionalTextProps) {
  const fontClass = FONT_CLASS_MAP[textSettings?.fontFamily || 'cormorant'] || 'font-cormorant';
  const alignClass = ALIGN_CLASS_MAP[textSettings?.alignment || 'center'] || 'text-center';
  const reveal = textSettings?.revealEffect || 'typewriter';

  const prefersReduced = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const effectiveReveal = prefersReduced ? 'instant' : reveal;
  const [typedCount, setTypedCount] = useState(
    effectiveReveal === 'typewriter' ? 0 : message.length
  );

  useEffect(() => {
    if (effectiveReveal !== 'typewriter') {
      setTypedCount(message.length);
      return;
    }
    setTypedCount(0);
    if (!message) return;

    let i = 0;
    const stepMs = Math.max(18, Math.min(46, 2200 / Math.max(20, message.length)));
    const timer = window.setInterval(() => {
      i += 1;
      setTypedCount(i);
      if (i >= message.length) {
        window.clearInterval(timer);
      }
    }, stepMs);

    return () => window.clearInterval(timer);
  }, [message, effectiveReveal, replayKey]);

  const displayedMessage =
    effectiveReveal === 'typewriter' ? message.slice(0, typedCount) : message;
  const isTyping = effectiveReveal === 'typewriter' && typedCount < message.length;

  return (
    <div className={`${alignClass} space-y-3`}>
      <motion.h2
        key={`title-${replayKey}-${title}`}
        initial={effectiveReveal === 'instant' ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
        className={`${fontClass} ${
          compact ? 'text-xl sm:text-2xl' : 'text-3xl sm:text-4xl lg:text-[2.75rem]'
        } font-medium tracking-wide text-white leading-tight text-shadow-cinematic`}
      >
        {title}
      </motion.h2>

      {message && (
        <motion.p
          key={`msg-${replayKey}-${effectiveReveal}`}
          initial={
            effectiveReveal === 'fade-up'
              ? { opacity: 0, y: 14 }
              : effectiveReveal === 'blur-in'
                ? { opacity: 0, filter: 'blur(8px)' }
                : false
          }
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 0.9, delay: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className={`${fontClass} ${
            compact ? 'text-base leading-relaxed' : 'text-lg sm:text-xl lg:text-2xl leading-relaxed'
          } text-zinc-300/95 ${
            textSettings?.fontFamily === 'cormorant' || textSettings?.fontFamily === 'playfair'
              ? 'italic'
              : ''
          } whitespace-pre-wrap`}
        >
          {displayedMessage}
          {isTyping && <span className="type-cursor" aria-hidden="true" />}
        </motion.p>
      )}
    </div>
  );
}

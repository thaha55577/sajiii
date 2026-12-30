import { useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { api } from '../services/api';
import { audioPlayer } from '../services/audioPlayer';
import type { PortalRole } from '../types/artwork';
import { DigitalHeartCanvas } from '../components/DigitalHeartCanvas';

interface PortalLoginProps {
  defaultPortal?: PortalRole;
  studioName?: string;
  tagline?: string;
  onAuthenticated: (role: PortalRole) => void;
}

export function PortalLogin({
  studioName = 'SAJIIII',
  tagline = 'FOR YOU SAJII',
  onAuthenticated,
}: PortalLoginProps) {
  const [passcode, setPasscode] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!passcode.trim()) {
      setError('Please enter your passcode.');
      setShakeKey((k) => k + 1);
      return;
    }
    setLoading(true);
    setError(null);
    // Unlock audio synchronously INSIDE the login button click gesture (before any await!)
    // so Chrome/Safari/iOS let the song start automatically the instant login completes!
    audioPlayer.unlockOnGesture();
    try {
      // Single unified login box: server verifies against both salted scrypt hashes
      // and routes automatically to Admin Studio or User Gallery!
      const res = await api.login('auto', passcode);
      setPasscode('');
      onAuthenticated(res.role);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid passcode.');
      setShakeKey((k) => k + 1);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-dvh w-full overflow-hidden bg-black flex flex-col items-center justify-center px-4 py-10">
      {/* Continuous pulsing digital ASCII heart animation */}
      <DigitalHeartCanvas animateIntro={false} opacity={0.62} centerYRatio={0.5} />

      {/* Unified sleek glass login box */}
      <motion.div
        key={shakeKey}
        initial={{ opacity: 0, y: 18 }}
        animate={
          error
            ? { opacity: 1, y: 0, x: [0, -8, 8, -5, 5, 0] }
            : { opacity: 1, y: 0, x: 0 }
        }
        transition={{ duration: error ? 0.36 : 0.65, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-10 w-full max-w-sm"
      >
        {/* Brand lockup */}
        <div className="mb-7 text-center">
          <h1
            className="font-display text-4xl sm:text-5xl font-semibold tracking-[0.28em] text-white pl-[0.28em]"
            style={{ textShadow: '0 0 28px rgba(255,255,255,0.28)' }}
          >
            {studioName}
          </h1>
          <p
            className="mt-2 font-mono-ascii text-xs uppercase tracking-[0.38em] text-pink-200/90 pl-[0.38em]"
            style={{ textShadow: '0 0 18px rgba(244,114,182,0.42)' }}
          >
            {tagline}
          </p>
        </div>

        <div className="rounded-3xl border border-white/15 bg-black/55 p-6 sm:p-7 backdrop-blur-xl shadow-[0_24px_80px_rgba(0,0,0,0.75)]">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="portal-passcode"
                className="mb-1.5 block font-mono-ascii text-[10px] uppercase tracking-[0.24em] text-zinc-400"
              >
                Passcode
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                <input
                  id="portal-passcode"
                  type={showPass ? 'text' : 'password'}
                  autoComplete="current-password"
                  autoFocus
                  value={passcode}
                  onChange={(e) => {
                    setPasscode(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Enter passcode"
                  className="w-full rounded-xl border border-white/15 bg-black/65 py-3 pl-10 pr-11 text-sm text-white placeholder-zinc-500 transition focus:border-pink-200/60 focus:outline-none focus:ring-2 focus:ring-pink-300/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((s) => !s)}
                  aria-label={showPass ? 'Hide passcode' : 'Show passcode'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 transition"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/35 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="group flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-medium text-black shadow-[0_0_32px_rgba(255,255,255,0.2)] transition hover:bg-pink-100 active:scale-[0.99] disabled:opacity-60"
            >
              <span>{loading ? 'Verifying...' : 'Enter'}</span>
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </button>
          </form>

          <div className="mt-5 flex items-center justify-center gap-1.5 text-[10px] font-mono-ascii text-zinc-500">
            <ShieldCheck className="h-3.5 w-3.5 text-pink-200/70" />
            <span>Private access</span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

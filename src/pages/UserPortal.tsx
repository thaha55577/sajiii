import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Eye,
  Heart,
  LogOut,
  RefreshCw,
  Sparkles,
  ArrowUpRight,
  Shield,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../services/api';
import { audioPlayer } from '../services/audioPlayer';
import {
  ASCII_STYLE_META,
  type Artwork,
  type PortalRole,
  type StudioSettings,
} from '../types/artwork';
import { ArtworkViewerModal } from '../components/ArtworkViewerModal';
import { AsciiAtlasCanvas } from '../components/AsciiAtlasCanvas';
import { SorryHeartFall } from '../components/SorryHeartFall';
import { EmotionalText } from '../components/EmotionalText';

interface UserPortalProps {
  role: PortalRole;
  onSwitchToAdmin?: () => void;
  onLogout: () => void;
}

export function UserPortal({ role, onSwitchToAdmin, onLogout }: UserPortalProps) {
  const [artworks, setArtworks] = useState<Artwork[]>([]);
  const [settings, setSettings] = useState<StudioSettings>({
    studioName: 'SAJIIII',
    tagline: 'FOR YOU SAJII',
    galleryHeading: 'A World Beyond Ordinary Images',
    gallerySubtitle: 'Every image holds a story. Every eye holds a thousand emotions.',
    allowDownloadInUserPortal: false,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  // ALWAYS play the fullscreen heart-fall + "SORRY SAJII MAA" BEFORE the eyes start forming!
  const [showSorryIntro, setShowSorryIntro] = useState(role === 'user');
  const [eyesRevealKey, setEyesRevealKey] = useState(0);
  const [audioPlaying, setAudioPlaying] = useState(() => audioPlayer.isPlaying());

  const loadGallery = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [artRes, setRes] = await Promise.all([
        api.listArtworks('published'),
        api.getSettings(),
      ]);
      setArtworks(artRes.artworks.filter((a) => a.isPublished));
      setSettings((prev) => ({ ...prev, ...setRes.settings }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load gallery artworks.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadGallery();
  }, [loadGallery]);

  // Keep Sound On/Off button synced with persistent singleton audio player
  useEffect(() => audioPlayer.subscribe(setAudioPlaying), []);

  // Load & play background audio automatically using the login-unlocked audio element
  const audioUrl =
    settings.backgroundAudioEnabled !== false ? settings.backgroundAudioUrl || '' : '';

  useEffect(() => {
    if (!audioUrl) return;
    audioPlayer.loadAndPlay(audioUrl, {
      volume: settings.backgroundAudioVolume ?? 0.7,
      loop: settings.backgroundAudioLoop !== false,
      autoPlay: true,
    });

    const onGesture = () => {
      audioPlayer.retryIfWanted();
    };
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('touchstart', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('touchstart', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [audioUrl, settings.backgroundAudioVolume, settings.backgroundAudioLoop]);

  const toggleAudio = () => {
    audioPlayer.toggle();
  };

  const activeArtwork =
    selectedIndex !== null && artworks[selectedIndex] ? artworks[selectedIndex] : null;

  return (
    <div className="min-h-dvh bg-[#050508] studio-backdrop text-zinc-100">
      <div className="fine-grid pointer-events-none fixed inset-0 opacity-25" />

      {/* Floating Sound Unlock Pill only if browser blocked autoplay on direct reload */}
      {audioUrl && !audioPlaying && (
        <button
          type="button"
          onClick={toggleAudio}
          className="fixed bottom-5 right-5 z-[110] inline-flex items-center gap-2 rounded-full border border-pink-300/50 bg-black/85 px-4 py-2 text-xs font-medium text-pink-100 shadow-[0_0_28px_rgba(244,114,182,0.38)] backdrop-blur-xl transition hover:bg-pink-500/20 animate-pulse"
        >
          <Volume2 className="h-4 w-4 text-pink-200" />
          <span>Tap to play music</span>
        </button>
      )}

      {/* Fullscreen Heart Fall + "SORRY SAJII MAA" strictly BEFORE the eyes appear */}
      <AnimatePresence
        onExitComplete={() => {
          setEyesRevealKey((k) => k + 1);
        }}
      >
        {showSorryIntro && (
          <SorryHeartFall onComplete={() => setShowSorryIntro(false)} />
        )}
      </AnimatePresence>

      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-white/8 bg-[#050508]/75 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8 h-16">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-400/35 bg-violet-500/15 shadow-[0_0_20px_rgba(139,92,246,0.22)]">
              <Eye className="h-4.5 w-4.5 text-violet-200" />
            </div>
            <div>
              <span className="font-display text-sm sm:text-base font-semibold tracking-[0.2em] text-white">
                {settings.studioName}
              </span>
              <span className="hidden sm:block text-[10px] font-mono-ascii tracking-widest text-zinc-500">
                PRIVATE EXHIBITION
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {audioUrl && (
              <button
                type="button"
                onClick={toggleAudio}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-zinc-200 transition hover:border-pink-300/50 hover:bg-pink-500/15"
                title={audioPlaying ? 'Pause music' : 'Play music'}
              >
                {audioPlaying ? (
                  <Volume2 className="h-3.5 w-3.5 text-pink-200" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5 text-zinc-400" />
                )}
                <span className="hidden sm:inline">{audioPlaying ? 'Sound On' : 'Sound Off'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowSorryIntro(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-pink-300/25 bg-pink-500/10 px-3 py-1.5 text-xs text-pink-200 transition hover:border-pink-300/55 hover:bg-pink-500/20"
              title="Replay heart fall"
            >
              <Heart className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Heart</span>
            </button>

            <button
              type="button"
              onClick={() => loadGallery(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-zinc-300 transition hover:border-sky-400/40 hover:bg-sky-500/10 hover:text-white disabled:opacity-50"
              title="Check for newly published artworks"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            {role === 'admin' && onSwitchToAdmin && (
              <button
                type="button"
                onClick={onSwitchToAdmin}
                className="inline-flex items-center gap-1.5 rounded-xl border border-violet-400/35 bg-violet-500/15 px-3 py-1.5 text-xs text-violet-100 transition hover:bg-violet-500/25"
              >
                <Shield className="h-3.5 w-3.5" />
                <span>Admin Studio</span>
              </button>
            )}

            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-zinc-300 transition hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pb-24">
        {/* Cinematic Hero Welcome Screen with Live Reference-Video 6x8 ASCII Eyes Stage */}
        <section className="relative py-12 sm:py-16 text-center space-y-8">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
            className="mx-auto max-w-3xl"
          >
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-4 py-1.5 font-mono-ascii text-[10px] uppercase tracking-[0.22em] text-zinc-300">
              <Sparkles className="h-3 w-3 text-white" />
              <span>{settings.tagline}</span>
            </div>

            <h1 className="font-cormorant text-4xl sm:text-6xl lg:text-[4rem] font-medium tracking-tight text-white leading-[1.08]">
              {settings.galleryHeading}
            </h1>

            <p className="mx-auto mt-4 max-w-xl font-cormorant italic text-lg sm:text-2xl text-zinc-400 leading-relaxed">
              {settings.gallerySubtitle}
            </p>

            {settings.screenMessage && settings.screenMessage.trim() && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.7, delay: 0.15 }}
                className="mx-auto mt-6 max-w-2xl rounded-2xl border border-pink-200/20 bg-white/[0.04] px-6 py-4 backdrop-blur-md"
              >
                <p
                  className="font-cormorant italic text-xl sm:text-2xl text-pink-100 leading-relaxed whitespace-pre-wrap"
                  style={{ textShadow: '0 0 22px rgba(244,114,182,0.3)' }}
                >
                  {settings.screenMessage}
                </p>
              </motion.div>
            )}
          </motion.div>

          {artworks.length > 0 && !showSorryIntro && (
            <motion.div
              key={`hero-eyes-${eyesRevealKey}`}
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.9, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
              className="mx-auto max-w-5xl space-y-4"
            >
              <AsciiAtlasCanvas
                originalImageUrl={artworks[0].originalImageUrl || undefined}
                originalVideoUrl={artworks[0].originalVideoUrl || undefined}
                asciiText={artworks[0].asciiText}
                asciiStyle={artworks[0].asciiStyle}
                asciiSettings={{
                  ...artworks[0].asciiSettings,
                  particleIntro: true,
                }}
                animationSettings={artworks[0].animationSettings}
                eyeRegion={artworks[0].eyeRegion}
                showControls
                enableHotkeys={false}
                autoPlayIntro
                heightClass="aspect-[16/10] sm:aspect-[16/9]"
              />

              {/* Always show the admin's artwork title & custom message prominently right under the eyes */}
              {(artworks[0].title || artworks[0].message) && (
                <div className="mx-auto max-w-2xl rounded-2xl border border-white/10 bg-black/55 px-6 py-5 backdrop-blur-md">
                  <EmotionalText
                    title={artworks[0].title}
                    message={artworks[0].message}
                    textSettings={artworks[0].textSettings}
                    compact
                    replayKey={eyesRevealKey}
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedIndex(0)}
                  className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-2.5 text-sm font-medium text-black shadow-[0_0_40px_rgba(255,255,255,0.2)] transition hover:bg-zinc-200"
                >
                  <Eye className="h-4 w-4" />
                  <span>Open Fullscreen Exhibition</span>
                </button>
                <a
                  href="#collection"
                  className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/70 px-6 py-2.5 text-sm text-zinc-200 transition hover:border-white/50 hover:text-white"
                >
                  <span>Browse {artworks.length} {artworks.length === 1 ? 'Work' : 'Works'}</span>
                </a>
              </div>
              <p className="font-mono-ascii text-[10px] uppercase tracking-[0.2em] text-zinc-600">
                Flying-particle intro · 6×8 pixel atlas · Live webcam & keyboard controls inside viewer
              </p>
            </motion.div>
          )}
        </section>

        {/* Gallery Grid */}
        <section id="collection" className="scroll-mt-24 pt-6">
          {error && (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 text-sm text-rose-200">
              {error}
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-96 rounded-3xl border border-white/8 bg-white/[0.03] animate-pulse"
                />
              ))}
            </div>
          ) : artworks.length === 0 ? (
            <div className="glass-panel rounded-3xl px-6 py-20 text-center">
              <Eye className="mx-auto h-10 w-10 text-violet-400/60" />
              <h3 className="mt-4 font-display text-xl text-white">
                The gallery is quietly awaiting its first gaze
              </h3>
              <p className="mt-2 text-sm text-zinc-400 max-w-md mx-auto">
                No artworks have been published yet. Once the studio publishes a creation, it will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {artworks.map((art, index) => {
                const styleMeta = ASCII_STYLE_META.find((s) => s.id === art.asciiStyle);
                return (
                  <motion.article
                    key={art.id}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.55,
                      delay: Math.min(index * 0.08, 0.4),
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className="group glass-panel glow-border flex flex-col overflow-hidden rounded-3xl transition-transform duration-300 hover:-translate-y-1"
                  >
                    {/* Preview frame */}
                    <button
                      type="button"
                      onClick={() => setSelectedIndex(index)}
                      className="relative aspect-[4/3] w-full overflow-hidden bg-[#040407] text-left focus-visible:outline-offset-[-3px]"
                    >
                      {art.generatedImageUrl ? (
                        <img
                          src={art.generatedImageUrl}
                          alt={art.title}
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <pre className="h-full w-full overflow-hidden p-3 font-mono-ascii text-[4.5px] leading-[1.05] text-violet-100/90">
                          {art.asciiText}
                        </pre>
                      )}

                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090912] via-transparent to-transparent opacity-80" />

                      <span className="absolute left-3 top-3 rounded-full border border-white/15 bg-black/60 px-2.5 py-1 font-mono-ascii text-[10px] uppercase tracking-wider text-zinc-200 backdrop-blur-md">
                        {styleMeta?.name || art.asciiStyle}
                      </span>

                      {art.animationSettings?.enabled &&
                        art.animationSettings.mode !== 'static' && (
                          <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full border border-violet-400/35 bg-violet-950/70 px-2.5 py-1 font-mono-ascii text-[10px] text-violet-200 backdrop-blur-md">
                            <Eye className="h-3 w-3" />
                            <span>Live</span>
                          </span>
                        )}
                    </button>

                    {/* Content */}
                    <div className="flex flex-1 flex-col p-5 sm:p-6">
                      <h3 className="font-cormorant text-2xl font-medium text-white leading-snug">
                        {art.title}
                      </h3>
                      {art.message && (
                        <p className="mt-2 line-clamp-2 text-sm text-zinc-400 italic font-cormorant text-[17px] leading-relaxed">
                          &ldquo;{art.message}&rdquo;
                        </p>
                      )}

                      <div className="mt-auto pt-5 flex items-center justify-between border-t border-white/8">
                        <span className="font-mono-ascii text-[10px] uppercase tracking-widest text-zinc-500">
                          {new Date(art.createdAt).toLocaleDateString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedIndex(index)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-300 transition group-hover:text-white"
                        >
                          <span>View Artwork</span>
                          <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                        </button>
                      </div>
                    </div>
                  </motion.article>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-white/8 py-8 text-center">
        <p className="font-display text-xs tracking-[0.26em] text-zinc-500">
          {settings.studioName} · {settings.tagline}
        </p>
      </footer>

      {/* Cinematic Modal Viewer */}
      <ArtworkViewerModal
        artwork={activeArtwork}
        onClose={() => setSelectedIndex(null)}
        hasPrev={selectedIndex !== null && selectedIndex > 0}
        hasNext={selectedIndex !== null && selectedIndex < artworks.length - 1}
        onPrev={() =>
          setSelectedIndex((i) => (i !== null && i > 0 ? i - 1 : i))
        }
        onNext={() =>
          setSelectedIndex((i) =>
            i !== null && i < artworks.length - 1 ? i + 1 : i
          )
        }
        allowDownload={Boolean(settings.allowDownloadInUserPortal)}
      />
    </div>
  );
}

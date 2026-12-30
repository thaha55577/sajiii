import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Maximize2,
  Minimize2,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type { Artwork } from '../types/artwork';
import { ASCII_STYLE_META } from '../types/artwork';
import { AsciiAtlasCanvas } from './AsciiAtlasCanvas';
import { EmotionalText } from './EmotionalText';

interface ArtworkViewerModalProps {
  artwork: Artwork | null;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  allowDownload?: boolean;
}

export function ArtworkViewerModal({
  artwork,
  onClose,
  onPrev,
  onNext,
  hasPrev = false,
  hasNext = false,
  allowDownload = false,
}: ArtworkViewerModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageWrapRef = useRef<HTMLDivElement>(null);
  const [viewMode, setViewMode] = useState<'ascii' | 'split' | 'original'>('ascii');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [replayKey, setReplayKey] = useState(0);

  // Sync native <dialog> showModal() / close()
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (artwork) {
      if (!dialog.open) {
        dialog.showModal();
      }
      setViewMode('ascii');
      setReplayKey((k) => k + 1);
    } else if (dialog.open) {
      dialog.close();
    }
  }, [artwork]);

  // Fallback light-dismiss for browsers without `closedby` (e.g. Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  // Keyboard navigation Left/Right arrows inside viewer
  useEffect(() => {
    if (!artwork) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && hasPrev && onPrev) onPrev();
      if (e.key === 'ArrowRight' && hasNext && onNext) onNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [artwork, hasPrev, hasNext, onPrev, onNext]);

  // Track Fullscreen API state
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = async () => {
    const target = stageWrapRef.current || dialogRef.current;
    if (!target) return;
    try {
      if (!document.fullscreenElement) {
        await target.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Gracefully ignore if browser blocks fullscreen
    }
  };

  const handleCloseEvent = () => {
    const dialog = dialogRef.current;
    if (dialog) dialog.returnValue = '';
    onClose();
  };

  const styleMeta = artwork
    ? ASCII_STYLE_META.find((s) => s.id === artwork.asciiStyle)
    : undefined;
  const canShowOriginal = Boolean(artwork?.originalImageUrl && artwork.showOriginalToUser !== false);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="viewer-artwork-title"
      onClose={handleCloseEvent}
      className="w-full"
    >
      {artwork && (
        <div
          ref={stageWrapRef}
          className={`relative rounded-3xl bg-[#07070d]/95 border border-white/12 shadow-[0_32px_100px_rgba(0,0,0,0.85)] overflow-hidden ${
            isFullscreen ? 'h-screen w-screen rounded-none border-none flex flex-col' : ''
          }`}
        >
          {/* Ambient glow header bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5 bg-black/50 backdrop-blur-xl">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 border border-violet-400/30">
                <Eye className="h-4 w-4 text-violet-300" />
              </div>
              <div className="min-w-0">
                <h1
                  id="viewer-artwork-title"
                  className="truncate font-display text-sm sm:text-base font-medium text-white"
                >
                  {artwork.title}
                </h1>
                <p className="text-[11px] font-mono-ascii text-zinc-400 flex items-center gap-1.5">
                  <Sparkles className="h-3 w-3 text-sky-400" />
                  <span>{styleMeta?.name || artwork.asciiStyle}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {canShowOriginal && (
                <div className="inline-flex rounded-xl border border-white/10 bg-white/5 p-0.5 text-xs">
                  {(['ascii', 'split', 'original'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setViewMode(m)}
                      className={`rounded-lg px-2.5 py-1 capitalize transition ${
                        viewMode === m
                          ? 'bg-violet-500/30 text-white shadow-sm'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}

              {allowDownload && artwork.generatedImageUrl && (
                <a
                  href={artwork.generatedImageUrl}
                  download={`${artwork.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-zinc-300 hover:border-violet-400/40 hover:text-white transition"
                  title="Download artwork PNG"
                  aria-label="Download artwork PNG"
                >
                  <Download className="h-4 w-4" />
                </a>
              )}

              <button
                type="button"
                onClick={toggleFullscreen}
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-zinc-300 hover:border-sky-400/40 hover:text-white transition"
                title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              >
                {isFullscreen ? (
                  <Minimize2 className="h-4 w-4" />
                ) : (
                  <Maximize2 className="h-4 w-4" />
                )}
              </button>

              <button
                type="button"
                onClick={() => dialogRef.current?.close()}
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-zinc-300 hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-white transition"
                aria-label="Close artwork viewer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Cinematic body */}
          <div className="overflow-y-auto p-5 sm:p-7 space-y-6 flex-1">
            <div
              className={`grid gap-5 items-center ${
                viewMode === 'split' && canShowOriginal
                  ? 'grid-cols-1 lg:grid-cols-2'
                  : 'grid-cols-1'
              }`}
            >
              {(viewMode === 'ascii' || viewMode === 'split') && (
                <AsciiAtlasCanvas
                  originalImageUrl={canShowOriginal ? artwork.originalImageUrl : undefined}
                  originalVideoUrl={artwork.originalVideoUrl}
                  asciiText={artwork.asciiText}
                  asciiStyle={artwork.asciiStyle}
                  asciiSettings={artwork.asciiSettings}
                  animationSettings={artwork.animationSettings}
                  eyeRegion={artwork.eyeRegion}
                  showControls
                  enableHotkeys
                  autoPlayIntro
                  heightClass={isFullscreen ? 'h-[72vh]' : 'aspect-[16/10] sm:aspect-[16/9] max-h-[62vh]'}
                />
              )}

              {(viewMode === 'original' || viewMode === 'split') && canShowOriginal && (
                <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-black flex items-center justify-center p-2">
                  <img
                    src={artwork.originalImageUrl}
                    alt={artwork.title}
                    className="max-h-[58vh] w-auto rounded-xl object-contain"
                  />
                  <span className="absolute bottom-3 left-3 rounded-lg bg-black/75 border border-white/15 px-2.5 py-1 font-mono-ascii text-[10px] uppercase tracking-wider text-zinc-300 backdrop-blur-md">
                    Original Frame
                  </span>
                </div>
              )}
            </div>

            {/* Emotional Message Reveal */}
            <div className="mx-auto max-w-2xl rounded-2xl border border-white/8 bg-white/[0.025] px-6 py-6 backdrop-blur-md">
              <EmotionalText
                title={artwork.title}
                message={artwork.message}
                textSettings={artwork.textSettings}
                replayKey={replayKey}
              />
              {artwork.textSettings?.revealEffect === 'typewriter' && artwork.message && (
                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setReplayKey((k) => k + 1)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-mono-ascii text-zinc-400 hover:border-violet-400/40 hover:text-zinc-200 transition"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Replay message
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Footer navigation */}
          {(hasPrev || hasNext) && (
            <div className="flex items-center justify-between border-t border-white/10 bg-black/45 px-5 py-3">
              <button
                type="button"
                disabled={!hasPrev}
                onClick={onPrev}
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-xs sm:text-sm text-zinc-200 transition hover:border-violet-400/40 hover:bg-violet-500/15 disabled:opacity-35 disabled:pointer-events-none"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>Previous</span>
              </button>
              <span className="font-mono-ascii text-[11px] text-zinc-500 hidden sm:inline">
                Use ← / → keys to navigate
              </span>
              <button
                type="button"
                disabled={!hasNext}
                onClick={onNext}
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-xs sm:text-sm text-zinc-200 transition hover:border-violet-400/40 hover:bg-violet-500/15 disabled:opacity-35 disabled:pointer-events-none"
              >
                <span>Next</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}

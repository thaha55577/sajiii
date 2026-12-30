import { useRef, useState } from 'react';
import { Crosshair, RefreshCw } from 'lucide-react';
import type { EyeRegionData } from '../types/artwork';

interface EyeCalibratorProps {
  imageUrl: string;
  eyeRegion: EyeRegionData;
  onChange: (next: EyeRegionData) => void;
  onRedetect: () => void;
  detecting?: boolean;
}

export function EyeCalibrator({
  imageUrl,
  eyeRegion,
  onChange,
  onRedetect,
  detecting = false,
}: EyeCalibratorProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<'leftEye' | 'rightEye' | null>(null);

  const updateFromPointer = (clientX: number, clientY: number, which: 'leftEye' | 'rightEye') => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = Math.max(0.08, Math.min(0.92, (clientX - rect.left) / rect.width));
    const cy = Math.max(0.08, Math.min(0.92, (clientY - rect.top) / rect.height));
    onChange({
      ...eyeRegion,
      source: 'manual',
      confidence: 1,
      [which]: { ...eyeRegion[which], cx, cy },
    });
  };

  const handleScaleRadius = (delta: number) => {
    const nextRx = Math.max(0.035, Math.min(0.18, eyeRegion.leftEye.rx + delta));
    const nextRy = Math.max(0.025, Math.min(0.13, eyeRegion.leftEye.ry + delta * 0.72));
    onChange({
      ...eyeRegion,
      source: 'manual',
      confidence: 1,
      leftEye: { ...eyeRegion.leftEye, rx: nextRx, ry: nextRy },
      rightEye: { ...eyeRegion.rightEye, rx: nextRx, ry: nextRy },
    });
  };

  const sourceLabel =
    eyeRegion.source === 'mediapipe'
      ? 'MediaPipe 468-Landmark'
      : eyeRegion.source === 'manual'
        ? 'Manual Calibration'
        : 'Local CV Heuristic';

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-zinc-400">
          <Crosshair className="h-3.5 w-3.5 text-violet-400" />
          <span>Drag targets onto both eyes</span>
          <span className="rounded-full border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 font-mono-ascii text-[10px] text-violet-200">
            {sourceLabel}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleScaleRadius(-0.01)}
            className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-white/10"
            title="Shrink eye region"
          >
            − Size
          </button>
          <button
            type="button"
            onClick={() => handleScaleRadius(0.01)}
            className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-white/10"
            title="Expand eye region"
          >
            + Size
          </button>
          <button
            type="button"
            onClick={onRedetect}
            disabled={detecting}
            className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-zinc-300 hover:border-sky-400/40 hover:bg-sky-500/10 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${detecting ? 'animate-spin' : ''}`} />
            Re-detect
          </button>
        </div>
      </div>

      <div
        ref={wrapRef}
        className="relative overflow-hidden rounded-xl border border-white/10 bg-black select-none touch-none"
        onPointerMove={(e) => {
          if (dragging) updateFromPointer(e.clientX, e.clientY, dragging);
        }}
        onPointerUp={() => setDragging(null)}
        onPointerCancel={() => setDragging(null)}
      >
        <img
          src={imageUrl}
          alt="Original uploaded portrait for eye calibration"
          draggable={false}
          className="block w-full h-auto max-h-[380px] object-contain mx-auto"
        />

        {(['leftEye', 'rightEye'] as const).map((which) => {
          const box = eyeRegion[which];
          const label = which === 'leftEye' ? 'L' : 'R';
          return (
            <button
              key={which}
              type="button"
              aria-label={`Drag to reposition ${which === 'leftEye' ? 'left' : 'right'} eye focus`}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setDragging(which);
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-2 border-violet-400/90 bg-violet-500/15 shadow-[0_0_16px_rgba(139,92,246,0.55)] cursor-grab active:cursor-grabbing transition-colors hover:border-sky-300"
              style={{
                left: `${box.cx * 100}%`,
                top: `${box.cy * 100}%`,
                width: `${box.rx * 200}%`,
                height: `${box.ry * 200}%`,
              }}
            >
              <span className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 rounded bg-black/80 px-1.5 py-0.5 font-mono-ascii text-[9px] text-violet-200 border border-violet-400/40">
                {label}
              </span>
              <span className="pointer-events-none absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-300" />
            </button>
          );
        })}
      </div>
    </div>
  );
}

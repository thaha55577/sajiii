import type {
  AnimationSettings,
  AsciiStyleId,
  EyeBox,
  EyeRegionData,
} from '../types/artwork';
import { getStyleRamp, type AsciiGridResult } from './asciiEngine';

export interface EyeAnimationPose {
  /** 0 = fully closed, 1 = fully open */
  openness: number;
  /** -1 = looking far left, 0 = center, +1 = looking far right */
  gazeX: number;
}

/** Smooth cubic easing helper */
function easeInOut(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

/**
 * Computes natural eye openness (0..1) and horizontal gaze (-1..1)
 * for any elapsed time and animation mode.
 */
export function computeEyePose(
  elapsedSec: number,
  settings: AnimationSettings,
  manualBlinkProgress = 0
): EyeAnimationPose {
  if (!settings.enabled || settings.mode === 'static') {
    return { openness: 1, gazeX: 0 };
  }

  const speed = Math.max(0.35, Math.min(2.8, settings.speed || 1));
  const t = elapsedSec * speed;

  // Manual trigger blink overrides temporarily
  if (manualBlinkProgress > 0) {
    const b = Math.sin(manualBlinkProgress * Math.PI);
    return { openness: Math.max(0.02, 1 - b), gazeX: 0 };
  }

  switch (settings.mode) {
    case 'blink': {
      // Natural cycle ~4.2s with occasional organic double-blink every 3rd cycle
      const cycleLen = 4.2;
      const cycleIndex = Math.floor(t / cycleLen);
      const local = t % cycleLen;
      let closure = 0;

      if (local >= 2.8 && local < 3.16) {
        const p = (local - 2.8) / 0.36;
        // Fast close (0..0.38), slightly slower gentle reopen (0.38..1)
        closure = p < 0.38 ? easeInOut(p / 0.38) : 1 - easeInOut((p - 0.38) / 0.62);
      } else if (cycleIndex % 3 === 1 && local >= 3.36 && local < 3.7) {
        const p = (local - 3.36) / 0.34;
        closure = p < 0.4 ? easeInOut(p / 0.4) : 1 - easeInOut((p - 0.4) / 0.6);
      }
      return { openness: Math.max(0, 1 - closure), gazeX: 0 };
    }

    case 'repeat-blink': {
      // Rhythmic poetic blinking ~1.8s cycle
      const local = t % 1.85;
      let closure = 0;
      if (local >= 1.15 && local < 1.65) {
        const p = (local - 1.15) / 0.5;
        closure = p < 0.42 ? easeInOut(p / 0.42) : 1 - easeInOut((p - 0.42) / 0.58);
      }
      return { openness: Math.max(0, 1 - closure), gazeX: 0 };
    }

    case 'open': {
      // Opens smoothly over 2.2s, holds open, gentle rest & repeat
      const local = t % 5.2;
      if (local < 0.45) return { openness: 0.02, gazeX: 0 };
      if (local < 2.25) return { openness: easeInOut((local - 0.45) / 1.8), gazeX: 0 };
      if (local < 4.55) return { openness: 1, gazeX: 0 };
      return { openness: 1 - easeInOut((local - 4.55) / 0.65) * 0.98, gazeX: 0 };
    }

    case 'slow-open': {
      // Dramatic cinematic lingering reveal
      const local = t % 7.2;
      if (local < 0.8) return { openness: 0.0, gazeX: 0 };
      if (local < 4.2) return { openness: easeInOut((local - 0.8) / 3.4), gazeX: 0 };
      if (local < 6.4) return { openness: 1, gazeX: 0 };
      return { openness: 1 - easeInOut((local - 6.4) / 0.8), gazeX: 0 };
    }

    case 'close': {
      // Slowly closes eyes to serene rest and gently restarts
      const local = t % 5.6;
      if (local < 1.4) return { openness: 1, gazeX: 0 };
      if (local < 3.6) return { openness: 1 - easeInOut((local - 1.4) / 2.2), gazeX: 0 };
      if (local < 4.7) return { openness: 0.0, gazeX: 0 };
      return { openness: easeInOut((local - 4.7) / 0.9), gazeX: 0 };
    }

    case 'look-around': {
      // Smooth iris tracking left -> center -> right -> center with subtle micro-blinks
      const gazePhase = (t * 0.65) % (Math.PI * 2);
      const rawGaze = Math.sin(gazePhase);
      // Slight hold near extremes for realism
      const gazeX = Math.sign(rawGaze) * Math.pow(Math.abs(rawGaze), 0.78);
      const bLocal = t % 4.6;
      let closure = 0;
      if (bLocal > 4.0 && bLocal < 4.35) {
        const p = (bLocal - 4.0) / 0.35;
        closure = Math.sin(p * Math.PI);
      }
      return { openness: Math.max(0.02, 1 - closure), gazeX };
    }

    default:
      return { openness: 1, gazeX: 0 };
  }
}

/**
 * Generates an animated ASCII frame derived strictly from the ACTUAL photograph's
 * luminance & character grid (no cartoon eyes overlaid!).
 *
 * How it works:
 * - For each column inside a detected eye ellipse, computes parabolic almond upper/lower lid curves.
 * - Samples the actual lid/skin tone just above the eye from the photo itself to paint the closing eyelid fold.
 * - Draws delicate lash characters along the moving eyelid crease.
 * - Shifts the inner iris/pupil pixels horizontally inside the sclera mask when `gazeX !== 0`.
 */
export function buildAnimatedAsciiFrame(
  grid: AsciiGridResult,
  style: AsciiStyleId,
  eyeRegion: EyeRegionData | null,
  pose: EyeAnimationPose,
  intensity = 1,
  shimmerTime = 0
): string[] {
  const { cols, rows, chars, luminance } = grid;
  const ramp = getStyleRamp(style);
  const maxIdx = ramp.length - 1;

  // Clone base characters fast
  const out = chars.slice();

  // Gentle low-frequency ambient shimmer on a tiny fraction of midtone cells
  if (shimmerTime > 0) {
    const step = 17;
    const phase = Math.floor(shimmerTime * 3.5);
    for (let i = phase % step; i < out.length; i += step) {
      const l = luminance[i];
      if (l > 0.25 && l < 0.75) {
        const wave = Math.sin(shimmerTime * 1.4 + i * 0.13);
        if (wave > 0.88) {
          const curIdx = ramp.indexOf(out[i]);
          if (curIdx > 0 && curIdx < maxIdx) {
            out[i] = ramp[curIdx + 1];
          }
        }
      }
    }
  }

  if (!eyeRegion) return toRows(out, cols, rows);

  const clampedOpen = Math.max(0, Math.min(1, pose.openness));
  const needsLidWarp = clampedOpen < 0.985;
  const needsGazeShift = Math.abs(pose.gazeX) > 0.03;

  if (!needsLidWarp && !needsGazeShift) {
    return toRows(out, cols, rows);
  }

  const applyToEye = (eye: EyeBox) => {
    const rx = eye.rx * Math.max(0.85, Math.min(1.25, intensity));
    const ry = eye.ry * Math.max(0.85, Math.min(1.28, intensity));

    const minCol = Math.max(0, Math.floor((eye.cx - rx * 1.08) * cols));
    const maxCol = Math.min(cols - 1, Math.ceil((eye.cx + rx * 1.08) * cols));
    const minRow = Math.max(0, Math.floor((eye.cy - ry * 1.25) * rows));
    const maxRow = Math.min(rows - 1, Math.ceil((eye.cy + ry * 1.25) * rows));

    // Estimate the person's real skin luminance just above this eye so the closing eyelid matches them
    let lidSkinSum = 0;
    let lidSkinCount = 0;
    const sampleRow = Math.max(0, Math.floor((eye.cy - ry * 1.35) * rows));
    for (let x = minCol; x <= maxCol; x++) {
      lidSkinSum += luminance[sampleRow * cols + x];
      lidSkinCount++;
    }
    const baseLidLum = lidSkinCount > 0 ? lidSkinSum / lidSkinCount : 0.42;

    const shiftCols = Math.round(pose.gazeX * Math.max(1.2, rx * cols * 0.24));

    // Compute per-column eyelid positions and render warped eye pixels
    for (let x = minCol; x <= maxCol; x++) {
      const nx = (x + 0.5) / cols;
      const dx = (nx - eye.cx) / rx;
      if (Math.abs(dx) >= 1) continue;

      // Almond eyelid contour profile (thickest in center, tapering gracefully to corners)
      const arch = Math.sqrt(Math.max(0, 1 - dx * dx));
      const fullHalfH = ry * arch;

      // Real human blinking: upper eyelid travels ~76% down, lower lid rises ~24%
      const closedBias = eye.cy + fullHalfH * 0.16;
      const openTop = eye.cy - fullHalfH;
      const openBottom = eye.cy + fullHalfH;

      const curTop = closedBias + (openTop - closedBias) * clampedOpen;
      const curBottom = closedBias + (openBottom - closedBias) * clampedOpen;
      const curSpan = Math.max(0.001, curBottom - curTop);

      // Vertical crease thickness scales slightly when closed
      const lashRowY = curTop;

      for (let y = minRow; y <= maxRow; y++) {
        const ny = (y + 0.5) / rows;
        const idx = y * cols + x;

        if (ny < openTop - ry * 0.12 || ny > openBottom + ry * 0.12) continue;

        if (ny < curTop || ny > curBottom) {
          // Closing eyelid skin fold sampled from the actual photo's upper lid + subtle shadow curve
          const distFromLid = ny < curTop ? curTop - ny : ny - curBottom;
          const creaseDist = Math.abs(ny - lashRowY);

          if (creaseDist < (1 / rows) * 0.92 && clampedOpen < 0.72) {
            // Delicate lash line right along the moving lid edge
            out[idx] =
              style === 'dotted'
                ? '·'
                : style === 'matrix'
                  ? '0'
                  : Math.abs(dx) > 0.65
                    ? '-'
                    : '_';
          } else {
            // Smooth photo-matched skin-tone gradient over the closed eyelid
            const skinCurve = Math.max(0.08, baseLidLum * (0.72 + Math.min(0.32, distFromLid / Math.max(0.02, ry))));
            // Pull real texture nuance from source pixels slightly above eye so grain matches
            const sourceY = Math.max(0, Math.min(rows - 1, y - Math.round((1 - clampedOpen) * ry * rows * 0.75)));
            const blendLum = skinCurve * 0.65 + luminance[sourceY * cols + x] * 0.35;
            const charIdx = Math.min(maxIdx, Math.max(0, Math.round(blendLum * maxIdx)));
            out[idx] = ramp[charIdx];
          }
        } else {
          // Inside the open eye aperture — compress vertically to keep iris/catchlight authentic
          let sampleX = x;
          if (needsGazeShift) {
            // Only shift inner iris/sclera band, feathering at corners
            const innerWeight = Math.max(0, Math.min(1, (arch - 0.3) * 1.4));
            sampleX = Math.max(minCol, Math.min(maxCol, x - Math.round(shiftCols * innerWeight)));
          }

          let sampleY = y;
          if (needsLidWarp) {
            const rel = (ny - curTop) / curSpan; // 0..1 inside narrowed aperture
            const mappedNy = openTop + rel * (openBottom - openTop);
            sampleY = Math.max(0, Math.min(rows - 1, Math.round(mappedNy * rows - 0.5)));
          }

          out[idx] = chars[sampleY * cols + sampleX];
        }
      }
    }
  };

  applyToEye(eyeRegion.leftEye);
  applyToEye(eyeRegion.rightEye);

  return toRows(out, cols, rows);
}

function toRows(flat: string[], cols: number, rows: number): string[] {
  const result = new Array<string>(rows);
  for (let y = 0; y < rows; y++) {
    result[y] = flat.slice(y * cols, (y + 1) * cols).join('');
  }
  return result;
}

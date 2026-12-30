import type {
  AsciiSettings,
  AsciiStyleId,
  EyeBox,
  EyeRegionData,
} from '../types/artwork';
import type { EyeAnimationPose } from './eyeAnimator';

/**
 * Character ramps tuned for crystal-clear DIGITAL EYES formation.
 * In `classic` / `high-contrast` / `cinematic`, the ramp produces the exact
 * luminous white skin + jet-black iris/lash/pupil + pinpoint catchlight look
 * from the reference video (`frame_08` / `frame_10` / `frame_12`).
 */
export const STYLE_RAMPS_ATLAS: Record<AsciiStyleId, string> = {
  classic: ' .:-=+*#%@',
  'high-contrast': '  ..-=+*#%@@',
  detailed:
    " .'`^\",:;Il!i><~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
  cinematic: ' .:-=+*#%@',
  dotted: '   ..::oO●',
  minimal: '   .:-=*#@',
  matrix: '  .:*#%@10',
};

export interface GlyphAtlas {
  chars: string;
  cellW: number;
  cellH: number;
  fg: string;
  bg: string;
  canvas: HTMLCanvasElement;
}

const atlasCache = new Map<string, GlyphAtlas>();

/** Pre-renders every ASCII glyph once onto a crisp offscreen bitmap sheet */
export function getGlyphAtlas(
  style: AsciiStyleId,
  cellW: number,
  cellH: number,
  fg: string,
  bg: string
): GlyphAtlas {
  const cw = Math.max(4, Math.min(18, Math.round(cellW)));
  const ch = Math.max(5, Math.min(24, Math.round(cellH)));
  const key = `${style}|${cw}x${ch}|${fg}|${bg}`;
  const cached = atlasCache.get(key);
  if (cached) return cached;

  const chars = STYLE_RAMPS_ATLAS[style] || STYLE_RAMPS_ATLAS.classic;
  const sheet = document.createElement('canvas');
  sheet.width = chars.length * cw;
  sheet.height = ch;
  const ctx = sheet.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    const fontSize = Math.max(5, Math.round(ch * 1.18));
    ctx.font = `700 ${fontSize}px Consolas, "JetBrains Mono", "Courier New", monospace`;
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      if (c === ' ') continue;
      ctx.fillText(c, i * cw + cw * 0.5, ch * 0.52);
    }
  }

  const atlas: GlyphAtlas = { chars, cellW: cw, cellH: ch, fg, bg, canvas: sheet };
  if (atlasCache.size > 24) {
    const firstKey = atlasCache.keys().next().value;
    if (firstKey) atlasCache.delete(firstKey);
  }
  atlasCache.set(key, atlas);
  return atlas;
}

/**
 * Automatically calculates tight, cinematic eye-centered macro framing from detected
 * left & right eye regions — so ANY uploaded selfie, portrait, or full-body photo
 * transforms immediately into dramatic side-by-side Digital Eyes!
 */
export function computeAutoEyeFraming(eyeRegion: EyeRegionData): {
  zoom: number;
  panX: number;
  panY: number;
} {
  const midX = (eyeRegion.leftEye.cx + eyeRegion.rightEye.cx) / 2;
  const midY = (eyeRegion.leftEye.cy + eyeRegion.rightEye.cy) / 2;
  const interOcular = Math.max(
    0.12,
    Math.abs(eyeRegion.rightEye.cx - eyeRegion.leftEye.cx)
  );
  // Span ~2.25× inter-ocular distance horizontally so both eyes + eyebrows + nose bridge fill the screen
  const zoom = Math.max(0.28, Math.min(0.95, interOcular * 2.25));
  const panX = Math.max(0, Math.min(1, midX));
  const panY = Math.max(0, Math.min(1, midY));
  return { zoom, panX, panY };
}

/** Sample crop rectangle based on Zoom (0.25..1.0) & Pan (0..1) */
export function computeCropRect(
  srcW: number,
  srcH: number,
  zoom: number,
  panX: number,
  panY: number
): { sx: number; sy: number; sw: number; sh: number } {
  const z = Math.max(0.25, Math.min(1.0, zoom || 1.0));
  const sw = srcW * z;
  const sh = srcH * z;
  const maxX = Math.max(0, srcW - sw);
  const maxY = Math.max(0, srcH - sh);
  const sx = maxX * Math.max(0, Math.min(1, panX ?? 0.5));
  const sy = maxY * Math.max(0, Math.min(1, panY ?? 0.5));
  return { sx, sy, sw, sh };
}

/** Transform normalized full-image eye box into current cropped viewport coordinates */
export function projectEyeToCrop(
  eye: EyeBox,
  srcW: number,
  srcH: number,
  crop: { sx: number; sy: number; sw: number; sh: number }
): EyeBox {
  const px = eye.cx * srcW;
  const py = eye.cy * srcH;
  return {
    cx: (px - crop.sx) / crop.sw,
    cy: (py - crop.sy) / crop.sh,
    rx: (eye.rx * srcW) / crop.sw,
    ry: (eye.ry * srcH) / crop.sh,
  };
}

export interface FrameBuffer {
  cols: number;
  rows: number;
  indices: Uint8Array;
  lum: Float32Array;
  baseIndices: Uint8Array;
  /** Eye center coords inside cropped viewport (for eye-first particle convergence & scan!) */
  eyeCenters: Array<{ cx: number; cy: number; rx: number; ry: number }>;
}

/**
 * Automatic percentile histogram normalization (`p6 -> 0.0`, `p88 -> 1.0`).
 * This is the secret sauce that makes ANY dark/indoor/warm uploaded photo transform
 * into **bright luminous alabaster white skin** with **razor-sharp pitch-black pupils,
 * irises, eyelashes & eyebrows** — just like the reference video!
 */
function autoNormalizeLuminance(raw: Float32Array): { low: number; high: number } {
  const bins = 256;
  const hist = new Uint32Array(bins);
  for (let i = 0; i < raw.length; i++) {
    const b = Math.min(bins - 1, Math.max(0, Math.floor(raw[i] * (bins - 1))));
    hist[b]++;
  }
  const total = raw.length;
  const lowTarget = total * 0.09; // push deepest shadows/pupils cleanly into pure black
  const highTarget = total * 0.86; // lift skin highlights into bright luminous white!
  let acc = 0;
  let low = 0.05;
  let high = 0.85;
  for (let i = 0; i < bins; i++) {
    acc += hist[i];
    if (acc >= lowTarget) {
      low = i / (bins - 1);
      break;
    }
  }
  acc = 0;
  for (let i = 0; i < bins; i++) {
    acc += hist[i];
    if (acc >= highTarget) {
      high = i / (bins - 1);
      break;
    }
  }
  if (high - low < 0.18) {
    return { low: 0.08, high: 0.88 };
  }
  return { low, high };
}

/**
 * Samples ANY HTMLImageElement or HTMLVideoElement into an ultra-crisp
 * Digital Eyes ASCII FrameBuffer with:
 * - Automatic cover-crop framing across both eyes
 * - Automatic percentile exposure normalization (alabaster skin, jet-black pupils!)
 * - Crisp local sclera & catchlight sparkle enhancement
 * - Smooth S-curve + gamma darkness control (`D/B` hotkeys)
 */
export function sampleSourceToAsciiFrame(
  source: HTMLImageElement | HTMLVideoElement,
  cols: number,
  rows: number,
  style: AsciiStyleId,
  settings: AsciiSettings,
  eyeRegion: EyeRegionData | null,
  scratchCanvas: HTMLCanvasElement,
  mirrorX = false
): FrameBuffer {
  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth || 640
      : source.naturalWidth || source.width || 800;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight || 480
      : source.naturalHeight || source.height || 600;

  const cellAspect = (settings.cellW || 5) / (settings.cellH || 7);
  const targetAspect = (cols * cellAspect) / Math.max(1, rows);

  const userCrop = computeCropRect(
    srcW,
    srcH,
    settings.zoom ?? 0.72,
    settings.panX ?? 0.5,
    settings.panY ?? 0.49
  );

  let sx = userCrop.sx;
  let sy = userCrop.sy;
  let sw = userCrop.sw;
  let sh = userCrop.sh;
  const cropAspect = sw / Math.max(1, sh);
  if (cropAspect > targetAspect) {
    const nextW = sh * targetAspect;
    sx += (sw - nextW) * 0.5;
    sw = nextW;
  } else {
    const nextH = sw / targetAspect;
    sy += (sh - nextH) * 0.5;
    sh = nextH;
  }

  scratchCanvas.width = cols;
  scratchCanvas.height = rows;
  const sctx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  const total = cols * rows;
  const indices = new Uint8Array(total);
  const lumArr = new Float32Array(total);
  const eyeCenters: Array<{ cx: number; cy: number; rx: number; ry: number }> = [];

  if (!sctx) {
    return { cols, rows, indices, lum: lumArr, baseIndices: new Uint8Array(indices), eyeCenters };
  }

  sctx.save();
  if (mirrorX) {
    sctx.translate(cols, 0);
    sctx.scale(-1, 1);
  }
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(source, sx, sy, sw, sh, 0, 0, cols, rows);
  sctx.restore();

  const data = sctx.getImageData(0, 0, cols, rows).data;
  const rawGray = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    rawGray[i] = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255;
  }

  // Auto-normalize histogram so ANY uploaded photo hits vivid alabaster-skin / obsidian-pupil contrast!
  const { low, high } = autoNormalizeLuminance(rawGray);
  const span = Math.max(0.18, high - low);

  const ramp = STYLE_RAMPS_ATLAS[style] || STYLE_RAMPS_ATLAS.classic;
  const maxIdx = ramp.length - 1;

  // Lower default gamma (< 1 lifts midtones so faces glow bright white like reference video!)
  const darkExp = Math.max(0.45, Math.min(3.8, settings.darkness ?? 0.88));
  const brightShift = (settings.brightness || 0) / 200;
  const contrastFactor = Math.pow(((settings.contrast || 0) + 100) / 100, 1.32);
  const edgeWeight = Math.max(0, Math.min(1, (settings.edgeEmphasis ?? 26) / 100));
  const eyeBoost = Math.max(0, Math.min(1, (settings.eyeFocusBoost ?? 65) / 100));

  const projectedEyes = eyeRegion
    ? [
        projectEyeToCrop(eyeRegion.leftEye, srcW, srcH, { sx, sy, sw, sh }),
        projectEyeToCrop(eyeRegion.rightEye, srcW, srcH, { sx, sy, sw, sh }),
      ]
    : [];
  for (const pe of projectedEyes) eyeCenters.push(pe);

  for (let y = 0; y < rows; y++) {
    const ny = (y + 0.5) / rows;
    for (let x = 0; x < cols; x++) {
      const nx = (x + 0.5) / cols;
      const i = y * cols + x;

      // 1. Auto-stretched luminance (solves dim/murky selfies immediately!)
      let v = (rawGray[i] - low) / span;
      v = v < 0 ? 0 : v > 1 ? 1 : v;

      // 2. Sculpted portrait contrast + user brightness
      v = (v - 0.5) * contrastFactor + 0.5 + brightShift;
      v = v < 0 ? 0 : v > 1 ? 1 : v;

      // 3. Smooth gamma curve (`dark` D/B control)
      v = Math.pow(v, darkExp);

      // 4. Crisp Digital Eyes S-curve: clean black pupils/lashes + radiant luminous skin/sclera
      v = v * v * (3 - 2 * v);

      // 5. Delicate edge-fade vignette only at outer borders so eyes stay blazing center-stage
      if (style === 'cinematic') {
        const dx = nx - 0.5;
        const dy = ny - 0.5;
        const vig = 1 - Math.min(0.45, (dx * dx + dy * dy) * 0.95);
        v *= 0.78 + 0.28 * vig;
      }

      // 6. Special eye-region iris / sclera / catchlight clarity enhancement!
      if (projectedEyes.length > 0 && eyeBoost > 0) {
        let bestMask = 0;
        for (const e of projectedEyes) {
          const dx = (nx - e.cx) / (e.rx * 1.45);
          const dy = (ny - e.cy) / (e.ry * 1.45);
          const d2 = dx * dx + dy * dy;
          if (d2 < 1) {
            const m = (1 - d2) * (1 - d2);
            if (m > bestMask) bestMask = m;
          }
        }
        if (bestMask > 0.01) {
          const raw = rawGray[i];
          if (raw > 0.68) {
            // Pinpoint white iris catchlights & bright sclera sparkle!
            v = Math.min(1, v + bestMask * eyeBoost * 0.36);
          } else if (v < 0.34) {
            // Deepen dark pupil & eyelash ink cleanly into velvet black!
            v = Math.max(0, v * (1 - bestMask * eyeBoost * 0.55));
          }
        }
      }

      if (settings.invert) v = 1 - v;
      lumArr[i] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
  }

  // Sobel edge accentuation on eyelashes, iris rim & eyelids
  const seed = settings.variantSeed || 1;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      let v = lumArr[i];
      if (edgeWeight > 0 && y > 0 && y < rows - 1 && x > 0 && x < cols - 1) {
        const gx = lumArr[i + 1] - lumArr[i - 1];
        const gy = lumArr[i + cols] - lumArr[i - cols];
        const edge = Math.hypot(gx, gy);
        if (edge > 0.22) {
          // Slightly carve dark lash/contour edges darker, brighten specular highlights
          v = v > 0.52 ? Math.min(1, v + edge * edgeWeight * 0.18) : Math.max(0, v - edge * edgeWeight * 0.26);
        }
      }
      if (seed > 1) {
        const n = Math.sin(x * 12.9898 + y * 78.233 + seed * 43.123) * 43758.5453;
        v = Math.max(0, Math.min(1, v + ((n - Math.floor(n)) - 0.5) * 0.04));
      }
      indices[i] = Math.min(maxIdx, Math.max(0, Math.round(v * maxIdx)));
    }
  }

  return { cols, rows, indices, lum: lumArr, baseIndices: new Uint8Array(indices), eyeCenters };
}

/** Smooth organic real-pixel eyelid blinking & iris gaze tracking inside the crisp atlas */
export function applyPoseToFrameBuffer(
  fb: FrameBuffer,
  source: HTMLImageElement,
  settings: AsciiSettings,
  eyeRegion: EyeRegionData | null,
  pose: EyeAnimationPose,
  levels: number,
  intensity = 1
): Uint8Array {
  const { cols, rows, baseIndices, lum } = fb;
  const open = Math.max(0, Math.min(1, pose.openness));
  const gaze = pose.gazeX;
  if (!eyeRegion || (open > 0.985 && Math.abs(gaze) < 0.03)) {
    return baseIndices;
  }

  const out = new Uint8Array(baseIndices);
  const srcW = source.naturalWidth || source.width || 800;
  const srcH = source.naturalHeight || source.height || 600;
  const cellAspect = (settings.cellW || 5) / (settings.cellH || 7);
  const targetAspect = (cols * cellAspect) / Math.max(1, rows);

  let { sx, sy, sw, sh } = computeCropRect(
    srcW,
    srcH,
    settings.zoom ?? 0.72,
    settings.panX ?? 0.5,
    settings.panY ?? 0.49
  );
  const cropAspect = sw / Math.max(1, sh);
  if (cropAspect > targetAspect) {
    const nextW = sh * targetAspect;
    sx += (sw - nextW) * 0.5;
    sw = nextW;
  } else {
    const nextH = sw / targetAspect;
    sy += (sh - nextH) * 0.5;
    sh = nextH;
  }

  const maxIdx = Math.max(1, levels - 1);
  const lashIdx = Math.min(maxIdx, Math.max(0, settings.invert ? Math.round(maxIdx * 0.92) : 0));

  const processEye = (rawEye: EyeBox) => {
    const eye = projectEyeToCrop(rawEye, srcW, srcH, { sx, sy, sw, sh });
    const rx = eye.rx * Math.max(0.85, Math.min(1.25, intensity));
    const ry = eye.ry * Math.max(0.85, Math.min(1.28, intensity));

    const minC = Math.max(0, Math.floor((eye.cx - rx * 1.1) * cols));
    const maxC = Math.min(cols - 1, Math.ceil((eye.cx + rx * 1.1) * cols));
    const minR = Math.max(0, Math.floor((eye.cy - ry * 1.25) * rows));
    const maxR = Math.min(rows - 1, Math.ceil((eye.cy + ry * 1.25) * rows));

    // Sample authentic skin luminance directly above the eye
    let sum = 0;
    let cnt = 0;
    const sampleR = Math.max(0, Math.floor((eye.cy - ry * 1.38) * rows));
    for (let x = minC; x <= maxC; x++) {
      sum += lum[sampleR * cols + x];
      cnt++;
    }
    const baseSkin = cnt > 0 ? sum / cnt : 0.78;
    const shiftCols = Math.round(gaze * Math.max(1.8, rx * cols * 0.24));

    for (let x = minC; x <= maxC; x++) {
      const nx = (x + 0.5) / cols;
      const dx = (nx - eye.cx) / rx;
      if (Math.abs(dx) >= 1) continue;

      const arch = Math.sqrt(Math.max(0, 1 - dx * dx));
      const halfH = ry * arch;
      const closedY = eye.cy + halfH * 0.16;
      const openTop = eye.cy - halfH;
      const openBot = eye.cy + halfH;
      const curTop = closedY + (openTop - closedY) * open;
      const curBot = closedY + (openBot - closedY) * open;
      const span = Math.max(0.001, curBot - curTop);

      for (let y = minR; y <= maxR; y++) {
        const ny = (y + 0.5) / rows;
        if (ny < openTop - ry * 0.12 || ny > openBot + ry * 0.12) continue;
        const idx = y * cols + x;

        if (ny < curTop || ny > curBot) {
          const creaseDist = Math.abs(ny - curTop);
          if (creaseDist < (1 / rows) * 1.25 && open < 0.78) {
            out[idx] = lashIdx;
          } else {
            const srcY = Math.max(
              0,
              Math.min(rows - 1, y - Math.round((1 - open) * ry * rows * 0.8))
            );
            const dist = ny < curTop ? curTop - ny : ny - curBot;
            const fold = Math.max(
              0.25,
              baseSkin * (0.85 + Math.min(0.2, dist / Math.max(0.02, ry)))
            );
            const blended = fold * 0.65 + lum[srcY * cols + x] * 0.35;
            out[idx] = Math.min(maxIdx, Math.max(0, Math.round(blended * maxIdx)));
          }
        } else {
          let sxCell = x;
          if (Math.abs(gaze) > 0.03) {
            const w = Math.max(0, Math.min(1, (arch - 0.25) * 1.38));
            sxCell = Math.max(minC, Math.min(maxC, x - Math.round(shiftCols * w)));
          }
          let syCell = y;
          if (open < 0.985) {
            const rel = (ny - curTop) / span;
            const mapped = openTop + rel * (openBot - openTop);
            syCell = Math.max(0, Math.min(rows - 1, Math.round(mapped * rows - 0.5)));
          }
          out[idx] = baseIndices[syCell * cols + sxCell];
        }
      }
    }
  };

  processEye(eyeRegion.leftEye);
  processEye(eyeRegion.rightEye);
  return out;
}

export interface ParticleSeed {
  idx: number;
  startX: number;
  startY: number;
  delay: number;
}

/**
 * Eye-First Digital Particle Convergence:
 * Particles near the **eyes & iris contours arrive FIRST** so the viewer watches
 * a living pair of digital eyes materialize out of swirling white ASCII stardust!
 */
export function buildParticleSeeds(
  fb: FrameBuffer,
  targetW: number,
  targetH: number
): ParticleSeed[] {
  const { cols, rows, baseIndices, eyeCenters } = fb;
  const seeds: ParticleSeed[] = [];

  for (let y = 0; y < rows; y++) {
    const ny = (y + 0.5) / rows;
    for (let x = 0; x < cols; x++) {
      const nx = (x + 0.5) / cols;
      const i = y * cols + x;
      if (baseIndices[i] === 0) continue;

      const h1 = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
      const r1 = h1 - Math.floor(h1);
      const h2 = Math.sin(i * 78.233 + 1.618) * 24634.6345;
      const r2 = h2 - Math.floor(h2);
      const h3 = Math.sin(i * 39.425 + 9.211) * 19283.4712;
      const r3 = h3 - Math.floor(h3);

      // Compute distance to closest eye so the eyes LOCK IN FIRST!
      let minDist = 0.7;
      for (const e of eyeCenters) {
        const d = Math.hypot((nx - e.cx) * 1.1, ny - e.cy);
        if (d < minDist) minDist = d;
      }
      const eyePriorityDelay = Math.min(0.38, minDist * 0.52);

      // Subtle swirling radial launch
      const angle = r1 * Math.PI * 2;
      const radius = (0.35 + r2 * 0.58) * Math.max(targetW, targetH);

      seeds.push({
        idx: i,
        startX: targetW * 0.5 + Math.cos(angle) * radius,
        startY: targetH * 0.5 + Math.sin(angle) * radius * 0.72,
        delay: Math.min(0.46, eyePriorityDelay + r3 * 0.14),
      });
    }
  }
  return seeds;
}

/**
 * Draws the quantized ASCII FrameBuffer onto a destination canvas via GlyphAtlas.
 * Includes:
 * - Phase 1 (`particleProgress < 1`): eye-first flying-particle formation!
 * - Phase 2 (`scanProgress` 0..1): delicate horizontal luminance sweep waking the gaze!
 * - Phase 3: razor-sharp 60 FPS live Digital Eyes portrait!
 */
export function drawAsciiAtlasFrame(
  ctx: CanvasRenderingContext2D,
  atlas: GlyphAtlas,
  cols: number,
  rows: number,
  indices: Uint8Array,
  destW: number,
  destH: number,
  particleProgress = 1,
  particles?: ParticleSeed[] | null,
  scanProgress = 1
) {
  const { cellW, cellH, canvas: sheet, bg } = atlas;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, destW, destH);

  const scaleX = destW / (cols * cellW);
  const scaleY = destH / (rows * cellH);
  const drawW = cellW * scaleX;
  const drawH = cellH * scaleY;

  if (particleProgress >= 1 || !particles) {
    for (let y = 0; y < rows; y++) {
      const dy = y * drawH;
      const rowOff = y * cols;
      for (let x = 0; x < cols; x++) {
        const g = indices[rowOff + x];
        if (g === 0) continue;
        ctx.drawImage(sheet, g * cellW, 0, cellW, cellH, x * drawW, dy, drawW + 0.35, drawH + 0.35);
      }
    }
    // Delicate iris-wake horizontal digital scan line right after particles snap together!
    if (scanProgress > 0 && scanProgress < 1) {
      const scanY = scanProgress * destH;
      const band = destH * 0.08;
      const grad = ctx.createLinearGradient(0, scanY - band, 0, scanY + band * 0.4);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.75, 'rgba(255,255,255,0.22)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, scanY - band, destW, band * 1.4);
    }
    return;
  }

  if (particleProgress <= 0) return;

  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    const g = indices[p.idx];
    if (g === 0) continue;

    const tx = (p.idx % cols) * drawW;
    const ty = Math.floor(p.idx / cols) * drawH;

    const local = Math.max(0, Math.min(1, (particleProgress - p.delay) / (1 - p.delay)));
    const ease = 1 - Math.pow(1 - local, 3.2);
    const curX = p.startX + (tx - p.startX) * ease;
    const curY = p.startY + (ty - p.startY) * ease;

    const srcGlyph = local < 0.65 ? Math.min(atlas.chars.length - 1, Math.max(5, g)) : g;
    ctx.drawImage(sheet, srcGlyph * cellW, 0, cellW, cellH, curX, curY, drawW + 0.35, drawH + 0.35);
  }
}

/** Exports an ultra-sharp PNG straight from the pixel atlas */
export function renderAtlasToPngDataUrl(
  img: HTMLImageElement,
  style: AsciiStyleId,
  settings: AsciiSettings,
  eyeRegion: EyeRegionData | null
): { dataUrl: string; asciiText: string } {
  const cw = Math.max(4, Math.min(14, settings.cellW || 5));
  const ch = Math.max(5, Math.min(18, settings.cellH || 7));
  const cols = Math.max(120, Math.min(280, Math.round(settings.density || 220)));
  const rows = Math.max(56, Math.min(160, Math.round((cols * (cw / ch)) / (16 / 9))));

  const scratch = document.createElement('canvas');
  const fb = sampleSourceToAsciiFrame(img, cols, rows, style, settings, eyeRegion, scratch, false);
  const bg = settings.backgroundColor || '#000000';
  const fg = settings.foregroundColor || '#ffffff';
  const atlas = getGlyphAtlas(style, cw, ch, fg, bg);

  const outW = Math.max(1100, Math.min(1800, settings.imageSize || 1440));
  const outH = Math.round(outW * ((rows * ch) / (cols * cw)));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext('2d');
  if (ctx) {
    drawAsciiAtlasFrame(ctx, atlas, cols, rows, fb.indices, outW, outH, 1, null, 1);
  }

  const ramp = STYLE_RAMPS_ATLAS[style] || STYLE_RAMPS_ATLAS.classic;
  const textLines: string[] = [];
  for (let y = 0; y < rows; y++) {
    let s = '';
    for (let x = 0; x < cols; x++) {
      s += ramp[fb.indices[y * cols + x]] || ' ';
    }
    textLines.push(s);
  }

  return {
    dataUrl: outCanvas.toDataURL('image/png'),
    asciiText: textLines.join('\n'),
  };
}

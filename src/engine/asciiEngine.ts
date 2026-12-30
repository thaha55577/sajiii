import type {
  AsciiSettings,
  AsciiStyleId,
  EyeRegionData,
} from '../types/artwork';

/**
 * Character ramps ordered from DARK -> BRIGHT (for dark backgrounds)
 * When invert is false on a dark background, bright pixels get dense/bright glyphs
 * and dark pixels remain sparse negative space so portraits glow naturally!
 */
const STYLE_RAMPS: Record<AsciiStyleId, string> = {
  classic: ' .:-=+*#%@',
  dotted: '  .·:•○◎◉●',
  'high-contrast': '   ..*#%@@',
  minimal: '    .:-+#',
  detailed:
    " .'`^\",:;Il!i><~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
  matrix: '  .:*#%@10',
  cinematic: ' .:-=+@%░▒▓█',
};

const EDGE_GLYPHS = {
  horizontal: '-',
  vertical: '|',
  diagUp: '/',
  diagDown: '\\',
};

export interface AsciiGridResult {
  asciiText: string;
  cols: number;
  rows: number;
  /** Per-cell normalized luminance 0..1 AFTER brightness/contrast/eye boost */
  luminance: Float32Array;
  /** Per-cell RGB tint or grayscale 0..255 sampled from source (for natural lid skin folds) */
  rawLuminance: Float32Array;
  /** Per-cell final character codes */
  chars: string[];
  /** Edge magnitude 0..1 */
  edges: Float32Array;
  /** Width / Height of the sampled source image */
  aspectRatio: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Deterministic fast hash for regeneration variations */
function seededNoise(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233 + seed * 43.123) * 43758.5453;
  return n - Math.floor(n);
}

/** Returns smooth 0..1 falloff inside an eye ellipse */
export function eyeEllipseMask(
  nx: number,
  ny: number,
  eyeRegion: EyeRegionData | null,
  expand = 1.65
): number {
  if (!eyeRegion) return 0;
  let best = 0;
  for (const eye of [eyeRegion.leftEye, eyeRegion.rightEye]) {
    const dx = (nx - eye.cx) / (eye.rx * expand);
    const dy = (ny - eye.cy) / (eye.ry * expand);
    const d2 = dx * dx + dy * dy;
    if (d2 < 1) {
      const m = (1 - d2) * (1 - d2);
      if (m > best) best = m;
    }
  }
  return best;
}

/** Loads an HTMLImageElement from URL or blob/data URL safely */
export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image for ASCII processing.'));
    img.src = src;
  });
}

/**
 * Core photo-to-ASCII conversion using HTML Canvas API.
 * Preserves aspect ratio (accounting for monospace character height ~0.52),
 * analyzes brightness/contrast, computes Sobel edge emphasis, and enhances
 * detected eye regions so the actual gaze stays vivid and recognizable.
 */
export function generateAsciiFromImage(
  img: HTMLImageElement,
  style: AsciiStyleId,
  settings: AsciiSettings,
  eyeRegion: EyeRegionData | null
): AsciiGridResult {
  const naturalW = img.naturalWidth || img.width || 800;
  const naturalH = img.naturalHeight || img.height || 600;
  const aspectRatio = naturalW / Math.max(1, naturalH);

  // Monospace glyph height is roughly 1.85x width
  const cols = Math.max(40, Math.min(200, Math.round(settings.density || 112)));
  const charAspect = 0.54;
  const rows = Math.max(24, Math.min(130, Math.round((cols / aspectRatio) * charAspect)));

  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Canvas 2D context is not available.');
  }

  // Smooth downscale before pixel sampling
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, cols, rows);

  const imageData = ctx.getImageData(0, 0, cols, rows).data;
  const total = cols * rows;
  const rawLum = new Float32Array(total);
  const lum = new Float32Array(total);
  const edges = new Float32Array(total);
  const edgeDir = new Int8Array(total); // 0 none, 1 H, 2 V, 3 diagUp, 4 diagDown

  const brightnessShift = (settings.brightness || 0) / 220;
  const contrastRaw = settings.contrast || 0;
  const contrastFactor =
    Math.pow((contrastRaw + 100) / 100, 1.45) * (style === 'high-contrast' ? 1.55 : 1);
  const seed = settings.variantSeed || 1;
  const variantToneJitter = seed > 1 ? ((seed % 7) - 3) * 0.025 : 0;

  // Step 1: Perceptual grayscale luminance
  for (let i = 0; i < total; i++) {
    const r = imageData[i * 4] / 255;
    const g = imageData[i * 4 + 1] / 255;
    const b = imageData[i * 4 + 2] / 255;
    rawLum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }

  // Step 2: Tone mapping + eye-region contrast enhancement + vignette
  const eyeBoostStrength = clamp01((settings.eyeFocusBoost ?? 55) / 100);
  for (let y = 0; y < rows; y++) {
    const ny = (y + 0.5) / rows;
    for (let x = 0; x < cols; x++) {
      const nx = (x + 0.5) / cols;
      const i = y * cols + x;
      let v = rawLum[i];

      // Brightness & contrast around 0.5 midpoint
      v = (v - 0.5) * contrastFactor + 0.5 + brightnessShift + variantToneJitter;

      // Style-specific curve
      if (style === 'high-contrast') {
        v = v < 0.42 ? v * 0.5 : 0.21 + (v - 0.42) * 1.38;
      } else if (style === 'cinematic') {
        const dx = nx - 0.5;
        const dy = ny - 0.46;
        const vignette = 1 - Math.min(0.65, (dx * dx + dy * dy) * 1.15);
        v = v * (0.65 + 0.42 * vignette);
      } else if (style === 'minimal') {
        v = Math.pow(clamp01(v), 1.25);
      }

      // Eye-region local contrast & iris clarity boost
      const eyeMask = eyeEllipseMask(nx, ny, eyeRegion, 1.85);
      if (eyeMask > 0.01 && eyeBoostStrength > 0) {
        const localContrast = 1 + eyeMask * eyeBoostStrength * 0.58;
        v = (v - 0.44) * localContrast + 0.46;
        // Preserve bright catchlights inside pupils!
        if (rawLum[i] > 0.72) {
          v = Math.min(1, v + eyeMask * eyeBoostStrength * 0.18);
        }
      }

      if (settings.invert) v = 1 - v;
      lum[i] = clamp01(v);
    }
  }

  // Step 3: Sobel edge detection for eye contours, lashes, and facial likeness
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      const i = y * cols + x;
      const tl = lum[(y - 1) * cols + (x - 1)];
      const tc = lum[(y - 1) * cols + x];
      const tr = lum[(y - 1) * cols + (x + 1)];
      const ml = lum[y * cols + (x - 1)];
      const mr = lum[y * cols + (x + 1)];
      const bl = lum[(y + 1) * cols + (x - 1)];
      const bc = lum[(y + 1) * cols + x];
      const br = lum[(y + 1) * cols + (x + 1)];

      const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const mag = Math.min(1, Math.hypot(gx, gy) * 1.15);
      edges[i] = mag;

      if (mag > 0.34) {
        const angle = Math.atan2(gy, gx); // -pi..pi
        const absA = Math.abs(angle);
        if (absA < 0.38 || absA > Math.PI - 0.38) edgeDir[i] = 2; // vertical edge
        else if (absA > 1.19 && absA < 1.95) edgeDir[i] = 1; // horizontal edge
        else if (angle > 0) edgeDir[i] = 4; // diagDown
        else edgeDir[i] = 3; // diagUp
      }
    }
  }

  // Step 4: Map pixel intensity + edges -> ASCII characters
  const ramp = STYLE_RAMPS[style] || STYLE_RAMPS.classic;
  const maxIdx = ramp.length - 1;
  const edgeWeight = clamp01((settings.edgeEmphasis ?? 35) / 100);
  const chars = new Array<string>(total);
  const lines: string[] = [];

  for (let y = 0; y < rows; y++) {
    const ny = (y + 0.5) / rows;
    let rowStr = '';
    for (let x = 0; x < cols; x++) {
      const nx = (x + 0.5) / cols;
      const i = y * cols + x;
      let val = lum[i];

      // Subtle deterministic dithering when regenerating variants
      if (seed > 1) {
        const jitter = (seededNoise(x, y, seed) - 0.5) * 0.085;
        val = clamp01(val + jitter);
      }

      const eyeMask = eyeEllipseMask(nx, ny, eyeRegion, 1.45);
      const edgeVal = edges[i];

      // Boost perceived intensity slightly on fine edges near eyes
      if (edgeWeight > 0 && edgeVal > 0.16) {
        val = clamp01(val + edgeVal * edgeWeight * (0.2 + eyeMask * 0.28));
      }

      let ch: string;
      if (
        (style === 'detailed' || style === 'classic') &&
        edgeWeight > 0.35 &&
        edgeVal > 0.48 &&
        edgeDir[i] > 0 &&
        val > 0.22 &&
        val < 0.72
      ) {
        ch =
          edgeDir[i] === 1
            ? EDGE_GLYPHS.horizontal
            : edgeDir[i] === 2
              ? EDGE_GLYPHS.vertical
              : edgeDir[i] === 3
                ? EDGE_GLYPHS.diagUp
                : EDGE_GLYPHS.diagDown;
      } else if (style === 'matrix' && seed > 1 && val > 0.18 && val < 0.6) {
        ch = seededNoise(x, y, seed + 17) > 0.5 ? '1' : '0';
      } else {
        const idx = Math.min(maxIdx, Math.max(0, Math.round(val * maxIdx)));
        ch = ramp[idx];
      }

      // Ensure ultra-crisp dot rings around eye iris highlights in 'dotted' style
      if (style === 'dotted' && eyeMask > 0.32 && rawLum[i] > 0.65) {
        ch = rawLum[i] > 0.84 ? '●' : '◉';
      }

      chars[i] = ch;
      rowStr += ch;
    }
    lines.push(rowStr);
  }

  return {
    asciiText: lines.join('\n'),
    cols,
    rows,
    luminance: lum,
    rawLuminance: rawLum,
    chars,
    edges,
    aspectRatio,
  };
}

/**
 * Renders ASCII text onto a high-DPI offscreen canvas and exports a crisp PNG Data URL
 * for persistent storage in the backend / Firebase Storage and gallery thumbnails.
 */
export function renderAsciiToPngDataUrl(
  asciiText: string,
  style: AsciiStyleId,
  settings: AsciiSettings,
  eyeRegion?: EyeRegionData | null
): string {
  const lines = asciiText.split('\n');
  const rows = Math.max(1, lines.length);
  const cols = Math.max(1, lines[0]?.length || 1);

  const targetWidth = Math.max(640, Math.min(1800, settings.imageSize || 1200));
  const padX = Math.round(targetWidth * 0.035);
  const padY = Math.round(targetWidth * 0.035);

  const charWidth = (targetWidth - padX * 2) / cols;
  const fontSize = Math.max(5.5, charWidth * 1.62 * (settings.fontSizeScale || 1));
  const lineHeight = fontSize * 1.12;
  const targetHeight = Math.round(rows * lineHeight + padY * 2);

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create offscreen canvas.');

  const bg = settings.backgroundColor || '#05050a';
  const fg = settings.foregroundColor || (style === 'matrix' ? '#5ef2c0' : '#ece9ff');

  // Deep background
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, targetWidth, targetHeight);

  // Subtle ambient glow centered near detected eyes
  const gx = eyeRegion
    ? ((eyeRegion.leftEye.cx + eyeRegion.rightEye.cx) / 2) * targetWidth
    : targetWidth * 0.5;
  const gy = eyeRegion
    ? ((eyeRegion.leftEye.cy + eyeRegion.rightEye.cy) / 2) * targetHeight
    : targetHeight * 0.44;
  const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, targetWidth * 0.48);
  if (style === 'matrix') {
    glow.addColorStop(0, 'rgba(16, 185, 129, 0.14)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  } else {
    glow.addColorStop(0, 'rgba(139, 92, 246, 0.16)');
    glow.addColorStop(0.55, 'rgba(56, 189, 248, 0.05)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  }
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, targetWidth, targetHeight);

  // Draw each character strictly centered inside its grid cell so Unicode dots & blocks never drift
  ctx.font = `500 ${fontSize.toFixed(2)}px "JetBrains Mono", "IBM Plex Mono", ui-monospace, monospace`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  if (style === 'matrix' || style === 'dotted') {
    ctx.shadowColor = style === 'matrix' ? 'rgba(94,242,192,0.45)' : 'rgba(167,139,250,0.28)';
    ctx.shadowBlur = style === 'matrix' ? 6 : 3;
  }

  // Draw each row precisely aligned to character grid
  for (let r = 0; r < rows; r++) {
    const y = padY + (r + 0.5) * lineHeight;
    const line = lines[r];
    ctx.fillStyle = fg;
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (ch === ' ') continue;
      ctx.fillText(ch, padX + (c + 0.5) * charWidth, y);
    }
  }

  // Subtle corner watermark
  ctx.shadowBlur = 0;
  ctx.font = `400 ${Math.max(10, Math.round(targetWidth * 0.011))}px "Space Grotesk", sans-serif`;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.textAlign = 'right';
  ctx.fillText('SAJIIII', targetWidth - padX, targetHeight - Math.max(14, padY * 0.52));

  return canvas.toDataURL('image/png');
}

/**
 * Generates a lightweight character-grid approximation from an already saved `asciiText`
 * when the original image is hidden from the user portal, so eye animation STILL works
 * seamlessly purely from the ASCII text!
 */
export function buildGridFromAsciiText(
  asciiText: string,
  style: AsciiStyleId
): AsciiGridResult {
  const lines = asciiText.split('\n');
  const rows = Math.max(1, lines.length);
  const cols = Math.max(1, ...lines.map((l) => l.length));
  const total = cols * rows;
  const lum = new Float32Array(total);
  const chars = new Array<string>(total);
  const ramp = STYLE_RAMPS[style] || STYLE_RAMPS.classic;

  for (let y = 0; y < rows; y++) {
    const line = lines[y] || '';
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const ch = line[x] || ' ';
      chars[i] = ch;
      const idx = ramp.indexOf(ch);
      lum[i] = idx >= 0 ? idx / Math.max(1, ramp.length - 1) : ch === ' ' ? 0 : 0.55;
    }
  }

  return {
    asciiText,
    cols,
    rows,
    luminance: lum,
    rawLuminance: new Float32Array(lum),
    chars,
    edges: new Float32Array(total),
    aspectRatio: (cols * 0.54) / rows,
  };
}

export function getStyleRamp(style: AsciiStyleId): string {
  return STYLE_RAMPS[style] || STYLE_RAMPS.classic;
}

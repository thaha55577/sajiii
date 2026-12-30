import type { EyeBox, EyeRegionData } from '../types/artwork';

/**
 * Attempts real facial landmark eye detection via @mediapipe/tasks-vision FaceLandmarker.
 * If offline, blocked by WebGL/CSP, or no face is detected, falls back gracefully to
 * a local computer-vision symmetry + iris-valley detector on HTML Canvas.
 */
let cachedLandmarker: {
  detect: (img: HTMLImageElement) => { faceLandmarks?: Array<Array<{ x: number; y: number }>> };
} | null = null;
let mediaPipeFailed = false;

const LEFT_EYE_INDICES = [33, 160, 158, 133, 153, 144, 159, 145];
const RIGHT_EYE_INDICES = [362, 385, 387, 263, 373, 380, 386, 374];

function computeEyeBoxFromLandmarks(
  landmarks: Array<{ x: number; y: number }>,
  indices: number[]
): EyeBox {
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  for (const idx of indices) {
    const p = landmarks[idx];
    if (!p) continue;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = Math.max(0.032, (maxX - minX) * 0.62);
  const ry = Math.max(0.024, (maxY - minY) * 0.92);
  return { cx, cy, rx, ry };
}

async function tryMediaPipeDetect(img: HTMLImageElement): Promise<EyeRegionData | null> {
  if (mediaPipeFailed) return null;
  try {
    if (!cachedLandmarker) {
      const vision = await import('@mediapipe/tasks-vision');
      const fileset = await Promise.race([
        vision.FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm'
        ),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('WASM timeout')), 4500)),
      ]);
      cachedLandmarker = await Promise.race([
        vision.FaceLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
            delegate: 'CPU',
          },
          outputFaceBlendshapes: false,
          runningMode: 'IMAGE',
          numFaces: 1,
        }),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Model timeout')), 6000)),
      ]);
    }
    const result = cachedLandmarker.detect(img);
    const face = result?.faceLandmarks?.[0];
    if (!face || face.length < 388) return null;
    const leftEye = computeEyeBoxFromLandmarks(face, LEFT_EYE_INDICES);
    const rightEye = computeEyeBoxFromLandmarks(face, RIGHT_EYE_INDICES);
    return {
      leftEye,
      rightEye,
      source: 'mediapipe',
      confidence: 0.95,
    };
  } catch {
    mediaPipeFailed = true;
    return null;
  }
}

/**
 * Local CV fallback eye-region detector:
 * Analyzes horizontal edge energy and paired dark-iris valleys in the upper-middle
 * portrait band to estimate eye centers without any external network call.
 */
function detectEyesHeuristic(img: HTMLImageElement): EyeRegionData {
  const w = 160;
  const h = Math.max(96, Math.round((w * (img.naturalHeight || 3)) / (img.naturalWidth || 4)));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return defaultCenteredEyes();
  }
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    lum[i] = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255;
  }

  // Search vertically between 26% and 56% of portrait height for peak horizontal contrast + dark valleys
  const yStart = Math.floor(h * 0.26);
  const yEnd = Math.floor(h * 0.56);
  const xStart = Math.floor(w * 0.18);
  const xEnd = Math.floor(w * 0.82);

  let bestRow = Math.floor(h * 0.42);
  let bestRowScore = -1;

  for (let y = yStart; y < yEnd; y++) {
    let rowContrast = 0;
    for (let x = xStart + 2; x < xEnd - 2; x++) {
      const gx = Math.abs(lum[y * w + x + 2] - lum[y * w + x - 2]);
      const gy = Math.abs(lum[(y + 1) * w + x] - lum[(y - 1) * w + x]);
      rowContrast += gx * 0.85 + gy * 1.15;
    }
    // Slight preference for classic upper-third portrait composition (~42%)
    const yNorm = y / h;
    const prior = 1 - Math.abs(yNorm - 0.42) * 0.75;
    const score = rowContrast * prior;
    if (score > bestRowScore) {
      bestRowScore = score;
      bestRow = y;
    }
  }

  // Find darkest/highest-local-contrast eye cluster on left half and right half near bestRow
  const midX = Math.floor(w * 0.5);
  const findCluster = (x0: number, x1: number) => {
    let bx = Math.floor((x0 + x1) / 2);
    let by = bestRow;
    let bestScore = -1;
    const band = Math.max(4, Math.floor(h * 0.05));
    for (let y = Math.max(yStart, bestRow - band); y <= Math.min(yEnd, bestRow + band); y++) {
      for (let x = x0; x <= x1; x++) {
        // Local dark pupil surrounded by brighter sclera / skin
        const center = lum[y * w + x];
        let surround = 0;
        let count = 0;
        for (let dx = -5; dx <= 5; dx += 5) {
          const sx = Math.min(w - 1, Math.max(0, x + dx));
          if (dx !== 0) {
            surround += lum[y * w + sx];
            count++;
          }
        }
        const contrast = surround / Math.max(1, count) - center;
        const grad = Math.abs(lum[y * w + Math.min(w - 1, x + 2)] - lum[y * w + Math.max(0, x - 2)]);
        const score = contrast * 1.8 + grad * 0.8 + (1 - center) * 0.25;
        if (score > bestScore) {
          bestScore = score;
          bx = x;
          by = y;
        }
      }
    }
    return { cx: bx / w, cy: by / h };
  };

  const left = findCluster(Math.floor(w * 0.24), midX - Math.floor(w * 0.07));
  const right = findCluster(midX + Math.floor(w * 0.07), Math.floor(w * 0.76));

  // Align Y slightly for anatomical balance if close
  const avgY = Math.abs(left.cy - right.cy) < 0.07 ? (left.cy + right.cy) / 2 : bestRow / h;
  const interOcular = Math.max(0.18, Math.abs(right.cx - left.cx));
  const rx = Math.max(0.055, Math.min(0.115, interOcular * 0.28));
  const ry = Math.max(0.042, Math.min(0.095, rx * 0.68));

  return {
    leftEye: { cx: left.cx, cy: avgY, rx, ry },
    rightEye: { cx: right.cx, cy: avgY, rx, ry },
    source: 'heuristic',
    confidence: 0.68,
  };
}

export function defaultCenteredEyes(): EyeRegionData {
  return {
    leftEye: { cx: 0.36, cy: 0.44, rx: 0.085, ry: 0.055 },
    rightEye: { cx: 0.64, cy: 0.44, rx: 0.085, ry: 0.055 },
    source: 'heuristic',
    confidence: 0.5,
  };
}

export async function detectEyeRegions(
  img: HTMLImageElement,
  skipMediaPipe = false
): Promise<EyeRegionData> {
  if (!skipMediaPipe) {
    const mp = await tryMediaPipeDetect(img);
    if (mp) return mp;
  }
  return detectEyesHeuristic(img);
}

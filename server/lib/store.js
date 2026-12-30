import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.VERCEL
  ? '/tmp/sajiiii-data'
  : path.resolve(__dirname, '../data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const DB_PATH = path.join(DATA_DIR, 'db.json');

export const ALLOWED_STYLES = new Set([
  'classic',
  'dotted',
  'high-contrast',
  'minimal',
  'detailed',
  'matrix',
  'cinematic',
]);

export const DEFAULT_SETTINGS = {
  studioName: 'SAJIIII',
  tagline: 'FOR YOU SAJII',
  galleryHeading: 'A World Beyond Ordinary Images',
  gallerySubtitle: 'Every image holds a story. Every eye holds a thousand emotions.',
  defaultAsciiStyle: 'classic',
  defaultShowOriginal: true,
  allowDownloadInUserPortal: false,
  watermarkText: 'SAJIIII',
  backgroundAudioUrl: '',
  backgroundAudioName: '',
  backgroundAudioEnabled: true,
  backgroundAudioVolume: 0.7,
  backgroundAudioLoop: true,
  updatedAt: new Date().toISOString(),
};

function ensureDirs() {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function readDb() {
  ensureDirs();
  if (!fs.existsSync(DB_PATH)) {
    const initial = {
      artworks: [],
      photos: [],
      settings: { ...DEFAULT_SETTINGS },
    };
    writeDb(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      artworks: Array.isArray(parsed.artworks) ? parsed.artworks : [],
      photos: Array.isArray(parsed.photos) ? parsed.photos : [],
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
    };
  } catch (err) {
    console.error('[store] Failed to read db.json, resetting safely:', err);
    return {
      artworks: [],
      photos: [],
      settings: { ...DEFAULT_SETTINGS },
    };
  }
}

function writeDb(db) {
  ensureDirs();
  const tmpPath = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

export function listArtworks({ publishedOnly = false } = {}) {
  const db = readDb();
  let items = db.artworks;
  if (publishedOnly) {
    items = items.filter((a) => a.isPublished === true);
  }
  return [...items].sort((a, b) => {
    const orderDiff = (a.displayOrder ?? 0) - (b.displayOrder ?? 0);
    if (orderDiff !== 0) return orderDiff;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

export function getArtworkById(id, { publishedOnly = false } = {}) {
  const db = readDb();
  const item = db.artworks.find((a) => a.id === id);
  if (!item) return null;
  if (publishedOnly && item.isPublished !== true) return null;
  return item;
}

export function createArtwork(input) {
  const db = readDb();
  const now = new Date().toISOString();
  const id = input.id && typeof input.id === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(input.id)
    ? input.id
    : crypto.randomUUID();
  const artwork = {
    id,
    title: String(input.title || 'Untitled Gaze').slice(0, 160),
    message: String(input.message || '').slice(0, 2000),
    originalImageUrl: String(input.originalImageUrl || '').slice(0, 2000),
    originalVideoUrl: input.originalVideoUrl ? String(input.originalVideoUrl).slice(0, 2000) : '',
    generatedImageUrl: String(input.generatedImageUrl || '').slice(0, 2000),
    asciiText: String(input.asciiText || '').slice(0, 450000),
    asciiStyle: ALLOWED_STYLES.has(input.asciiStyle) ? input.asciiStyle : 'classic',
    asciiSettings: input.asciiSettings || {},
    animationSettings: input.animationSettings || {
      mode: 'blink',
      speed: 1,
      intensity: 1,
      enabled: true,
      engine: 'local-ascii',
    },
    textSettings: input.textSettings || {
      fontFamily: 'cormorant',
      alignment: 'center',
      revealEffect: 'typewriter',
      showBorderGlow: true,
    },
    eyeRegion: input.eyeRegion || null,
    variants: Array.isArray(input.variants) ? input.variants.slice(0, 12) : [],
    showOriginalToUser: Boolean(input.showOriginalToUser ?? true),
    isPublished: Boolean(input.isPublished ?? false),
    displayOrder: typeof input.displayOrder === 'number' ? input.displayOrder : db.artworks.length,
    createdAt: now,
    updatedAt: now,
  };
  db.artworks.push(artwork);
  writeDb(db);
  return artwork;
}

export function updateArtwork(id, patch) {
  const db = readDb();
  const idx = db.artworks.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  const existing = db.artworks[idx];
  const next = { ...existing };

  if (patch.title !== undefined) next.title = String(patch.title).slice(0, 160);
  if (patch.message !== undefined) next.message = String(patch.message).slice(0, 2000);
  if (patch.originalImageUrl !== undefined) next.originalImageUrl = String(patch.originalImageUrl).slice(0, 2000);
  if (patch.originalVideoUrl !== undefined) next.originalVideoUrl = String(patch.originalVideoUrl || '').slice(0, 2000);
  if (patch.generatedImageUrl !== undefined) next.generatedImageUrl = String(patch.generatedImageUrl).slice(0, 2000);
  if (patch.asciiText !== undefined) next.asciiText = String(patch.asciiText).slice(0, 450000);
  if (patch.asciiStyle !== undefined && ALLOWED_STYLES.has(patch.asciiStyle)) {
    next.asciiStyle = patch.asciiStyle;
  }
  if (patch.asciiSettings !== undefined && typeof patch.asciiSettings === 'object') {
    next.asciiSettings = patch.asciiSettings;
  }
  if (patch.animationSettings !== undefined && typeof patch.animationSettings === 'object') {
    next.animationSettings = patch.animationSettings;
  }
  if (patch.textSettings !== undefined && typeof patch.textSettings === 'object') {
    next.textSettings = patch.textSettings;
  }
  if (patch.eyeRegion !== undefined) {
    next.eyeRegion = patch.eyeRegion;
  }
  if (patch.variants !== undefined && Array.isArray(patch.variants)) {
    next.variants = patch.variants.slice(0, 12);
  }
  if (patch.showOriginalToUser !== undefined) {
    next.showOriginalToUser = Boolean(patch.showOriginalToUser);
  }
  if (patch.isPublished !== undefined) {
    next.isPublished = Boolean(patch.isPublished);
  }
  if (typeof patch.displayOrder === 'number') {
    next.displayOrder = patch.displayOrder;
  }
  // Preserve immutable createdAt
  next.id = existing.id;
  next.createdAt = existing.createdAt;
  next.updatedAt = new Date().toISOString();

  db.artworks[idx] = next;
  writeDb(db);
  return next;
}

export function deleteArtwork(id) {
  const db = readDb();
  const idx = db.artworks.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  const [removed] = db.artworks.splice(idx, 1);
  writeDb(db);
  return removed;
}

export function reorderArtworks(orderedIds) {
  if (!Array.isArray(orderedIds)) return [];
  const db = readDb();
  const orderMap = new Map(orderedIds.map((id, index) => [id, index]));
  db.artworks = db.artworks.map((a) =>
    orderMap.has(a.id)
      ? { ...a, displayOrder: orderMap.get(a.id), updatedAt: new Date().toISOString() }
      : a
  );
  writeDb(db);
  return listArtworks();
}

export function listPhotos() {
  const db = readDb();
  return [...db.photos].sort(
    (a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime()
  );
}

export function addPhotoRecord({ url, filename, originalName, size, mimeType }) {
  const db = readDb();
  const record = {
    id: crypto.randomUUID(),
    url,
    filename,
    originalName: String(originalName || filename).slice(0, 160),
    size: Number(size) || 0,
    mimeType: String(mimeType || 'image/png'),
    uploadedAt: new Date().toISOString(),
  };
  db.photos.push(record);
  writeDb(db);
  return record;
}

export function deletePhotoRecord(id) {
  const db = readDb();
  const idx = db.photos.findIndex((p) => p.id === id);
  if (idx === -1) return null;
  const [removed] = db.photos.splice(idx, 1);
  writeDb(db);
  return removed;
}

export function getSettings() {
  const db = readDb();
  return { ...DEFAULT_SETTINGS, ...db.settings };
}

export function updateSettings(patch) {
  const db = readDb();
  const current = { ...DEFAULT_SETTINGS, ...db.settings };
  const next = { ...current };
  if (patch.studioName !== undefined) next.studioName = String(patch.studioName).slice(0, 80);
  if (patch.tagline !== undefined) next.tagline = String(patch.tagline).slice(0, 160);
  if (patch.galleryHeading !== undefined) next.galleryHeading = String(patch.galleryHeading).slice(0, 160);
  if (patch.gallerySubtitle !== undefined) next.gallerySubtitle = String(patch.gallerySubtitle).slice(0, 320);
  if (patch.defaultAsciiStyle !== undefined && ALLOWED_STYLES.has(patch.defaultAsciiStyle)) {
    next.defaultAsciiStyle = patch.defaultAsciiStyle;
  }
  if (patch.defaultShowOriginal !== undefined) next.defaultShowOriginal = Boolean(patch.defaultShowOriginal);
  if (patch.allowDownloadInUserPortal !== undefined) {
    next.allowDownloadInUserPortal = Boolean(patch.allowDownloadInUserPortal);
  }
  if (patch.watermarkText !== undefined) next.watermarkText = String(patch.watermarkText).slice(0, 60);
  if (patch.backgroundAudioUrl !== undefined) {
    next.backgroundAudioUrl = String(patch.backgroundAudioUrl || '').slice(0, 2000);
  }
  if (patch.backgroundAudioName !== undefined) {
    next.backgroundAudioName = String(patch.backgroundAudioName || '').slice(0, 160);
  }
  if (patch.backgroundAudioEnabled !== undefined) {
    next.backgroundAudioEnabled = Boolean(patch.backgroundAudioEnabled);
  }
  if (patch.backgroundAudioVolume !== undefined) {
    const v = Number(patch.backgroundAudioVolume);
    if (Number.isFinite(v)) next.backgroundAudioVolume = Math.max(0, Math.min(1, v));
  }
  if (patch.backgroundAudioLoop !== undefined) {
    next.backgroundAudioLoop = Boolean(patch.backgroundAudioLoop);
  }
  next.updatedAt = new Date().toISOString();
  db.settings = next;
  writeDb(db);
  return next;
}

export function getStats() {
  const db = readDb();
  const uniqueArtworkPhotos = new Set(
    db.artworks.map((a) => a.originalImageUrl).filter(Boolean)
  );
  const photoUrls = new Set([...db.photos.map((p) => p.url), ...uniqueArtworkPhotos]);
  const published = db.artworks.filter((a) => a.isPublished).length;
  const drafts = db.artworks.length - published;
  return {
    totalUploadedPhotos: photoUrls.size,
    totalGeneratedArtworks: db.artworks.length,
    publishedArtworks: published,
    draftProjects: drafts,
  };
}

/**
 * Checks whether a media filename belongs to at least one published artwork.
 */
export function isMediaFilenamePublished(filename) {
  const target = `/media/${filename}`;
  const db = readDb();
  if (db.settings?.backgroundAudioUrl === target && db.settings?.backgroundAudioEnabled !== false) {
    return true;
  }
  return db.artworks.some((a) => {
    if (!a.isPublished) return false;
    if (a.originalImageUrl === target && a.showOriginalToUser !== false) return true;
    if (a.originalVideoUrl === target) return true;
    if (a.generatedImageUrl === target) return true;
    if (Array.isArray(a.variants) && a.variants.some((v) => v.generatedImageUrl === target)) {
      return true;
    }
    return false;
  });
}

export function isMediaFilenameReferenced(filename) {
  const target = `/media/${filename}`;
  const db = readDb();
  if (db.settings?.backgroundAudioUrl === target) return true;
  return (
    db.photos.some((p) => p.url === target) ||
    db.artworks.some(
      (a) =>
        a.originalImageUrl === target ||
        a.generatedImageUrl === target ||
        (Array.isArray(a.variants) && a.variants.some((v) => v.generatedImageUrl === target))
    )
  );
}

import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  verifyPasscode,
  signSessionToken,
  verifySessionToken,
  detectImageExtension,
  detectAudioExtension,
} from './lib/crypto.js';
import {
  UPLOADS_DIR,
  listArtworks,
  getArtworkById,
  createArtwork,
  updateArtwork,
  deleteArtwork,
  reorderArtworks,
  listPhotos,
  addPhotoRecord,
  deletePhotoRecord,
  getSettings,
  updateSettings,
  getStats,
  isMediaFilenamePublished,
  isMediaFilenameReferenced,
} from './lib/store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');

const PORT = Number(process.env.PORT) || 4000;
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_COOKIE = 'ascii_eyes_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB (supports optional eye video clips)

const stripEnv = (v) => String(v || '').trim().replace(/^["']|["']$/g, '');
const SESSION_SECRET = stripEnv(process.env.SESSION_SECRET) || crypto.randomBytes(32).toString('hex');
if (!stripEnv(process.env.SESSION_SECRET)) {
  console.warn('[security] SESSION_SECRET missing in env; using ephemeral secret (sessions reset on restart).');
}

const ADMIN_PASSCODE_HASH = stripEnv(process.env.ADMIN_PASSCODE_HASH);
const USER_PASSCODE_HASH = stripEnv(process.env.USER_PASSCODE_HASH);

if (!ADMIN_PASSCODE_HASH || !USER_PASSCODE_HASH) {
  console.warn('[security] ADMIN_PASSCODE_HASH or USER_PASSCODE_HASH is missing in .env. Login will fail until configured.');
}

const AI_ANIMATION_API_URL = (process.env.AI_ANIMATION_API_URL || '').trim();
const AI_ANIMATION_API_KEY = (process.env.AI_ANIMATION_API_KEY || '').trim();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Basic security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.use(express.json({ limit: '16mb' }));
app.use(cookieParser());

// Simple sliding-window login rate limiter per IP
const loginAttempts = new Map();
const MAX_LOGIN_ATTEMPTS = 15;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

function checkRateLimit(ip) {
  const now = Date.now();
  const list = (loginAttempts.get(ip) || []).filter((t) => now - t < LOGIN_WINDOW_MS);
  loginAttempts.set(ip, list);
  return list.length < MAX_LOGIN_ATTEMPTS;
}

function recordFailedAttempt(ip) {
  const now = Date.now();
  const list = (loginAttempts.get(ip) || []).filter((t) => now - t < LOGIN_WINDOW_MS);
  list.push(now);
  loginAttempts.set(ip, list);
}

function clearAttempts(ip) {
  loginAttempts.delete(ip);
}

// Session extraction helpers
function getSession(req) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return null;
  return verifySessionToken(token, SESSION_SECRET);
}

function requireAuth(req, res, next) {
  const session = getSession(req);
  if (!session) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  req.session = session;
  next();
}

function requireAdmin(req, res, next) {
  const session = getSession(req);
  if (!session) {
    return res.status(401).json({ error: 'Admin authentication required.' });
  }
  if (session.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: Admin access required.' });
  }
  req.session = session;
  next();
}

// Multer in-memory upload for strict validation before saving to disk
const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
]);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 12 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME.has(file.mimetype)) {
      cb(new Error('Unsupported file type. Allowed: JPEG, PNG, WEBP, GIF, MP4, WEBM.'));
      return;
    }
    cb(null, true);
  },
});

function saveValidatedBuffer(buffer, originalName, mimeType) {
  const ext = detectImageExtension(buffer);
  if (!ext) {
    throw new Error('File content is not a valid image.');
  }
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const filename = `${crypto.randomUUID()}.${ext}`;
  const fullPath = path.join(UPLOADS_DIR, filename);
  fs.writeFileSync(fullPath, buffer);
  const url = `/media/${filename}`;
  return addPhotoRecord({
    url,
    filename,
    originalName,
    size: buffer.length,
    mimeType: mimeType || `image/${ext === 'jpg' ? 'jpeg' : ext}`,
  });
}

// ================= PUBLIC STATUS =================
app.get('/api/status', (_req, res) => {
  const settings = getSettings();
  res.json({
    appName: settings.studioName,
    tagline: settings.tagline,
    galleryHeading: settings.galleryHeading,
    gallerySubtitle: settings.gallerySubtitle,
    aiAnimationConfigured: Boolean(AI_ANIMATION_API_URL && AI_ANIMATION_API_KEY),
    storageMode: 'local-secure-api',
  });
});

// ================= AUTHENTICATION =================
app.post('/api/auth/login', (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkRateLimit(ip)) {
    return res.status(429).json({
      error: 'Too many login attempts. Please wait a few minutes and try again.',
    });
  }

  const { portal = 'auto', passcode } = req.body || {};
  if (
    (portal !== 'admin' && portal !== 'user' && portal !== 'auto') ||
    typeof passcode !== 'string' ||
    !passcode
  ) {
    return res.status(400).json({ error: 'Please enter a passcode.' });
  }

  if (!ADMIN_PASSCODE_HASH || !USER_PASSCODE_HASH) {
    const missing = [];
    if (!ADMIN_PASSCODE_HASH) missing.push('ADMIN_PASSCODE_HASH');
    if (!USER_PASSCODE_HASH) missing.push('USER_PASSCODE_HASH');
    if (!stripEnv(process.env.SESSION_SECRET)) missing.push('SESSION_SECRET');
    return res.status(503).json({
      error: `Missing Vercel/server environment variable(s): ${missing.join(', ')}. Add them in Settings → Environment Variables and Redeploy.`,
    });
  }

  let matchedRole = null;
  if (portal === 'admin') {
    if (verifyPasscode(passcode, ADMIN_PASSCODE_HASH)) matchedRole = 'admin';
  } else if (portal === 'user') {
    if (verifyPasscode(passcode, USER_PASSCODE_HASH)) matchedRole = 'user';
  } else {
    // Unified single-box login: check both hashes in constant time and route automatically
    const isAdmin = verifyPasscode(passcode, ADMIN_PASSCODE_HASH);
    const isUser = verifyPasscode(passcode, USER_PASSCODE_HASH);
    if (isAdmin) matchedRole = 'admin';
    else if (isUser) matchedRole = 'user';
  }

  if (!matchedRole) {
    recordFailedAttempt(ip);
    // Artificial slight delay to dampen timing/brute-force probing
    setTimeout(() => {
      res.status(401).json({ error: 'Invalid passcode.' });
    }, 350);
    return;
  }

  clearAttempts(ip);
  const payload = {
    role: matchedRole,
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const token = signSessionToken(payload, SESSION_SECRET);

  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PROD && req.secure,
    path: '/',
    maxAge: SESSION_TTL_MS,
  });

  res.json({ authenticated: true, role: matchedRole });
});

app.post('/api/auth/logout', (_req, res) => {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.json({ authenticated: false, role: null });
});

app.get('/api/auth/me', (req, res) => {
  const session = getSession(req);
  if (!session) {
    return res.json({ authenticated: false, role: null });
  }
  res.json({ authenticated: true, role: session.role });
});

// ================= ADMIN STATS & PHOTOS =================
app.get('/api/admin/stats', requireAdmin, (_req, res) => {
  res.json(getStats());
});

app.get('/api/photos', requireAdmin, (_req, res) => {
  res.json({ photos: listPhotos() });
});

app.delete('/api/photos/:id', requireAdmin, (req, res) => {
  const removed = deletePhotoRecord(req.params.id);
  if (!removed) return res.status(404).json({ error: 'Photo not found.' });
  if (removed.filename && !isMediaFilenameReferenced(removed.filename)) {
    const filePath = path.join(UPLOADS_DIR, path.basename(removed.filename));
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
  res.json({ deleted: true, id: removed.id });
});

// ================= UPLOADS (ADMIN ONLY) =================
app.post('/api/upload', requireAdmin, (req, res) => {
  upload.array('files', 12)(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Upload failed.' });
    }
    const files = req.files || [];
    if (!Array.isArray(files) || files.length === 0) {
      return res.status(400).json({ error: 'No image files uploaded.' });
    }
    try {
      const saved = files.map((file) =>
        saveValidatedBuffer(file.buffer, file.originalname, file.mimetype)
      );
      res.status(201).json({ files: saved });
    } catch (validationErr) {
      res.status(400).json({ error: validationErr.message || 'Invalid image content.' });
    }
  });
});

app.post('/api/upload/dataurl', requireAdmin, (req, res) => {
  const { dataUrl, name } = req.body || {};
  if (typeof dataUrl !== 'string') {
    return res.status(400).json({ error: 'Missing image data URL.' });
  }
  const match = dataUrl.match(/^data:(image\/(png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return res.status(400).json({ error: 'Invalid image data URL format.' });
  }
  const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const buffer = Buffer.from(match[3], 'base64');
  if (buffer.length > MAX_UPLOAD_BYTES) {
    return res.status(400).json({ error: 'Generated image exceeds 10 MB limit.' });
  }
  try {
    const ext = detectImageExtension(buffer);
    if (!ext) {
      return res.status(400).json({ error: 'Decoded content is not a valid image.' });
    }
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    const filename = `${crypto.randomUUID()}.${ext}`;
    fs.writeFileSync(path.join(UPLOADS_DIR, filename), buffer);
    // Do NOT clutter the raw uploaded-photo count with generated PNG renders
    res.status(201).json({
      url: `/media/${filename}`,
      filename,
      name: String(name || `ascii-render.${ext}`).slice(0, 120),
      size: buffer.length,
      mimeType,
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to store generated image.' });
  }
});

const ALLOWED_AUDIO_MIME = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/flac',
]);

const uploadAudio = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const okMime = ALLOWED_AUDIO_MIME.has(file.mimetype);
    const okExt = /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(file.originalname || '');
    if (!okMime && !okExt) {
      cb(new Error('Unsupported audio format. Allowed: MP3, WAV, M4A, OGG, AAC, FLAC.'));
      return;
    }
    cb(null, true);
  },
});

// ================= AUDIO UPLOAD (ADMIN ONLY) =================
app.post('/api/upload/audio', requireAdmin, (req, res) => {
  uploadAudio.single('file')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Audio upload failed.' });
    }
    const file = req.file;
    if (!file) {
      return res.status(400).json({ error: 'No audio file uploaded.' });
    }
    const ext = detectAudioExtension(file.buffer);
    if (!ext) {
      return res.status(400).json({ error: 'File content is not a valid audio file.' });
    }
    try {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      const filename = `${crypto.randomUUID()}.${ext}`;
      fs.writeFileSync(path.join(UPLOADS_DIR, filename), file.buffer);
      const url = `/media/${filename}`;
      const previous = getSettings().backgroundAudioUrl;
      const updated = updateSettings({
        backgroundAudioUrl: url,
        backgroundAudioName: String(file.originalname || filename).slice(0, 160),
        backgroundAudioEnabled: true,
      });
      // Remove previous audio file cleanly if no longer referenced
      if (previous && previous.startsWith('/media/') && previous !== url) {
        const oldName = path.basename(previous);
        if (SAFE_MEDIA_NAME.test(oldName) && !isMediaFilenameReferenced(oldName)) {
          const oldPath = path.join(UPLOADS_DIR, oldName);
          if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
        }
      }
      res.status(201).json({
        url,
        name: updated.backgroundAudioName,
        size: file.buffer.length,
        settings: updated,
      });
    } catch {
      res.status(500).json({ error: 'Failed to save audio file.' });
    }
  });
});

app.delete('/api/settings/audio', requireAdmin, (_req, res) => {
  const previous = getSettings().backgroundAudioUrl;
  const updated = updateSettings({
    backgroundAudioUrl: '',
    backgroundAudioName: '',
  });
  if (previous && previous.startsWith('/media/')) {
    const oldName = path.basename(previous);
    if (SAFE_MEDIA_NAME.test(oldName) && !isMediaFilenameReferenced(oldName)) {
      const oldPath = path.join(UPLOADS_DIR, oldName);
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    }
  }
  res.json({ deleted: true, settings: updated });
});

// ================= PROTECTED MEDIA SERVING =================
const SAFE_MEDIA_NAME = /^[a-f0-9-]{8,64}\.(png|jpg|jpeg|webp|gif|mp4|webm|mp3|wav|m4a|ogg|aac|flac)$/i;
app.get('/media/:filename', (req, res) => {
  const { filename } = req.params;
  if (!SAFE_MEDIA_NAME.test(filename)) {
    return res.status(400).json({ error: 'Invalid media identifier.' });
  }
  const session = getSession(req);
  if (!session) {
    return res.status(401).json({ error: 'Authentication required to view artwork media.' });
  }
  if (session.role !== 'admin' && !isMediaFilenamePublished(filename)) {
    return res.status(403).json({ error: 'Forbidden: Media belongs to a private draft.' });
  }
  const filePath = path.resolve(UPLOADS_DIR, filename);
  if (!filePath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Media not found.' });
  }
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.sendFile(filePath);
});

// ================= ARTWORKS =================
app.get('/api/artworks', requireAuth, (req, res) => {
  const isAdmin = req.session.role === 'admin';
  const filter = req.query.status;
  let artworks = listArtworks({ publishedOnly: !isAdmin });
  if (isAdmin && filter === 'published') {
    artworks = artworks.filter((a) => a.isPublished);
  } else if (isAdmin && filter === 'draft') {
    artworks = artworks.filter((a) => !a.isPublished);
  }
  if (!isAdmin) {
    // Strip original image URL when admin disables showing original to users
    artworks = artworks.map((a) =>
      a.showOriginalToUser === false ? { ...a, originalImageUrl: '' } : a
    );
  }
  res.json({ artworks });
});

app.get('/api/artworks/:id', requireAuth, (req, res) => {
  const isAdmin = req.session.role === 'admin';
  const artwork = getArtworkById(req.params.id, { publishedOnly: !isAdmin });
  if (!artwork) {
    return res.status(404).json({ error: 'Artwork not found.' });
  }
  const responseItem =
    !isAdmin && artwork.showOriginalToUser === false
      ? { ...artwork, originalImageUrl: '' }
      : artwork;
  res.json({ artwork: responseItem });
});

app.post('/api/artworks', requireAdmin, (req, res) => {
  const body = req.body || {};
  if (!body.title || typeof body.title !== 'string' || !body.title.trim()) {
    return res.status(400).json({ error: 'Artwork title is required.' });
  }
  const artwork = createArtwork(body);
  res.status(201).json({ artwork });
});

app.patch('/api/artworks/:id', requireAdmin, (req, res) => {
  const updated = updateArtwork(req.params.id, req.body || {});
  if (!updated) {
    return res.status(404).json({ error: 'Artwork not found.' });
  }
  res.json({ artwork: updated });
});

app.post('/api/artworks/reorder', requireAdmin, (req, res) => {
  const { orderedIds } = req.body || {};
  if (!Array.isArray(orderedIds)) {
    return res.status(400).json({ error: 'orderedIds array is required.' });
  }
  const artworks = reorderArtworks(orderedIds);
  res.json({ artworks });
});

app.delete('/api/artworks/:id', requireAdmin, (req, res) => {
  const removed = deleteArtwork(req.params.id);
  if (!removed) {
    return res.status(404).json({ error: 'Artwork not found.' });
  }
  // Clean up unreferenced generated files safely
  const candidates = [
    removed.generatedImageUrl,
    ...(Array.isArray(removed.variants) ? removed.variants.map((v) => v.generatedImageUrl) : []),
  ]
    .filter((u) => typeof u === 'string' && u.startsWith('/media/'))
    .map((u) => path.basename(u));

  for (const filename of candidates) {
    if (SAFE_MEDIA_NAME.test(filename) && !isMediaFilenameReferenced(filename)) {
      const fullPath = path.join(UPLOADS_DIR, filename);
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    }
  }
  res.json({ deleted: true, id: removed.id });
});

// ================= SETTINGS =================
app.get('/api/settings', requireAuth, (req, res) => {
  const settings = getSettings();
  if (req.session.role !== 'admin') {
    return res.json({
      settings: {
        studioName: settings.studioName,
        tagline: settings.tagline,
        galleryHeading: settings.galleryHeading,
        gallerySubtitle: settings.gallerySubtitle,
        allowDownloadInUserPortal: settings.allowDownloadInUserPortal,
        backgroundAudioUrl:
          settings.backgroundAudioEnabled !== false ? settings.backgroundAudioUrl : '',
        backgroundAudioName: settings.backgroundAudioName,
        backgroundAudioEnabled: settings.backgroundAudioEnabled !== false,
        backgroundAudioVolume: settings.backgroundAudioVolume ?? 0.7,
        backgroundAudioLoop: settings.backgroundAudioLoop !== false,
      },
    });
  }
  res.json({ settings });
});

app.patch('/api/settings', requireAdmin, (req, res) => {
  const updated = updateSettings(req.body || {});
  res.json({ settings: updated });
});

// ================= OPTIONAL EXTERNAL AI ANIMATION HOOK =================
app.post('/api/animate/ai', requireAdmin, async (req, res) => {
  if (!AI_ANIMATION_API_URL || !AI_ANIMATION_API_KEY) {
    return res.json({
      configured: false,
      mode: 'local-ascii',
      message:
        'No external AI facial animation API is configured in .env (AI_ANIMATION_API_URL / AI_ANIMATION_API_KEY). Using the built-in local ASCII eye animation engine.',
    });
  }
  try {
    const { imageUrl, animationMode, speed } = req.body || {};
    const upstream = await fetch(AI_ANIMATION_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${AI_ANIMATION_API_KEY}`,
      },
      body: JSON.stringify({ imageUrl, animationMode, speed }),
    });
    if (!upstream.ok) {
      throw new Error(`Upstream AI API returned HTTP ${upstream.status}`);
    }
    const data = await upstream.json();
    res.json({ configured: true, mode: 'external-ai', result: data });
  } catch (err) {
    res.status(502).json({
      configured: true,
      mode: 'local-ascii-fallback',
      error: err.message || 'External AI animation service failed; falling back to local ASCII engine.',
    });
  }
});

// Serve built production frontend (local/self-hosted Node)
if (!process.env.VERCEL && fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/media/')) {
      return next();
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.use((err, _req, res, _next) => {
  console.error('[server error]', err);
  res.status(500).json({ error: 'Internal server error.' });
});

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`\n  SAJIIII API running at http://localhost:${PORT}`);
    console.log(`  Auth mode: salted scrypt + HttpOnly HMAC session cookie`);
    console.log(`  AI animation API: ${AI_ANIMATION_API_URL ? 'configured' : 'local ASCII engine fallback'}\n`);
  });
}

export default app;

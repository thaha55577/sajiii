import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { firestoreDb } from './firebase';

/**
 * Free-tier (Spark plan) media storage powered by Cloud Firestore.
 * Stores images, rendered ASCII PNGs, and background audio as bounded base64
 * chunks in `media/{mediaId}/chunks/{index}` and resolves `fbmedia://{id}`
 * references to same-origin `blob:` URLs with in-memory caching.
 *
 * Works with ZERO Firebase Storage bucket and ZERO billing card required,
 * while avoiding CORS issues on canvas ASCII processing.
 */

export const MEDIA_SCHEME = 'fbmedia://';
const RAW_CHUNK_BYTES = 480_000; // ~640 KB base64 — safely under Firestore's 1 MiB doc limit
const MAX_MEDIA_BYTES = 20 * 1024 * 1024; // 20 MiB cap

const ALLOWED_MIME_RE =
  /^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm)|audio\/(mpeg|mp3|wav|ogg|aac|m4a|x-m4a|mp4|webm|flac))$/;

interface MediaMeta {
  id: string;
  mimeType: string;
  originalName: string;
  totalBytes: number;
  chunkCount: number;
  createdAt: string;
}

const fbToBlobUrl = new Map<string, string>();
const blobToFbUrl = new Map<string, string>();
const inflightHydrate = new Map<string, Promise<string>>();

function safeId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `m-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isMediaRef(url: string | undefined | null): url is string {
  return typeof url === 'string' && url.startsWith(MEDIA_SCHEME);
}

export function extractMediaId(url: string): string {
  return url.slice(MEDIA_SCHEME.length).trim();
}

export function dehydrateMediaUrl(url: string | undefined | null): string {
  if (!url) return '';
  if (blobToFbUrl.has(url)) {
    return blobToFbUrl.get(url)!;
  }
  return url;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const step = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function normalizeMimeType(fileType: string, name: string): string {
  const clean = (fileType || '').toLowerCase().trim();
  if (clean === 'image/jpg') return 'image/jpeg';
  if (clean && ALLOWED_MIME_RE.test(clean)) return clean;

  const ext = (name.split('.').pop() || '').toLowerCase();
  const byExt: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    aac: 'audio/aac',
    m4a: 'audio/mp4',
    flac: 'audio/flac',
  };
  return byExt[ext] || 'image/png';
}

function registerCache(mediaRef: string, blob: Blob): string {
  const prev = fbToBlobUrl.get(mediaRef);
  if (prev) return prev;
  const blobUrl = URL.createObjectURL(blob);
  fbToBlobUrl.set(mediaRef, blobUrl);
  blobToFbUrl.set(blobUrl, mediaRef);
  return blobUrl;
}

async function storeBlobInFirestore(
  blob: Blob,
  mimeType: string,
  originalName: string
): Promise<{ mediaId: string; mediaRef: string; blobUrl: string; size: number; mimeType: string }> {
  if (!ALLOWED_MIME_RE.test(mimeType)) {
    throw new Error(`Unsupported file type: ${mimeType}`);
  }
  if (blob.size <= 0 || blob.size > MAX_MEDIA_BYTES) {
    throw new Error('File must be between 1 byte and 20 MB.');
  }

  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunkCount = Math.ceil(bytes.length / RAW_CHUNK_BYTES);
  const mediaId = safeId();
  const now = new Date().toISOString();

  const meta: MediaMeta = {
    id: mediaId,
    mimeType,
    originalName: originalName.slice(0, 160),
    totalBytes: bytes.length,
    chunkCount,
    createdAt: now,
  };

  // Write metadata first so rules and readers can validate chunkCount
  await setDoc(doc(firestoreDb, 'media', mediaId), meta);

  // Upload chunks in small parallel groups to keep writes fast & reliable
  const CONCURRENCY = 4;
  for (let start = 0; start < chunkCount; start += CONCURRENCY) {
    const end = Math.min(chunkCount, start + CONCURRENCY);
    const jobs: Promise<void>[] = [];
    for (let i = start; i < end; i++) {
      const slice = bytes.subarray(i * RAW_CHUNK_BYTES, (i + 1) * RAW_CHUNK_BYTES);
      jobs.push(
        setDoc(doc(firestoreDb, 'media', mediaId, 'chunks', String(i)), {
          index: i,
          data: uint8ToBase64(slice),
        })
      );
    }
    await Promise.all(jobs);
  }

  const mediaRef = `${MEDIA_SCHEME}${mediaId}`;
  const blobUrl = registerCache(mediaRef, new Blob([bytes], { type: mimeType }));

  return {
    mediaId,
    mediaRef,
    blobUrl,
    size: bytes.length,
    mimeType,
  };
}

/**
 * Optionally downscales oversized raster images before storing to keep
 * Firestore reads fast and free-tier usage tiny.
 */
async function maybeCompressImage(file: File): Promise<{ blob: Blob; mimeType: string }> {
  const mime = normalizeMimeType(file.type, file.name);
  if (
    !mime.startsWith('image/') ||
    mime === 'image/gif' ||
    file.size <= 450_000 ||
    typeof document === 'undefined'
  ) {
    return { blob: file, mimeType: mime };
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = objectUrl;
      });

      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight, 1));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return { blob: file, mimeType: mime };
      ctx.drawImage(img, 0, 0, w, h);

      const outMime = 'image/webp';
      const compressed = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, outMime, 0.88)
      );
      if (compressed && compressed.size > 0 && compressed.size < file.size) {
        return { blob: compressed, mimeType: outMime };
      }
      return { blob: file, mimeType: mime };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return { blob: file, mimeType: mime };
  }
}

export async function uploadFileToFirestoreMedia(file: File) {
  const { blob, mimeType } = await maybeCompressImage(file);
  return storeBlobInFirestore(blob, mimeType, file.name);
}

export async function uploadDataUrlToFirestoreMedia(dataUrl: string, name: string) {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const mimeType = normalizeMimeType(blob.type, name);
  return storeBlobInFirestore(blob, mimeType, name);
}

export async function hydrateMediaUrl(url: string | undefined | null): Promise<string> {
  if (!url) return '';
  if (!isMediaRef(url)) return url;

  const cached = fbToBlobUrl.get(url);
  if (cached) return cached;

  const existingPromise = inflightHydrate.get(url);
  if (existingPromise) return existingPromise;

  const mediaId = extractMediaId(url);
  if (!mediaId) return '';

  const promise = (async () => {
    try {
      const metaSnap = await getDoc(doc(firestoreDb, 'media', mediaId));
      if (!metaSnap.exists()) return '';
      const meta = metaSnap.data() as MediaMeta;
      const count = Math.max(0, Math.min(45, meta.chunkCount || 0));
      if (count === 0) return '';

      const chunkSnaps = await Promise.all(
        Array.from({ length: count }, (_, i) =>
          getDoc(doc(firestoreDb, 'media', mediaId, 'chunks', String(i)))
        )
      );

      const parts: Uint8Array<ArrayBuffer>[] = [];
      for (const snap of chunkSnaps) {
        if (!snap.exists()) return '';
        const data = snap.data() as { data?: string };
        if (typeof data.data !== 'string') return '';
        parts.push(base64ToUint8(data.data));
      }

      const blob = new Blob(parts, { type: meta.mimeType || 'application/octet-stream' });
      return registerCache(url, blob);
    } catch {
      return '';
    } finally {
      inflightHydrate.delete(url);
    }
  })();

  inflightHydrate.set(url, promise);
  return promise;
}

export async function deleteFirestoreMedia(urlOrId: string | undefined | null): Promise<void> {
  if (!urlOrId) return;
  const raw = dehydrateMediaUrl(urlOrId);
  const mediaId = isMediaRef(raw) ? extractMediaId(raw) : raw;
  if (!mediaId || mediaId.includes('/')) return;

  try {
    const chunksSnap = await getDocs(collection(firestoreDb, 'media', mediaId, 'chunks'));
    const batch = writeBatch(firestoreDb);
    chunksSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(firestoreDb, 'media', mediaId));
    await batch.commit();
  } catch {
    await deleteDoc(doc(firestoreDb, 'media', mediaId)).catch(() => undefined);
  }

  const refKey = `${MEDIA_SCHEME}${mediaId}`;
  const blobUrl = fbToBlobUrl.get(refKey);
  if (blobUrl) {
    fbToBlobUrl.delete(refKey);
    blobToFbUrl.delete(blobUrl);
    URL.revokeObjectURL(blobUrl);
  }
}

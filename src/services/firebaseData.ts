import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes,
  uploadString,
} from 'firebase/storage';
import { firebaseAuth, firestoreDb, firebaseStorage } from './firebase';
import { resolveRoleFromFirebaseUser } from './firebaseAuth';
import type {
  Artwork,
  StudioSettings,
  StudioStats,
  UploadedPhoto,
} from '../types/artwork';

const DEFAULT_SETTINGS: StudioSettings = {
  studioName: 'SAJIIII',
  tagline: 'FOR YOU SAJII',
  galleryHeading: 'A World Beyond Ordinary Images',
  gallerySubtitle: 'Every image holds a story. Every eye holds a thousand emotions.',
  defaultAsciiStyle: 'classic',
  defaultShowOriginal: true,
  allowDownloadInUserPortal: true,
  watermarkText: 'SAJIIII',
  backgroundAudioUrl: '',
  backgroundAudioName: '',
  backgroundAudioEnabled: true,
  backgroundAudioVolume: 0.7,
  backgroundAudioLoop: true,
  updatedAt: new Date().toISOString(),
};

function isAdminSession(): boolean {
  return resolveRoleFromFirebaseUser(firebaseAuth.currentUser) === 'admin';
}

function safeId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function fbListArtworks(status?: 'all' | 'published' | 'draft'): Promise<Artwork[]> {
  const admin = isAdminSession();
  const colRef = collection(firestoreDb, 'artworks');
  const q =
    !admin || status === 'published'
      ? query(colRef, where('isPublished', '==', true))
      : status === 'draft'
        ? query(colRef, where('isPublished', '==', false))
        : query(colRef, orderBy('displayOrder', 'asc'));

  let snap;
  try {
    snap = await getDocs(q);
  } catch {
    // Fallback if Firestore index or orderBy field is missing on fresh database
    snap = await getDocs(
      !admin || status === 'published'
        ? query(colRef, where('isPublished', '==', true))
        : colRef
    );
  }

  let items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Artwork, 'id'>) }));
  if (admin && status === 'draft') {
    items = items.filter((a) => !a.isPublished);
  }
  items.sort((a, b) => {
    const diff = (a.displayOrder ?? 0) - (b.displayOrder ?? 0);
    if (diff !== 0) return diff;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  if (!admin) {
    items = items.map((a) =>
      a.showOriginalToUser === false ? { ...a, originalImageUrl: '' } : a
    );
  }
  return items;
}

export async function fbGetArtwork(id: string): Promise<Artwork> {
  const d = await getDoc(doc(firestoreDb, 'artworks', id));
  if (!d.exists()) throw new Error('Artwork not found.');
  const art = { id: d.id, ...(d.data() as Omit<Artwork, 'id'>) };
  if (!isAdminSession() && !art.isPublished) {
    throw new Error('Artwork not found.');
  }
  return art;
}

function stripUndefined(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined));
}

export async function fbCreateArtwork(payload: Partial<Artwork>): Promise<Artwork> {
  const now = new Date().toISOString();
  const id = safeId();
  const existing = await fbListArtworks('all').catch(() => []);
  const rawOrder =
    typeof payload.displayOrder === 'number' && Number.isFinite(payload.displayOrder)
      ? payload.displayOrder
      : existing.length;
  const artwork: Artwork = {
    id,
    title: String(payload.title || 'Untitled Gaze').slice(0, 160),
    message: String(payload.message || '').slice(0, 2000),
    originalImageUrl: String(payload.originalImageUrl || ''),
    originalVideoUrl: String(payload.originalVideoUrl || ''),
    generatedImageUrl: String(payload.generatedImageUrl || ''),
    asciiText: String(payload.asciiText || '').slice(0, 450000),
    asciiStyle: payload.asciiStyle || 'classic',
    ...(payload.asciiSettings ? { asciiSettings: payload.asciiSettings } : {}),
    animationSettings: payload.animationSettings || {
      enabled: true,
      mode: 'blink',
      speed: 1,
      intensity: 1,
      engine: 'local-ascii',
    },
    textSettings: payload.textSettings || {
      fontFamily: 'cormorant',
      alignment: 'center',
      revealEffect: 'typewriter',
      showBorderGlow: true,
    },
    ...(payload.eyeRegion ? { eyeRegion: payload.eyeRegion } : {}),
    variants: Array.isArray(payload.variants) ? payload.variants.slice(0, 12) : [],
    showOriginalToUser: Boolean(payload.showOriginalToUser ?? true),
    isPublished: Boolean(payload.isPublished ?? false),
    displayOrder: Math.max(0, Math.min(1000000, rawOrder)),
    createdAt: now,
    updatedAt: now,
  } as Artwork;
  await setDoc(doc(firestoreDb, 'artworks', id), stripUndefined(artwork as unknown as Record<string, unknown>));
  return artwork;
}

export async function fbUpdateArtwork(id: string, patch: Partial<Artwork>): Promise<Artwork> {
  const refDoc = doc(firestoreDb, 'artworks', id);
  const now = new Date().toISOString();
  const cleanPatch = stripUndefined({ ...patch, updatedAt: now } as Record<string, unknown>);
  delete cleanPatch.createdAt;
  delete cleanPatch.id;
  await updateDoc(refDoc, cleanPatch);
  const fresh = await getDoc(refDoc);
  return { id: fresh.id, ...(fresh.data() as Omit<Artwork, 'id'>) };
}

export async function fbDeleteArtwork(id: string): Promise<void> {
  await deleteDoc(doc(firestoreDb, 'artworks', id));
}

export async function fbReorderArtworks(orderedIds: string[]): Promise<Artwork[]> {
  const batch = writeBatch(firestoreDb);
  const now = new Date().toISOString();
  orderedIds.forEach((id, index) => {
    batch.update(doc(firestoreDb, 'artworks', id), { displayOrder: index, updatedAt: now });
  });
  await batch.commit();
  return fbListArtworks('all');
}

export async function fbGetStats(): Promise<StudioStats> {
  const [arts, photos] = await Promise.all([
    fbListArtworks('all').catch(() => []),
    fbListPhotos().catch(() => []),
  ]);
  const published = arts.filter((a) => a.isPublished).length;
  const uniqueUrls = new Set([
    ...photos.map((p) => p.url),
    ...arts.map((a) => a.originalImageUrl).filter(Boolean),
  ]);
  return {
    totalUploadedPhotos: uniqueUrls.size,
    totalGeneratedArtworks: arts.length,
    publishedArtworks: published,
    draftProjects: arts.length - published,
  };
}

export async function fbListPhotos(): Promise<UploadedPhoto[]> {
  const snap = await getDocs(collection(firestoreDb, 'photos'));
  const items = snap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<UploadedPhoto, 'id'>),
  }));
  return items.sort(
    (a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime()
  );
}

export async function fbUploadFiles(files: File[]): Promise<UploadedPhoto[]> {
  const uploaded: UploadedPhoto[] = [];
  for (const file of files) {
    const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '');
    const id = safeId();
    const filename = `${id}.${ext}`;
    const storagePath = `uploads/${filename}`;
    const storageRef = ref(firebaseStorage, storagePath);
    await uploadBytes(storageRef, file, { contentType: file.type || 'image/png' });
    const url = await getDownloadURL(storageRef);
    const record: UploadedPhoto = {
      id,
      url,
      filename,
      originalName: file.name.slice(0, 160),
      size: file.size,
      mimeType: file.type || 'image/png',
      uploadedAt: new Date().toISOString(),
    };
    await setDoc(doc(firestoreDb, 'photos', id), record);
    uploaded.push(record);
  }
  return uploaded;
}

export async function fbDeletePhoto(id: string): Promise<void> {
  const d = await getDoc(doc(firestoreDb, 'photos', id));
  if (d.exists()) {
    const data = d.data() as UploadedPhoto;
    if (data.filename) {
      await deleteObject(ref(firebaseStorage, `uploads/${data.filename}`)).catch(() => undefined);
    }
  }
  await deleteDoc(doc(firestoreDb, 'photos', id));
}

export async function fbUploadDataUrl(
  dataUrl: string,
  name: string
): Promise<{ url: string; filename: string; name: string; size: number; mimeType: string }> {
  const id = safeId();
  const filename = `${id}.png`;
  const storageRef = ref(firebaseStorage, `artworks/published/${filename}`);
  await uploadString(storageRef, dataUrl, 'data_url');
  const url = await getDownloadURL(storageRef);
  return {
    url,
    filename,
    name: name.slice(0, 120),
    size: Math.round((dataUrl.length * 3) / 4),
    mimeType: 'image/png',
  };
}

export async function fbGetSettings(): Promise<StudioSettings> {
  try {
    const snap = await getDoc(doc(firestoreDb, 'settings', 'studio'));
    if (!snap.exists()) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(snap.data() as Partial<StudioSettings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function fbUpdateSettings(patch: Partial<StudioSettings>): Promise<StudioSettings> {
  const current = await fbGetSettings();
  const next: StudioSettings = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  await setDoc(
    doc(firestoreDb, 'settings', 'studio'),
    stripUndefined(next as unknown as Record<string, unknown>),
    { merge: true }
  );
  return next;
}

export async function fbUploadAudio(file: File): Promise<{
  url: string;
  name: string;
  size: number;
  settings: StudioSettings;
}> {
  const ext = (file.name.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '');
  const filename = `${safeId()}.${ext}`;
  const storageRef = ref(firebaseStorage, `audio/${filename}`);
  await uploadBytes(storageRef, file, { contentType: file.type || 'audio/mpeg' });
  const url = await getDownloadURL(storageRef);
  const settings = await fbUpdateSettings({
    backgroundAudioUrl: url,
    backgroundAudioName: file.name.slice(0, 160),
    backgroundAudioEnabled: true,
  });
  return { url, name: file.name, size: file.size, settings };
}

export async function fbDeleteAudio(): Promise<StudioSettings> {
  return fbUpdateSettings({ backgroundAudioUrl: '', backgroundAudioName: '' });
}

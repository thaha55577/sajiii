import { firebaseAuth } from './firebase';
import {
  loginWithFirebasePasscode,
  logoutFromFirebase,
  resolveRoleFromFirebaseUser,
} from './firebaseAuth';
import {
  fbCreateArtwork,
  fbDeleteArtwork,
  fbDeleteAudio,
  fbDeletePhoto,
  fbGetArtwork,
  fbGetSettings,
  fbGetStats,
  fbListArtworks,
  fbListPhotos,
  fbReorderArtworks,
  fbUpdateArtwork,
  fbUpdateSettings,
  fbUploadAudio,
  fbUploadDataUrl,
  fbUploadFiles,
} from './firebaseData';
import type {
  AppStatus,
  Artwork,
  PortalRole,
  StudioSettings,
  StudioStats,
  UploadedPhoto,
} from '../types/artwork';

/**
 * Unified API facade: uses Firebase Authentication + Cloud Firestore + Firebase Storage
 * so login, photo uploads, audio, and published artworks work permanently on Vercel
 * and locally with zero server env-var setup!
 */
export const api = {
  getStatus: async (): Promise<AppStatus> => ({
    appName: 'SAJIIII',
    tagline: 'FOR YOU SAJII',
    galleryHeading: 'A World Beyond Ordinary Images',
    gallerySubtitle: 'Every image holds a story. Every eye holds a thousand emotions.',
    aiAnimationConfigured: false,
    storageMode: 'firebase-cloud',
  }),

  getSession: async (): Promise<{ authenticated: boolean; role: PortalRole | null }> => {
    const role = resolveRoleFromFirebaseUser(firebaseAuth.currentUser);
    return { authenticated: Boolean(role), role };
  },

  login: async (
    _portal: PortalRole | 'auto',
    passcode: string
  ): Promise<{ authenticated: boolean; role: PortalRole }> => {
    const role = await loginWithFirebasePasscode(passcode);
    return { authenticated: true, role };
  },

  logout: async (): Promise<{ authenticated: false; role: null }> => {
    await logoutFromFirebase();
    return { authenticated: false, role: null };
  },

  getStats: (): Promise<StudioStats> => fbGetStats(),

  listArtworks: async (
    status?: 'all' | 'published' | 'draft'
  ): Promise<{ artworks: Artwork[] }> => {
    const artworks = await fbListArtworks(status);
    return { artworks };
  },

  getArtwork: async (id: string): Promise<{ artwork: Artwork }> => {
    const artwork = await fbGetArtwork(id);
    return { artwork };
  },

  createArtwork: async (payload: Partial<Artwork>): Promise<{ artwork: Artwork }> => {
    const artwork = await fbCreateArtwork(payload);
    return { artwork };
  },

  updateArtwork: async (
    id: string,
    patch: Partial<Artwork>
  ): Promise<{ artwork: Artwork }> => {
    const artwork = await fbUpdateArtwork(id, patch);
    return { artwork };
  },

  deleteArtwork: async (id: string): Promise<{ deleted: boolean; id: string }> => {
    await fbDeleteArtwork(id);
    return { deleted: true, id };
  },

  reorderArtworks: async (orderedIds: string[]): Promise<{ artworks: Artwork[] }> => {
    const artworks = await fbReorderArtworks(orderedIds);
    return { artworks };
  },

  listPhotos: async (): Promise<{ photos: UploadedPhoto[] }> => {
    const photos = await fbListPhotos();
    return { photos };
  },

  deletePhoto: async (id: string): Promise<{ deleted: boolean; id: string }> => {
    await fbDeletePhoto(id);
    return { deleted: true, id };
  },

  uploadFiles: async (files: File[]): Promise<{ files: UploadedPhoto[] }> => {
    const uploaded = await fbUploadFiles(files);
    return { files: uploaded };
  },

  uploadDataUrl: (dataUrl: string, name: string) => fbUploadDataUrl(dataUrl, name),

  getSettings: async (): Promise<{ settings: StudioSettings }> => {
    const settings = await fbGetSettings();
    return { settings };
  },

  updateSettings: async (
    patch: Partial<StudioSettings>
  ): Promise<{ settings: StudioSettings }> => {
    const settings = await fbUpdateSettings(patch);
    return { settings };
  },

  uploadAudio: (file: File) => fbUploadAudio(file),

  deleteAudio: async (): Promise<{ deleted: boolean; settings: StudioSettings }> => {
    const settings = await fbDeleteAudio();
    return { deleted: true, settings };
  },

  requestAiAnimation: async (_payload: {
    imageUrl: string;
    animationMode: string;
    speed: number;
  }): Promise<{ configured: boolean; mode: string; message: string; error?: string }> => ({
    configured: false,
    mode: 'local-ascii',
    message: 'Using built-in local ASCII eye animation engine.',
  }),
};

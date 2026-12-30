import type {
  AppStatus,
  Artwork,
  PortalRole,
  StudioSettings,
  StudioStats,
  UploadedPhoto,
} from '../types/artwork';

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed with status ${res.status}`);
    (err as Error & { status?: number }).status = res.status;
    throw err;
  }
  return data as T;
}

export const api = {
  getStatus: () => request<AppStatus>('/api/status'),

  getSession: () =>
    request<{ authenticated: boolean; role: PortalRole | null }>('/api/auth/me'),

  login: (portal: PortalRole | 'auto', passcode: string) =>
    request<{ authenticated: boolean; role: PortalRole }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ portal, passcode }),
    }),

  logout: () =>
    request<{ authenticated: false; role: null }>('/api/auth/logout', {
      method: 'POST',
    }),

  getStats: () => request<StudioStats>('/api/admin/stats'),

  listArtworks: (status?: 'all' | 'published' | 'draft') =>
    request<{ artworks: Artwork[] }>(
      status && status !== 'all' ? `/api/artworks?status=${status}` : '/api/artworks'
    ),

  getArtwork: (id: string) =>
    request<{ artwork: Artwork }>(`/api/artworks/${encodeURIComponent(id)}`),

  createArtwork: (payload: Partial<Artwork>) =>
    request<{ artwork: Artwork }>('/api/artworks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateArtwork: (id: string, patch: Partial<Artwork>) =>
    request<{ artwork: Artwork }>(`/api/artworks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteArtwork: (id: string) =>
    request<{ deleted: boolean; id: string }>(`/api/artworks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  reorderArtworks: (orderedIds: string[]) =>
    request<{ artworks: Artwork[] }>('/api/artworks/reorder', {
      method: 'POST',
      body: JSON.stringify({ orderedIds }),
    }),

  listPhotos: () => request<{ photos: UploadedPhoto[] }>('/api/photos'),

  deletePhoto: (id: string) =>
    request<{ deleted: boolean; id: string }>(`/api/photos/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  uploadFiles: (files: File[]) => {
    const form = new FormData();
    for (const file of files) {
      form.append('files', file);
    }
    return request<{ files: UploadedPhoto[] }>('/api/upload', {
      method: 'POST',
      body: form,
    });
  },

  uploadDataUrl: (dataUrl: string, name: string) =>
    request<{ url: string; filename: string; name: string; size: number; mimeType: string }>(
      '/api/upload/dataurl',
      {
        method: 'POST',
        body: JSON.stringify({ dataUrl, name }),
      }
    ),

  getSettings: () => request<{ settings: StudioSettings }>('/api/settings'),

  updateSettings: (patch: Partial<StudioSettings>) =>
    request<{ settings: StudioSettings }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  uploadAudio: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ url: string; name: string; size: number; settings: StudioSettings }>(
      '/api/upload/audio',
      {
        method: 'POST',
        body: form,
      }
    );
  },

  deleteAudio: () =>
    request<{ deleted: boolean; settings: StudioSettings }>('/api/settings/audio', {
      method: 'DELETE',
    }),

  requestAiAnimation: (payload: { imageUrl: string; animationMode: string; speed: number }) =>
    request<{ configured: boolean; mode: string; message?: string; error?: string; result?: unknown }>(
      '/api/animate/ai',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
};

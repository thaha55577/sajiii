import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  FileText,
  FolderKanban,
  Globe,
  ImagePlus,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Music,
  Pencil,
  Plus,
  Search,
  Settings as SettingsIcon,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import {
  ASCII_STYLE_META,
  DEFAULT_ANIMATION_SETTINGS,
  DEFAULT_ASCII_SETTINGS,
  DEFAULT_TEXT_SETTINGS,
  type Artwork,
  type AsciiStyleId,
  type StudioSettings,
  type StudioStats,
  type UploadedPhoto,
} from '../types/artwork';
import { ArtworkCreator } from '../components/ArtworkCreator';
import { ArtworkViewerModal } from '../components/ArtworkViewerModal';
import {
  generateAsciiFromImage,
  loadImageElement,
  renderAsciiToPngDataUrl,
} from '../engine/asciiEngine';
import { detectEyeRegions } from '../engine/eyeDetector';

type AdminSection =
  | 'dashboard'
  | 'create'
  | 'upload'
  | 'projects'
  | 'published'
  | 'drafts'
  | 'settings';

interface AdminDashboardProps {
  aiAnimationConfigured: boolean;
  onOpenUserPreview: () => void;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'create', label: 'Create New Artwork', icon: Plus },
  { id: 'upload', label: 'Upload Photos', icon: Upload },
  { id: 'projects', label: 'My Projects', icon: FolderKanban },
  { id: 'published', label: 'Published Artworks', icon: Globe },
  { id: 'drafts', label: 'Drafts', icon: FileText },
  { id: 'settings', label: 'Audio & Settings', icon: SettingsIcon },
];

export function AdminDashboard({
  aiAnimationConfigured,
  onOpenUserPreview,
  onLogout,
}: AdminDashboardProps) {
  const [section, setSection] = useState<AdminSection>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [stats, setStats] = useState<StudioStats>({
    totalUploadedPhotos: 0,
    totalGeneratedArtworks: 0,
    publishedArtworks: 0,
    draftProjects: 0,
  });
  const [artworks, setArtworks] = useState<Artwork[]>([]);
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [settings, setSettings] = useState<StudioSettings>({
    studioName: 'SAJIIII',
    tagline: 'FOR YOU SAJII',
    galleryHeading: 'A World Beyond Ordinary Images',
    gallerySubtitle: 'Every image holds a story. Every eye holds a thousand emotions.',
    defaultAsciiStyle: 'classic',
    defaultShowOriginal: true,
    allowDownloadInUserPortal: false,
    watermarkText: 'SAJIIII',
  });

  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingArtwork, setEditingArtwork] = useState<Artwork | null>(null);
  const [preselectedPhotoUrl, setPreselectedPhotoUrl] = useState<string | null>(null);
  const [previewArtwork, setPreviewArtwork] = useState<Artwork | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Artwork | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [batchProcessing, setBatchProcessing] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [audioMsg, setAudioMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const deleteDialogRef = useRef<HTMLDialogElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3400);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [statsRes, artRes, photoRes, setRes] = await Promise.all([
        api.getStats(),
        api.listArtworks('all'),
        api.listPhotos(),
        api.getSettings(),
      ]);
      setStats(statsRes);
      setArtworks(artRes.artworks);
      setPhotos(photoRes.photos);
      setSettings((prev) => ({ ...prev, ...setRes.settings }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to refresh studio data.');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    const dialog = deleteDialogRef.current;
    if (!dialog) return;
    if (deleteTarget) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [deleteTarget]);

  const handleTogglePublish = async (art: Artwork) => {
    try {
      const next = !art.isPublished;
      await api.updateArtwork(art.id, { isPublished: next });
      await refreshAll();
      showToast(
        next ? `"${art.title}" published to User Portal.` : `"${art.title}" moved to Drafts.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update publishing status.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await api.deleteArtwork(target.id);
      await refreshAll();
      showToast(`Deleted "${target.title}".`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete artwork.');
    }
  };

  const handleReorder = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= artworks.length) return;
    const copy = [...artworks];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    setArtworks(copy);
    try {
      await api.reorderArtworks(copy.map((a) => a.id));
      await refreshAll();
    } catch {
      await refreshAll();
    }
  };

  const processUploadFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setUploadingPhotos(true);
    setUploadMsg(null);
    try {
      const res = await api.uploadFiles(files);
      await refreshAll();
      const msg = `Uploaded ${res.files.length} ${res.files.length === 1 ? 'photo' : 'photos'}!`;
      setUploadMsg({ type: 'ok', text: msg });
      showToast(msg);
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Upload failed.';
      const msg = raw.toLowerCase().includes('permission')
        ? `${raw} — Publish the updated firestore.rules in Firebase Console → Firestore Database → Rules.`
        : raw;
      setUploadMsg({ type: 'err', text: msg });
      showToast(msg);
    } finally {
      setUploadingPhotos(false);
    }
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files || []);
    processUploadFiles(list);
    if (uploadInputRef.current) uploadInputRef.current.value = '';
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const list = Array.from(e.dataTransfer.files || []).filter((f) =>
      f.type.startsWith('image/')
    );
    processUploadFiles(list);
  };

  const handleBatchGenerateDrafts = async () => {
    const unused = photos.filter(
      (p) => !artworks.some((a) => a.originalImageUrl === p.url)
    );
    if (unused.length === 0) {
      showToast('All uploaded photos already have artworks.');
      return;
    }
    const style: AsciiStyleId = settings.defaultAsciiStyle || 'dotted';
    const meta = ASCII_STYLE_META.find((s) => s.id === style);
    for (let i = 0; i < unused.length; i++) {
      const p = unused[i];
      setBatchProcessing(`Generating ${i + 1} / ${unused.length}: ${p.originalName}`);
      try {
        const img = await loadImageElement(p.url);
        const eyes = await detectEyeRegions(img, true);
        const asciiSettings = {
          ...DEFAULT_ASCII_SETTINGS,
          backgroundColor: meta?.defaultBg || '#05050a',
          foregroundColor: meta?.defaultFg || '#ece9ff',
        };
        const grid = generateAsciiFromImage(img, style, asciiSettings, eyes);
        const dataUrl = renderAsciiToPngDataUrl(grid.asciiText, style, asciiSettings, eyes);
        const rendered = await api.uploadDataUrl(dataUrl, `${p.originalName}-ascii.png`);
        const cleanTitle = p.originalName
          .replace(/\.[^.]+$/, '')
          .replace(/[-_]+/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());
        await api.createArtwork({
          title: cleanTitle || `Untitled Gaze ${i + 1}`,
          message: 'Every image holds a story. Every eye holds a thousand emotions.',
          originalImageUrl: p.url,
          generatedImageUrl: rendered.url,
          asciiText: grid.asciiText,
          asciiStyle: style,
          asciiSettings,
          animationSettings: DEFAULT_ANIMATION_SETTINGS,
          textSettings: DEFAULT_TEXT_SETTINGS,
          eyeRegion: eyes,
          showOriginalToUser: settings.defaultShowOriginal ?? true,
          isPublished: false,
        });
      } catch (err) {
        console.error('Batch item failed:', p.originalName, err);
      }
    }
    setBatchProcessing(null);
    await refreshAll();
    setSection('drafts');
    showToast(`Generated ${unused.length} ASCII draft artworks.`);
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await api.updateSettings(settings);
      setSettings(res.settings);
      showToast('Studio settings saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const filteredArtworks = artworks.filter((a) => {
    if (section === 'published' && !a.isPublished) return false;
    if (section === 'drafts' && a.isPublished) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      a.title.toLowerCase().includes(q) ||
      a.message.toLowerCase().includes(q) ||
      a.asciiStyle.toLowerCase().includes(q)
    );
  });

  const navigate = (next: AdminSection) => {
    if (next !== 'create') {
      setEditingArtwork(null);
      setPreselectedPhotoUrl(null);
    }
    setSection(next);
    setMobileNavOpen(false);
  };

  const SidebarBody = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between px-2 pt-1">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-violet-400/35 bg-violet-500/15 shadow-[0_0_20px_rgba(139,92,246,0.22)]">
              <Eye className="h-4.5 w-4.5 text-violet-200" />
            </div>
            <div>
              <div className="font-display text-sm font-semibold tracking-[0.18em] text-white">
                {settings.studioName}
              </div>
              <div className="font-mono-ascii text-[9px] uppercase tracking-widest text-violet-300/80">
                Admin Studio
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden rounded-lg p-1 text-zinc-400 hover:text-white"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Admin navigation" className="space-y-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = section === id;
            const badge =
              id === 'published'
                ? stats.publishedArtworks
                : id === 'drafts'
                  ? stats.draftProjects
                  : id === 'projects'
                    ? stats.totalGeneratedArtworks
                    : null;
            return (
              <button
                key={id}
                type="button"
                onClick={() => navigate(id)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs sm:text-[13px] font-medium transition ${
                  active
                    ? 'bg-gradient-to-r from-violet-500/25 to-sky-500/12 text-white border border-violet-400/35 shadow-[0_4px_20px_rgba(124,58,237,0.16)]'
                    : 'text-zinc-400 border border-transparent hover:bg-white/5 hover:text-zinc-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`h-4 w-4 ${active ? 'text-violet-300' : ''}`} />
                  <span>{label}</span>
                </span>
                {badge !== null && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono-ascii text-[10px] ${
                      active ? 'bg-violet-500/30 text-violet-100' : 'bg-white/6 text-zinc-500'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-2 border-t border-white/10 pt-4">
        <button
          type="button"
          onClick={onOpenUserPreview}
          className="flex w-full items-center gap-2.5 rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 py-2 text-xs font-medium text-sky-200 transition hover:bg-sky-500/20"
        >
          <Sparkles className="h-4 w-4" />
          <span>View User Portal</span>
        </button>

        <button
          type="button"
          onClick={onLogout}
          className="flex w-full items-center gap-2.5 rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2 text-xs font-medium text-zinc-400 transition hover:border-rose-400/40 hover:bg-rose-500/12 hover:text-rose-200"
        >
          <LogOut className="h-4 w-4" />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-[#050508] studio-backdrop text-zinc-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-white/8 bg-[#07070c]/90 backdrop-blur-xl sticky top-0 h-dvh">
        {SidebarBody}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 w-68 max-w-[82vw] bg-[#08080e] border-r border-white/10 h-full">
            {SidebarBody}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile Top Bar */}
        <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between border-b border-white/8 bg-[#050508]/85 px-4 h-14 backdrop-blur-xl">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="rounded-lg border border-white/10 bg-white/5 p-2 text-zinc-200"
            aria-label="Open navigation menu"
          >
            <Menu className="h-4 w-4" />
          </button>
          <span className="font-display text-sm tracking-[0.2em] font-semibold">
            {settings.studioName}
          </span>
          <button
            type="button"
            onClick={onOpenUserPreview}
            className="rounded-lg border border-sky-400/30 bg-sky-500/10 p-2 text-sky-200"
            aria-label="Open user portal"
          >
            <Globe className="h-4 w-4" />
          </button>
        </header>

        <main className="flex-1 p-5 sm:p-7 lg:p-9 max-w-[1440px] w-full mx-auto">
          {loading ? (
            <div className="flex min-h-[50vh] items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-violet-400" />
            </div>
          ) : section === 'dashboard' ? (
            <div className="space-y-8">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <span className="font-mono-ascii text-[11px] uppercase tracking-[0.2em] text-violet-300">
                    Creative Control Room
                  </span>
                  <div className="font-display text-2xl sm:text-3xl font-semibold text-white">
                    Welcome back to {settings.studioName}
                  </div>
                  {settings.screenMessage && settings.screenMessage.trim() && (
                    <div className="mt-3 rounded-xl border border-pink-200/20 bg-pink-500/[0.06] px-4 py-3 text-sm font-cormorant italic text-lg text-pink-100 whitespace-pre-wrap">
                      {settings.screenMessage}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingArtwork(null);
                    setPreselectedPhotoUrl(null);
                    setSection('create');
                  }}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 via-indigo-500 to-sky-500 px-4 py-2.5 text-sm font-medium text-white shadow-[0_8px_28px_rgba(124,58,237,0.35)] hover:brightness-110 transition"
                >
                  <Plus className="h-4 w-4" />
                  <span>Create New Artwork</span>
                </button>
              </div>

              {/* 4 Statistics Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  {
                    label: 'Total Uploaded Photos',
                    value: stats.totalUploadedPhotos,
                    icon: ImagePlus,
                    accent: 'text-sky-300 border-sky-400/25 bg-sky-500/10',
                  },
                  {
                    label: 'Total Generated Artworks',
                    value: stats.totalGeneratedArtworks,
                    icon: Sparkles,
                    accent: 'text-violet-300 border-violet-400/25 bg-violet-500/10',
                  },
                  {
                    label: 'Published Artworks',
                    value: stats.publishedArtworks,
                    icon: Globe,
                    accent: 'text-emerald-300 border-emerald-400/25 bg-emerald-500/10',
                  },
                  {
                    label: 'Draft Projects',
                    value: stats.draftProjects,
                    icon: FileText,
                    accent: 'text-amber-300 border-amber-400/25 bg-amber-500/10',
                  },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="glass-panel rounded-2xl p-5 space-y-3"
                  >
                    <div
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border ${stat.accent}`}
                    >
                      <stat.icon className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="font-display text-3xl font-semibold text-white">
                        {stat.value}
                      </div>
                      <div className="mt-0.5 text-xs text-zinc-400">{stat.label}</div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Recent Artworks */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-medium text-white">Recent Artworks</h2>
                  <button
                    type="button"
                    onClick={() => navigate('projects')}
                    className="text-xs font-mono-ascii text-violet-300 hover:text-white"
                  >
                    View all →
                  </button>
                </div>

                {artworks.length === 0 ? (
                  <div className="glass-panel rounded-3xl p-12 text-center">
                    <Eye className="mx-auto h-9 w-9 text-violet-400/60" />
                    <p className="mt-3 text-sm text-zinc-400">
                      No artworks yet. Upload a photograph to craft your first ASCII eye portrait.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                    {artworks.slice(0, 6).map((art) => (
                      <ArtworkAdminCard
                        key={art.id}
                        artwork={art}
                        onPreview={() => setPreviewArtwork(art)}
                        onEdit={() => {
                          setEditingArtwork(art);
                          setSection('create');
                        }}
                        onTogglePublish={() => handleTogglePublish(art)}
                        onDelete={() => setDeleteTarget(art)}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : section === 'create' ? (
            <ArtworkCreator
              editingArtwork={editingArtwork}
              initialPhotoUrl={preselectedPhotoUrl}
              aiAnimationConfigured={aiAnimationConfigured}
              onSaved={async (_saved, published) => {
                await refreshAll();
                showToast(
                  published
                    ? 'Artwork published live to User Portal!'
                    : 'Artwork saved privately to Drafts.'
                );
                setEditingArtwork(null);
                setPreselectedPhotoUrl(null);
                setSection(published ? 'published' : 'drafts');
              }}
              onCancelEdit={() => navigate('projects')}
            />
          ) : section === 'upload' ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
                <div>
                  <span className="font-mono-ascii text-[11px] uppercase tracking-[0.2em] text-sky-300">
                    Multi-Photo Library
                  </span>
                  <h2 className="mt-1 font-display text-2xl font-semibold text-white">
                    Upload Photographs
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={Boolean(batchProcessing) || photos.length === 0}
                  onClick={handleBatchGenerateDrafts}
                  className="inline-flex items-center gap-2 rounded-xl border border-violet-400/40 bg-violet-500/18 px-4 py-2 text-xs sm:text-sm font-medium text-violet-100 hover:bg-violet-500/28 disabled:opacity-50"
                >
                  {batchProcessing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  <span>{batchProcessing || 'Batch Convert Unused to Drafts'}</span>
                </button>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => uploadInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') uploadInputRef.current?.click();
                }}
                className={`glass-panel cursor-pointer rounded-3xl border-2 border-dashed p-12 text-center transition ${
                  dragActive
                    ? 'border-violet-400 bg-violet-500/12'
                    : 'border-white/15 hover:border-violet-400/50'
                }`}
              >
                {uploadingPhotos ? (
                  <Loader2 className="mx-auto h-9 w-9 animate-spin text-violet-300" />
                ) : (
                  <Upload className="mx-auto h-9 w-9 text-violet-300" />
                )}
                <h3 className="mt-4 font-display text-lg text-white">
                  Drop 1, 5, 10 or more photographs here
                </h3>
                <p className="mt-1.5 text-xs text-zinc-400">
                  JPEG, PNG, WEBP, GIF — stored securely in Cloud Firestore (up to 20 MB each).
                </p>
                <input
                  ref={uploadInputRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={handleFileInput}
                  className="sr-only"
                />
              </div>

              {uploadMsg && (
                <div
                  role={uploadMsg.type === 'err' ? 'alert' : 'status'}
                  className={`rounded-2xl border px-4 py-3 text-xs leading-relaxed ${
                    uploadMsg.type === 'ok'
                      ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-200'
                      : 'border-rose-500/40 bg-rose-500/12 text-rose-200'
                  }`}
                >
                  {uploadMsg.text}
                </div>
              )}

              {photos.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                  {photos.map((photo) => (
                    <div
                      key={photo.id}
                      className="glass-panel group overflow-hidden rounded-2xl flex flex-col"
                    >
                      <div className="relative aspect-[4/3] bg-black overflow-hidden">
                        <img
                          src={photo.url}
                          alt={photo.originalName}
                          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                      </div>
                      <div className="p-3 space-y-2 flex-1 flex flex-col">
                        <p className="truncate text-xs font-medium text-zinc-200">
                          {photo.originalName}
                        </p>
                        <p className="font-mono-ascii text-[10px] text-zinc-500">
                          {(photo.size / 1024).toFixed(0)} KB
                        </p>
                        <div className="mt-auto pt-1 flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingArtwork(null);
                              setPreselectedPhotoUrl(photo.url);
                              setSection('create');
                            }}
                            className="flex-1 rounded-lg border border-violet-400/35 bg-violet-500/15 py-1 text-[11px] text-violet-100 hover:bg-violet-500/25"
                          >
                            Create ASCII
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await api.deletePhoto(photo.id);
                              await refreshAll();
                              showToast('Photo removed from library.');
                            }}
                            className="rounded-lg border border-white/10 bg-white/5 p-1 text-zinc-400 hover:border-rose-400/40 hover:text-rose-200"
                            title="Delete photo"
                            aria-label={`Delete ${photo.originalName}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : section === 'settings' ? (
            <div className="max-w-2xl space-y-6">
              <div className="border-b border-white/10 pb-5">
                <span className="font-mono-ascii text-[11px] uppercase tracking-[0.2em] text-violet-300">
                  Configuration
                </span>
                <h2 className="mt-1 font-display text-2xl font-semibold text-white">
                  Studio Settings
                </h2>
              </div>

              <div className="glass-panel rounded-2xl p-6 space-y-5">
                <div>
                  <label className="mb-1 block font-mono-ascii text-[10px] uppercase tracking-widest text-zinc-400">
                    Studio Name
                  </label>
                  <input
                    type="text"
                    value={settings.studioName}
                    onChange={(e) => setSettings((s) => ({ ...s, studioName: e.target.value }))}
                    className="w-full rounded-xl border border-white/12 bg-black/50 px-3.5 py-2.5 text-sm text-white focus:border-violet-400/70 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-mono-ascii text-[10px] uppercase tracking-widest text-zinc-400">
                    Tagline
                  </label>
                  <input
                    type="text"
                    value={settings.tagline}
                    onChange={(e) => setSettings((s) => ({ ...s, tagline: e.target.value }))}
                    className="w-full rounded-xl border border-white/12 bg-black/50 px-3.5 py-2.5 text-sm text-white focus:border-violet-400/70 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-mono-ascii text-[10px] uppercase tracking-widest text-pink-200/90">
                    On-Screen Message (Visible in Admin & User Portal)
                  </label>
                  <textarea
                    rows={3}
                    value={settings.screenMessage || ''}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, screenMessage: e.target.value }))
                    }
                    placeholder="Write any special message to show on screen in both Admin & User portals..."
                    className="w-full rounded-xl border border-pink-200/25 bg-black/55 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-pink-300/60 focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Click <strong className="text-zinc-300">Save Settings</strong> below to display this text immediately on both screens.
                  </p>
                </div>

                <div>
                  <label className="mb-1 block font-mono-ascii text-[10px] uppercase tracking-widest text-zinc-400">
                    User Gallery Heading
                  </label>
                  <input
                    type="text"
                    value={settings.galleryHeading}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, galleryHeading: e.target.value }))
                    }
                    className="w-full rounded-xl border border-white/12 bg-black/50 px-3.5 py-2.5 text-sm text-white focus:border-violet-400/70 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-mono-ascii text-[10px] uppercase tracking-widest text-zinc-400">
                    User Gallery Subtitle
                  </label>
                  <textarea
                    rows={2}
                    value={settings.gallerySubtitle}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, gallerySubtitle: e.target.value }))
                    }
                    className="w-full rounded-xl border border-white/12 bg-black/50 px-3.5 py-2.5 text-sm text-white focus:border-violet-400/70 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-mono-ascii text-[10px] uppercase tracking-widest text-zinc-400">
                    Default ASCII Style (for Batch Convert)
                  </label>
                  <select
                    value={settings.defaultAsciiStyle || 'dotted'}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        defaultAsciiStyle: e.target.value as AsciiStyleId,
                      }))
                    }
                    className="w-full rounded-xl border border-white/12 bg-black/60 px-3.5 py-2.5 text-sm text-white focus:border-violet-400/70 focus:outline-none"
                  >
                    {ASCII_STYLE_META.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer pt-1">
                  <span>Show original photograph toggle to users by default</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.defaultShowOriginal)}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, defaultShowOriginal: e.target.checked }))
                    }
                    className="h-4 w-4 accent-violet-500"
                  />
                </label>

                <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                  <span>Allow users to download generated PNG artwork</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.allowDownloadInUserPortal)}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, allowDownloadInUserPortal: e.target.checked }))
                    }
                    className="h-4 w-4 accent-violet-500"
                  />
                </label>

                <div className="rounded-xl border border-white/12 bg-black/50 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Music className="h-4 w-4 text-pink-200" />
                      <div>
                        <div className="text-sm font-medium text-white">
                          Background Audio (User Portal)
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          Starts playing automatically right after user login
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={uploadingAudio}
                      onClick={() => audioInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-pink-300/35 bg-pink-500/15 px-3 py-1.5 text-xs font-medium text-pink-100 hover:bg-pink-500/25 disabled:opacity-50"
                    >
                      {uploadingAudio ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      <span>{settings.backgroundAudioUrl ? 'Replace Audio' : 'Upload Audio'}</span>
                    </button>
                    <input
                      ref={audioInputRef}
                      type="file"
                      accept="audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/mp4,audio/x-m4a,audio/aac,audio/flac,.mp3,.wav,.m4a,.ogg,.aac,.flac"
                      className="sr-only"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setUploadingAudio(true);
                        setAudioMsg(null);
                        try {
                          const res = await api.uploadAudio(file);
                          setSettings((s) => ({ ...s, ...res.settings }));
                          setAudioMsg({ type: 'ok', text: `Uploaded "${res.name}" — ready for User Portal!` });
                          showToast(`Uploaded audio: ${res.name}`);
                        } catch (err) {
                          const msg = err instanceof Error ? err.message : 'Audio upload failed.';
                          setAudioMsg({ type: 'err', text: msg });
                          showToast(msg);
                        } finally {
                          setUploadingAudio(false);
                          if (audioInputRef.current) audioInputRef.current.value = '';
                        }
                      }}
                    />
                  </div>

                  {settings.backgroundAudioUrl ? (
                    <div className="space-y-3 pt-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-mono-ascii text-zinc-200">
                          {settings.backgroundAudioName || 'Uploaded Track'}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await api.deleteAudio();
                              setSettings((s) => ({ ...s, ...res.settings }));
                              showToast('Background audio removed.');
                            } catch (err) {
                              showToast(err instanceof Error ? err.message : 'Could not remove audio.');
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-zinc-400 hover:border-rose-400/40 hover:text-rose-200"
                        >
                          <Trash2 className="h-3 w-3" />
                          Remove
                        </button>
                      </div>

                      <audio
                        controls
                        src={settings.backgroundAudioUrl}
                        className="w-full h-9"
                        preload="metadata"
                      />

                      <div className="space-y-2 pt-1">
                        <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                          <span>Enable auto-play after user login</span>
                          <input
                            type="checkbox"
                            checked={settings.backgroundAudioEnabled !== false}
                            onChange={(e) =>
                              setSettings((s) => ({ ...s, backgroundAudioEnabled: e.target.checked }))
                            }
                            className="h-4 w-4 accent-pink-400"
                          />
                        </label>

                        <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                          <span>Loop audio continuously</span>
                          <input
                            type="checkbox"
                            checked={settings.backgroundAudioLoop !== false}
                            onChange={(e) =>
                              setSettings((s) => ({ ...s, backgroundAudioLoop: e.target.checked }))
                            }
                            className="h-4 w-4 accent-pink-400"
                          />
                        </label>

                        <div className="space-y-1 pt-1">
                          <div className="flex items-center justify-between text-xs text-zinc-300">
                            <span className="inline-flex items-center gap-1.5">
                              <Volume2 className="h-3.5 w-3.5 text-pink-200" />
                              Default Volume
                            </span>
                            <span className="font-mono-ascii text-[11px] text-pink-200">
                              {Math.round((settings.backgroundAudioVolume ?? 0.7) * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            className="studio-range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={settings.backgroundAudioVolume ?? 0.7}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                backgroundAudioVolume: Number(e.target.value),
                              }))
                            }
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500">
                      No audio uploaded yet. Supports MP3, WAV, M4A, OGG, AAC, and FLAC (max 25 MB).
                    </p>
                  )}

                  {audioMsg && (
                    <div
                      role={audioMsg.type === 'err' ? 'alert' : 'status'}
                      className={`rounded-lg border px-3 py-2 text-xs ${
                        audioMsg.type === 'ok'
                          ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-200'
                          : 'border-rose-500/40 bg-rose-500/12 text-rose-200'
                      }`}
                    >
                      {audioMsg.text}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-white/10 bg-black/40 p-4 text-xs space-y-1.5">
                  <div className="font-mono-ascii text-[10px] uppercase tracking-widest text-zinc-400">
                    External AI Animation API
                  </div>
                  <p className="text-zinc-300">
                    {aiAnimationConfigured
                      ? 'Configured and active via server environment variables.'
                      : 'Not configured. Running built-in local ASCII eye animation fallback.'}
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    To enable realistic video animation, set AI_ANIMATION_API_URL and AI_ANIMATION_API_KEY in .env and restart the server.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={handleSaveSettings}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-sky-500 px-5 py-2.5 text-sm font-medium text-white shadow-lg hover:brightness-110 disabled:opacity-50"
                >
                  {savingSettings && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>Save Settings</span>
                </button>
              </div>
            </div>
          ) : (
            /* My Projects / Published / Drafts list */
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
                <div>
                  <span className="font-mono-ascii text-[11px] uppercase tracking-[0.2em] text-violet-300">
                    {section === 'published'
                      ? 'Live in User Portal'
                      : section === 'drafts'
                        ? 'Private Studio Drafts'
                        : 'All Studio Projects'}
                  </span>
                  <h2 className="mt-1 font-display text-2xl font-semibold text-white">
                    {section === 'published'
                      ? 'Published Artworks'
                      : section === 'drafts'
                        ? 'Drafts'
                        : 'My Projects'}
                  </h2>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search title, style..."
                    className="w-full rounded-xl border border-white/12 bg-black/50 py-2 pl-9 pr-3 text-xs text-white placeholder-zinc-500 focus:border-violet-400/70 focus:outline-none"
                  />
                </div>
              </div>

              {filteredArtworks.length === 0 ? (
                <div className="glass-panel rounded-3xl p-14 text-center space-y-3">
                  <FolderKanban className="mx-auto h-9 w-9 text-zinc-600" />
                  <p className="text-sm text-zinc-400">
                    No artworks found in this view.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('create')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-violet-400/40 bg-violet-500/15 px-4 py-2 text-xs text-violet-100 hover:bg-violet-500/25"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Create New Artwork</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                  {filteredArtworks.map((art) => {
                    const globalIdx = artworks.findIndex((a) => a.id === art.id);
                    return (
                      <ArtworkAdminCard
                        key={art.id}
                        artwork={art}
                        onPreview={() => setPreviewArtwork(art)}
                        onEdit={() => {
                          setEditingArtwork(art);
                          setSection('create');
                        }}
                        onTogglePublish={() => handleTogglePublish(art)}
                        onDelete={() => setDeleteTarget(art)}
                        onMoveUp={
                          section === 'projects' && globalIdx > 0
                            ? () => handleReorder(globalIdx, -1)
                            : undefined
                        }
                        onMoveDown={
                          section === 'projects' && globalIdx < artworks.length - 1
                            ? () => handleReorder(globalIdx, 1)
                            : undefined
                        }
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-2xl border border-violet-400/35 bg-[#0e0e19]/95 px-4 py-3 text-xs text-white shadow-2xl backdrop-blur-xl"
        >
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Preview Modal */}
      <ArtworkViewerModal
        artwork={previewArtwork}
        onClose={() => setPreviewArtwork(null)}
        allowDownload
      />

      {/* Native Accessible Delete Confirmation <dialog> */}
      <dialog
        ref={deleteDialogRef}
        aria-labelledby="delete-artwork-title"
        onClose={() => {
          if (deleteDialogRef.current) deleteDialogRef.current.returnValue = '';
          setDeleteTarget(null);
        }}
        className="w-full max-w-md"
      >
        {deleteTarget && (
          <div className="glass-panel rounded-3xl p-6 space-y-5 border border-white/15">
            <div>
              <h1 id="delete-artwork-title" className="font-display text-lg font-semibold text-white">
                Delete artwork?
              </h1>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                Permanently remove <strong className="text-white">{deleteTarget.title}</strong>? This cannot be undone and it will disappear from the user portal immediately.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                autoFocus
                onClick={() => deleteDialogRef.current?.close()}
                className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs text-zinc-200 hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-medium text-white hover:bg-rose-500"
              >
                Delete Artwork
              </button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}

function ArtworkAdminCard({
  artwork,
  onPreview,
  onEdit,
  onTogglePublish,
  onDelete,
  onMoveUp,
  onMoveDown,
}: {
  artwork: Artwork;
  onPreview: () => void;
  onEdit: () => void;
  onTogglePublish: () => void;
  onDelete: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const styleMeta = ASCII_STYLE_META.find((s) => s.id === artwork.asciiStyle);

  return (
    <article className="glass-panel glow-border flex flex-col overflow-hidden rounded-2xl">
      <button
        type="button"
        onClick={onPreview}
        className="relative aspect-[4/3] w-full overflow-hidden bg-black text-left"
      >
        {artwork.generatedImageUrl ? (
          <img
            src={artwork.generatedImageUrl}
            alt={artwork.title}
            className="h-full w-full object-cover transition-transform duration-500 hover:scale-[1.03]"
          />
        ) : (
          <pre className="h-full w-full overflow-hidden p-3 font-mono-ascii text-[4.5px] leading-[1.05] text-violet-100">
            {artwork.asciiText}
          </pre>
        )}
        <span
          className={`absolute left-3 top-3 rounded-full border px-2.5 py-0.5 font-mono-ascii text-[10px] backdrop-blur-md ${
            artwork.isPublished
              ? 'border-emerald-400/40 bg-emerald-950/75 text-emerald-200'
              : 'border-amber-400/40 bg-amber-950/75 text-amber-200'
          }`}
        >
          {artwork.isPublished ? 'Published' : 'Draft'}
        </span>
      </button>

      <div className="flex flex-1 flex-col p-4 space-y-3">
        <div>
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-display text-sm font-medium text-white line-clamp-1">
              {artwork.title}
            </h3>
            <span className="shrink-0 font-mono-ascii text-[10px] text-violet-300/80">
              {styleMeta?.name || artwork.asciiStyle}
            </span>
          </div>
          {artwork.message && (
            <p className="mt-1 line-clamp-2 text-xs text-zinc-400 italic font-cormorant text-[15px]">
              &ldquo;{artwork.message}&rdquo;
            </p>
          )}
        </div>

        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-3">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onPreview}
              className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-300 hover:border-sky-400/40 hover:text-white"
              title="Preview"
              aria-label={`Preview ${artwork.title}`}
            >
              <Eye className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onEdit}
              className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-300 hover:border-violet-400/40 hover:text-white"
              title="Edit"
              aria-label={`Edit ${artwork.title}`}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            {onMoveUp && (
              <button
                type="button"
                onClick={onMoveUp}
                className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-300 hover:text-white"
                title="Move earlier in gallery"
                aria-label="Move earlier"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
            )}
            {onMoveDown && (
              <button
                type="button"
                onClick={onMoveDown}
                className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-300 hover:text-white"
                title="Move later in gallery"
                aria-label="Move later"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onDelete}
              className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-400 hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-200"
              title="Delete"
              aria-label={`Delete ${artwork.title}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onTogglePublish}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
              artwork.isPublished
                ? 'border-amber-400/35 bg-amber-500/12 text-amber-200 hover:bg-amber-500/20'
                : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
            }`}
          >
            {artwork.isPublished ? 'Unpublish' : 'Publish'}
          </button>
        </div>
      </div>
    </article>
  );
}

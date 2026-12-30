import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  Copy,
  Eye,
  Layers,
  Loader2,
  Palette,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  Type,
  Upload,
  Wand2,
} from 'lucide-react';
import { api } from '../services/api';
import {
  ANIMATION_MODES,
  ASCII_STYLE_META,
  DEFAULT_ANIMATION_SETTINGS,
  DEFAULT_ASCII_SETTINGS,
  DEFAULT_TEXT_SETTINGS,
  type AnimationSettings,
  type Artwork,
  type ArtworkVariant,
  type AsciiSettings,
  type AsciiStyleId,
  type EyeRegionData,
  type TextSettings,
} from '../types/artwork';
import {
  generateAsciiFromImage,
  loadImageElement,
  renderAsciiToPngDataUrl,
  type AsciiGridResult,
} from '../engine/asciiEngine';
import { computeAutoEyeFraming, renderAtlasToPngDataUrl } from '../engine/asciiAtlasEngine';
import { defaultCenteredEyes, detectEyeRegions } from '../engine/eyeDetector';
import { AsciiAtlasCanvas } from './AsciiAtlasCanvas';
import { EyeCalibrator } from './EyeCalibrator';
import { EmotionalText } from './EmotionalText';

interface ArtworkCreatorProps {
  editingArtwork: Artwork | null;
  initialPhotoUrl?: string | null;
  aiAnimationConfigured: boolean;
  onSaved: (artwork: Artwork, published: boolean) => void;
  onCancelEdit: () => void;
}

const BG_PRESETS = [
  { label: 'Obsidian', value: '#05050a' },
  { label: 'Pure Black', value: '#000000' },
  { label: 'Charcoal', value: '#101018' },
  { label: 'Deep Indigo', value: '#07081a' },
  { label: 'Night Forest', value: '#020807' },
  { label: 'Velvet Plum', value: '#0f0614' },
];

const FG_PRESETS = [
  { label: 'Silver', value: '#ece9ff' },
  { label: 'Pure White', value: '#ffffff' },
  { label: 'Violet', value: '#c4b5fd' },
  { label: 'Ice Blue', value: '#bae6fd' },
  { label: 'Matrix', value: '#5ef2c0' },
  { label: 'Warm Gold', value: '#f6e1b9' },
];

export function ArtworkCreator({
  editingArtwork,
  initialPhotoUrl = null,
  aiAnimationConfigured,
  onSaved,
  onCancelEdit,
}: ArtworkCreatorProps) {
  const [title, setTitle] = useState(editingArtwork?.title || '');
  const [message, setMessage] = useState(editingArtwork?.message || '');
  const [originalImageUrl, setOriginalImageUrl] = useState(
    editingArtwork?.originalImageUrl || initialPhotoUrl || ''
  );
  const [asciiStyle, setAsciiStyle] = useState<AsciiStyleId>(
    editingArtwork?.asciiStyle || 'classic'
  );
  const [asciiSettings, setAsciiSettings] = useState<AsciiSettings>(
    editingArtwork?.asciiSettings
      ? { ...DEFAULT_ASCII_SETTINGS, ...editingArtwork.asciiSettings }
      : { ...DEFAULT_ASCII_SETTINGS }
  );
  const [animationSettings, setAnimationSettings] = useState<AnimationSettings>(
    editingArtwork?.animationSettings
      ? { ...DEFAULT_ANIMATION_SETTINGS, ...editingArtwork.animationSettings }
      : { ...DEFAULT_ANIMATION_SETTINGS }
  );
  const [textSettings, setTextSettings] = useState<TextSettings>(
    editingArtwork?.textSettings
      ? { ...DEFAULT_TEXT_SETTINGS, ...editingArtwork.textSettings }
      : { ...DEFAULT_TEXT_SETTINGS }
  );
  const [showOriginalToUser, setShowOriginalToUser] = useState(
    editingArtwork?.showOriginalToUser ?? true
  );
  const [eyeRegion, setEyeRegion] = useState<EyeRegionData>(
    editingArtwork?.eyeRegion || defaultCenteredEyes()
  );
  const [variants, setVariants] = useState<ArtworkVariant[]>(
    editingArtwork?.variants || []
  );

  // Batch uploaded queue (supports uploading 1, 5, 10+ photos at once!)
  const [batchQueue, setBatchQueue] = useState<Array<{ url: string; name: string }>>([]);

  const [sourceImg, setSourceImg] = useState<HTMLImageElement | null>(null);
  const [grid, setGrid] = useState<AsciiGridResult | null>(null);
  const [asciiText, setAsciiText] = useState(editingArtwork?.asciiText || '');
  const [originalVideoUrl, setOriginalVideoUrl] = useState(editingArtwork?.originalVideoUrl || '');
  const videoInputRef = useRef<HTMLInputElement>(null);

  const [uploading, setUploading] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [aiStatusMsg, setAiStatusMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'style' | 'eyes' | 'text'>('style');
  const [replayKey, setReplayKey] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Hydrate when switching editing artwork or preselected photo
  useEffect(() => {
    if (editingArtwork) {
      setTitle(editingArtwork.title);
      setMessage(editingArtwork.message);
      setOriginalImageUrl(editingArtwork.originalImageUrl);
      setAsciiStyle(editingArtwork.asciiStyle);
      setAsciiSettings({ ...DEFAULT_ASCII_SETTINGS, ...(editingArtwork.asciiSettings || {}) });
      setAnimationSettings({
        ...DEFAULT_ANIMATION_SETTINGS,
        ...(editingArtwork.animationSettings || {}),
      });
      setTextSettings({ ...DEFAULT_TEXT_SETTINGS, ...(editingArtwork.textSettings || {}) });
      setShowOriginalToUser(editingArtwork.showOriginalToUser ?? true);
      setEyeRegion(editingArtwork.eyeRegion || defaultCenteredEyes());
      setVariants(editingArtwork.variants || []);
      setAsciiText(editingArtwork.asciiText);
      setOriginalVideoUrl(editingArtwork.originalVideoUrl || '');
    } else if (initialPhotoUrl) {
      setOriginalImageUrl(initialPhotoUrl);
    }
  }, [editingArtwork, initialPhotoUrl]);

  // Load image element whenever originalImageUrl changes
  useEffect(() => {
    if (!originalImageUrl) {
      setSourceImg(null);
      return;
    }
    let cancelled = false;
    loadImageElement(originalImageUrl)
      .then(async (img) => {
        if (cancelled) return;
        setSourceImg(img);
        // Auto-detect eye regions only for newly selected photos
        if (!editingArtwork || editingArtwork.originalImageUrl !== originalImageUrl) {
          setDetecting(true);
          try {
            const detected = await detectEyeRegions(img);
            if (!cancelled) {
              setEyeRegion(detected);
              // Auto-frame macro Digital Eyes straight onto the detected left & right eyes!
              const framing = computeAutoEyeFraming(detected);
              setAsciiSettings((prev) => ({
                ...prev,
                zoom: framing.zoom,
                panX: framing.panX,
                panY: framing.panY,
              }));
            }
          } finally {
            if (!cancelled) setDetecting(false);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFeedback({ type: 'err', msg: 'Could not load the selected photograph.' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [originalImageUrl, editingArtwork]);

  // Real-time ASCII regeneration whenever image, style, settings, or calibrated eye region changes
  useEffect(() => {
    if (!sourceImg) return;
    const result = generateAsciiFromImage(sourceImg, asciiStyle, asciiSettings, eyeRegion);
    setGrid(result);
    setAsciiText(result.asciiText);
  }, [sourceImg, asciiStyle, asciiSettings, eyeRegion]);

  const handleStyleSelect = (nextStyle: AsciiStyleId) => {
    setAsciiStyle(nextStyle);
    const meta = ASCII_STYLE_META.find((s) => s.id === nextStyle);
    if (meta) {
      setAsciiSettings((prev) => ({
        ...prev,
        backgroundColor: meta.defaultBg,
        foregroundColor: meta.defaultFg,
      }));
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setUploading(true);
    setFeedback(null);
    try {
      const res = await api.uploadFiles(files);
      if (res.files.length > 0) {
        const added = res.files.map((f) => ({ url: f.url, name: f.originalName }));
        setBatchQueue((prev) => [...prev, ...added]);
        setOriginalImageUrl(res.files[0].url);
        if (!title.trim()) {
          setTitle(
            res.files[0].originalName
              .replace(/\.[^.]+$/, '')
              .replace(/[-_]+/g, ' ')
              .replace(/\b\w/g, (c) => c.toUpperCase())
          );
        }
        setFeedback({
          type: 'ok',
          msg: `Uploaded ${res.files.length} ${res.files.length === 1 ? 'photo' : 'photos'} securely.`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        msg:
          err instanceof Error && err.message.toLowerCase().includes('permission')
            ? `${err.message} — Publish the updated firestore.rules in Firebase Console → Firestore Database → Rules.`
            : err instanceof Error
              ? err.message
              : 'Upload failed.',
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRedetectEyes = async () => {
    if (!sourceImg) return;
    setDetecting(true);
    try {
      const detected = await detectEyeRegions(sourceImg, true);
      setEyeRegion(detected);
      const framing = computeAutoEyeFraming(detected);
      setAsciiSettings((prev) => ({
        ...prev,
        zoom: framing.zoom,
        panX: framing.panX,
        panY: framing.panY,
      }));
      setFeedback({ type: 'ok', msg: 'Eyes detected & macro-framed automatically.' });
    } finally {
      setDetecting(false);
    }
  };

  const handleRegenerateVariation = () => {
    setAsciiSettings((prev) => ({
      ...prev,
      variantSeed: prev.variantSeed + 1,
    }));
    setFeedback({
      type: 'ok',
      msg: `Generated fresh ASCII variation #${asciiSettings.variantSeed + 1}.`,
    });
  };

  const handleCaptureVariant = async () => {
    if (!asciiText) return;
    setSaving(true);
    try {
      const dataUrl = renderAsciiToPngDataUrl(asciiText, asciiStyle, asciiSettings, eyeRegion);
      const uploaded = await api.uploadDataUrl(
        dataUrl,
        `${title || 'artwork'}-variant-${variants.length + 1}.png`
      );
      const newVariant: ArtworkVariant = {
        id: crypto.randomUUID(),
        label: `Variation ${variants.length + 1} · ${
          ASCII_STYLE_META.find((s) => s.id === asciiStyle)?.name || asciiStyle
        }`,
        asciiStyle,
        asciiSettings: { ...asciiSettings },
        asciiText,
        generatedImageUrl: uploaded.url,
        createdAt: new Date().toISOString(),
      };
      setVariants((prev) => [...prev, newVariant]);
      setFeedback({ type: 'ok', msg: `Saved "${newVariant.label}" to this project.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Could not save variation.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestAiAnimation = async () => {
    setAiStatusMsg('Checking external AI animation service...');
    try {
      const res = await api.requestAiAnimation({
        imageUrl: originalImageUrl,
        animationMode: animationSettings.mode,
        speed: animationSettings.speed,
      });
      setAiStatusMsg(res.message || res.error || `Active engine: ${res.mode}`);
    } catch (err) {
      setAiStatusMsg(err instanceof Error ? err.message : 'Unable to reach AI hook.');
    }
  };

  const handlePersist = useCallback(
    async (publishNow: boolean) => {
      if (!originalImageUrl) {
        setFeedback({ type: 'err', msg: 'Please upload a photograph first.' });
        return;
      }
      if (!title.trim()) {
        setFeedback({ type: 'err', msg: 'Please enter a title for this artwork.' });
        return;
      }
      if (!asciiText.trim()) {
        setFeedback({ type: 'err', msg: 'ASCII artwork has not finished generating yet.' });
        return;
      }

      setSaving(true);
      setFeedback(null);
      try {
        // Render ultra-sharp PNG straight from the 6x8 pixel atlas (matching reference video!)
        let dataUrl = '';
        let savedAsciiText = asciiText;
        if (sourceImg) {
          const atlasOut = renderAtlasToPngDataUrl(sourceImg, asciiStyle, asciiSettings, eyeRegion);
          dataUrl = atlasOut.dataUrl;
          savedAsciiText = atlasOut.asciiText;
        } else {
          dataUrl = renderAsciiToPngDataUrl(asciiText, asciiStyle, asciiSettings, eyeRegion);
        }
        const uploadedPng = await api.uploadDataUrl(
          dataUrl,
          `${title.trim().replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`
        );

        const payload: Partial<Artwork> = {
          title: title.trim(),
          message: message.trim(),
          originalImageUrl,
          originalVideoUrl: originalVideoUrl || undefined,
          generatedImageUrl: uploadedPng.url,
          asciiText: savedAsciiText,
          asciiStyle,
          asciiSettings,
          animationSettings,
          textSettings,
          eyeRegion,
          variants,
          showOriginalToUser,
          isPublished: publishNow,
        };

        const result = editingArtwork
          ? await api.updateArtwork(editingArtwork.id, payload)
          : await api.createArtwork(payload);

        setFeedback({
          type: 'ok',
          msg: publishNow
            ? 'Published! This artwork is now live in the User Portal.'
            : 'Saved privately to Drafts.',
        });
        onSaved(result.artwork, publishNow);
      } catch (err) {
        setFeedback({
          type: 'err',
          msg: err instanceof Error ? err.message : 'Failed to save artwork.',
        });
      } finally {
        setSaving(false);
      }
    },
    [
      originalImageUrl,
      title,
      message,
      asciiText,
      asciiStyle,
      asciiSettings,
      animationSettings,
      textSettings,
      eyeRegion,
      variants,
      showOriginalToUser,
      originalVideoUrl,
      sourceImg,
      editingArtwork,
      onSaved,
    ]
  );

  return (
    <div className="space-y-6">
      {/* Studio Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <span className="font-mono-ascii text-[11px] uppercase tracking-[0.2em] text-violet-300">
            {editingArtwork ? 'Editing Artwork' : 'Photo-to-ASCII Studio'}
          </span>
          <h2 className="mt-1 font-display text-2xl font-semibold text-white">
            {editingArtwork ? editingArtwork.title : 'Create New Artwork'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {editingArtwork && (
            <button
              type="button"
              onClick={onCancelEdit}
              className="rounded-xl border border-white/12 bg-white/5 px-3.5 py-2 text-xs text-zinc-300 hover:bg-white/10"
            >
              Cancel Edit
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => handlePersist(false)}
            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs sm:text-sm font-medium text-zinc-100 transition hover:border-violet-400/50 hover:bg-violet-500/15 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            <span>Save Draft</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handlePersist(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 via-indigo-500 to-sky-500 px-5 py-2 text-xs sm:text-sm font-medium text-white shadow-[0_8px_28px_rgba(124,58,237,0.38)] transition hover:brightness-110 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span>{editingArtwork?.isPublished ? 'Update Live' : 'Publish Artwork'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs ${
            feedback.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/35 bg-rose-500/12 text-rose-200'
          }`}
        >
          {feedback.type === 'ok' && <CheckCircle2 className="h-4 w-4 shrink-0" />}
          <span>{feedback.msg}</span>
        </div>
      )}

      {/* Main Studio Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Controls (5 cols) */}
        <div className="xl:col-span-5 space-y-5">
          {/* Upload & Title Card */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-medium text-white flex items-center gap-2">
                <Upload className="h-4 w-4 text-violet-300" />
                <span>Photograph & Story</span>
              </h3>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-400/35 bg-violet-500/15 px-3 py-1 text-xs text-violet-100 hover:bg-violet-500/25 disabled:opacity-50"
              >
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                <span>Upload Photo(s)</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                onChange={handleFileUpload}
                className="sr-only"
              />
            </div>

            {batchQueue.length > 1 && (
              <div className="space-y-1.5">
                <p className="font-mono-ascii text-[10px] uppercase tracking-wider text-zinc-500">
                  Uploaded Batch ({batchQueue.length} photos) — click to switch
                </p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {batchQueue.map((item) => (
                    <button
                      key={item.url}
                      type="button"
                      onClick={() => setOriginalImageUrl(item.url)}
                      className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg border transition ${
                        originalImageUrl === item.url
                          ? 'border-violet-400 ring-2 ring-violet-500/30'
                          : 'border-white/10 opacity-65 hover:opacity-100'
                      }`}
                    >
                      <img src={item.url} alt={item.name} className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="art-title"
                className="mb-1 block font-mono-ascii text-[10px] uppercase tracking-widest text-zinc-400"
              >
                1. Artwork Title
              </label>
              <input
                id="art-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="In Every Frame, I See You"
                className="w-full rounded-xl border border-white/12 bg-black/50 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-violet-400/70 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="art-message"
                className="mb-1 block font-mono-ascii text-[10px] uppercase tracking-widest text-zinc-400"
              >
                2. Personal Message / Description
              </label>
              <textarea
                id="art-message"
                rows={3}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Some moments don't need words. Sometimes, even the eyes say everything."
                className="w-full resize-none rounded-xl border border-white/12 bg-black/50 px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-violet-400/70 focus:outline-none"
              />
            </div>

            <label className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-white/[0.02] px-3.5 py-2.5 text-xs text-zinc-300 cursor-pointer">
              <span>Allow users to toggle original photo in gallery</span>
              <input
                type="checkbox"
                checked={showOriginalToUser}
                onChange={(e) => setShowOriginalToUser(e.target.checked)}
                className="h-4 w-4 rounded accent-violet-500"
              />
            </label>
          </div>

          {/* Studio Parameter Tabs */}
          <div className="glass-panel rounded-2xl overflow-hidden">
            <div className="grid grid-cols-3 border-b border-white/10 bg-black/35 p-1">
              {(
                [
                  { id: 'style', label: 'ASCII Style', icon: Palette },
                  { id: 'eyes', label: 'Eye Motion', icon: Eye },
                  { id: 'text', label: 'Typography', icon: Type },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium transition ${
                    activeTab === id
                      ? 'bg-violet-500/25 text-white border border-violet-400/35'
                      : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="p-5 space-y-5">
              {activeTab === 'style' && (
                <>
                  {/* 7 ASCII Styles */}
                  <div>
                    <p className="mb-2 font-mono-ascii text-[10px] uppercase tracking-widest text-zinc-400">
                      ASCII Style Presets
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {ASCII_STYLE_META.map((s) => {
                        const selected = asciiStyle === s.id;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => handleStyleSelect(s.id)}
                            className={`rounded-xl border px-3 py-2.5 text-left transition ${
                              selected
                                ? 'border-violet-400/60 bg-violet-500/18 shadow-[0_0_20px_rgba(139,92,246,0.16)]'
                                : 'border-white/8 bg-white/[0.02] hover:border-white/20'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-white">{s.name}</span>
                              <span className="font-mono-ascii text-[10px] text-violet-300/80">
                                {s.charsPreview.slice(0, 6)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[10px] text-zinc-500 leading-snug">
                              {s.tagline}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Sliders (including exact reference video D/B Darkness, Z/X Zoom, Pan & 6x8 Cell!) */}
                  <div className="space-y-3.5">
                    <SliderControl
                      label="Darkness / Exposure (D / B keys)"
                      value={asciiSettings.darkness ?? 1.45}
                      min={0.6}
                      max={3.6}
                      step={0.05}
                      onChange={(v) => setAsciiSettings((p) => ({ ...p, darkness: v }))}
                    />
                    <SliderControl
                      label="Eye Close-Up Zoom (Z / X keys)"
                      value={asciiSettings.zoom ?? 0.78}
                      min={0.28}
                      max={1.0}
                      step={0.02}
                      suffix="×"
                      onChange={(v) => setAsciiSettings((p) => ({ ...p, zoom: v }))}
                    />
                    <SliderControl
                      label="Character Density (Columns)"
                      value={asciiSettings.density}
                      min={96}
                      max={248}
                      step={8}
                      suffix=" cols"
                      onChange={(v) => setAsciiSettings((p) => ({ ...p, density: v }))}
                    />
                    <div className="grid grid-cols-2 gap-3">
                      <SliderControl
                        label="Pan X (← / →)"
                        value={asciiSettings.panX ?? 0.5}
                        min={0}
                        max={1}
                        step={0.02}
                        onChange={(v) => setAsciiSettings((p) => ({ ...p, panX: v }))}
                      />
                      <SliderControl
                        label="Pan Y (↑ / ↓)"
                        value={asciiSettings.panY ?? 0.49}
                        min={0}
                        max={1}
                        step={0.02}
                        onChange={(v) => setAsciiSettings((p) => ({ ...p, panY: v }))}
                      />
                    </div>
                    <SliderControl
                      label="Brightness"
                      value={asciiSettings.brightness}
                      min={-80}
                      max={80}
                      onChange={(v) => setAsciiSettings((p) => ({ ...p, brightness: v }))}
                    />
                    <SliderControl
                      label="Contrast"
                      value={asciiSettings.contrast}
                      min={-60}
                      max={90}
                      onChange={(v) => setAsciiSettings((p) => ({ ...p, contrast: v }))}
                    />
                    <SliderControl
                      label="Eye Detail Boost"
                      value={asciiSettings.eyeFocusBoost}
                      min={0}
                      max={100}
                      suffix="%"
                      onChange={(v) => setAsciiSettings((p) => ({ ...p, eyeFocusBoost: v }))}
                    />
                    <SliderControl
                      label="Edge Sharpness"
                      value={asciiSettings.edgeEmphasis}
                      min={0}
                      max={100}
                      suffix="%"
                      onChange={(v) => setAsciiSettings((p) => ({ ...p, edgeEmphasis: v }))}
                    />
                    <SliderControl
                      label="Export Image Size"
                      value={asciiSettings.imageSize}
                      min={800}
                      max={1800}
                      step={80}
                      suffix=" px"
                      onChange={(v) => setAsciiSettings((p) => ({ ...p, imageSize: v }))}
                    />
                    <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer pt-1">
                      <span>2.7s flying-particle assembly intro</span>
                      <input
                        type="checkbox"
                        checked={asciiSettings.particleIntro !== false}
                        onChange={(e) =>
                          setAsciiSettings((p) => ({ ...p, particleIntro: e.target.checked }))
                        }
                        className="h-4 w-4 accent-white"
                      />
                    </label>
                  </div>

                  {/* Colors & Invert */}
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <p className="mb-1.5 font-mono-ascii text-[10px] uppercase tracking-widest text-zinc-400">
                        Background
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {BG_PRESETS.map((c) => (
                          <button
                            key={c.value}
                            type="button"
                            title={c.label}
                            onClick={() =>
                              setAsciiSettings((p) => ({ ...p, backgroundColor: c.value }))
                            }
                            className={`h-6 w-6 rounded-full border transition ${
                              asciiSettings.backgroundColor === c.value
                                ? 'border-white scale-110'
                                : 'border-white/25'
                            }`}
                            style={{ backgroundColor: c.value }}
                          />
                        ))}
                        <input
                          type="color"
                          aria-label="Custom background color"
                          value={asciiSettings.backgroundColor}
                          onChange={(e) =>
                            setAsciiSettings((p) => ({ ...p, backgroundColor: e.target.value }))
                          }
                          className="h-6 w-6 cursor-pointer rounded-full border border-white/20 bg-transparent"
                        />
                      </div>
                    </div>

                    <div>
                      <p className="mb-1.5 font-mono-ascii text-[10px] uppercase tracking-widest text-zinc-400">
                        Character Ink
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {FG_PRESETS.map((c) => (
                          <button
                            key={c.value}
                            type="button"
                            title={c.label}
                            onClick={() =>
                              setAsciiSettings((p) => ({ ...p, foregroundColor: c.value }))
                            }
                            className={`h-6 w-6 rounded-full border transition ${
                              asciiSettings.foregroundColor === c.value
                                ? 'border-white scale-110'
                                : 'border-white/25'
                            }`}
                            style={{ backgroundColor: c.value }}
                          />
                        ))}
                        <input
                          type="color"
                          aria-label="Custom character color"
                          value={asciiSettings.foregroundColor}
                          onChange={(e) =>
                            setAsciiSettings((p) => ({ ...p, foregroundColor: e.target.value }))
                          }
                          className="h-6 w-6 cursor-pointer rounded-full border border-white/20 bg-transparent"
                        />
                      </div>
                    </div>
                  </div>

                  <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer pt-1">
                    <span>Invert luminance mapping</span>
                    <input
                      type="checkbox"
                      checked={asciiSettings.invert}
                      onChange={(e) =>
                        setAsciiSettings((p) => ({ ...p, invert: e.target.checked }))
                      }
                      className="h-4 w-4 accent-violet-500"
                    />
                  </label>
                </>
              )}

              {activeTab === 'eyes' && (
                <>
                  <label className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs text-zinc-200 cursor-pointer">
                    <span>Enable eye animation in preview & gallery</span>
                    <input
                      type="checkbox"
                      checked={animationSettings.enabled}
                      onChange={(e) =>
                        setAnimationSettings((p) => ({ ...p, enabled: e.target.checked }))
                      }
                      className="h-4 w-4 accent-violet-500"
                    />
                  </label>

                  <div className="space-y-2">
                    <p className="font-mono-ascii text-[10px] uppercase tracking-widest text-zinc-400">
                      Animation Pattern
                    </p>
                    <div className="grid grid-cols-1 gap-1.5">
                      {ANIMATION_MODES.map((m) => {
                        const selected = animationSettings.mode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              setAnimationSettings((p) => ({ ...p, mode: m.id, enabled: true }))
                            }
                            className={`rounded-xl border px-3 py-2 text-left transition ${
                              selected
                                ? 'border-sky-400/55 bg-sky-500/15'
                                : 'border-white/8 bg-white/[0.02] hover:border-white/20'
                            }`}
                          >
                            <div className="text-xs font-medium text-white">{m.name}</div>
                            <div className="text-[10px] text-zinc-400">{m.description}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <SliderControl
                    label="Animation Speed"
                    value={animationSettings.speed}
                    min={0.4}
                    max={2.4}
                    step={0.1}
                    suffix="×"
                    onChange={(v) => setAnimationSettings((p) => ({ ...p, speed: v }))}
                  />
                  <SliderControl
                    label="Eyelid Range"
                    value={animationSettings.intensity}
                    min={0.7}
                    max={1.3}
                    step={0.05}
                    suffix="×"
                    onChange={(v) => setAnimationSettings((p) => ({ ...p, intensity: v }))}
                  />

                  {/* Honest Local vs External AI Engine Banner */}
                  <div className="rounded-xl border border-violet-500/25 bg-violet-950/25 p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-violet-200 flex items-center gap-1.5">
                        <Wand2 className="h-3.5 w-3.5" />
                        Animation Engine Status
                      </span>
                      <span className="rounded-full bg-black/50 px-2 py-0.5 font-mono-ascii text-[10px] text-sky-300 border border-sky-400/30">
                        {aiAnimationConfigured ? 'External AI Ready' : 'Local ASCII Fallback'}
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-zinc-400">
                      {aiAnimationConfigured
                        ? 'External AI facial animation API is configured in .env.'
                        : 'No external AI video API configured. Running authentic local ASCII eyelid & iris warping directly on your uploaded photograph.'}
                    </p>
                    <button
                      type="button"
                      onClick={handleTestAiAnimation}
                      className="text-[11px] font-mono-ascii text-violet-300 hover:text-white underline underline-offset-4"
                    >
                      Check AI API status
                    </button>
                    {aiStatusMsg && (
                      <p className="text-[11px] text-sky-200/90 font-mono-ascii pt-1">
                        {aiStatusMsg}
                      </p>
                    )}
                  </div>
                </>
              )}

              {activeTab === 'text' && (
                <div className="space-y-4">
                  <div>
                    <p className="mb-1.5 font-mono-ascii text-[10px] uppercase tracking-widest text-zinc-400">
                      Font Family
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { id: 'cormorant', label: 'Cormorant Editorial' },
                          { id: 'playfair', label: 'Playfair Serif' },
                          { id: 'space', label: 'Space Grotesk' },
                          { id: 'inter', label: 'Modern Inter' },
                          { id: 'mono', label: 'IBM Plex Mono' },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setTextSettings((p) => ({ ...p, fontFamily: f.id }))}
                          className={`rounded-xl border px-3 py-2 text-xs text-left transition ${
                            textSettings.fontFamily === f.id
                              ? 'border-violet-400/60 bg-violet-500/20 text-white'
                              : 'border-white/8 bg-white/[0.02] text-zinc-300 hover:border-white/20'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="mb-1.5 font-mono-ascii text-[10px] uppercase tracking-widest text-zinc-400">
                      Reveal Effect
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { id: 'typewriter', label: 'Typewriter' },
                          { id: 'fade-up', label: 'Fade Up' },
                          { id: 'blur-in', label: 'Cinematic Blur' },
                          { id: 'instant', label: 'Instant' },
                        ] as const
                      ).map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => {
                            setTextSettings((p) => ({ ...p, revealEffect: r.id }));
                            setReplayKey((k) => k + 1);
                          }}
                          className={`rounded-xl border px-3 py-2 text-xs text-left transition ${
                            textSettings.revealEffect === r.id
                              ? 'border-sky-400/55 bg-sky-500/18 text-white'
                              : 'border-white/8 bg-white/[0.02] text-zinc-300 hover:border-white/20'
                          }`}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="mb-1.5 font-mono-ascii text-[10px] uppercase tracking-widest text-zinc-400">
                      Text Alignment
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {(['left', 'center', 'right'] as const).map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => setTextSettings((p) => ({ ...p, alignment: a }))}
                          className={`rounded-xl border py-2 text-xs capitalize transition ${
                            textSettings.alignment === a
                              ? 'border-violet-400/60 bg-violet-500/20 text-white'
                              : 'border-white/8 bg-white/[0.02] text-zinc-300'
                          }`}
                        >
                          {a}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                    <span>Subtle glowing artwork frame border</span>
                    <input
                      type="checkbox"
                      checked={textSettings.showBorderGlow}
                      onChange={(e) =>
                        setTextSettings((p) => ({ ...p, showBorderGlow: e.target.checked }))
                      }
                      className="h-4 w-4 accent-violet-500"
                    />
                  </label>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Side-by-Side Live Preview (7 cols) */}
        <div className="xl:col-span-7 space-y-5">
          {!originalImageUrl ? (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="glass-panel glow-border flex min-h-[420px] w-full flex-col items-center justify-center rounded-3xl border-dashed p-10 text-center transition hover:border-violet-400/60"
            >
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-violet-400/35 bg-violet-500/15">
                <Upload className="h-6 w-6 text-violet-200" />
              </div>
              <h3 className="font-display text-xl text-white">Drop or select photographs</h3>
              <p className="mt-2 max-w-sm text-sm text-zinc-400">
                Upload 1, 5, or 10+ portraits (JPEG, PNG, WEBP, GIF — max 10 MB each). Eyes are detected automatically for live ASCII animation.
              </p>
            </button>
          ) : (
            <>
              {/* Live Action Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono-ascii text-[11px] uppercase tracking-widest text-zinc-400 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-violet-300" />
                  Live Side-by-Side Preview
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const framing = computeAutoEyeFraming(eyeRegion);
                      setAsciiSettings((prev) => ({
                        ...prev,
                        zoom: framing.zoom,
                        panX: framing.panX,
                        panY: framing.panY,
                        darkness: 0.88,
                        contrast: 26,
                      }));
                      setFeedback({ type: 'ok', msg: 'Auto-framed tight across both eyes!' });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-white/20"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Auto-Frame Eyes</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRegenerateVariation}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3 py-1.5 text-xs text-zinc-200 transition hover:border-violet-400/50 hover:bg-violet-500/15"
                  >
                    <RefreshCw className="h-3.5 w-3.5 text-violet-300" />
                    <span>Regenerate</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving || !asciiText}
                    onClick={handleCaptureVariant}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3 py-1.5 text-xs text-zinc-200 transition hover:border-sky-400/50 hover:bg-sky-500/15 disabled:opacity-50"
                  >
                    <Layers className="h-3.5 w-3.5 text-sky-300" />
                    <span>Save Variant</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(asciiText)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3 py-1.5 text-xs text-zinc-200 transition hover:bg-white/10"
                    title="Copy raw ASCII text"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy</span>
                  </button>
                </div>
              </div>

              {/* Full-bleed 6x8 Pixel-Atlas Canvas Stage (exact match to reference video!) */}
              <AsciiAtlasCanvas
                originalImageUrl={originalImageUrl}
                originalVideoUrl={originalVideoUrl || undefined}
                asciiText={asciiText}
                asciiStyle={asciiStyle}
                asciiSettings={asciiSettings}
                animationSettings={animationSettings}
                eyeRegion={eyeRegion}
                showControls
                enableHotkeys
                autoPlayIntro
                heightClass="aspect-[16/10]"
                onSettingsQuickChange={(patch) =>
                  setAsciiSettings((prev) => ({ ...prev, ...patch }))
                }
              />

              {/* Hidden/optional video input note */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/50 px-3.5 py-2 text-[11px] text-zinc-400">
                <span className="font-mono-ascii">
                  Hotkeys: <strong className="text-white">D/B</strong> darkness ·{' '}
                  <strong className="text-white">Z/X</strong> zoom ·{' '}
                  <strong className="text-white">Arrows</strong> pan ·{' '}
                  <strong className="text-white">R</strong> replay particles
                </span>
                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  className="text-zinc-200 underline underline-offset-4 hover:text-white"
                >
                  {originalVideoUrl ? 'Replace eye video' : '+ Upload live eye video (.mp4)'}
                </button>
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/mp4,video/webm"
                  className="sr-only"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setUploading(true);
                    try {
                      const res = await api.uploadFiles([file]);
                      if (res.files[0]) {
                        setOriginalVideoUrl(res.files[0].url);
                        setFeedback({ type: 'ok', msg: 'Eye video attached! Playing live ASCII frames.' });
                      }
                    } catch (err) {
                      setFeedback({ type: 'err', msg: err instanceof Error ? err.message : 'Video upload failed.' });
                    } finally {
                      setUploading(false);
                      if (videoInputRef.current) videoInputRef.current.value = '';
                    }
                  }}
                />
              </div>

              {/* Emotional Text Live Preview */}
              <div className="glass-panel rounded-2xl px-6 py-5">
                <EmotionalText
                  title={title || 'In Every Frame, I See You'}
                  message={
                    message ||
                    "Some moments don't need words. Sometimes, even the eyes say everything."
                  }
                  textSettings={textSettings}
                  compact
                  replayKey={replayKey}
                />
              </div>

              {/* Original Photo + Interactive Eye Calibration */}
              <div className="glass-panel rounded-2xl p-5">
                <EyeCalibrator
                  imageUrl={originalImageUrl}
                  eyeRegion={eyeRegion}
                  onChange={setEyeRegion}
                  onRedetect={handleRedetectEyes}
                  detecting={detecting}
                />
              </div>

              {/* Saved Variants Strip */}
              {variants.length > 0 && (
                <div className="glass-panel rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono-ascii uppercase tracking-wider text-zinc-400">
                      Saved Outputs from this Photo ({variants.length})
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {variants.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          setAsciiStyle(v.asciiStyle);
                          setAsciiSettings(v.asciiSettings);
                        }}
                        className="group overflow-hidden rounded-xl border border-white/10 bg-black text-left transition hover:border-violet-400/60"
                      >
                        <img
                          src={v.generatedImageUrl}
                          alt={v.label}
                          className="aspect-[4/3] w-full object-cover"
                        />
                        <div className="truncate px-2 py-1.5 font-mono-ascii text-[10px] text-zinc-400 group-hover:text-white">
                          {v.label}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function SliderControl({
  label,
  value,
  min,
  max,
  step = 1,
  suffix = '',
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-zinc-300">{label}</span>
        <span className="font-mono-ascii text-[11px] text-violet-300">
          {Number.isInteger(step) ? value : value.toFixed(1)}
          {suffix}
        </span>
      </div>
      <input
        type="range"
        className="studio-range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

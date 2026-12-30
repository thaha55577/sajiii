export type PortalRole = 'admin' | 'user';

export type AsciiStyleId =
  | 'classic'
  | 'dotted'
  | 'high-contrast'
  | 'minimal'
  | 'detailed'
  | 'matrix'
  | 'cinematic';

export type EyeAnimationMode =
  | 'blink'
  | 'open'
  | 'slow-open'
  | 'close'
  | 'repeat-blink'
  | 'look-around'
  | 'static';

export type TextFontOption = 'cormorant' | 'playfair' | 'space' | 'inter' | 'mono';
export type TextAlignOption = 'left' | 'center' | 'right';
export type TextRevealOption = 'typewriter' | 'fade-up' | 'blur-in' | 'instant';

export interface EyeBox {
  /** Normalized 0..1 coordinates relative to the source image */
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

export interface EyeRegionData {
  leftEye: EyeBox;
  rightEye: EyeBox;
  source: 'mediapipe' | 'heuristic' | 'manual';
  confidence: number;
}

export interface AsciiSettings {
  density: number; // columns (80..280) — 180-240 matches reference video ultra-sharpness!
  brightness: number; // -100..100
  contrast: number; // -100..100
  /** Gamma darkness exponent matching reference video D/B keys (0.6..4.0) */
  darkness: number;
  /** Crop zoom factor matching reference video Z/X keys (0.25..1.0; smaller = tighter close-up on eyes) */
  zoom: number;
  /** Normalized pan offset X/Y (0..1; 0.5 = centered) matching reference video Arrow keys */
  panX: number;
  panY: number;
  /** Reference cell pixel size (CW, CH) */
  cellW: number;
  cellH: number;
  /** 2.7s flying-particle convergence intro (WAIT = 0.3s, INTRO = 2.7s) */
  particleIntro: boolean;
  imageSize: number; // output PNG width scale (800..1800)
  backgroundColor: string;
  foregroundColor: string;
  invert: boolean;
  edgeEmphasis: number; // 0..100
  eyeFocusBoost: number; // 0..100
  variantSeed: number;
  fontSizeScale: number; // 0.8..1.3
  letterSpacing: number; // -1..2
}

export interface AnimationSettings {
  enabled: boolean;
  mode: EyeAnimationMode;
  speed: number; // 0.4..2.5
  intensity: number; // 0.5..1.4
  engine: 'local-ascii' | 'external-ai';
}

export interface TextSettings {
  fontFamily: TextFontOption;
  alignment: TextAlignOption;
  revealEffect: TextRevealOption;
  showBorderGlow: boolean;
}

export interface ArtworkVariant {
  id: string;
  label: string;
  asciiStyle: AsciiStyleId;
  asciiSettings: AsciiSettings;
  asciiText: string;
  generatedImageUrl: string;
  createdAt: string;
}

export interface Artwork {
  id: string;
  title: string;
  message: string;
  originalImageUrl: string;
  /** Optional looping eye video (.mp4/.webm) converted live frame-by-frame into ASCII */
  originalVideoUrl?: string;
  generatedImageUrl: string;
  asciiText: string;
  asciiStyle: AsciiStyleId;
  asciiSettings?: AsciiSettings;
  animationSettings: AnimationSettings;
  textSettings: TextSettings;
  eyeRegion: EyeRegionData | null;
  variants?: ArtworkVariant[];
  showOriginalToUser: boolean;
  isPublished: boolean;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface UploadedPhoto {
  id: string;
  url: string;
  filename: string;
  originalName: string;
  size: number;
  mimeType: string;
  uploadedAt: string;
}

export interface StudioStats {
  totalUploadedPhotos: number;
  totalGeneratedArtworks: number;
  publishedArtworks: number;
  draftProjects: number;
}

export interface StudioSettings {
  studioName: string;
  tagline: string;
  galleryHeading: string;
  gallerySubtitle: string;
  defaultAsciiStyle?: AsciiStyleId;
  defaultShowOriginal?: boolean;
  allowDownloadInUserPortal?: boolean;
  watermarkText?: string;
  /** Optional custom message displayed visibly on both Admin & User screens */
  screenMessage?: string;
  backgroundAudioUrl?: string;
  backgroundAudioName?: string;
  backgroundAudioEnabled?: boolean;
  backgroundAudioVolume?: number;
  backgroundAudioLoop?: boolean;
  updatedAt?: string;
}

export interface AppStatus {
  appName: string;
  tagline: string;
  galleryHeading: string;
  gallerySubtitle: string;
  aiAnimationConfigured: boolean;
  storageMode: string;
}

export const ASCII_STYLE_META: Array<{
  id: AsciiStyleId;
  name: string;
  tagline: string;
  charsPreview: string;
  defaultBg: string;
  defaultFg: string;
}> = [
  {
    id: 'classic',
    name: 'Classic ASCII (Video Match)',
    tagline: 'Razor-sharp stark white-on-black 6×8 cell portrait',
    charsPreview: ' .:-=+*#%@',
    defaultBg: '#000000',
    defaultFg: '#ffffff',
  },
  {
    id: 'high-contrast',
    name: 'High Contrast Eyes',
    tagline: 'Deep obsidian shadows & blazing iris catchlights',
    charsPreview: '   .:=*#%@',
    defaultBg: '#000000',
    defaultFg: '#ffffff',
  },
  {
    id: 'detailed',
    name: 'Detailed Portrait',
    tagline: '70-glyph ultra-dense photographic halftone',
    charsPreview: ' .:-=+*#%@$',
    defaultBg: '#000000',
    defaultFg: '#f8fafc',
  },
  {
    id: 'cinematic',
    name: 'Cinematic Grayscale',
    tagline: 'Silver-gelatin eye framing with subtle vignette',
    charsPreview: ' .:-=+*#%@',
    defaultBg: '#000000',
    defaultFg: '#f1f5f9',
  },
  {
    id: 'dotted',
    name: 'Dotted Eyes',
    tagline: 'Crisp uniform micro-dot halftone iris study',
    charsPreview: '  ..::ooO●',
    defaultBg: '#000000',
    defaultFg: '#ffffff',
  },
  {
    id: 'minimal',
    name: 'Minimal Characters',
    tagline: 'Poetic sparse negative space focused on gaze',
    charsPreview: '    .:-+#@',
    defaultBg: '#000000',
    defaultFg: '#e5e7eb',
  },
  {
    id: 'matrix',
    name: 'Matrix Style',
    tagline: 'Phosphor cyan-emerald digital glyph stream',
    charsPreview: '  .:*#%@10',
    defaultBg: '#020605',
    defaultFg: '#5ef2c0',
  },
];

export const ANIMATION_MODES: Array<{
  id: EyeAnimationMode;
  name: string;
  description: string;
}> = [
  { id: 'blink', name: 'Natural Blink', description: 'Organic periodic single & double blinks' },
  { id: 'slow-open', name: 'Slow Eye Opening', description: 'Dramatic lingering reveal of the gaze' },
  { id: 'open', name: 'Eyes Opening', description: 'Smooth awaken transition from rest' },
  { id: 'close', name: 'Eyes Closing', description: 'Gentle serene closing motion' },
  { id: 'repeat-blink', name: 'Repeated Blinking', description: 'Rhythmic hypnotic blink cadence' },
  { id: 'look-around', name: 'Looking Left & Right', description: 'Subtle horizontal iris tracking with blinks' },
  { id: 'static', name: 'Still Portrait', description: 'No eyelid motion (ambient shimmer only)' },
];

export const DEFAULT_ASCII_SETTINGS: AsciiSettings = {
  density: 220,
  brightness: 4,
  contrast: 26,
  darkness: 0.88,
  zoom: 0.72,
  panX: 0.5,
  panY: 0.49,
  cellW: 5,
  cellH: 7,
  particleIntro: true,
  imageSize: 1440,
  backgroundColor: '#000000',
  foregroundColor: '#ffffff',
  invert: false,
  edgeEmphasis: 26,
  eyeFocusBoost: 65,
  variantSeed: 1,
  fontSizeScale: 1,
  letterSpacing: 0,
};

export const DEFAULT_ANIMATION_SETTINGS: AnimationSettings = {
  enabled: true,
  mode: 'blink',
  speed: 1,
  intensity: 1,
  engine: 'local-ascii',
};

export const DEFAULT_TEXT_SETTINGS: TextSettings = {
  fontFamily: 'cormorant',
  alignment: 'center',
  revealEffect: 'typewriter',
  showBorderGlow: true,
};

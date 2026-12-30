/**
 * Persistent singleton audio controller so background music can be
 * **unlocked synchronously inside the Login button click gesture**
 * and then started immediately once the Firestore MP3 finishes hydrating
 * — bypassing Chrome/Safari/iOS autoplay restrictions cleanly!
 */

// Tiny valid silent WAV (44 bytes) used solely to unlock the HTMLAudioElement during user click
const SILENT_WAV =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

type Listener = (playing: boolean) => void;

class PersistentAudioPlayer {
  private el: HTMLAudioElement | null = null;
  private currentUrl = '';
  private unlocked = false;
  private playing = false;
  private wantPlay = false;
  private listeners = new Set<Listener>();

  private ensureEl(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    if (!this.el) {
      const a = new Audio();
      a.preload = 'auto';
      a.loop = true;
      a.setAttribute('playsinline', '');
      a.addEventListener('play', () => this.setPlaying(true));
      a.addEventListener('pause', () => this.setPlaying(false));
      a.addEventListener('ended', () => {
        if (!a.loop) this.setPlaying(false);
      });
      this.el = a;
    }
    return this.el;
  }

  private setPlaying(next: boolean) {
    if (this.playing === next) return;
    this.playing = next;
    this.listeners.forEach((fn) => fn(next));
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.playing);
    return () => {
      this.listeners.delete(fn);
    };
  }

  isPlaying(): boolean {
    return this.playing;
  }

  /**
   * MUST be called synchronously inside a click/submit handler (e.g. Login button)
   * BEFORE any `await` so Chrome/Safari/iOS grant playback permission for this element!
   */
  unlockOnGesture() {
    const el = this.ensureEl();
    if (!el || this.unlocked) return;
    this.wantPlay = true;
    try {
      const hadSrc = Boolean(this.currentUrl);
      if (!hadSrc) {
        el.src = SILENT_WAV;
      }
      const p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          this.unlocked = true;
          if (!hadSrc) {
            el.pause();
            el.currentTime = 0;
          }
        }).catch(() => {
          // Will retry on next user tap
        });
      }
    } catch {
      // Ignore safely
    }
  }

  /**
   * Loads & starts the uploaded track seamlessly right after login or settings load.
   */
  async loadAndPlay(url: string, opts: { volume?: number; loop?: boolean; autoPlay?: boolean } = {}) {
    const el = this.ensureEl();
    if (!el || !url) return;

    el.volume = Math.max(0, Math.min(1, opts.volume ?? 0.7));
    el.loop = opts.loop !== false;

    const changed = this.currentUrl !== url;
    if (changed) {
      this.currentUrl = url;
      el.src = url;
      el.load();
    }

    if (opts.autoPlay === false) return;
    this.wantPlay = true;

    try {
      await el.play();
      this.unlocked = true;
      this.setPlaying(true);
    } catch {
      this.setPlaying(false);
    }
  }

  async toggle(): Promise<boolean> {
    const el = this.ensureEl();
    if (!el || !this.currentUrl) return false;
    if (el.paused) {
      this.wantPlay = true;
      try {
        await el.play();
        this.unlocked = true;
        this.setPlaying(true);
        return true;
      } catch {
        this.setPlaying(false);
        return false;
      }
    } else {
      this.wantPlay = false;
      el.pause();
      this.setPlaying(false);
      return false;
    }
  }

  stop() {
    const el = this.ensureEl();
    if (!el) return;
    this.wantPlay = false;
    el.pause();
    el.currentTime = 0;
    this.setPlaying(false);
  }

  retryIfWanted() {
    const el = this.ensureEl();
    if (!el || !this.currentUrl || !this.wantPlay || !el.paused) return;
    el.play()
      .then(() => {
        this.unlocked = true;
        this.setPlaying(true);
      })
      .catch(() => undefined);
  }
}

export const audioPlayer = new PersistentAudioPlayer();

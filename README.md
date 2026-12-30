# ASCII EYES — AI Photo & Text Art Studio

> **"Where Images Become Emotions."**

A full-stack, cinematic photo-to-ASCII art studio with **two securely separated portals** (Admin Studio & User Gallery), **eye-focused ASCII animations** derived directly from uploaded photographs, **7 distinct ASCII styles**, **emotional typography**, and **persistent server-side storage** — plus production-ready Firebase rules (`firestore.rules` & `storage.rules`) for optional cloud deployment.

---

## Key Features

### Dual-Portal Authentication & Security
- **Admin Studio (`/admin`)** — Upload multiple photos, create & edit artworks, generate ASCII variations, calibrate eye regions interactively, preview live animations, save private drafts, publish/unpublish immediately, reorder, and delete projects.
- **User Gallery (`/gallery`)** — Cinematic read-only exhibition displaying *only* published artworks, live eye animations, emotional messages, split Original/ASCII toggle (when enabled by Admin), fullscreen viewing, and keyboard navigation (`←` / `→`).
- **Zero credentials in frontend code**: Plaintext passcodes are **never** stored in `src/` or shipped in `dist/`. The backend verifies passcodes using **salted `scrypt`** (`crypto.scryptSync` + `crypto.timingSafeEqual`) against hashes stored in `.env`.
- **HttpOnly signed session cookies**: HMAC-SHA256 signed cookies with 7-day expiry, brute-force rate limiting, strict role checks on every API endpoint, and gated media serving (`/media/:filename` blocks draft images from user sessions).

### Real Photo-to-ASCII Engine (`src/engine/asciiEngine.ts`)
- HTML Canvas API grayscale luminance conversion (`0.299R + 0.587G + 0.114B`) with aspect-ratio correction for monospace glyph proportions.
- Sobel edge detection to keep eye contours, eyelashes, and likeness crisp.
- **Eye-region local contrast boost** around detected eye ellipses.
- **7 ASCII Styles**: Classic ASCII, Dotted Eyes, High Contrast, Minimal Characters, Detailed Portrait, Matrix Style, and Cinematic Grayscale.
- Full parameter controls: character density, brightness, contrast, edge sharpness, eye detail boost, export image size, background/ink colors, invert mode, deterministic **Regenerate** variations, and **Save Variant** (multiple outputs per photo).
- High-DPI PNG canvas export saved persistently via `/api/upload/dataurl`.

### Organic Eye Animation System (`src/engine/eyeDetector.ts` + `src/engine/eyeAnimator.ts`)
- Automatic eye-region detection via **MediaPipe Face Landmarker (`@mediapipe/tasks-vision`)** with graceful fallback to a **local CV iris-valley heuristic detector**.
- **Interactive draggable eye calibration** in the Admin Studio so admins can fine-tune left/right eye ellipses directly on any portrait.
- **No cartoon eyes drawn over photos**: Eyelid closing/opening warps the *actual* photograph's ASCII cells along parabolic almond eyelid curves, sampling the person's real skin luminance for the closing lid fold and compressing the real iris/catchlight inside the narrowing aperture.
- Modes: **Natural Blink**, **Slow Eye Opening**, **Eyes Opening**, **Eyes Closing**, **Repeated Blinking**, **Looking Left & Right**, and **Still Portrait**.
- Accessible **Pause / Play** & manual **Blink** controls (WCAG 2.2.2) plus `prefers-reduced-motion` support.
- Optional **External AI Animation API hook** (`POST /api/animate/ai`) — clearly reports `Local ASCII Fallback` when no external API key is configured.

---

## Project Structure

```text
SAJII/
├── server/
│   ├── index.js                 # Express 5 API, scrypt auth, rate limiter, protected /media
│   ├── lib/
│   │   ├── crypto.js            # scrypt hashing, HMAC sessions, image magic-byte check
│   │   └── store.js             # Atomic JSON persistence (server/data/db.json)
│   └── scripts/
│       └── hash-passcode.js     # Generate salted scrypt hash for .env
├── src/
│   ├── engine/
│   │   ├── asciiEngine.ts       # Canvas photo-to-ASCII engine + PNG exporter
│   │   ├── eyeDetector.ts       # MediaPipe + local CV fallback eye detector
│   │   └── eyeAnimator.ts       # Real-pixel ASCII eyelid warp & gaze engine
│   ├── components/
│   │   ├── AsciiLoadingScreen.tsx
│   │   ├── AsciiEyeStage.tsx
│   │   ├── ArtworkCreator.tsx
│   │   ├── ArtworkViewerModal.tsx
│   │   ├── EmotionalText.tsx
│   │   └── EyeCalibrator.tsx
│   ├── pages/
│   │   ├── PortalLogin.tsx
│   │   ├── UserPortal.tsx
│   │   └── AdminDashboard.tsx
│   ├── services/
│   │   ├── api.ts
│   │   └── firebase.ts          # Optional Firebase cloud adapter
│   └── types/artwork.ts
├── firestore.rules              # Role-based Firestore Security Rules (custom claims)
├── storage.rules                # Firebase Storage Security Rules (image validation)
├── firebase.json
├── .env.example
└── vite.config.ts
```

---

## Quick Start (Local Full-Stack)

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment (`.env`)**
   Copy `.env.example` to `.env` if not already present, generate a session secret, and hash your passcodes:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   npm run hash-passcode -- "YourAdminPasscode"
   npm run hash-passcode -- "YourUserPasscode"
   ```
   Paste the outputs into `.env` as `SESSION_SECRET`, `ADMIN_PASSCODE_HASH`, and `USER_PASSCODE_HASH`.

3. **Run development servers (API + Vite)**
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173`
   - Backend API: `http://localhost:4000` (proxied automatically by Vite)

4. **Production build & serve**
   ```bash
   npm run build
   npm run preview
   ```

---

## Optional: Firebase Setup (Cloud Firestore + Storage)

This repository includes hardened security rules and an optional Firebase adapter:

1. Create a Firebase project and enable **Firestore**, **Storage**, and **Authentication**.
2. Add your `VITE_FIREBASE_*` keys to `.env`.
3. Deploy the included security rules:
   ```bash
   npx -y firebase-tools@latest deploy --only firestore:rules,storage:rules
   ```
4. For server-side passcode authentication with Firebase Auth, create a Cloud Function that verifies the passcode against a salted hash stored in Secret Manager, mints a custom token with `{ role: 'admin' }` or `{ role: 'user' }` custom claims, and signs the client in via `signInWithCustomToken`.
   - Note: `firestore.rules` enforces document-level access. If `showOriginalToUser` must strictly hide `originalImageUrl` from `role == 'user'` clients, store private originals in a separate admin-only collection (e.g., `artworkOriginals/{artworkId}`).

---

## Optional: External AI Eye Animation API

To connect an external facial animation service (such as LivePortrait, D-ID, or a custom GPU endpoint), set these in `.env` and restart the server:

```env
AI_ANIMATION_API_URL=https://your-animation-endpoint.example/animate
AI_ANIMATION_API_KEY=your-secret-api-key
```

When blank, ASCII EYES automatically runs the built-in local ASCII eye animation engine and clearly displays its status in the studio UI.

---

## Database Schema (`artworks`)

Each artwork document contains:
`id`, `title`, `message`, `originalImageUrl`, `generatedImageUrl`, `asciiText`, `asciiStyle`, `asciiSettings`, `animationSettings`, `textSettings`, `eyeRegion`, `variants`, `showOriginalToUser`, `isPublished`, `displayOrder`, `createdAt`, `updatedAt`.
# Sajii-maa-
# Sajii-maa-
# Sajii-maa-
# sajiii

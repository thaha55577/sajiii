import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import { getAuth, type Auth } from 'firebase/auth';
import { getAnalytics, isSupported as isAnalyticsSupported, type Analytics } from 'firebase/analytics';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyCRF56rshSavAE_7EomiC2uxfVAAVPr7z4',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'sajiimaa-68415.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'sajiimaa-68415',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'sajiimaa-68415.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '385316413672',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:385316413672:web:ec453f97980e32d3b9695d',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-M4WGG65B2E',
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.storageBucket
);

const app: FirebaseApp = initializeApp(firebaseConfig);
const db: Firestore = getFirestore(app);
const storage: FirebaseStorage = getStorage(app);
const auth: Auth = getAuth(app);
let analytics: Analytics | null = null;

if (typeof window !== 'undefined') {
  isAnalyticsSupported()
    .then((supported) => {
      if (supported) {
        analytics = getAnalytics(app);
      }
    })
    .catch(() => {
      // Ignore analytics errors when blocked by ad blockers or unsupported browsers
    });
}

export {
  app as firebaseApp,
  db as firestoreDb,
  storage as firebaseStorage,
  auth as firebaseAuth,
  analytics as firebaseAnalytics,
};

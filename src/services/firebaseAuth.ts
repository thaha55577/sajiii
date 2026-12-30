import {
  browserLocalPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import { firebaseAuth } from './firebase';
import type { PortalRole } from '../types/artwork';

/**
 * Firebase Auth Email/Password portal mapping.
 * NO passcodes are ever stored in frontend code — Firebase Authentication
 * verifies passwords strictly server-side against Google's hashed auth backend.
 */
export const ADMIN_AUTH_EMAIL =
  import.meta.env.VITE_FIREBASE_ADMIN_EMAIL || 'admin@sajiii.app';
export const USER_AUTH_EMAIL =
  import.meta.env.VITE_FIREBASE_USER_EMAIL || 'user@sajiii.app';

export function resolveRoleFromFirebaseUser(user: User | null): PortalRole | null {
  if (!user) return null;
  const email = (user.email || '').toLowerCase();
  if (email === ADMIN_AUTH_EMAIL.toLowerCase()) return 'admin';
  if (email === USER_AUTH_EMAIL.toLowerCase()) return 'user';
  return null;
}

/**
 * Subscribes to Firebase Auth session persistence across page refreshes.
 */
export function subscribeAuthState(cb: (role: PortalRole | null, user: User | null) => void) {
  return onAuthStateChanged(firebaseAuth, (user) => {
    cb(resolveRoleFromFirebaseUser(user), user);
  });
}

/**
 * Unified single-box passcode login powered by Firebase Authentication.
 * Tries the Admin account, then the User account — zero passwords in client code!
 */
export async function loginWithFirebasePasscode(passcode: string): Promise<PortalRole> {
  const clean = passcode;
  if (!clean) {
    throw new Error('Please enter your passcode.');
  }

  await setPersistence(firebaseAuth, browserLocalPersistence);

  let lastCode = '';

  // 1. Check Admin account securely via Firebase Auth
  try {
    await signInWithEmailAndPassword(firebaseAuth, ADMIN_AUTH_EMAIL, clean);
    return 'admin';
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    lastCode = code;
    if (code === 'auth/too-many-requests') {
      throw new Error('Too many attempts. Please wait a moment and try again.');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'Enable Email/Password sign-in in Firebase Console → Authentication → Sign-in method.'
      );
    }
  }

  // 2. Check User account securely via Firebase Auth
  try {
    await signInWithEmailAndPassword(firebaseAuth, USER_AUTH_EMAIL, clean);
    return 'user';
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/too-many-requests') {
      throw new Error('Too many attempts. Please wait a moment and try again.');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'Enable Email/Password sign-in in Firebase Console → Authentication → Sign-in method.'
      );
    }
    if (code === 'auth/network-request-failed') {
      throw new Error('Network error while reaching Firebase. Please check your connection.');
    }
    if (
      (lastCode === 'auth/user-not-found' || lastCode === 'auth/invalid-credential') &&
      code === 'auth/user-not-found'
    ) {
      throw new Error(
        'Firebase Auth accounts are not created yet. Add admin@sajiii.app and user@sajiii.app in Firebase Console → Authentication → Users.'
      );
    }
    throw new Error('Invalid passcode.');
  }
}

export async function logoutFromFirebase(): Promise<void> {
  await signOut(firebaseAuth);
}

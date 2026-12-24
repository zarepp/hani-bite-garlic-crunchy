import { getApps, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export const isFirebaseConfigured = Object.values(config).every(Boolean);

export function getFirebaseAuth() {
  if (!isFirebaseConfigured) return null;

  const app = getApps().find((existingApp) => existingApp.name === '[DEFAULT]') || initializeApp(config);
  const auth = getAuth(app);

  if (process.env.NEXT_PUBLIC_USE_FIREBASE_AUTH_EMULATOR === 'true' && !auth.emulatorConfig) {
    connectAuthEmulator(
      auth,
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL || 'http://127.0.0.1:9099',
      { disableWarnings: true },
    );
  }

  return auth;
}

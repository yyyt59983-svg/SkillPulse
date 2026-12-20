import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
  type Auth,
  type ConfirmationResult,
} from 'firebase/auth';
import type { FirebasePublicConfig } from '../types';

export type { ConfirmationResult };

const appCache = new Map<string, FirebaseApp>();

export function resolveFirebaseConfig(metaConfig?: FirebasePublicConfig | null): FirebasePublicConfig | null {
  const apiKey = (metaConfig?.api_key || import.meta.env.VITE_FIREBASE_API_KEY || '').trim();
  const authDomain = (metaConfig?.auth_domain || import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim();
  const projectId = (metaConfig?.project_id || import.meta.env.VITE_FIREBASE_PROJECT_ID || '').trim();
  const appId = (metaConfig?.app_id || import.meta.env.VITE_FIREBASE_APP_ID || '').trim();
  if (!apiKey || !authDomain || !projectId || !appId) return null;
  return {
    enabled: true,
    api_key: apiKey,
    auth_domain: authDomain,
    project_id: projectId,
    app_id: appId,
  };
}

function getFirebaseAuthInstance(cfg: FirebasePublicConfig): Auth {
  const key = `${cfg.api_key}|${cfg.project_id}`;
  let app = appCache.get(key) ?? getApps().find((item) => item.name === key);
  if (!app) {
    app = initializeApp(
      {
        apiKey: cfg.api_key,
        authDomain: cfg.auth_domain,
        projectId: cfg.project_id,
        appId: cfg.app_id,
      },
      key,
    );
    appCache.set(key, app);
  }
  return getAuth(app);
}

export function normalizeE164Phone(raw: string, defaultCountry = '+91'): string {
  const text = (raw || '').trim();
  if (!text) return '';
  const hasPlus = text.startsWith('+');
  const digits = text.replace(/\D/g, '');
  if (!digits) return '';
  if (hasPlus) return `+${digits}`;
  if (digits.length === 10) return `${defaultCountry}${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `${defaultCountry}${digits.slice(1)}`;
  const ccDigits = defaultCountry.replace(/\D/g, '');
  if (digits.length === 12 && ccDigits && digits.startsWith(ccDigits)) return `+${digits}`;
  return `+${digits}`;
}

export function canonicalGmail(raw: string): string {
  const cleaned = (raw || '').trim().toLowerCase();
  if (!cleaned.includes('@')) return cleaned;
  const [local, domain] = cleaned.split('@', 2);
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    const base = local.split('+', 1)[0].replace(/\./g, '');
    return `${base}@gmail.com`;
  }
  return `${local}@${domain}`;
}

function formatFirebaseAuthError(err: unknown): Error {
  const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg = err instanceof Error ? err.message : String(err || 'Firebase verification error.');

  if (code === 'auth/operation-not-allowed' || msg.includes('region enabled')) {
    return new Error(
      'Firebase blocked SMS for this region. Open Firebase Console -> Authentication -> Sign-in method (enable Phone) and Authentication -> Settings -> SMS region policy (Allow India +91). Google may also require Blaze billing for live +91 SMS.',
    );
  }
  if (code === 'auth/billing-not-enabled') {
    return new Error(
      'Google Firebase requires enabling the Blaze plan (or adding test numbers under Phone -> Phone numbers for testing) to send live SMS.',
    );
  }
  if (code === 'auth/unauthorized-domain') {
    return new Error(
      'This URL hostname is not listed under Firebase Console -> Authentication -> Settings -> Authorized domains. Use http://localhost:5173 or add this domain/IP there.',
    );
  }
  if (code === 'auth/invalid-phone-number') {
    return new Error('Enter a valid mobile number with country code (e.g. +91 98765 43210).');
  }
  if (code === 'auth/too-many-requests') {
    return new Error('Too many SMS requests to this number right now. Wait a few minutes and try again.');
  }
  return err instanceof Error ? err : new Error(msg);
}

export async function sendFirebasePhoneOtp(
  cfg: FirebasePublicConfig,
  rawPhone: string,
  containerEl: HTMLElement,
): Promise<{ confirmation: ConfirmationResult; phone: string }> {
  const phone = normalizeE164Phone(rawPhone);
  if (phone.replace(/\D/g, '').length < 10) {
    throw new Error('Enter a valid mobile number with country code (e.g. +91 98765 43210).');
  }
  const auth = getFirebaseAuthInstance(cfg);
  containerEl.innerHTML = '';
  const verifier = new RecaptchaVerifier(auth, containerEl, { size: 'invisible' });
  try {
    await verifier.render();
    const confirmation = await signInWithPhoneNumber(auth, phone, verifier);
    return { confirmation, phone };
  } catch (err) {
    try {
      verifier.clear();
    } catch {
      // Ignore cleanup errors on failed reCAPTCHA mount.
    }
    throw formatFirebaseAuthError(err);
  }
}

export async function confirmFirebasePhoneOtp(
  cfg: FirebasePublicConfig,
  confirmation: ConfirmationResult,
  code: string,
): Promise<string> {
  const cleanCode = code.replace(/\D/g, '');
  if (cleanCode.length !== 6) {
    throw new Error('Enter the 6-digit SMS code sent by Firebase to your phone.');
  }
  const auth = getFirebaseAuthInstance(cfg);
  try {
    const cred = await confirmation.confirm(cleanCode);
    return await cred.user.getIdToken(true);
  } finally {
    await signOut(auth).catch(() => undefined);
  }
}

export async function verifyFirebaseGoogleEmail(
  cfg: FirebasePublicConfig,
  expectedEmail?: string,
): Promise<{ idToken: string; email: string }> {
  const auth = getFirebaseAuthInstance(cfg);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    ...(expectedEmail ? { login_hint: expectedEmail.trim().toLowerCase() } : {}),
    prompt: 'select_account',
  });
  try {
    const cred = await signInWithPopup(auth, provider);
    const verifiedEmail = (cred.user.email || '').trim().toLowerCase();
    if (!verifiedEmail) {
      throw new Error('Google account did not share an email address.');
    }
    if (expectedEmail && canonicalGmail(verifiedEmail) !== canonicalGmail(expectedEmail)) {
      throw new Error(`Signed in as ${verifiedEmail}, which does not match ${expectedEmail}.`);
    }
    const idToken = await cred.user.getIdToken(true);
    return { idToken, email: verifiedEmail };
  } finally {
    await signOut(auth).catch(() => undefined);
  }
}

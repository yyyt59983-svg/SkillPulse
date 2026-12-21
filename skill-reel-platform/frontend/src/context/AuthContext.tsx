import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, getConnectionMode, TOKEN_KEY, type ConnectionMode } from '../lib/api';
import { ApiError } from '../lib/errors';
import type { AuthResponse, RegisterPayload, User } from '../types';

export const AUTH_USER_KEY = 'skillpulse_auth_user';
const MEDIA_CACHE_PREFIX = 'skillpulse_profile_media_';

interface CachedMedia {
  avatar_url?: string;
  cover_url?: string;
}

function readCachedMedia(userId: number): CachedMedia {
  try {
    const raw = localStorage.getItem(`${MEDIA_CACHE_PREFIX}${userId}`);
    return raw ? (JSON.parse(raw) as CachedMedia) : {};
  } catch {
    return {};
  }
}

function writeCachedMedia(userId: number, patch: CachedMedia, replaceEmpty = false): void {
  try {
    const prev = readCachedMedia(userId);
    const next: CachedMedia = {
      avatar_url: replaceEmpty && patch.avatar_url !== undefined ? patch.avatar_url : patch.avatar_url || prev.avatar_url || '',
      cover_url: replaceEmpty && patch.cover_url !== undefined ? patch.cover_url : patch.cover_url || prev.cover_url || '',
    };
    localStorage.setItem(`${MEDIA_CACHE_PREFIX}${userId}`, JSON.stringify(next));
  } catch {
    // Ignore storage quota restrictions.
  }
}

function mergeCachedMedia(next: User): User {
  const cached = readCachedMedia(next.id);
  const avatar = next.avatar_url || cached.avatar_url || '';
  const cover = next.cover_url || cached.cover_url || '';
  writeCachedMedia(next.id, { avatar_url: avatar, cover_url: cover });
  if (avatar === next.avatar_url && cover === (next.cover_url || '')) return next;
  return { ...next, avatar_url: avatar, cover_url: cover };
}

function persistUserSnapshot(next: User | null): void {
  try {
    if (next) localStorage.setItem(AUTH_USER_KEY, JSON.stringify(next));
    else localStorage.removeItem(AUTH_USER_KEY);
  } catch {
    // Ignore storage quota / privacy mode restrictions.
  }
}

function readUserSnapshot(): User | null {
  try {
    const raw = localStorage.getItem(AUTH_USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  mode: ConnectionMode;
  login: (email: string, password: string) => Promise<User>;
  verifyOtp: (
    identifier: string,
    emailCode: string,
    phoneCode: string,
    tokens?: { otp_token?: string; firebase_phone_id_token?: string; firebase_email_id_token?: string },
  ) => Promise<User>;
  register: (payload: RegisterPayload) => Promise<User>;
  resetForgotPassword: (payload: {
    identifier: string;
    email_code: string;
    phone_code: string;
    new_password: string;
    otp_token?: string;
    firebase_phone_id_token?: string;
    firebase_email_id_token?: string;
  }) => Promise<User>;
  recoverAccount: (identifier: string, password: string) => Promise<User>;
  logout: () => void;
  refreshUser: () => Promise<User | null>;
  updateUser: (user: User) => void;
  adoptToken: (token: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<ConnectionMode>(getConnectionMode());

  useEffect(() => {
    const onMode = (event: Event) => setMode((event as CustomEvent<ConnectionMode>).detail);
    window.addEventListener('skillpulse:mode', onMode);
    return () => window.removeEventListener('skillpulse:mode', onMode);
  }, []);

  useEffect(() => {
    let active = true;
    const boot = async () => {
      try {
        await api.health();
      } catch {
        // The API client already switched to offline mode.
      }
      const token = localStorage.getItem(TOKEN_KEY);
      if (token) {
        try {
          const me = mergeCachedMedia(await api.auth.me());
          persistUserSnapshot(me);
          if (active) setUser(me);
        } catch (err) {
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
            localStorage.removeItem(TOKEN_KEY);
            persistUserSnapshot(null);
          } else {
            const cached = readUserSnapshot();
            if (active && cached) setUser(cached);
          }
        }
      }
      if (active) {
        setMode(getConnectionMode());
        setLoading(false);
      }
    };
    void boot();
    return () => {
      active = false;
    };
  }, []);

  const adopt = useCallback((response: AuthResponse): User => {
    const normalized = mergeCachedMedia(response.user);
    localStorage.setItem(TOKEN_KEY, response.access_token);
    persistUserSnapshot(normalized);
    setUser(normalized);
    setMode(getConnectionMode());
    return normalized;
  }, []);

  const login = useCallback(async (email: string, password: string) => adopt(await api.auth.login(email, password)), [adopt]);

  const verifyOtp = useCallback(
    async (
      identifier: string,
      emailCode: string,
      phoneCode: string,
      tokens?: { otp_token?: string; firebase_phone_id_token?: string; firebase_email_id_token?: string },
    ) => adopt(await api.auth.verifyOtp(identifier, emailCode, phoneCode, tokens)),
    [adopt],
  );

  const register = useCallback(async (payload: RegisterPayload) => adopt(await api.auth.register(payload)), [adopt]);

  const resetForgotPassword = useCallback(
    async (payload: {
      identifier: string;
      email_code: string;
      phone_code: string;
      new_password: string;
      otp_token?: string;
      firebase_phone_id_token?: string;
      firebase_email_id_token?: string;
    }) => adopt(await api.auth.resetForgotPassword(payload)),
    [adopt],
  );

  const recoverAccount = useCallback(
    async (identifier: string, password: string) => adopt(await api.auth.recoverAccount(identifier, password)),
    [adopt],
  );

  const logout = useCallback(() => {
    void api.auth.logout().catch(() => undefined);
    localStorage.removeItem(TOKEN_KEY);
    persistUserSnapshot(null);
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    if (!localStorage.getItem(TOKEN_KEY)) return null;
    try {
      const me = mergeCachedMedia(await api.auth.me());
      persistUserSnapshot(me);
      setUser(me);
      return me;
    } catch {
      return readUserSnapshot();
    }
  }, []);

  const updateUser = useCallback((next: User) => {
    writeCachedMedia(next.id, { avatar_url: next.avatar_url ?? '', cover_url: next.cover_url ?? '' }, true);
    persistUserSnapshot(next);
    setUser(next);
  }, []);

  const adoptToken = useCallback((token: string) => {
    if (token) localStorage.setItem(TOKEN_KEY, token);
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      mode,
      login,
      verifyOtp,
      register,
      resetForgotPassword,
      recoverAccount,
      logout,
      refreshUser,
      updateUser,
      adoptToken,
    }),
    [user, loading, mode, login, verifyOtp, register, resetForgotPassword, recoverAccount, logout, refreshUser, updateUser, adoptToken],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}

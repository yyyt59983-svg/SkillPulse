import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, getConnectionMode, TOKEN_KEY, type ConnectionMode } from '../lib/api';
import { ApiError } from '../lib/errors';
import type { AuthResponse, RegisterPayload, User } from '../types';

export const AUTH_USER_KEY = 'skillpulse_auth_user';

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
          const me = await api.auth.me();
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
    localStorage.setItem(TOKEN_KEY, response.access_token);
    persistUserSnapshot(response.user);
    setUser(response.user);
    setMode(getConnectionMode());
    return response.user;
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
      const me = await api.auth.me();
      persistUserSnapshot(me);
      setUser(me);
      return me;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        localStorage.removeItem(TOKEN_KEY);
        persistUserSnapshot(null);
        setUser(null);
        return null;
      }
      return readUserSnapshot();
    }
  }, []);

  const updateUser = useCallback((next: User) => {
    persistUserSnapshot(next);
    setUser(next);
  }, []);

  // Cross-device real-time account sync: keep DP, cover, followers, following, and posts consistent across open devices.
  const signedInId = user?.id ?? null;
  useEffect(() => {
    if (!signedInId || mode === 'offline') return;
    const syncNow = () => {
      if (document.visibilityState === 'visible') {
        void refreshUser();
      }
    };
    const interval = window.setInterval(syncNow, 12_000);
    window.addEventListener('focus', syncNow);
    document.addEventListener('visibilitychange', syncNow);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncNow);
      document.removeEventListener('visibilitychange', syncNow);
    };
  }, [signedInId, mode, refreshUser]);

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

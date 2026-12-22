import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from './AuthContext';
import { api, realtimeWsUrl, TOKEN_KEY } from '../lib/api';
import type { RealtimeEvent } from '../types';

interface RealtimeContextValue {
  unread: number;
  connected: boolean;
  refreshUnread: () => Promise<void>;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

/**
 * Keeps one WebSocket open per signed-in tab and re-broadcasts server events
 * as `skillpulse:realtime` window events. Falls back to polling when the
 * socket cannot connect, so cross-device chat still refreshes.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { user, mode } = useAuth();
  const [unread, setUnread] = useState(0);
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);
  const retryRef = useRef<number | null>(null);
  const pingRef = useRef<number | null>(null);

  const refreshUnread = useCallback(async () => {
    if (!localStorage.getItem(TOKEN_KEY)) {
      setUnread(0);
      return;
    }
    try {
      const result = await api.messages.unread();
      setUnread(result.unread);
    } catch {
      // Keep the previous count when the request fails.
    }
  }, []);

  useEffect(() => {
    if (!user || mode === 'offline') {
      setUnread(0);
      setConnected(false);
      return;
    }
    let disposed = false;
    let openedOnce = false;
    let consecutiveFailures = 0;
    const MAX_UNSUPPORTED_WS_ATTEMPTS = 3;

    const handleEvent = (event: RealtimeEvent) => {
      window.dispatchEvent(new CustomEvent<RealtimeEvent>('skillpulse:realtime', { detail: event }));
      if (event.type === 'message.new' || event.type === 'message.read') void refreshUnread();
    };
    const connect = () => {
      if (disposed) return;
      const token = localStorage.getItem(TOKEN_KEY);
      if (!token) return;
      if (!openedOnce && consecutiveFailures >= MAX_UNSUPPORTED_WS_ATTEMPTS) {
        // Serverless hosts (e.g. Vercel Functions) do not support stateful WebSockets; stop reconnect spam and use polling.
        return;
      }
      try {
        const socket = new WebSocket(realtimeWsUrl(token));
        socketRef.current = socket;
        socket.onopen = () => {
          if (disposed) return;
          openedOnce = true;
          consecutiveFailures = 0;
          setConnected(true);
        };
        socket.onmessage = (message) => {
          try {
            const event = JSON.parse(String(message.data)) as RealtimeEvent;
            if (event.type === 'pong' || event.type === 'connected') return;
            handleEvent(event);
          } catch {
            // Ignore malformed frames.
          }
        };
        socket.onclose = () => {
          if (disposed) return;
          setConnected(false);
          socketRef.current = null;
          consecutiveFailures += 1;
          if (!openedOnce && consecutiveFailures >= MAX_UNSUPPORTED_WS_ATTEMPTS) {
            return;
          }
          const delay = Math.min(30_000, 4000 * consecutiveFailures);
          retryRef.current = window.setTimeout(connect, delay);
        };
        socket.onerror = () => {
          socket.close();
        };
      } catch {
        setConnected(false);
        consecutiveFailures += 1;
        if (openedOnce || consecutiveFailures < MAX_UNSUPPORTED_WS_ATTEMPTS) {
          retryRef.current = window.setTimeout(connect, Math.min(30_000, 5000 * consecutiveFailures));
        }
      }
    };
    connect();
    void refreshUnread();
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshUnread();
      }
    }, 6000);
    pingRef.current = window.setInterval(() => {
      const socket = socketRef.current;
      if (socket && socket.readyState === WebSocket.OPEN) socket.send('ping');
    }, 25000);
    return () => {
      disposed = true;
      window.clearInterval(poll);
      if (pingRef.current) window.clearInterval(pingRef.current);
      if (retryRef.current) window.clearTimeout(retryRef.current);
      const socket = socketRef.current;
      socketRef.current = null;
      if (socket) {
        socket.onclose = null;
        socket.close();
      }
    };
  }, [user?.id, mode, refreshUnread]);

  const value = useMemo(() => ({ unread, connected, refreshUnread }), [unread, connected, refreshUnread]);
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeContextValue {
  const context = useContext(RealtimeContext);
  if (!context) throw new Error('useRealtime must be used inside RealtimeProvider');
  return context;
}

/** Subscribe a component to realtime events from the server or offline tabs. */
export function useRealtimeEvent(handler: (event: RealtimeEvent) => void): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  useEffect(() => {
    const onEvent = (event: Event) => handlerRef.current((event as CustomEvent<RealtimeEvent>).detail);
    window.addEventListener('skillpulse:realtime', onEvent);
    return () => window.removeEventListener('skillpulse:realtime', onEvent);
  }, []);
}

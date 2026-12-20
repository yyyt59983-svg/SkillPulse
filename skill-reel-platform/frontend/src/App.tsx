import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import PortalShell from './components/PortalShell';
import { WelcomeSplash } from './components/WelcomeSplash';
import { AuthProvider } from './context/AuthContext';
import { RealtimeProvider } from './context/RealtimeContext';
import { ThemeProvider } from './context/ThemeContext';
import AuthPage from './pages/AuthPage';

const MOBILE_STORAGE_KEY = 'skillpulse_mobile_app';

function resolveMobileMode(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const mobileParam = params.get('mobile');
  try {
    if (mobileParam === '1') {
      sessionStorage.setItem(MOBILE_STORAGE_KEY, '1');
      return true;
    }
    if (mobileParam === '0') {
      sessionStorage.setItem(MOBILE_STORAGE_KEY, '0');
      return false;
    }
    const stored = sessionStorage.getItem(MOBILE_STORAGE_KEY);
    if (stored === '0') return false;
    if (stored === '1') return true;
  } catch {
    // Ignore storage errors and fall back to env/query.
  }
  return import.meta.env.VITE_MOBILE_APP === 'true';
}

function MobileFrame({ children }: { children: React.ReactNode }) {
  const [mobileMode] = useState<boolean>(() => resolveMobileMode());
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 412,
  );

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
  const isNarrowScreen = viewportWidth <= 480;

  useEffect(() => {
    const active = mobileMode || isInIframe || isNarrowScreen;
    document.documentElement.classList.toggle('mobile-app', active);
    return () => {
      document.documentElement.classList.remove('mobile-app');
    };
  }, [mobileMode, isInIframe, isNarrowScreen]);

  // Inside the mobile iframe itself or on an actual phone viewport, render the app directly.
  if (!mobileMode || isInIframe || isNarrowScreen) {
    return <>{children}</>;
  }

  const exitMobileHref = (() => {
    const url = new URL(window.location.href);
    url.searchParams.set('mobile', '0');
    return url.toString();
  })();

  // Narrow desktop app window (e.g. Edge/Chrome --app mode): keep exact 9:16 (1080x1920 ratio) without extra bezel padding.
  if (viewportWidth <= 560) {
    return (
      <div className="flex h-[100dvh] w-full items-center justify-center overflow-hidden bg-slate-950">
        <div
          style={{
            width: 'min(1080px, 100vw, calc(100dvh * 9 / 16))',
            height: 'min(1920px, 100dvh, calc(100vw * 16 / 9))',
          }}
          className="flex flex-col overflow-hidden bg-canvas"
        >
          <iframe
            src={window.location.href}
            title="SkillPulse Mobile Display"
            className="h-full w-full flex-1 border-0"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] flex-col items-center justify-center gap-2 overflow-hidden bg-slate-950 p-3">
      <div
        style={{
          width: 'min(1080px, calc(100vw - 24px), calc(92dvh * 9 / 16))',
          height: 'min(1920px, 92dvh, calc((100vw - 24px) * 16 / 9))',
        }}
        className="flex flex-col overflow-hidden rounded-[32px] border-[5px] border-slate-800 bg-canvas shadow-2xl"
      >
        <iframe
          src={window.location.href}
          title="SkillPulse Mobile Display"
          className="h-full w-full flex-1 border-0"
        />
      </div>
      <div className="flex shrink-0 items-center gap-3 text-xs text-slate-400">
        <span>SkillPulse Mobile Ratio (1080×1920 · 9:16)</span>
        <span>·</span>
        <a href={exitMobileHref} className="font-semibold text-slate-200 underline-offset-2 hover:underline">
          Switch to desktop view
        </a>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <MobileFrame>
      <ThemeProvider>
        <WelcomeSplash />
        <BrowserRouter>
          <AuthProvider>
            <RealtimeProvider>
              <Routes>
                <Route path="/" element={<AuthPage />} />
                <Route path="/app/*" element={<PortalShell />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </RealtimeProvider>
          </AuthProvider>
        </BrowserRouter>
      </ThemeProvider>
    </MobileFrame>
  );
}

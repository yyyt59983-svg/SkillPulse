import { useEffect, useState } from 'react';

export function WelcomeSplash() {
  const [visible, setVisible] = useState(true);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => setFading(true), 2650);
    const hideTimer = window.setTimeout(() => setVisible(false), 3000);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#f8f7f4] px-6 text-center transition-opacity duration-300 ${
        fading ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
      role="status"
      aria-live="polite"
    >
      <div className="w-full max-w-xs space-y-5 animate-fade-up">
        <div className="mx-auto h-32 w-32 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-soft">
          <img
            src="/skillpulse-logo.jpg"
            alt="SkillPulse Logo"
            className="h-full w-full object-cover"
          />
        </div>
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-linkedin">Welcome to</p>
          <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight text-ink">
            Skill<span className="text-coral">Pulse</span>
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            Share career reels, post verified certificates, and connect with top talent & companies.
          </p>
        </div>
        <div className="mx-auto h-1.5 w-40 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full w-full origin-left animate-[pulse_1.2s_ease-in-out_infinite] rounded-full bg-gradient-to-r from-ink via-linkedin to-coral" />
        </div>
      </div>
    </div>
  );
}

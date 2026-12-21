import {
  AlertTriangle,
  ArrowRight,
  Award,
  BadgeCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  GraduationCap,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingUp,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx, initials, scoreTone } from '../lib/format';
import type { RoadmapStep, ScoreBreakdown as Breakdown, SyncResult } from '../types';

// ---------------------------------------------------------------------------
// Brand + primitives
// ---------------------------------------------------------------------------

export function Logo({ dark = false, compact = false, className }: { dark?: boolean; compact?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2.5', className)}>
      <span className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-card">
        <img src="/skillpulse-logo.jpg" alt="SkillPulse" className="h-full w-full object-cover object-top" />
      </span>
      {!compact && (
        <span className={cx('font-display text-[21px] font-extrabold tracking-[-0.04em]', dark ? 'text-white' : 'text-ink')}>
          Skill<span className="text-coral">Pulse</span>
        </span>
      )}
    </span>
  );
}

const AVATAR_SIZES = {
  xs: 'h-7 w-7 text-[10px]',
  sm: 'h-9 w-9 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-16 w-16 text-lg',
  xl: 'h-24 w-24 text-2xl',
};

const AVATAR_TONES = [
  'from-violet-500 to-indigo-600',
  'from-coral to-orange-500',
  'from-teal-500 to-emerald-600',
  'from-fuchsia-500 to-purple-600',
  'from-sky-500 to-blue-600',
  'from-amber-500 to-orange-600',
];

export function Avatar({ name, src, size = 'md', className }: { name: string; src?: string | null; size?: keyof typeof AVATAR_SIZES; className?: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setBroken(false);
  }, [src]);
  const tone = AVATAR_TONES[Math.abs(Array.from(name).reduce((sum, char) => sum + char.charCodeAt(0), 0)) % AVATAR_TONES.length];
  return (
    <span className={cx('relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br font-display font-bold text-white', tone, AVATAR_SIZES[size], className)}>
      {src && !broken ? <img src={src} alt={name} onError={() => setBroken(true)} className="h-full w-full object-cover" /> : initials(name)}
    </span>
  );
}

export function ProviderBlueBadge({
  verified = true,
  size = 'md',
  title,
  className,
}: {
  verified?: boolean;
  size?: 'sm' | 'md' | 'lg';
  title?: string;
  className?: string;
}) {
  const sizes = { sm: 'h-4 w-4', md: 'h-5 w-5', lg: 'h-6 w-6' };
  const label = title ?? (verified ? 'Verified Company & Job Provider' : 'Company & Job Provider');
  return (
    <span className={cx('inline-flex shrink-0 items-center', className)} title={label} aria-label={label}>
      <BadgeCheck className={cx(sizes[size], 'fill-[#1D9BF0] text-white')} />
    </span>
  );
}

export function VerifiedBadge({ verified, label, className }: { verified: boolean; label?: string; className?: string }) {
  if (verified) {
    return (
      <span className={cx('inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700', className)}>
        <BadgeCheck className="h-3.5 w-3.5" /> {label ?? 'Verified recruiter'}
      </span>
    );
  }
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800', className)}>
      <ShieldAlert className="h-3.5 w-3.5" /> {label ?? 'Unverified'}
    </span>
  );
}

export function FitPill({ score, size = 'md', className, onClick }: { score: number; size?: 'sm' | 'md' | 'lg'; className?: string; onClick?: () => void }) {
  const tone = scoreTone(score);
  const toneClass =
    tone === 'high'
      ? 'bg-emerald-500 text-white ring-emerald-500/25'
      : tone === 'mid'
        ? 'bg-amber-400 text-ink ring-amber-400/30'
        : 'bg-white/95 text-ink ring-black/10';
  const sizeClass = size === 'lg' ? 'px-4 py-2 text-base' : size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-3 py-1 text-xs';
  const content = (
    <>
      <span className="relative flex h-1.5 w-1.5">
        <span className={cx('absolute inline-flex h-full w-full animate-ping rounded-full opacity-60', tone === 'high' ? 'bg-white' : tone === 'mid' ? 'bg-ink' : 'bg-coral')} />
        <span className={cx('relative inline-flex h-1.5 w-1.5 rounded-full', tone === 'high' ? 'bg-white' : tone === 'mid' ? 'bg-ink' : 'bg-coral')} />
      </span>
      <span className="font-display font-extrabold tabular-nums">{Math.round(score)}%</span>
      <span className="font-semibold opacity-80">fit</span>
    </>
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cx('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-bold shadow-sm ring-2 transition hover:scale-[1.03]', toneClass, sizeClass, className)}>
        {content}
      </button>
    );
  }
  return <span className={cx('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-bold shadow-sm ring-2', toneClass, sizeClass, className)}>{content}</span>;
}

export function StatusPill({ status, className }: { status: string; className?: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    quick_applied: { label: 'Quick Applied', cls: 'border-slate-200 bg-slate-100 text-slate-700' },
    shortlisted: { label: 'Shortlisted', cls: 'border-sky-200 bg-sky-50 text-sky-700' },
    interview: { label: 'Interview', cls: 'border-violet-200 bg-violet-50 text-violet-700' },
    offer: { label: 'Offer', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
    rejected: { label: 'Rejected', cls: 'border-rose-200 bg-rose-50 text-rose-700' },
    verified: { label: 'Verified', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
    pending_review: { label: 'Pending Review', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
    self_declared: { label: 'Self-Declared', cls: 'border-slate-200 bg-slate-100 text-slate-700' },
    active: { label: 'Active', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
    closed: { label: 'Closed', cls: 'border-slate-200 bg-slate-100 text-slate-600' },
    learning: { label: 'Learning in progress', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
    showcase: { label: 'Showcase', cls: 'border-violet-200 bg-violet-50 text-violet-700' },
    completed: { label: 'Completed', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  };
  const item = map[status] ?? { label: status, cls: 'border-slate-200 bg-slate-100 text-slate-700' };
  return <span className={cx('inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold', item.cls, className)}>{item.label}</span>;
}

export function Spinner({ label, className }: { label?: string; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2 text-sm font-medium text-ink-soft', className)}>
      <Loader2 className="h-4 w-4 animate-spin" /> {label}
    </span>
  );
}

export function PageLoader({ label = 'Loading your workspace…' }: { label?: string }) {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-ink-soft">
      <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-ink text-coral shadow-card">
        <Loader2 className="h-6 w-6 animate-spin" />
      </span>
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

export function Notice({ tone = 'info', children, onClose, className }: { tone?: 'info' | 'success' | 'warn' | 'error'; children: ReactNode; onClose?: () => void; className?: string }) {
  const tones = {
    info: 'border-sky-200 bg-sky-50 text-sky-900',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    warn: 'border-amber-200 bg-amber-50 text-amber-900',
    error: 'border-rose-200 bg-rose-50 text-rose-900',
  };
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'warn' || tone === 'error' ? AlertTriangle : Info;
  return (
    <div className={cx('flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm', tones[tone], className)} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1 leading-relaxed">{children}</div>
      {onClose && (
        <button type="button" onClick={onClose} className="rounded-full p-1 opacity-60 transition hover:bg-black/5 hover:opacity-100" aria-label="Dismiss message">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

export function EmptyState({ icon: Icon = Sparkles, title, text, action, className }: { icon?: LucideIcon; title: string; text: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex flex-col items-center justify-center rounded-3xl border border-dashed border-ink/15 bg-white/60 px-6 py-12 text-center', className)}>
      <span className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-ink/[0.05] text-ink-soft">
        <Icon className="h-5 w-5" />
      </span>
      <h3 className="font-display text-lg font-bold text-ink">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-ink-soft">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function StatCard({ label, value, hint, icon: Icon, tone = 'ink', className }: { label: string; value: ReactNode; hint?: string; icon?: LucideIcon; tone?: 'ink' | 'coral' | 'violet' | 'mint' | 'amber'; className?: string }) {
  const tones = {
    ink: 'bg-ink text-white',
    coral: 'bg-coral text-white',
    violet: 'bg-violet text-white',
    mint: 'bg-mint text-white',
    amber: 'bg-amber-400 text-ink',
  };
  return (
    <div className={cx('card p-4 sm:p-5', className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="kicker">{label}</p>
          <p className="mt-2 font-display text-2xl font-extrabold leading-none tracking-tight sm:text-[28px]">{value}</p>
          {hint && <p className="mt-2 text-xs leading-relaxed text-ink-soft">{hint}</p>}
        </div>
        {Icon && (
          <span className={cx('inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl', tones[tone])}>
            <Icon className="h-[18px] w-[18px]" />
          </span>
        )}
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, children, className }: { title: string; subtitle?: string; children?: ReactNode; className?: string }) {
  return (
    <header className={cx('flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between', className)}>
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-bold tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-sm leading-relaxed text-ink-soft">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function SectionHeading({ kicker, title, text, action, className }: { kicker?: string; title: string; text?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex flex-wrap items-end justify-between gap-3', className)}>
      <div className="min-w-0 flex-1 max-w-2xl">
        {kicker && <p className="kicker mb-1">{kicker}</p>}
        <h2 className="font-display text-lg font-bold text-ink sm:text-xl">{title}</h2>
        {text && <p className="mt-1 text-sm leading-relaxed text-ink-soft">{text}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: string; subtitle?: string; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;
  const widths = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' };
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center p-0 sm:items-center sm:p-5" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" className="absolute inset-0 bg-ink/55 backdrop-blur-sm" onClick={onClose} aria-label="Close dialog" />
      <div className={cx('relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl animate-fade-up sm:rounded-2xl', widths[size])}>
        <div className="flex items-start justify-between gap-4 border-b border-ink/[0.07] px-5 py-4 sm:px-6 sm:py-5">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-extrabold text-ink sm:text-xl">{title}</h2>
            {subtitle && <p className="mt-1 text-sm leading-relaxed text-ink-soft">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="rounded-full bg-ink/[0.05] p-2 text-ink-soft transition hover:bg-ink/10 hover:text-ink" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ink/[0.07] bg-cloud/40 px-5 py-4 sm:px-6">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// Skill picker
// ---------------------------------------------------------------------------

interface SkillPickerProps {
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  allowCustom?: boolean;
  compact?: boolean;
}

export function SkillPicker({ options, selected, onChange, placeholder = 'Search or add a skill…', allowCustom = true, compact = false }: SkillPickerProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const selectedSet = useMemo(() => new Set(selected.map((item) => item.toLowerCase())), [selected]);

  useEffect(() => {
    const onDocClick = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return options
      .filter((option) => !selectedSet.has(option.toLowerCase()))
      .filter((option) => !needle || option.toLowerCase().includes(needle))
      .slice(0, 24);
  }, [options, query, selectedSet]);

  const add = (value: string) => {
    const cleanValue = value.trim();
    if (!cleanValue) return;
    if (!selectedSet.has(cleanValue.toLowerCase())) onChange([...selected, cleanValue]);
    setQuery('');
    setOpen(false);
  };

  return (
    <div ref={wrapRef} className="relative">
      {selected.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {selected.map((skill) => (
            <span key={skill} className="inline-flex items-center gap-1 rounded-full border border-violet/20 bg-violet/10 px-2.5 py-1 text-xs font-semibold text-violet">
              {skill}
              <button type="button" onClick={() => onChange(selected.filter((item) => item !== skill))} className="rounded-full p-0.5 transition hover:bg-violet/15" aria-label={`Remove ${skill}`}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="relative">
        <input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (query.trim()) add(filtered[0] && filtered[0].toLowerCase().includes(query.trim().toLowerCase()) && !allowCustom ? filtered[0] : query);
            }
            if (event.key === 'Escape') setOpen(false);
          }}
          placeholder={placeholder}
          className={cx('input', compact && 'py-2.5')}
        />
        <Plus className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft/50" />
      </div>
      {open && (filtered.length > 0 || (allowCustom && query.trim())) && (
        <div className="absolute z-30 mt-2 max-h-60 w-full overflow-y-auto rounded-2xl border border-ink/10 bg-white p-1.5 shadow-soft">
          {filtered.map((option) => (
            <button key={option} type="button" onClick={() => add(option)} className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm text-ink transition hover:bg-cloud">
              <span>{option}</span>
              <Plus className="h-3.5 w-3.5 text-ink-soft" />
            </button>
          ))}
          {allowCustom && query.trim() && !filtered.some((option) => option.toLowerCase() === query.trim().toLowerCase()) && (
            <button type="button" onClick={() => add(query)} className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm font-semibold text-violet transition hover:bg-violet/5">
              <span>Add “{query.trim()}”</span>
              <Plus className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Explainable score breakdown
// ---------------------------------------------------------------------------

const COMPONENT_META: Array<{
  key: keyof Breakdown['components'];
  title: string;
  weight: string;
  icon: LucideIcon;
  bar: string;
  iconClass: string;
}> = [
  { key: 'hard_skills', title: 'Hard skills coverage', weight: '50%', icon: Target, bar: 'bg-coral', iconClass: 'bg-coral/10 text-coral' },
  { key: 'semantic', title: 'Vector / semantic fit', weight: '25%', icon: Sparkles, bar: 'bg-violet', iconClass: 'bg-violet/10 text-violet' },
  { key: 'verified_credentials', title: 'Verified credentials', weight: '15%', icon: Award, bar: 'bg-amber-400', iconClass: 'bg-amber-100 text-amber-700' },
  { key: 'rejection_loop', title: 'Rejection-loop adjustment', weight: '10%', icon: RefreshCw, bar: 'bg-mint', iconClass: 'bg-mint/10 text-mint' },
];

function componentSummary(key: keyof Breakdown['components'], breakdown: Breakdown): { label: string; text: string } {
  const c = breakdown.components;
  if (key === 'hard_skills') {
    return {
      label: `${Math.round(c.hard_skills.score * 100)}% coverage`,
      text: `${c.hard_skills.required_matched.length}/${c.hard_skills.required_total} required (1.0×) · ${c.hard_skills.preferred_matched.length}/${c.hard_skills.preferred_total} preferred (0.5×) · taxonomy aliases normalized`,
    };
  }
  if (key === 'semantic') {
    return {
      label: `cos ${c.semantic.cosine.toFixed(3)}`,
      text: `Cosine similarity between the ${c.semantic.vector_dim}-dimensional profile and job vectors · ${c.semantic.vector_source}`,
    };
  }
  if (key === 'verified_credentials') {
    return {
      label: `${c.verified_credentials.verified_count} verified · ${c.verified_credentials.pending_count} pending`,
      text: 'Mapped required skills earn 1.0× for Verified, 0.5× for Pending Review and 0.25× for Self-Declared.',
    };
  }
  const f = c.rejection_loop;
  return {
    label: f.log_count ? `${f.log_count} log${f.log_count > 1 ? 's' : ''} · ${f.raw_delta >= 0 ? '+' : ''}${f.raw_delta.toFixed(2)} Δ` : 'Neutral baseline',
    text: `Starts at ${f.baseline.toFixed(2)}. Each unresolved relevant tag removes ${f.penalty_per_unresolved_tag.toFixed(2)}; a certificate mapped to that skill recovers up to +${f.recovery_per_verified_tag.toFixed(2)} × status factor.`,
  };
}

export function ScoreBreakdown({ breakdown, compact = false, showTotal = true }: { breakdown: Breakdown; compact?: boolean; showTotal?: boolean }) {
  const [openKey, setOpenKey] = useState<string | null>(compact ? null : 'hard_skills');
  const c = breakdown.components;
  return (
    <div className="space-y-3">
      {showTotal && (
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl bg-ink px-4 py-4 text-white sm:px-5">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-white/55">Explainable fit score</p>
            <p className="mt-1 font-display text-3xl font-extrabold leading-none">
              {breakdown.total.toFixed(1)}
              <span className="ml-1 text-base font-semibold text-white/55">/ 100</span>
            </p>
          </div>
          <p className="max-w-xs text-right text-[11px] leading-relaxed text-white/60">
            {breakdown.formula}
          </p>
        </div>
      )}

      {breakdown.cold_start && (
        <Notice tone="info" className="!rounded-2xl">
          <strong>Cold-start scoring is active.</strong> No resume or certificates yet, so the score is seeded from your {breakdown.cold_start_basis.join(' + ').toLowerCase()}.
        </Notice>
      )}

      {COMPONENT_META.map((meta) => {
        const component = c[meta.key];
        const summary = componentSummary(meta.key, breakdown);
        const Icon = meta.icon;
        const isOpen = openKey === meta.key;
        const pct = Math.max(0, Math.min(100, component.score * 100));
        return (
          <div key={meta.key} className="rounded-2xl border border-ink/[0.07] bg-white">
            <button type="button" onClick={() => setOpenKey(isOpen ? null : meta.key)} className="flex w-full items-center gap-3 px-3.5 py-3 text-left sm:px-4" aria-expanded={isOpen}>
              <span className={cx('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', meta.iconClass)}>
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
                  <span className="text-sm font-bold text-ink">
                    {meta.title} <span className="ml-0.5 text-xs font-semibold text-ink-soft/60">{meta.weight}</span>
                  </span>
                  <span className="text-xs font-bold tabular-nums text-ink">
                    {component.weighted.toFixed(1)} <span className="font-medium text-ink-soft/60">/ {meta.key === 'hard_skills' ? 50 : meta.key === 'semantic' ? 25 : meta.key === 'verified_credentials' ? 15 : 10} pts</span>
                  </span>
                </span>
                <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-ink/[0.06]">
                  <span className={cx('block h-full rounded-full transition-all duration-500', meta.bar)} style={{ width: `${pct}%` }} />
                </span>
                <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-soft">
                  <span className="font-bold text-ink-soft">{summary.label}</span>
                  {!compact && <span className="hidden sm:inline">· {summary.text}</span>}
                </span>
              </span>
              <ChevronDown className={cx('h-4 w-4 shrink-0 text-ink-soft/60 transition', isOpen && 'rotate-180')} />
            </button>
            {isOpen && (
              <div className="border-t border-ink/[0.06] px-4 pb-4 pt-3.5 text-xs leading-relaxed text-ink-soft sm:px-5">
                <p>{summary.text}</p>
                {meta.key === 'hard_skills' && (
                  <div className="mt-3 space-y-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      <span className="chip border-emerald-200 bg-emerald-50 text-emerald-800">{c.hard_skills.required_matched.length} required matched</span>
                      {c.hard_skills.required_missing.map((skill) => (
                        <span key={skill} className="chip border-rose-200 bg-rose-50 text-rose-700">{skill} · missing</span>
                      ))}
                      {c.hard_skills.preferred_missing.map((skill) => (
                        <span key={skill} className="chip border-amber-200 bg-amber-50 text-amber-800">{skill} · preferred gap</span>
                      ))}
                    </div>
                    {breakdown.extra_skills.length > 0 && (
                      <p><strong className="text-ink">Simulated skills:</strong> {breakdown.extra_skills.join(', ')}</p>
                    )}
                  </div>
                )}
                {meta.key === 'semantic' && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <span className="chip">cosine = {c.semantic.cosine.toFixed(4)}</span>
                    <span className="chip">{c.semantic.vector_dim}-d vectors</span>
                    <span className="chip">{c.semantic.vector_source}</span>
                  </div>
                )}
                {meta.key === 'verified_credentials' && (
                  <div className="mt-3 space-y-2">
                    {c.verified_credentials.contributors.length === 0 ? (
                      <p>No uploaded certificate maps to a required skill for this role yet.</p>
                    ) : (
                      c.verified_credentials.contributors.map((item) => (
                        <div key={item.skill} className="flex flex-wrap items-center gap-2 rounded-xl bg-cloud/60 px-3 py-2">
                          <span className="font-bold text-ink">{item.skill}</span>
                          <span className="chip">{item.factor}× × 1.0</span>
                          <span className="chip">{item.status.replace('_', ' ')}</span>
                          <span className="text-[11px] text-ink-soft">{item.certificates.join(', ')}</span>
                        </div>
                      ))
                    )}
                  </div>
                )}
                {meta.key === 'rejection_loop' && (
                  <div className="mt-3 space-y-2">
                    {c.rejection_loop.penalties.length === 0 && c.rejection_loop.recoveries.length === 0 ? (
                      <p>No relevant rejection tags for this role. The neutral 0.50 baseline applies.</p>
                    ) : (
                      <>
                        {c.rejection_loop.penalties.map((item, index) => (
                          <div key={`${item.log_id}-${item.tag}-${index}`} className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-100 bg-rose-50/70 px-3 py-2">
                            <TrendingUp className="h-3.5 w-3.5 rotate-180 text-rose-600" />
                            <span className="font-bold text-rose-800">{item.tag} → {item.skill}</span>
                            <span className="chip border-rose-200 bg-white text-rose-700">{item.delta.toFixed(2)} unresolved</span>
                            <span className="text-[11px] text-rose-700/80">{item.company_name || 'Interview'}</span>
                          </div>
                        ))}
                        {c.rejection_loop.recoveries.map((item, index) => (
                          <div key={`${item.log_id}-${item.tag}-${index}`} className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50/70 px-3 py-2">
                            <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
                            <span className="font-bold text-emerald-800">{item.tag} → {item.skill}</span>
                            <span className="chip border-emerald-200 bg-white text-emerald-700">+{item.delta.toFixed(3)} · {item.factor}× cert</span>
                            <span className="text-[11px] text-emerald-700/80">{item.company_name || 'Interview'}</span>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      <p className="px-1 text-[11px] leading-relaxed text-ink-soft/80">
        Weights: 50% hard skills + 25% vector fit + 15% verified credentials + 10% rejection-loop adjustment. The four weighted parts add up to the score out of 100.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Roadmaps
// ---------------------------------------------------------------------------

const STEP_STATUS: Record<string, { label: string; cls: string; icon: LucideIcon }> = {
  pending: { label: 'To do', cls: 'border-rose-200 bg-rose-50 text-rose-700', icon: Circle },
  recovering: { label: 'Recovering', cls: 'border-amber-200 bg-amber-50 text-amber-800', icon: RefreshCw },
  recovered: { label: 'Recovered', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700', icon: CheckCircle2 },
};

const STEP_PRIORITY: Record<string, string> = {
  critical: 'border-coral/25 bg-coral/10 text-[#c53b29]',
  high: 'border-amber-200 bg-amber-50 text-amber-800',
  medium: 'border-slate-200 bg-slate-100 text-slate-600',
};

export function RoadmapList({ steps, emptyText = 'No open skill gaps for this role. Keep building proof of work.' }: { steps: RoadmapStep[]; emptyText?: string }) {
  if (!steps.length) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm text-emerald-900">
        <CheckCircle2 className="h-5 w-5 shrink-0" /> {emptyText}
      </div>
    );
  }
  return (
    <div className="space-y-2.5">
      {steps.map((step) => {
        const status = STEP_STATUS[step.status] ?? STEP_STATUS.pending;
        const StatusIcon = status.icon;
        return (
          <details key={step.skill} className="group rounded-2xl border border-ink/[0.08] bg-white open:shadow-card">
            <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 [&::-webkit-details-marker]:hidden">
              <span className={cx('inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border', status.cls)}>
                <StatusIcon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-sm font-bold text-ink">{step.skill}</span>
                  <span className={cx('rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide', STEP_PRIORITY[step.priority])}>{step.priority}</span>
                  <span className={cx('rounded-full border px-2 py-0.5 text-[10px] font-bold', status.cls)}>{status.label}</span>
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-ink-soft">{step.why}</span>
              </span>
              <span className="hidden shrink-0 items-center gap-1 text-[11px] font-medium text-ink-soft sm:flex">
                <Clock className="h-3.5 w-3.5" /> ~{step.estimated_hours}h
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-ink-soft/60 transition group-open:rotate-180" />
            </summary>
            <div className="border-t border-ink/[0.06] px-4 pb-4 pt-3 text-xs leading-relaxed text-ink-soft">
              {step.evidence && <p className="mb-2"><strong className="text-ink">Evidence:</strong> {step.evidence}</p>}
              <ol className="space-y-1.5">
                {step.actions.map((action, index) => (
                  <li key={index} className="flex items-start gap-2">
                    <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-[10px] font-bold text-ink">{index + 1}</span>
                    {action}
                  </li>
                ))}
              </ol>
            </div>
          </details>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Closed-loop sync summary
// ---------------------------------------------------------------------------

export function SyncSummary({ sync, message }: { sync: SyncResult; message?: string }) {
  const hasChanges = sync.new_analyses.length > 0 || sync.updated_applications.length > 0;
  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4">
      <div className="flex items-start gap-2.5">
        <Zap className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
        <div className="min-w-0 flex-1 space-y-2">
          {message && <p className="text-sm font-semibold text-emerald-950">{message}</p>}
          {sync.new_analyses.length > 0 && (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800/80">New analysis snapshots</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {sync.new_analyses.map((item) => (
                  <span key={item.analysis_id} className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-900">
                    {item.job_title} <span className="tabular-nums">{item.match_score.toFixed(1)}%</span>
                  </span>
                ))}
              </div>
            </div>
          )}
          {sync.updated_applications.length > 0 && (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800/80">Stored application scores refreshed</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {sync.updated_applications.map((item) => (
                  <span key={item.application_id} className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-900">
                    Application #{item.application_id} <span className="tabular-nums">{item.match_score.toFixed(1)}%</span>
                  </span>
                ))}
              </div>
            </div>
          )}
          {!hasChanges && (
            <p className="text-xs leading-relaxed text-emerald-900">
              Mapped skills are now active for live fit scores. Run an analysis in Skill AI to save a new score snapshot for this role.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------

export function InlineLink({ href, children, external = true, className }: { href: string; children: ReactNode; external?: boolean; className?: string }) {
  return (
    <a href={href} target={external ? '_blank' : undefined} rel={external ? 'noreferrer' : undefined} className={cx('inline-flex items-center gap-1 text-sm font-semibold text-violet underline-offset-2 transition hover:underline', className)}>
      {children} {external && <ArrowRight className="h-3.5 w-3.5 -rotate-45" />}
    </a>
  );
}

export function VerifiedSkillIcon() {
  return <BadgeCheck className="h-3.5 w-3.5 text-sky-600" />;
}

export function EducationLine({ college, degree, gradYear }: { college: string; degree: string; gradYear: number | null }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-soft">
      <GraduationCap className="h-3.5 w-3.5" /> {[degree, college, gradYear].filter(Boolean).join(' · ')}
    </span>
  );
}

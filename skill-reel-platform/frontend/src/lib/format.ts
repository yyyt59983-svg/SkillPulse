export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ');
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'SP';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function formatDate(value: string | null | undefined, withTime = false): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

export function timeAgo(value: string | null | undefined): string {
  if (!value) return '';
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}

export function compactNumber(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(value);
}

export function scoreTone(score: number): 'high' | 'mid' | 'low' {
  if (score >= 75) return 'high';
  if (score >= 55) return 'mid';
  return 'low';
}

export const DOMAIN_STYLES: Record<string, { chip: string; dot: string; bar: string; soft: string }> = {
  'Data Analysis': { chip: 'bg-sky-50 text-sky-700 border-sky-200', dot: 'bg-sky-500', bar: 'bg-sky-500', soft: 'from-sky-500/20 to-cyan-400/10' },
  'AI/ML': { chip: 'bg-violet-50 text-violet-700 border-violet-200', dot: 'bg-violet-500', bar: 'bg-violet-500', soft: 'from-violet-500/25 to-fuchsia-400/10' },
  'Full-Stack': { chip: 'bg-amber-50 text-amber-800 border-amber-200', dot: 'bg-amber-500', bar: 'bg-amber-500', soft: 'from-amber-500/25 to-orange-400/10' },
  'Cloud/DevOps': { chip: 'bg-teal-50 text-teal-700 border-teal-200', dot: 'bg-teal-500', bar: 'bg-teal-500', soft: 'from-teal-500/25 to-emerald-400/10' },
  Cybersecurity: { chip: 'bg-rose-50 text-rose-700 border-rose-200', dot: 'bg-rose-500', bar: 'bg-rose-500', soft: 'from-rose-500/25 to-pink-400/10' },
};

export function domainStyle(domain: string) {
  return DOMAIN_STYLES[domain] ?? { chip: 'bg-slate-100 text-slate-700 border-slate-200', dot: 'bg-slate-500', bar: 'bg-slate-500', soft: 'from-slate-500/20 to-slate-300/10' };
}

export const TRIGGER_LABELS: Record<string, string> = {
  manual: 'Manual scan',
  quick_apply: 'Quick Apply',
  seed_quick_apply: 'Seeded application',
  certificate_sync: 'Certificate upload',
  certificate_verified: 'Credential verified',
  certificate_removed: 'Certificate removed',
  resume_upload: 'Resume upload',
  rejection_feedback: 'Rejection feedback',
  profile_update: 'Profile update',
};

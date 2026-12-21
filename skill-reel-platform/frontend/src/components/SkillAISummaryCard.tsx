import { Award, BadgeCheck, BrainCircuit, Briefcase, Sparkles, TrendingUp } from 'lucide-react';
import { cx, domainStyle } from '../lib/format';
import type { SkillAISummary } from '../types';

export function SkillAISummaryCard({
  summary,
  viewerRole = 'visitor',
  title,
  subtitle,
  compact = false,
}: {
  summary: SkillAISummary | null | undefined;
  viewerRole?: 'self' | 'visitor';
  title?: string;
  subtitle?: string;
  compact?: boolean;
}) {
  if (!summary) return null;

  const heading = title ?? (viewerRole === 'self' ? 'Overall AI Skill & Field Strength' : 'AI Verified Skill & Field Strength');
  const sub =
    subtitle ??
    (viewerRole === 'self'
      ? 'Updated automatically after every uploaded certificate post, showcase reel, and resume scan.'
      : 'Live AI assessment of this candidate’s strongest career tracks and skills from uploaded posts, reels & resume.');

  const fields = [...(summary.fields ?? [])].sort(
    (a, b) => b.readiness_pct - a.readiness_pct || b.probability - a.probability,
  );
  const strongSkills = summary.strong_skills ?? [];

  return (
    <section
      className={cx(
        'min-w-0 rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-slate-50 via-white to-indigo-50/40 shadow-sm',
        compact ? 'p-4' : 'p-5',
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <BrainCircuit className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold leading-snug text-ink">{heading}</h3>
              <p className="mt-0.5 text-[11px] leading-relaxed text-ink-soft">{sub}</p>
            </div>
          </div>
        </div>
        {summary.top_field && (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800">
            <TrendingUp className="h-3.5 w-3.5 text-indigo-600" />
            Strongest: {summary.top_field} · {Math.round(summary.top_field_pct)}%
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-medium text-ink-soft">
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5">
          <Award className="h-3 w-3 text-amber-600" />
          {summary.certificates_count} certificate{summary.certificates_count === 1 ? '' : 's'}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5">
          <Sparkles className="h-3 w-3 text-violet" />
          {summary.posts_analyzed} post{summary.posts_analyzed === 1 ? '' : 's'} analyzed
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5">
          <Briefcase className="h-3 w-3 text-sky-600" />
          {summary.total_skills} mapped skill{summary.total_skills === 1 ? '' : 's'}
        </span>
      </div>

      {fields.length > 0 && (
        <div className="mt-4 space-y-2.5">
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-500">
            Career Field Job Readiness (%)
          </p>
          <div className="space-y-2.5">
            {fields.map((field, index) => {
              const style = domainStyle(field.domain);
              const pct = Math.max(0, Math.min(100, Math.round(field.readiness_pct)));
              const isBest = index === 0 && pct > 0;
              return (
                <div
                  key={field.domain}
                  className={cx(
                    'rounded-xl border p-2.5 transition',
                    isBest ? 'border-indigo-200 bg-white shadow-sm' : 'border-slate-200/80 bg-white/80',
                  )}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex min-w-0 items-center gap-2 font-semibold text-ink">
                      <span className={cx('h-2.5 w-2.5 shrink-0 rounded-full', style.dot)} />
                      <span className="truncate">{field.domain}</span>
                      {isBest && (
                        <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                          Best fit
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 font-display text-xs font-extrabold tabular-nums text-ink">
                      {pct}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={cx('h-full rounded-full transition-all duration-500', style.bar)}
                      style={{ width: `${Math.max(pct, 3)}%` }}
                    />
                  </div>
                  {(field.matched_skills.length > 0 || field.missing_skills.length > 0) && (
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[10px] text-ink-soft">
                      <span className="truncate">
                        {field.matched_skills.length > 0
                          ? `Matched: ${field.matched_skills.slice(0, 4).join(', ')}`
                          : 'No direct field skills matched yet'}
                      </span>
                      {field.missing_skills.length > 0 && (
                        <span className="truncate text-slate-400">
                          Gap: {field.missing_skills.slice(0, 2).join(', ')}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="mt-4">
        <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-500">
          Strongest Individual Skills (% Strength)
        </p>
        {strongSkills.length === 0 ? (
          <p className="mt-2 rounded-xl border border-dashed border-slate-200 bg-white/70 px-3 py-3 text-xs text-ink-soft">
            {viewerRole === 'self'
              ? 'Upload certificates, video reels, or scan your resume in Skill AI to calculate skill percentages.'
              : 'No uploaded certificates, skills, or resume analyzed for this candidate yet.'}
          </p>
        ) : (
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {strongSkills.slice(0, compact ? 6 : 8).map((item) => {
              const style = domainStyle(item.domain);
              return (
                <div
                  key={item.skill}
                  className="rounded-xl border border-slate-200/80 bg-white px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-bold text-ink">
                      {item.verified && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-sky-600" />}
                      <span className="truncate">{item.skill}</span>
                    </span>
                    <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-indigo-700">
                      {item.strength_pct}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={cx('h-full rounded-full', style.bar)}
                      style={{ width: `${item.strength_pct}%` }}
                    />
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-ink-soft">
                    <span className="truncate">{item.domain}</span>
                    <span className="truncate text-slate-400">{item.sources.join(' · ')}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

import { Award, BadgeCheck, BrainCircuit, Code2, Sparkles, TrendingUp } from 'lucide-react';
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

  const strongSkills = summary.strong_skills ?? [];
  const topSkill = strongSkills[0];
  const heading =
    title ?? (viewerRole === 'self' ? 'Technical Skills from Certificates' : 'Verified Technical Skills');
  const sub =
    subtitle ??
    (viewerRole === 'self'
      ? 'Automatically analyzed from all your uploaded certificates, showcase reels, and resume.'
      : 'Technical skills and percentages obtained by analyzing this candidate’s uploaded certificates and posts.');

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
        {topSkill && (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800">
            <TrendingUp className="h-3.5 w-3.5 text-indigo-600" />
            Top Skill: {topSkill.skill} · {topSkill.strength_pct}%
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-medium text-ink-soft">
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5">
          <Award className="h-3 w-3 text-amber-600" />
          {summary.certificates_count} certificate{summary.certificates_count === 1 ? '' : 's'} analyzed
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5">
          <Sparkles className="h-3 w-3 text-violet" />
          {summary.posts_analyzed} post{summary.posts_analyzed === 1 ? '' : 's'}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5">
          <Code2 className="h-3 w-3 text-sky-600" />
          {strongSkills.length} technical skill{strongSkills.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="mt-4">
        <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-500">
          Analyzed Technical Skills (% Strength)
        </p>
        {strongSkills.length === 0 ? (
          <p className="mt-2 rounded-xl border border-dashed border-slate-200 bg-white/70 px-3 py-3 text-xs text-ink-soft">
            {viewerRole === 'self'
              ? 'Upload certificates (for skills like CSS, Java, Python, SQL, React) to automatically analyze and display your technical skill percentages here.'
              : 'No technical certificates or skills analyzed for this candidate yet.'}
          </p>
        ) : (
          <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
            {strongSkills.slice(0, compact ? 10 : 16).map((item) => {
              const style = domainStyle(item.domain);
              return (
                <div
                  key={item.skill}
                  className="rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-bold text-ink">
                      {item.verified ? (
                        <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-sky-600" />
                      ) : (
                        <span className={cx('h-2 w-2 shrink-0 rounded-full', style.dot)} />
                      )}
                      <span className="truncate">{item.skill}</span>
                    </span>
                    <span className="shrink-0 font-mono text-xs font-extrabold tabular-nums text-indigo-700">
                      {item.strength_pct}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={cx('h-full rounded-full transition-all duration-500', style.bar)}
                      style={{ width: `${item.strength_pct}%` }}
                    />
                  </div>
                  {item.sources.length > 0 && (
                    <p className="mt-1.5 truncate text-[10px] text-ink-soft">
                      Detected from: <span className="font-medium text-ink">{item.sources.join(' · ')}</span>
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

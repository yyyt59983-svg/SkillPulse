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
    <section className={cx('card', compact ? 'p-4 sm:p-5' : 'card-pad')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <BrainCircuit className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold leading-snug text-ink">{heading}</h3>
              <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">{sub}</p>
            </div>
          </div>
        </div>
        {topSkill && (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800 dark:border-indigo-500/40 dark:bg-indigo-950/60 dark:text-indigo-200">
            <TrendingUp className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-300" />
            Top Skill: {topSkill.skill} · {topSkill.strength_pct}%
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-medium text-ink-soft">
        <span className="chip">
          <Award className="h-3.5 w-3.5 text-amber-500" />
          {summary.certificates_count} certificate{summary.certificates_count === 1 ? '' : 's'} analyzed
        </span>
        <span className="chip">
          <Sparkles className="h-3.5 w-3.5 text-violet" />
          {summary.posts_analyzed} post{summary.posts_analyzed === 1 ? '' : 's'}
        </span>
        <span className="chip">
          <Code2 className="h-3.5 w-3.5 text-sky-500" />
          {strongSkills.length} technical skill{strongSkills.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="mt-4">
        <p className="label">
          Analyzed Technical Skills (% Strength)
        </p>
        {strongSkills.length === 0 ? (
          <p className="mt-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3.5 py-3 text-xs leading-relaxed text-ink-soft">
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
                  className="rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-bold text-ink">
                      {item.verified ? (
                        <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                      ) : (
                        <span className={cx('h-2 w-2 shrink-0 rounded-full', style.dot)} />
                      )}
                      <span className="truncate">{item.skill}</span>
                    </span>
                    <span className="shrink-0 font-mono text-xs font-extrabold tabular-nums text-indigo-600 dark:text-indigo-300">
                      {item.strength_pct}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-700/70">
                    <div
                      className={cx('h-full rounded-full transition-all duration-500', style.bar)}
                      style={{ width: `${item.strength_pct}%` }}
                    />
                  </div>
                  {item.sources.length > 0 && (
                    <p className="mt-1.5 truncate text-[10px] text-ink-soft">
                      Detected from: <span className="font-semibold text-ink">{item.sources.join(' · ')}</span>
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

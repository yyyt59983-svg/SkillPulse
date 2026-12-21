import {
  Activity,
  ArrowRight,
  Award,
  BadgeCheck,
  BrainCircuit,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  History,
  ListChecks,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SkillAISummaryCard } from '../../components/SkillAISummaryCard';
import {
  EmptyState,
  FitPill,
  Modal,
  Notice,
  PageLoader,
  RoadmapList,
  ScoreBreakdown,
  SectionHeading,
  Spinner,
  StatusPill,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { cx, domainStyle, formatDate, timeAgo, TRIGGER_LABELS } from '../../lib/format';
import type { Analysis, Application, DomainRanker, Job, Meta, RejectionLog, WhatIfResult } from '../../types';

const FALLBACK_TAGS = ['SQL', 'DSA', 'System Design', 'Cloud', 'Communication'];

export default function SkillAIPage() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const resumeInputRef = useRef<HTMLInputElement | null>(null);
  const simSeq = useRef(0);

  const [meta, setMeta] = useState<Meta | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [history, setHistory] = useState<Analysis[]>([]);
  const [rejections, setRejections] = useState<RejectionLog[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [ranker, setRanker] = useState<DomainRanker | null>(null);
  const [targetJobId, setTargetJobId] = useState<number | null>(null);
  const [latest, setLatest] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [resumeBusy, setResumeBusy] = useState(false);
  const [pageError, setPageError] = useState('');
  const [banner, setBanner] = useState<{ tone: 'info' | 'success' | 'warn' | 'error'; text: string } | null>(null);
  const [viewing, setViewing] = useState<Analysis | null>(null);
  const [showAllHistory, setShowAllHistory] = useState(false);

  const [simSelected, setSimSelected] = useState<string[]>([]);
  const [simResult, setSimResult] = useState<WhatIfResult | null>(null);
  const [simLoading, setSimLoading] = useState(false);

  const [rejTarget, setRejTarget] = useState('');
  const [rejTags, setRejTags] = useState<string[]>([]);
  const [rejNotes, setRejNotes] = useState('');
  const [rejBusy, setRejBusy] = useState(false);
  const [rejError, setRejError] = useState('');

  const fetchJobs = useCallback(async () => {
    const jobsRes = await api.jobs.list({ sort: 'match' });
    setJobs(jobsRes.items);
    return jobsRes.items;
  }, []);

  const loadAll = useCallback(
    async (preferredJobId?: number | null) => {
      setLoading(true);
      setPageError('');
      try {
        const [metaRes, jobsRes, historyRes, rejectionRes, appsRes, rankRes] = await Promise.all([
          api.meta(),
          api.jobs.list({ sort: 'match' }),
          api.ai.history(),
          api.ai.rejections(),
          api.jobs.myApplications(),
          api.ai.domainRanker(),
        ]);
        setMeta(metaRes);
        setJobs(jobsRes.items);
        setHistory(historyRes.items);
        setRejections(rejectionRes.items);
        setApplications(appsRes.items);
        setRanker(rankRes);
        const validId = (preferredJobId && jobsRes.items.some((job) => job.id === preferredJobId) ? preferredJobId : jobsRes.items[0]?.id) ?? null;
        setTargetJobId(validId);
        if (validId) {
          const latestRes = await api.ai.latest(validId);
          setLatest(latestRes.analysis);
        } else {
          setLatest(null);
        }
        setRejTarget((current) => {
          if (current) return current;
          if (appsRes.items[0]) return `app:${appsRes.items[0].id}`;
          return validId ? `job:${validId}` : '';
        });
      } catch (err) {
        setPageError(errorMessage(err, 'Could not load your Skill AI workspace.'));
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const targetJob = useMemo(() => jobs.find((job) => job.id === targetJobId) ?? null, [jobs, targetJobId]);

  useEffect(() => {
    if (!targetJobId) return;
    setRejTarget((current) => (current.startsWith('job:') && current !== `job:${targetJobId}` && !applications.some((app) => app.job_id === targetJobId) ? `job:${targetJobId}` : current));
  }, [targetJobId, applications]);

  const refreshDerived = useCallback(async (jobId: number) => {
    const [historyRes, rejectionRes, appsRes, rankRes, jobsRes] = await Promise.all([
      api.ai.history(),
      api.ai.rejections(),
      api.jobs.myApplications(),
      api.ai.domainRanker(),
      api.jobs.list({ sort: 'match' }),
    ]);
    const latestRes = await api.ai.latest(jobId);
    setHistory(historyRes.items);
    setRejections(rejectionRes.items);
    setApplications(appsRes.items);
    setRanker(rankRes);
    setJobs(jobsRes.items);
    setLatest(latestRes.analysis);
  }, []);

  const chooseTarget = async (jobId: number) => {
    setTargetJobId(jobId);
    setSimSelected([]);
    setSimResult(null);
    setPageError('');
    try {
      const latestRes = await api.ai.latest(jobId);
      setLatest(latestRes.analysis);
    } catch (err) {
      setPageError(errorMessage(err, 'Could not load the analysis for this role.'));
    }
  };

  const runAnalysis = async () => {
    if (!targetJobId) return;
    setAnalyzing(true);
    setBanner(null);
    try {
      const result = await api.ai.analyze(targetJobId);
      setLatest(result.analysis);
      setHistory((current) => [result.analysis, ...current]);
      setSimSelected([]);
      setSimResult(null);
      setBanner({ tone: 'success', text: `Fresh snapshot saved for ${result.analysis.job_title}: ${result.analysis.match_score.toFixed(1)}% fit.` });
      await refreshDerived(targetJobId);
    } catch (err) {
      setBanner({ tone: 'error', text: errorMessage(err, 'Could not run the analysis.') });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleResumeFile = async (file: File | undefined) => {
    if (!file) return;
    setResumeBusy(true);
    setBanner(null);
    try {
      const result = await api.ai.uploadResume(file, targetJobId ?? undefined);
      if (result.analysis) setLatest(result.analysis);
      if (result.domain_ranker) {
        setRanker(result.domain_ranker);
      } else {
        try {
          setRanker(await api.ai.domainRanker());
        } catch {
          /* ignore */
        }
      }
      await refreshUser();
      if (targetJobId) await refreshDerived(targetJobId);
      setSimSelected([]);
      setSimResult(null);
      const bestField = result.domain_ranker?.top_readiness_domain;
      const bestPct = result.domain_ranker?.top_readiness_pct;
      setBanner({
        tone: 'success',
        text: `Parsed ${result.parsed_skills.length} skill${result.parsed_skills.length === 1 ? '' : 's'} from ${result.filename}${bestField ? ` · Top field match: ${bestField} (${Math.round(bestPct ?? 0)}%)` : ''}. Profile AI & ${result.sync.new_analyses.length} job snapshot${result.sync.new_analyses.length === 1 ? '' : 's'} updated.`,
      });
    } catch (err) {
      setBanner({ tone: 'error', text: errorMessage(err, 'Could not parse that resume. Upload a PDF, DOCX, TXT or MD file.') });
    } finally {
      setResumeBusy(false);
      if (resumeInputRef.current) resumeInputRef.current.value = '';
    }
  };

  const toggleSimSkill = async (skill: string) => {
    if (!targetJobId || !latest) return;
    const next = simSelected.includes(skill) ? simSelected.filter((item) => item !== skill) : [...simSelected, skill];
    setSimSelected(next);
    setSimResult(null);
    const sequence = ++simSeq.current;
    if (!next.length) {
      setSimLoading(false);
      return;
    }
    setSimLoading(true);
    try {
      const result = await api.ai.whatIf(targetJobId, next);
      if (sequence === simSeq.current) setSimResult(result);
    } catch (err) {
      if (sequence === simSeq.current) setBanner({ tone: 'error', text: errorMessage(err, 'Could not simulate those skills.') });
    } finally {
      if (sequence === simSeq.current) setSimLoading(false);
    }
  };

  const resetSimulator = () => {
    simSeq.current += 1;
    setSimSelected([]);
    setSimResult(null);
    setSimLoading(false);
  };

  const toggleRejTag = (tag: string) => setRejTags((current) => (current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag]));

  const submitRejection = async () => {
    setRejError('');
    if (!rejTags.length) return setRejError('Pick at least one structured tag from the interview feedback.');
    const payload: { application_id?: number | null; job_id?: number | null; tags: string[]; notes: string } = { tags: rejTags, notes: rejNotes.trim() };
    if (rejTarget.startsWith('app:')) {
      const app = applications.find((item) => item.id === Number(rejTarget.slice(4)));
      if (!app) return setRejError('Choose a valid application.');
      payload.application_id = app.id;
    } else if (rejTarget.startsWith('job:')) {
      payload.job_id = Number(rejTarget.slice(4));
    } else {
      return setRejError('Choose which application or role the rejection belongs to.');
    }
    setRejBusy(true);
    setBanner(null);
    try {
      const result = await api.ai.logRejection(payload);
      const wasLog = result.log;
      setRejTags([]);
      setRejNotes('');
      setSimSelected([]);
      setSimResult(null);
      setTargetJobId(result.analysis.job_id);
      setLatest(result.analysis);
      if (result.application) setRejTarget(`app:${result.application.id}`);
      await refreshDerived(result.analysis.job_id);
      const feedback = result.analysis.score_breakdown.components.rejection_loop;
      setBanner({
        tone: 'success',
        text: `Rejection logged for ${result.analysis.job_title} (${wasLog.rejection_tags.join(', ')}). Fit is now ${result.analysis.match_score.toFixed(1)}%, the feedback component is ${feedback.score.toFixed(2)}, and your roadmap has ${result.log.updated_roadmap.length} step${result.log.updated_roadmap.length === 1 ? '' : 's'}.`,
      });
    } catch (err) {
      setRejError(errorMessage(err, 'Could not log this rejection.'));
    } finally {
      setRejBusy(false);
    }
  };

  if (loading) return <PageLoader label="Loading Skill AI…" />;

  const rejectionTags = meta?.rejection_tags ?? FALLBACK_TAGS;
  const currentRoadmap = latest?.ai_recommendations?.length ? latest.ai_recommendations : rejections[0]?.updated_roadmap ?? [];
  const visibleHistory = showAllHistory ? history : history.slice(0, 8);
  const simBefore = simResult?.before ?? (latest ? { total: latest.match_score, breakdown: latest.score_breakdown } : null);
  const simAfter = simResult?.after ?? null;
  const simulatorSkills = latest?.missing_skills ?? [];

  return (
    <div className="space-y-5">
      <div className="flex justify-center">
        <input
          ref={resumeInputRef}
          type="file"
          accept=".pdf,.docx,.txt,.md"
          className="hidden"
          onChange={(event) => void handleResumeFile(event.target.files?.[0])}
        />
        <button type="button" className="btn-secondary" onClick={() => resumeInputRef.current?.click()} disabled={resumeBusy}>
          {resumeBusy ? <Spinner label="Parsing resume…" /> : <><Upload className="h-4 w-4" /> Upload resume</>}
        </button>
      </div>

      {pageError && <Notice tone="error" onClose={() => setPageError('')}>{pageError}</Notice>}
      {banner && <Notice tone={banner.tone} onClose={() => setBanner(null)}>{banner.text}</Notice>}

      {/* Intelligent Resume-to-Field Skill Gap & Readiness Percentage Graph (only shown after resume/analysis) */}
      {ranker && (() => {
        const aiSummary = user?.seeker_profile?.skill_ai_summary;
        const resumeActive = Boolean(user?.seeker_profile?.resume_url || aiSummary?.resume_analyzed);
        const hasAnalyzed = Boolean(resumeActive || latest || history.length > 0);
        const sortedFields = [...ranker.ranking].sort(
          (a, b) => (b.readiness_pct ?? b.probability) - (a.readiness_pct ?? a.probability),
        );
        const topField = hasAnalyzed ? sortedFields[0] : null;
        return (
          <div className="space-y-5">
            <section className="card card-pad space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-sm">
                    <BrainCircuit className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="label !mb-0.5">Resume &amp; Profile Skill Gap Analyzer</p>
                    <h2 className="font-display text-lg font-extrabold leading-snug text-ink sm:text-xl">
                      Field-by-field job readiness graph (%)
                    </h2>
                    <p className="mt-0.5 text-xs text-ink-soft">
                      {hasAnalyzed
                        ? 'Calculated from your scanned resume, uploaded certificates, showcase reels, and live field roles to help you pick your best career track.'
                        : 'Upload your resume above or run an analysis on an open role to calculate your real field-by-field job readiness (%). No proxy percentages are shown before analysis.'}
                    </p>
                  </div>
                </div>
                {hasAnalyzed && topField && (
                  <div className="rounded-2xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-right dark:border-indigo-500/40 dark:bg-indigo-950/60">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">Recommended track</p>
                    <p className="font-display text-sm font-extrabold text-indigo-950 dark:text-indigo-100">
                      {topField.domain} · {Math.round(topField.readiness_pct ?? topField.probability)}%
                    </p>
                  </div>
                )}
              </div>

              {hasAnalyzed ? (
                <div className="grid gap-3 md:grid-cols-2">
                  {sortedFields.map((row, idx) => {
                    const pct = Math.max(0, Math.min(100, Math.round(row.readiness_pct ?? row.probability)));
                    const matched = row.matched_skills ?? row.evidence_skills;
                    const missing = row.missing_skills ?? [];
                    const style = domainStyle(row.domain);
                    return (
                      <div
                        key={row.domain}
                        className={cx(
                          'rounded-2xl border p-3.5 transition',
                          idx === 0
                            ? 'border-indigo-300 bg-slate-50/80 shadow-sm dark:border-indigo-500/50'
                            : 'border-slate-200 bg-white',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className={cx('h-2.5 w-2.5 shrink-0 rounded-full', style.dot)} />
                            <span className="truncate font-display text-sm font-bold text-ink">{row.domain}</span>
                            {idx === 0 && pct > 0 && (
                              <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                Top Pick
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 font-display text-lg font-extrabold tabular-nums text-ink">
                            {pct}%
                          </span>
                        </div>
                        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={cx('h-full rounded-full transition-all duration-700', style.bar)}
                            style={{ width: `${Math.max(3, pct)}%` }}
                          />
                        </div>
                        <div className="mt-2 space-y-1 text-[11px]">
                          <p className="text-ink-soft">
                            <strong className="text-ink">Matched ({matched.length}):</strong>{' '}
                            {matched.length > 0 ? matched.slice(0, 5).join(', ') : 'None yet'}
                          </p>
                          {missing.length > 0 && (
                            <p className="text-ink-soft">
                              <strong className="text-rose-700 dark:text-rose-400">Skill gap:</strong>{' '}
                              {missing.slice(0, 4).join(', ')}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-6 text-center text-xs text-ink-soft">
                  Ready to analyze: click <strong className="text-ink">Upload resume</strong> above to scan your PDF, DOCX, or TXT resume and reveal exact percentage readiness across every career track.
                </div>
              )}
            </section>

            {aiSummary && (hasAnalyzed || aiSummary.strong_skills.length > 0) && (
              <SkillAISummaryCard
                summary={aiSummary}
                viewerRole="self"
                title="Technical Skills from Certificates & Resume"
                subtitle="Technical skills like CSS, Java, Python and more — also shown at the bottom of your profile for companies."
                compact
              />
            )}
          </div>
        );
      })()}

      {jobs.length === 0 ? (
        <EmptyState icon={Target} title="No open roles to analyze yet" text="Once a provider posts an open role, it appears here as a target for your explainable fit scan." />
      ) : (
        <>
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
            <div className="space-y-5">
              <section className="card card-pad space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="label !mb-1">Target role</p>
                    <h2 className="font-display text-xl font-extrabold text-ink">Scan your fit against a real opening</h2>
                  </div>
                  {targetJob?.match_score !== null && targetJob?.match_score !== undefined && <FitPill score={targetJob.match_score} />}
                </div>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <select
                    value={targetJobId ?? ''}
                    onChange={(event) => void chooseTarget(Number(event.target.value))}
                    className="input flex-1 !font-semibold"
                    aria-label="Target role"
                  >
                    {jobs.map((job) => (
                      <option key={job.id} value={job.id}>
                        {job.title} · {job.company?.company_name} · {Math.round(job.match_score ?? 0)}% fit
                      </option>
                    ))}
                  </select>
                  <button type="button" onClick={() => void runAnalysis()} disabled={analyzing || !targetJobId} className="btn-coral shrink-0">
                    {analyzing ? <Spinner label="Calculating…" className="!text-white" /> : <><RefreshCw className="h-4 w-4" /> Run fresh analysis</>}
                  </button>
                </div>
                {targetJob && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-cloud/60 px-3.5 py-3 text-xs text-ink-soft">
                    <span className="inline-flex items-center gap-1.5 font-bold text-ink">{targetJob.company?.company_name} {targetJob.company?.is_verified && <BadgeCheck className="h-3.5 w-3.5 text-sky-600" />}</span>
                    <span className={cx('rounded-full border px-2 py-0.5 font-bold', domainStyle(targetJob.domain_tag).chip)}>{targetJob.domain_tag}</span>
                    <span>{targetJob.location}</span>
                    <span>{targetJob.experience_level}</span>
                    {latest ? (
                      <span className="ml-auto inline-flex items-center gap-1.5 font-semibold text-ink-soft"><Clock className="h-3.5 w-3.5" /> Latest snapshot {timeAgo(latest.created_at)} · {TRIGGER_LABELS[latest.trigger] ?? latest.trigger}</span>
                    ) : (
                      <span className="ml-auto font-semibold text-coral">No snapshot yet — run an analysis.</span>
                    )}
                  </div>
                )}
              </section>

              <section className="card card-pad">
                <SectionHeading
                  kicker="Explainable breakdown"
                  title={latest ? `${latest.job_title} · ${latest.match_score.toFixed(1)}% fit` : 'Run an analysis to see your breakdown'}
                  text={latest ? 'Each part shows its weighted points out of 50, 25, 15 and 10. Click a row to open the evidence.' : 'The engine will score hard skills, vector fit, verified credentials and rejection feedback.'}
                  className="mb-4"
                />
                {latest ? <ScoreBreakdown breakdown={latest.score_breakdown} /> : (
                  <div className="rounded-2xl border border-dashed border-ink/15 bg-cloud/30 px-4 py-8 text-center text-sm text-ink-soft">
                    No stored analysis for this role yet. Click <strong className="text-ink">Run fresh analysis</strong> above.
                  </div>
                )}
              </section>
            </div>

            <div className="space-y-5">
              <section className="card card-pad">
                <SectionHeading kicker="Domain probability ranker" title="Where your profile points" text={ranker?.method ?? 'Softmax over skills, interests and vector similarity.'} className="mb-4" />
                {ranker && (user?.seeker_profile?.resume_url || user?.seeker_profile?.skill_ai_summary?.resume_analyzed || latest || history.length > 0) ? (
                  <div className="space-y-3">
                    {ranker.ranking.map((row, index) => (
                      <div key={row.domain} className="rounded-2xl border border-ink/[0.07] p-3.5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className={cx('inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-extrabold', index === 0 ? 'bg-ink text-white' : 'bg-ink/[0.06] text-ink-soft')}>{index + 1}</span>
                            <span className="truncate font-display text-sm font-bold text-ink">{row.domain}</span>
                            {row.interest_signal === 1 && <span className="hidden rounded-full bg-violet/10 px-2 py-0.5 text-[10px] font-bold text-violet sm:inline">Interest Matrix</span>}
                          </div>
                          <span className="font-display text-lg font-extrabold tabular-nums text-ink">{row.probability.toFixed(1)}%</span>
                        </div>
                        <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink/[0.06]">
                          <div className={cx('h-full rounded-full transition-all duration-700', domainStyle(row.domain).bar)} style={{ width: `${Math.max(2, Math.min(100, row.probability))}%` }} />
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-soft">
                          <span>Skills {Math.round(row.skill_signal * 100)}%</span>
                          <span>·</span>
                          <span>Interest {row.interest_signal ? 'yes' : 'no'}</span>
                          <span>·</span>
                          <span>Cosine {row.semantic_signal.toFixed(3)}</span>
                          {row.evidence_skills.slice(0, 3).map((skill) => <span key={skill} className="rounded-full bg-cloud px-2 py-0.5 font-medium text-ink-soft">{skill}</span>)}
                        </div>
                      </div>
                    ))}
                    <p className="text-[11px] leading-relaxed text-ink-soft/80">Evidence skills come from your resume, claimed skills and mapped certificates.</p>
                  </div>
                ) : (
                  <p className="text-sm text-ink-soft">Upload your resume or run a role analysis to view domain probability percentages.</p>
                )}
              </section>

              <section className="card card-pad">
                <SectionHeading
                  kicker="What-If Skill Simulator"
                  title="Preview a missing skill"
                  text="Toggle a gap on or off to preview the live fit jump. Nothing is saved — this is a sandbox."
                  action={<button type="button" onClick={resetSimulator} disabled={!simSelected.length && !simResult} className="btn-ghost btn-sm"><RotateCcw className="h-3.5 w-3.5" /> Reset</button>}
                  className="mb-4"
                />
                {latest && simulatorSkills.length > 0 ? (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {simulatorSkills.map((skill) => {
                        const active = simSelected.includes(skill);
                        const required = latest.score_breakdown.components.hard_skills.required_missing.includes(skill);
                        return (
                          <button key={skill} type="button" onClick={() => void toggleSimSkill(skill)} aria-pressed={active} className={cx('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition', active ? 'border-violet bg-violet text-white shadow-sm' : 'border-ink/10 bg-white text-ink-soft hover:border-violet/40 hover:text-violet')}>
                            {active ? <Check className="h-3.5 w-3.5" /> : <Zap className="h-3.5 w-3.5" />} {skill}
                            {required && <span className={cx('rounded px-1 text-[9px] uppercase', active ? 'bg-white/20' : 'bg-coral/10 text-coral')}>req</span>}
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-stretch gap-2.5">
                      <div className="rounded-2xl border border-ink/[0.08] bg-cloud/50 p-3.5">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft/70">Now</p>
                        <p className="mt-1 font-display text-3xl font-extrabold tabular-nums text-ink">{simBefore ? simBefore.total.toFixed(1) : '—'}<span className="text-sm text-ink-soft/60">%</span></p>
                      </div>
                      <div className="flex flex-col items-center justify-center gap-1 text-ink-soft/50">
                        {simLoading ? <Spinner className="!gap-0" /> : <ArrowRight className="h-5 w-5" />}
                      </div>
                      <div className={cx('rounded-2xl border p-3.5 transition', simAfter ? 'border-violet/30 bg-violet/5' : 'border-dashed border-ink/15 bg-white')}>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-violet">With these skills</p>
                        <p className="mt-1 font-display text-3xl font-extrabold tabular-nums text-ink">{simAfter ? simAfter.total.toFixed(1) : simBefore ? simBefore.total.toFixed(1) : '—'}<span className="text-sm text-ink-soft/60">%</span></p>
                      </div>
                    </div>

                    {simAfter && simBefore && (
                      <div className="mt-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          <span className={cx('inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-extrabold', simResult && simResult.delta > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-ink/[0.06] text-ink-soft')}>
                            <TrendingUp className="h-4 w-4" /> {simResult && simResult.delta >= 0 ? '+' : ''}{(simResult?.delta ?? 0).toFixed(1)} points
                          </span>
                          <span className="chip">Preview only · not saved</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          {([
                            ['Hard skills', simBefore.breakdown.components.hard_skills.weighted, simAfter.breakdown.components.hard_skills.weighted],
                            ['Vector fit', simBefore.breakdown.components.semantic.weighted, simAfter.breakdown.components.semantic.weighted],
                            ['Credentials', simBefore.breakdown.components.verified_credentials.weighted, simAfter.breakdown.components.verified_credentials.weighted],
                            ['Feedback loop', simBefore.breakdown.components.rejection_loop.weighted, simAfter.breakdown.components.rejection_loop.weighted],
                          ] as const).map(([label, before, after]) => (
                            <div key={label} className="flex items-center justify-between rounded-xl bg-cloud/60 px-2.5 py-2">
                              <span className="text-ink-soft">{label}</span>
                              <span className="font-bold tabular-nums text-ink">{before.toFixed(1)} → <span className={after > before ? 'text-emerald-700' : 'text-ink'}>{after.toFixed(1)}</span></span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {!simSelected.length && <p className="mt-3 text-[11px] leading-relaxed text-ink-soft/80">Pick one or more gaps above. {latest.missing_skills.includes('Kubernetes') ? 'Try “Kubernetes” to see the closed-loop effect on a Cloud rejection.' : 'The simulator updates as you toggle skills.'}</p>}
                  </>
                ) : latest ? (
                  <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm text-emerald-900">
                    <CheckCircle2 className="h-5 w-5 shrink-0" /> You already cover every listed skill for this role. Pick another target role to find gaps.
                  </div>
                ) : (
                  <p className="text-sm leading-relaxed text-ink-soft">Run an analysis for the target role first. The simulator lists its missing skills here.</p>
                )}
              </section>
            </div>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <section className="card card-pad">
              <SectionHeading kicker="Closed-loop feedback" title="Structured Rejection Log" text="A rejection is data, not a dead end. Pick the structured tags an interviewer gave you. The engine penalises unresolved weak areas, updates your roadmap and recalculates stored matches." className="mb-4" />
              {rejError && <Notice tone="error" className="mb-3" onClose={() => setRejError('')}>{rejError}</Notice>}
              <div className="space-y-4">
                <div>
                  <label htmlFor="rejection-target" className="label">Interview / target role</label>
                  <select id="rejection-target" value={rejTarget} onChange={(event) => setRejTarget(event.target.value)} className="input">
                    {applications.map((app) => (
                      <option key={`app-${app.id}`} value={`app:${app.id}`}>
                        {app.job?.title ?? `Job #${app.job_id}`} · {app.job?.company?.company_name ?? 'Company'} · {app.status_label}
                      </option>
                    ))}
                    {targetJobId && <option value={`job:${targetJobId}`}>Target role only · {targetJob?.title} (no application selected)</option>}
                  </select>
                </div>
                <div>
                  <span className="label">What did the interviewer flag?</span>
                  <div className="flex flex-wrap gap-2">
                    {rejectionTags.map((tag) => {
                      const active = rejTags.includes(tag);
                      return (
                        <button key={tag} type="button" onClick={() => toggleRejTag(tag)} aria-pressed={active} className={cx('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition', active ? 'border-rose-500 bg-rose-500 text-white shadow-sm' : 'border-ink/10 bg-white text-ink-soft hover:border-rose-300 hover:text-rose-700')}>
                          {active && <Check className="h-3.5 w-3.5" />} {tag}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-ink-soft/80">Unresolved relevant tag: −0.18 in the 10% feedback component. A certificate mapped to that skill recovers +0.25 × its status factor.</p>
                </div>
                <div>
                  <label htmlFor="rejection-notes" className="label">Interview notes</label>
                  <textarea id="rejection-notes" rows={3} value={rejNotes} onChange={(event) => setRejNotes(event.target.value)} placeholder="What happened? What went well? What would you answer differently?" className="input resize-none" maxLength={3000} />
                </div>
                <button type="button" onClick={() => void submitRejection()} disabled={rejBusy || !rejTarget} className="btn-primary w-full !py-3">
                  {rejBusy ? <Spinner label="Re-weighting your roadmap…" className="!text-white" /> : <><TrendingDown className="h-4 w-4" /> Log rejection & update roadmap</>}
                </button>
              </div>
            </section>

            <section className="card card-pad">
              <SectionHeading kicker="Regenerated from feedback" title="Your Recovery Roadmap" text={latest ? `For ${latest.job_title} · ${currentRoadmap.length} step${currentRoadmap.length === 1 ? '' : 's'} in the latest snapshot.` : 'Run an analysis to build your roadmap.'} className="mb-4" />
              <RoadmapList steps={currentRoadmap} />
              {currentRoadmap.some((step) => step.source === 'rejection_recovery') && (
                <button type="button" className="btn-secondary btn-sm mt-4" onClick={() => navigate('/app/cert-hub')}>
                  <Award className="h-3.5 w-3.5" /> Open Cert Hub+ to verify evidence
                </button>
              )}
            </section>
          </div>

          <div className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
            <section className="card card-pad">
              <SectionHeading kicker="Every scan is saved" title="Analysis History" text="Each row is an immutable snapshot with its timestamp, trigger, score and formula weights. Click any row to reopen it." className="mb-4" />
              {history.length === 0 ? (
                <p className="rounded-2xl bg-cloud/50 px-4 py-5 text-sm text-ink-soft">No analysis history yet. Run your first scan above.</p>
              ) : (
                <div className="space-y-2">
                  {visibleHistory.map((item) => (
                    <button key={item.id} type="button" onClick={() => setViewing(item)} className="flex w-full flex-wrap items-center gap-3 rounded-2xl border border-ink/[0.07] bg-white px-3.5 py-3 text-left transition hover:border-violet/30 hover:bg-violet/[0.02]">
                      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ink/[0.05] text-ink-soft"><History className="h-4 w-4" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="truncate font-display text-sm font-bold text-ink">{item.job_title}</span>
                          <span className="chip !py-0.5 text-[10px]">{TRIGGER_LABELS[item.trigger] ?? item.trigger}</span>
                        </span>
                        <span className="mt-0.5 block text-[11px] text-ink-soft">{item.company_name} · {formatDate(item.created_at, true)}</span>
                        <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-ink-soft">
                          <span>Hard <strong className="text-ink">{item.score_breakdown.components.hard_skills.weighted.toFixed(1)}</strong>/50</span>
                          <span>Vector <strong className="text-ink">{item.score_breakdown.components.semantic.weighted.toFixed(1)}</strong>/25</span>
                          <span>Certs <strong className="text-ink">{item.score_breakdown.components.verified_credentials.weighted.toFixed(1)}</strong>/15</span>
                          <span>Feedback <strong className="text-ink">{item.score_breakdown.components.rejection_loop.weighted.toFixed(1)}</strong>/10</span>
                        </span>
                      </span>
                      <FitPill score={item.match_score} size="sm" />
                    </button>
                  ))}
                  {history.length > 8 && (
                    <button type="button" onClick={() => setShowAllHistory((value) => !value)} className="btn-ghost btn-sm w-full">
                      {showAllHistory ? 'Show fewer snapshots' : `Show all ${history.length} snapshots`}
                    </button>
                  )}
                </div>
              )}
            </section>

            <section className="card card-pad">
              <SectionHeading kicker="Feedback ledger" title="Rejection History" text="Structured tags and the exact adjustment applied to your matches." className="mb-4" />
              {rejections.length === 0 ? (
                <EmptyState icon={Activity} title="No rejections logged" text="If an interview does not go your way, log the structured tags here. Your roadmap and fit scores will respond." className="!py-8" />
              ) : (
                <div className="space-y-3">
                  {rejections.map((log) => {
                    const adj = log.weight_adjustments;
                    return (
                      <div key={log.id} className="rounded-2xl border border-ink/[0.07] p-3.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-display text-sm font-bold text-ink">{log.job_title || 'Interview feedback'}</p>
                            <p className="mt-0.5 text-[11px] text-ink-soft">{log.company_name} · {formatDate(log.created_at)}</p>
                          </div>
                          {typeof adj.effective_adjustment === 'number' && (
                            <span className={cx('rounded-full px-2.5 py-1 text-[11px] font-bold', adj.effective_adjustment < 0.5 ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700')}>
                              feedback {adj.effective_adjustment.toFixed(2)}
                            </span>
                          )}
                        </div>
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {log.rejection_tags.map((tag) => <span key={tag} className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">{tag}</span>)}
                        </div>
                        {log.notes && <p className="mt-2 text-xs leading-relaxed text-ink-soft">“{log.notes}”</p>}
                        {adj.tag_impacts && adj.tag_impacts.length > 0 && (
                          <div className="mt-2.5 space-y-1 text-[11px] text-ink-soft">
                            {adj.tag_impacts.map((impact) => (
                              <p key={impact.tag}><strong className="text-ink">{impact.tag}</strong> → {impact.relevant_to_job ? `relevant to ${impact.relevant_skills.join(', ')}` : 'not relevant to this job\'s skills'}</p>
                            ))}
                          </div>
                        )}
                        <button type="button" className="btn-ghost btn-sm mt-2 !px-2" onClick={() => { const analysis = history.find((item) => item.id === log.analysis_id); if (analysis) setViewing(analysis); else if (log.job_id) void chooseTarget(log.job_id); }}>
                          View linked snapshot <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      <Modal open={Boolean(viewing)} onClose={() => setViewing(null)} title={viewing ? `Snapshot #${viewing.id} · ${viewing.job_title}` : 'Analysis snapshot'} subtitle={viewing ? `${viewing.company_name} · ${formatDate(viewing.created_at, true)} · ${TRIGGER_LABELS[viewing.trigger] ?? viewing.trigger}` : undefined} size="lg" footer={<button type="button" className="btn-secondary" onClick={() => setViewing(null)}>Close snapshot</button>}>
        {viewing && (
          <div className="space-y-4">
            <ScoreBreakdown breakdown={viewing.score_breakdown} />
            <div>
              <p className="label">Roadmap saved with this snapshot</p>
              <RoadmapList steps={viewing.ai_recommendations} />
            </div>
            <div className="flex flex-wrap gap-2 rounded-2xl bg-cloud/60 px-3.5 py-3 text-[11px] text-ink-soft">
              <span className="inline-flex items-center gap-1"><ListChecks className="h-3.5 w-3.5" /> Formula: {viewing.formula_snapshot.formula}</span>
              <span>· Vector source: {viewing.formula_snapshot.vector_source}</span>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

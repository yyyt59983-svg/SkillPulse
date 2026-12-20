import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  Github,
  Globe,
  GraduationCap,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Target,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Avatar,
  EmptyState,
  FitPill,
  Modal,
  Notice,
  PageLoader,
  SectionHeading,
  SkillPicker,
  Spinner,
  StatusPill,
  VerifiedBadge,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { cx, domainStyle, formatDate, timeAgo } from '../../lib/format';
import type { Application, ApplicationStatus, Job, Meta } from '../../types';

const FALLBACK_DOMAINS = ['Cybersecurity', 'Data Analysis', 'Full-Stack', 'AI/ML', 'Cloud/DevOps'];
const FALLBACK_SKILLS = ['SQL', 'PostgreSQL', 'Python', 'Excel', 'Power BI', 'Statistics', 'Machine Learning', 'PyTorch', 'NLP', 'React', 'TypeScript', 'Node.js', 'FastAPI', 'AWS', 'Docker', 'Kubernetes', 'Terraform', 'Linux', 'CI/CD', 'Network Security', 'SIEM', 'SOC', 'Communication', 'System Design', 'Data Structures & Algorithms'];
const EXPERIENCE_LEVELS = ['Internship', 'Entry level', 'Entry to Mid level', 'Mid level', 'Senior level'];
const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Internship', 'Contract'];
const STATUS_OPTIONS: Array<{ value: ApplicationStatus; label: string }> = [
  { value: 'quick_applied', label: 'Quick Applied' },
  { value: 'shortlisted', label: 'Shortlisted' },
  { value: 'interview', label: 'Interview' },
  { value: 'offer', label: 'Offer' },
  { value: 'rejected', label: 'Rejected' },
];

interface JobForm {
  title: string;
  description: string;
  domain_tag: string;
  required_skills: string[];
  preferred_skills: string[];
  experience_level: string;
  location: string;
  employment_type: string;
}

const EMPTY_JOB: JobForm = {
  title: '', description: '', domain_tag: 'Full-Stack', required_skills: [], preferred_skills: [],
  experience_level: 'Entry level', location: 'Remote', employment_type: 'Full-time',
};

export default function ProviderJobsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [applicants, setApplicants] = useState<Application[]>([]);
  const [applicantsNote, setApplicantsNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [applicantsLoading, setApplicantsLoading] = useState(false);
  const [pageError, setPageError] = useState('');
  const [banner, setBanner] = useState<{ tone: 'success' | 'info' | 'error' | 'warn'; text: string } | null>(null);
  const [statusBusyId, setStatusBusyId] = useState<number | null>(null);
  const [toggleBusyId, setToggleBusyId] = useState<number | null>(null);

  const [jobModalOpen, setJobModalOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<Job | null>(null);
  const [jobForm, setJobForm] = useState<JobForm>(EMPTY_JOB);
  const [jobFormError, setJobFormError] = useState('');
  const [savingJob, setSavingJob] = useState(false);

  const loadJobs = useCallback(async (preferId?: number) => {
    setLoading(true);
    setPageError('');
    try {
      const result = await api.jobs.list({ mine: true, active_only: false });
      setJobs(result.items);
      setSelectedJobId((current) => {
        const wanted = preferId ?? current ?? result.items[0]?.id ?? null;
        return result.items.some((job) => job.id === wanted) ? wanted : result.items[0]?.id ?? null;
      });
    } catch (err) {
      setPageError(errorMessage(err, 'Could not load your jobs.'));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadApplicants = useCallback(async (jobId: number) => {
    setApplicantsLoading(true);
    setApplicants([]);
    setApplicantsNote('');
    try {
      const result = await api.jobs.applicants(jobId);
      setApplicants(result.applicants);
      setApplicantsNote(result.note);
    } catch (err) {
      setPageError(errorMessage(err, 'Could not load applicants for this role.'));
    } finally {
      setApplicantsLoading(false);
    }
  }, []);

  useEffect(() => {
    void api.meta().then(setMeta).catch(() => undefined);
    void loadJobs();
  }, [loadJobs]);

  useEffect(() => {
    if (selectedJobId) void loadApplicants(selectedJobId);
  }, [selectedJobId, loadApplicants]);

  const domains = meta?.domains ?? FALLBACK_DOMAINS;
  const skillOptions = useMemo(() => (meta?.skills ?? FALLBACK_SKILLS.map((name) => ({ name, domain: '' }))).map((item) => item.name), [meta]);
  const selectedJob = jobs.find((job) => job.id === selectedJobId) ?? null;
  const totalApplicants = jobs.reduce((total, job) => total + job.applicants_count, 0);

  const openCreate = () => {
    setEditingJob(null);
    setJobForm({ ...EMPTY_JOB, domain_tag: domains[0] ?? 'Full-Stack' });
    setJobFormError('');
    setJobModalOpen(true);
  };

  const openEdit = (job: Job) => {
    setEditingJob(job);
    setJobForm({
      title: job.title,
      description: job.description,
      domain_tag: job.domain_tag,
      required_skills: [...job.required_skills],
      preferred_skills: [...job.preferred_skills],
      experience_level: job.experience_level,
      location: job.location,
      employment_type: job.employment_type,
    });
    setJobFormError('');
    setJobModalOpen(true);
  };

  const submitJob = async (event: FormEvent) => {
    event.preventDefault();
    setJobFormError('');
    if (jobForm.title.trim().length < 3) return setJobFormError('Add a role title with at least 3 characters.');
    if (jobForm.required_skills.length === 0) return setJobFormError('Pick at least one required skill.');
    if (jobForm.domain_tag.trim().length < 2) return setJobFormError('Choose a career track / domain.');
    setSavingJob(true);
    try {
      const payload = { ...jobForm, title: jobForm.title.trim(), description: jobForm.description.trim(), domain_tag: jobForm.domain_tag.trim(), location: jobForm.location.trim() };
      const saved = editingJob ? await api.jobs.update(editingJob.id, payload) : await api.jobs.create(payload);
      setJobModalOpen(false);
      setBanner({ tone: 'success', text: editingJob ? `“${saved.title}” updated. Required skills were normalized and stored applicant scores were recalculated.` : `“${saved.title}” is live. Required skills: ${saved.required_skills.join(', ')}.` });
      await loadJobs(saved.id);
      if (selectedJobId === saved.id) await loadApplicants(saved.id);
    } catch (err) {
      setJobFormError(errorMessage(err, 'Could not save this job.'));
    } finally {
      setSavingJob(false);
    }
  };

  const toggleJobActive = async (job: Job) => {
    setToggleBusyId(job.id);
    setBanner(null);
    try {
      const updated = await api.jobs.update(job.id, { is_active: !job.is_active });
      setJobs((current) => current.map((item) => (item.id === updated.id ? { ...item, is_active: updated.is_active } : item)));
      setBanner({ tone: 'info', text: updated.is_active ? `“${updated.title}” is open again and visible to seekers.` : `“${updated.title}” is closed. It stays in your list for reference but no longer accepts applications.` });
    } catch (err) {
      setBanner({ tone: 'error', text: errorMessage(err, 'Could not update the job status.') });
    } finally {
      setToggleBusyId(null);
    }
  };

  const updateStatus = async (application: Application, status: ApplicationStatus) => {
    if (!selectedJobId || status === application.status) return;
    setStatusBusyId(application.id);
    setBanner(null);
    try {
      const updated = await api.jobs.updateApplicant(selectedJobId, application.id, status);
      setApplicants((current) => current.map((item) => (item.id === application.id ? { ...item, status: updated.status, status_label: updated.status_label, updated_at: updated.updated_at } : item)));
      setBanner({
        tone: status === 'rejected' ? 'info' : 'success',
        text: status === 'rejected'
          ? `${application.candidate?.name ?? 'The applicant'} was moved to Rejected. The seeker now sees a feedback prompt in their pipeline to log structured tags and update their roadmap.`
          : `${application.candidate?.name ?? 'The applicant'} moved to ${updated.status_label}. The seeker sees this in their live pipeline tracker.`,
      });
    } catch (err) {
      setBanner({ tone: 'error', text: errorMessage(err, 'Could not update the applicant status.') });
    } finally {
      setStatusBusyId(null);
    }
  };

  if (loading) return <PageLoader label="Loading your roles and applicants…" />;

  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <button type="button" className="btn-coral btn-sm" onClick={openCreate}><Plus className="h-4 w-4" /> Post a role</button>
      </div>

      {pageError && <Notice tone="error" onClose={() => setPageError('')}>{pageError}</Notice>}
      {banner && <Notice tone={banner.tone} onClose={() => setBanner(null)}>{banner.text}</Notice>}

      {!user?.provider_profile?.is_verified && (
        <Notice tone="warn" className="!rounded-2xl">
          Your company is unverified. Seeker feeds show an “Unverified” tag instead of the Verified Recruiter badge. <button type="button" className="font-bold underline underline-offset-2" onClick={() => navigate('/app/profile')}>Complete verification in Profile</button>.
        </Notice>
      )}

      {jobs.length === 0 ? (
        <EmptyState icon={Briefcase} title="Post your first role" text="Define the title, required skills and preferred skills. SkillPulse normalizes common aliases (for example k8s → Kubernetes) and computes a vector for explainable matching." action={<button type="button" className="btn-coral btn-sm" onClick={openCreate}><Plus className="h-4 w-4" /> Post a role</button>} />
      ) : (
        <div className="grid items-start gap-5 xl:grid-cols-[0.85fr_1.15fr]">
          <section className="space-y-3">
            <SectionHeading kicker="Your roles" title="Open & closed positions" className="px-1" />
            {jobs.map((job) => {
              const active = job.id === selectedJobId;
              return (
                <article key={job.id} className={cx('card p-4 transition sm:p-5', active ? 'border-ink/40 ring-4 ring-ink/5' : 'hover:border-ink/20')}>
                  <button type="button" className="w-full text-left" onClick={() => setSelectedJobId(job.id)}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-base font-extrabold leading-snug text-ink">{job.title}</h3>
                          <StatusPill status={job.is_active ? 'active' : 'closed'} />
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
                          <span className={cx('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-bold', domainStyle(job.domain_tag).chip)}><span className={cx('h-1.5 w-1.5 rounded-full', domainStyle(job.domain_tag).dot)} /> {job.domain_tag}</span>
                          <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" /> {job.location}</span>
                          <span>{job.experience_level}</span>
                        </div>
                      </div>
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-ink/[0.05] text-ink-soft"><ArrowRight className={cx('h-4 w-4 transition', active && 'translate-x-0.5 text-ink')} /></span>
                    </div>
                    <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-ink-soft">{job.description}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {job.required_skills.map((skill) => <span key={skill} className="rounded-full border border-ink/10 bg-cloud/60 px-2 py-0.5 text-[11px] font-semibold text-ink-soft">{skill}</span>)}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-ink-soft">
                      <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" /> {job.applicants_count} applicant{job.applicants_count === 1 ? '' : 's'}</span>
                      <span className="inline-flex items-center gap-1"><Video className="h-3.5 w-3.5" /> {job.reels_count} reel{job.reels_count === 1 ? '' : 's'}</span>
                      <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" /> {formatDate(job.created_at)}</span>
                    </div>
                  </button>
                  <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-ink/[0.06] pt-3.5">
                    <button type="button" className="btn-secondary btn-sm" onClick={() => { setSelectedJobId(job.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><Eye className="h-3.5 w-3.5" /> View applicants</button>
                    <button type="button" className="btn-ghost btn-sm" onClick={() => openEdit(job)}><Pencil className="h-3.5 w-3.5" /> Edit</button>
                    <button type="button" className="btn-ghost btn-sm" disabled={toggleBusyId === job.id} onClick={() => void toggleJobActive(job)}>
                      {toggleBusyId === job.id ? 'Saving…' : job.is_active ? 'Close role' : 'Reopen role'}
                    </button>
                  </div>
                </article>
              );
            })}
          </section>

          <section className="card card-pad">
            {selectedJob ? (
              <>
                <SectionHeading
                  kicker="Applicants · read-only Match %"
                  title={`${selectedJob.title} · ${applicants.length} applicant${applicants.length === 1 ? '' : 's'}`}
                  text={selectedJob.is_active ? `${selectedJob.company?.company_name} · ${selectedJob.location} · ${selectedJob.employment_type}` : 'This role is closed. Applicant history stays available.'}
                  action={<button type="button" className="btn-secondary btn-sm" onClick={() => void loadApplicants(selectedJob.id)}><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>}
                  className="mb-3"
                />
                {applicantsNote && <Notice tone="info" className="mb-4 !rounded-2xl">{applicantsNote}</Notice>}
                {applicantsLoading ? (
                  <div className="flex justify-center py-12"><Spinner label="Loading applicants…" /></div>
                ) : applicants.length === 0 ? (
                  <EmptyState icon={Users} title="No applicants yet" text="Publish a teaser reel linked to this job in Studio. Seekers who tap Quick Apply appear here with their stored Match % and breakdown." action={<button type="button" className="btn-coral btn-sm" onClick={() => navigate('/app/studio')}><Video className="h-4 w-4" /> Open Reel Studio</button>} className="!py-9" />
                ) : (
                  <div className="space-y-4">
                    {applicants.map((application) => {
                      const candidate = application.candidate;
                      const parts = application.read_only_breakdown;
                      return (
                        <article key={application.id} className="rounded-3xl border border-ink/[0.08] bg-white p-4 sm:p-5">
                          <div className="flex flex-wrap items-start justify-between gap-4">
                            <div className="flex min-w-0 items-start gap-3.5">
                              <Avatar name={candidate?.name ?? `Candidate ${application.seeker_id}`} size="lg" />
                              <div className="min-w-0">
                                <h3 className="font-display text-lg font-extrabold leading-tight text-ink">{candidate?.name ?? `Candidate #${application.seeker_id}`}</h3>
                                <p className="mt-0.5 text-sm leading-snug text-ink-soft">{candidate?.headline || 'Early-career candidate'}</p>
                                {candidate && (
                                  <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-ink-soft"><GraduationCap className="h-3.5 w-3.5" /> {[candidate.degree, candidate.college, candidate.grad_year].filter(Boolean).join(' · ')}</p>
                                )}
                                <div className="mt-2 flex flex-wrap gap-2">
                                  <StatusPill status={application.status} />
                                  <span className="chip !py-0.5 !text-[10px]"><Clock className="h-3 w-3" /> Applied {formatDate(application.applied_at)}</span>
                                  {application.source_reel_id && <span className="chip !py-0.5 !text-[10px]"><Video className="h-3 w-3" /> via reel</span>}
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-col items-end gap-1">
                              <FitPill score={application.match_score} size="lg" />
                              <span className="text-[10px] font-bold uppercase tracking-wider text-ink-soft/70">Match % · read-only</span>
                            </div>
                          </div>

                          <div className="mt-4 rounded-2xl bg-cloud/60 p-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-soft/80">Read-only score breakdown</p>
                              <span className="text-[10px] text-ink-soft/70">50 / 25 / 15 / 10 weights</span>
                            </div>
                            <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-4">
                              {([
                                { label: 'Hard skills', value: parts?.hard_skills ?? 0, max: 50, color: 'bg-coral' },
                                { label: 'Vector fit', value: parts?.semantic ?? 0, max: 25, color: 'bg-violet' },
                                { label: 'Credentials', value: parts?.credentials ?? 0, max: 15, color: 'bg-amber-400' },
                                { label: 'Feedback', value: parts?.rejection_loop ?? 0, max: 10, color: 'bg-mint' },
                              ]).map((item) => (
                                <div key={item.label}>
                                  <div className="flex items-center justify-between text-[11px]"><span className="text-ink-soft">{item.label}</span><span className="font-bold tabular-nums text-ink">{item.value.toFixed(1)}/{item.max}</span></div>
                                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ink/[0.08]"><div className={cx('h-full rounded-full', item.color)} style={{ width: `${Math.max(0, Math.min(100, (item.value / item.max) * 100))}%` }} /></div>
                                </div>
                              ))}
                            </div>
                            <p className="mt-2.5 text-[11px] leading-relaxed text-ink-soft/80">This component view is read-only. The AI Resume & Skill Gap Engine, What-If simulator and roadmap controls are not available in the provider portal.</p>
                          </div>

                          {candidate && (
                            <div className="mt-4 grid gap-3 md:grid-cols-2">
                              <div>
                                <p className="label !mb-1.5">Skills</p>
                                <div className="flex flex-wrap gap-1.5">
                                  {candidate.skills.slice(0, 10).map((skill) => (
                                    <span key={skill} className={cx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium', candidate.verified_skills.includes(skill) ? 'border-sky-200 bg-sky-50 text-sky-800' : 'border-ink/10 bg-cloud/60 text-ink-soft')}>
                                      {candidate.verified_skills.includes(skill) && <BadgeCheck className="h-3 w-3" />} {skill}
                                    </span>
                                  ))}
                                  {candidate.skills.length > 10 && <span className="chip !py-0.5 !text-[10px]">+{candidate.skills.length - 10}</span>}
                                </div>
                              </div>
                              <div>
                                <p className="label !mb-1.5">Credentials & proof</p>
                                <div className="flex flex-wrap gap-1.5">
                                  <span className="chip"><AwardIcon /> {candidate.verified_certificates_count} verified cert{candidate.verified_certificates_count === 1 ? '' : 's'}</span>
                                  <span className="chip"><Video className="h-3.5 w-3.5" /> {candidate.showcase_count} showcase{candidate.showcase_count === 1 ? '' : 's'}</span>
                                  {candidate.portfolio_url && <a href={candidate.portfolio_url} target="_blank" rel="noreferrer" className="chip hover:border-ink/25"><Globe className="h-3.5 w-3.5" /> Portfolio <ExternalLink className="h-3 w-3" /></a>}
                                  {candidate.github_url && <a href={candidate.github_url} target="_blank" rel="noreferrer" className="chip hover:border-ink/25"><Github className="h-3.5 w-3.5" /> GitHub <ExternalLink className="h-3 w-3" /></a>}
                                </div>
                                {candidate.certificates.filter((cert) => cert.verified_status === 'verified').slice(0, 2).map((cert) => (
                                  <p key={cert.id} className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-soft"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" /> <span><strong className="text-ink">{cert.title}</strong> · {cert.issuer}</span></p>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="mt-4 flex flex-col gap-2.5 border-t border-ink/[0.06] pt-4 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex items-center gap-2 text-xs text-ink-soft">
                              {statusBusyId === application.id ? <Spinner label="Updating pipeline…" /> : <><AlertTriangle className="h-3.5 w-3.5 text-ink-soft/60" /> Choosing Rejected prompts the seeker to log structured feedback.</>}
                            </div>
                            <div className="flex items-center gap-2">
                              <label htmlFor={`status-${application.id}`} className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">Pipeline status</label>
                              <select
                                id={`status-${application.id}`}
                                value={application.status}
                                disabled={statusBusyId === application.id}
                                onChange={(event) => void updateStatus(application, event.target.value as ApplicationStatus)}
                                className="input !w-auto !rounded-full !py-2 !pl-3.5 !pr-8 text-xs font-bold"
                              >
                                {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                              </select>
                              {application.status !== 'quick_applied' && (
                                <span className="hidden rounded-full bg-ink/[0.05] p-2 text-ink-soft sm:inline-flex"><Send className="h-3.5 w-3.5" /></span>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <EmptyState icon={Users} title="Select a role" text="Choose a role on the left to see its applicants and Move them through the pipeline." />
            )}
          </section>
        </div>
      )}

      <Modal open={jobModalOpen} onClose={() => setJobModalOpen(false)} title={editingJob ? 'Edit role requirements' : 'Post a new role'} subtitle={editingJob ? 'Saved changes recalculate stored applicant scores against the new requirements.' : 'SkillPulse normalizes aliases such as k8s → Kubernetes and postgres → PostgreSQL.'} size="lg">
        <form onSubmit={(event) => void submitJob(event)} className="space-y-4">
          {jobFormError && <Notice tone="error" onClose={() => setJobFormError('')}>{jobFormError}</Notice>}
          <div className="grid gap-4 sm:grid-cols-[1.4fr_0.6fr]">
            <div>
              <label htmlFor="job-title" className="label">Role title</label>
              <input id="job-title" required value={jobForm.title} onChange={(event) => setJobForm({ ...jobForm, title: event.target.value })} placeholder="Junior Data Analyst" className="input" />
            </div>
            <div>
              <label htmlFor="job-domain" className="label">Career track / domain</label>
              <select id="job-domain" value={jobForm.domain_tag} onChange={(event) => setJobForm({ ...jobForm, domain_tag: event.target.value })} className="input">
                {domains.map((domain) => <option key={domain} value={domain}>{domain}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="job-description" className="label">Role description</label>
            <textarea id="job-description" rows={4} value={jobForm.description} onChange={(event) => setJobForm({ ...jobForm, description: event.target.value })} placeholder="What will this person build? What does the team do? What makes the role a strong first step?" className="input resize-none" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Required skills · 1.0× weight</label>
              <SkillPicker options={skillOptions} selected={jobForm.required_skills} onChange={(next) => setJobForm({ ...jobForm, required_skills: next, preferred_skills: jobForm.preferred_skills.filter((skill) => !next.includes(skill)) })} placeholder="Search skills, e.g. k8s, postgres…" />
            </div>
            <div>
              <label className="label">Preferred skills · 0.5× weight</label>
              <SkillPicker options={skillOptions.filter((skill) => !jobForm.required_skills.includes(skill))} selected={jobForm.preferred_skills} onChange={(next) => setJobForm({ ...jobForm, preferred_skills: next })} placeholder="Nice-to-have skills…" />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="job-exp" className="label">Experience level</label>
              <select id="job-exp" value={jobForm.experience_level} onChange={(event) => setJobForm({ ...jobForm, experience_level: event.target.value })} className="input">
                {EXPERIENCE_LEVELS.map((level) => <option key={level} value={level}>{level}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="job-location" className="label">Location</label>
              <input id="job-location" value={jobForm.location} onChange={(event) => setJobForm({ ...jobForm, location: event.target.value })} placeholder="Remote / Bengaluru (Hybrid)" className="input" />
            </div>
            <div>
              <label htmlFor="job-type" className="label">Employment type</label>
              <select id="job-type" value={jobForm.employment_type} onChange={(event) => setJobForm({ ...jobForm, employment_type: event.target.value })} className="input">
                {EMPLOYMENT_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
            </div>
          </div>
          <div className="rounded-2xl bg-cloud/60 px-4 py-3 text-[11px] leading-relaxed text-ink-soft">
            <Sparkles className="mr-1.5 inline h-3.5 w-3.5 text-violet" /> Seekers see this role with a live Fit % pill and full four-part breakdown. You will see applicants with a read-only Match % only.
          </div>
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button type="button" className="btn-secondary" onClick={() => setJobModalOpen(false)}>Cancel</button>
            <button type="submit" disabled={savingJob} className="btn-coral">{savingJob ? <Spinner label="Saving role…" className="!text-white" /> : <><Check className="h-4 w-4" /> {editingJob ? 'Save changes' : 'Publish role'}</>}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function AwardIcon() {
  return <BadgeCheck className="h-3.5 w-3.5 text-sky-600" />;
}

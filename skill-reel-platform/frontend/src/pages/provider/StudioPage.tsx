import {
  ArrowRight,
  Briefcase,
  Check,
  Eye,
  Heart,
  MessageCircle,
  Plus,
  Send,
  Share2,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { EmptyState, Modal, Notice, PageLoader, SectionHeading, Spinner, VerifiedBadge } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { api, mediaUrl } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { compactNumber, cx, domainStyle, formatDate, timeAgo } from '../../lib/format';
import type { Job, Meta, ProviderAnalytics, Reel } from '../../types';

const FALLBACK_DOMAINS = ['Cybersecurity', 'Data Analysis', 'Full-Stack', 'AI/ML', 'Cloud/DevOps'];

export default function ProviderStudioPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [myReels, setMyReels] = useState<Reel[]>([]);
  const [analytics, setAnalytics] = useState<ProviderAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [banner, setBanner] = useState<{ tone: 'success' | 'info' | 'error'; text: string } | null>(null);

  const [linkedJobId, setLinkedJobId] = useState('');
  const [caption, setCaption] = useState('');
  const [domainTag, setDomainTag] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [formError, setFormError] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Reel | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [videoErrors, setVideoErrors] = useState<Set<number>>(new Set());

  const loadAnalytics = useCallback(async () => {
    try {
      setAnalytics(await api.profile.analytics());
    } catch {
      // Analytics is supplementary; the studio still works without it.
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setPageError('');
    try {
      const [metaRes, jobsRes, reelsRes, analyticsRes] = await Promise.all([
        api.meta(),
        api.jobs.list({ mine: true, active_only: true }),
        api.reels.list(),
        api.profile.analytics(),
      ]);
      setMeta(metaRes);
      setJobs(jobsRes.items);
      setMyReels(reelsRes.items.filter((reel) => reel.is_owner));
      setAnalytics(analyticsRes);
      if (jobsRes.items.length > 0) {
        setLinkedJobId((current) => (jobsRes.items.some((job) => String(job.id) === current) ? current : String(jobsRes.items[0].id)));
        setDomainTag((current) => current || jobsRes.items[0].domain_tag);
      }
    } catch (err) {
      setPageError(errorMessage(err, 'Could not load Reel Studio.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedJob = jobs.find((job) => String(job.id) === linkedJobId) ?? null;
  const domains = meta?.domains ?? FALLBACK_DOMAINS;
  const analyticsByReel = useMemo(() => new Map((analytics?.reels ?? []).map((item) => [item.reel_id, item])), [analytics]);

  const chooseJob = (value: string) => {
    setLinkedJobId(value);
    const job = jobs.find((item) => String(item.id) === value);
    if (job) setDomainTag(job.domain_tag);
  };

  const publish = async (event: FormEvent) => {
    event.preventDefault();
    setFormError('');
    if (!selectedJob) return setFormError('Choose an open role to link this teaser reel to.');
    if (caption.trim().length < 4) return setFormError('Add a caption with at least 4 characters.');
    if (!file && !videoUrl.trim()) return setFormError('Upload a short video file or paste a video URL.');
    const payload = new FormData();
    payload.append('linked_job_id', String(selectedJob.id));
    payload.append('caption', caption.trim());
    payload.append('domain_tag', domainTag || selectedJob.domain_tag);
    payload.append('video_url', videoUrl.trim());
    if (file) payload.append('file', file);
    setPublishing(true);
    try {
      const reel = await api.reels.create(payload);
      setMyReels((current) => [reel, ...current]);
      setCaption('');
      setVideoUrl('');
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setBanner({ tone: 'success', text: `Teaser published and linked to “${selectedJob.title}”. Seekers now see it in their ranked Reels feed with a live Fit % pill.` });
      await loadAnalytics();
    } catch (err) {
      setFormError(errorMessage(err, 'Could not publish this reel.'));
    } finally {
      setPublishing(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.reels.remove(deleteTarget.id);
      setMyReels((current) => current.filter((reel) => reel.id !== deleteTarget.id));
      setBanner({ tone: 'info', text: 'Reel removed from the feed and from your studio.' });
      setDeleteTarget(null);
      await loadAnalytics();
    } catch (err) {
      setBanner({ tone: 'error', text: errorMessage(err, 'Could not delete this reel.') });
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <PageLoader label="Loading Reel Studio…" />;

  const totals = analytics?.totals;
  const verified = Boolean(user?.provider_profile?.is_verified);

  return (
    <div className="space-y-5">
      {pageError && <Notice tone="error" onClose={() => setPageError('')}>{pageError}</Notice>}
      {banner && <Notice tone={banner.tone} onClose={() => setBanner(null)}>{banner.text}</Notice>}

      {!verified && (
        <Notice tone="warn" className="!rounded-2xl">
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1"><ShieldAlert className="h-4 w-4 shrink-0" /> Your company is unverified, so your reels show <VerifiedBadge verified={false} label="Unverified" /> on the feed. <button type="button" className="font-bold underline underline-offset-2" onClick={() => navigate('/app/profile')}>Complete verification in Profile</button> to unlock the Verified Recruiter badge.</span>
        </Notice>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[0.88fr_1.12fr]">
        <section className="card card-pad">
          <SectionHeading kicker="Publish a teaser" title="New reel" text="Upload MP4, WebM or MOV (up to 80 MB), or paste a hosted video URL." className="mb-4" />
          {formError && <Notice tone="error" className="mb-4" onClose={() => setFormError('')}>{formError}</Notice>}

          {jobs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-amber-300 bg-amber-50 px-4 py-5 text-sm leading-relaxed text-amber-900">
              You need at least one open role before publishing a teaser, because every reel must link to a <code className="rounded bg-white/70 px-1">job_id</code>.
              <button type="button" className="btn-primary btn-sm mt-3 w-full" onClick={() => navigate('/app/jobs')}><Plus className="h-3.5 w-3.5" /> Post an open role first</button>
            </div>
          ) : (
            <form onSubmit={(event) => void publish(event)} className="space-y-4">
              <div>
                <label htmlFor="studio-job" className="label">Link to an open job</label>
                <select id="studio-job" value={linkedJobId} onChange={(event) => chooseJob(event.target.value)} className="input !font-semibold">
                  {jobs.map((job) => <option key={job.id} value={job.id}>{job.title} · {job.domain_tag} · {job.location}</option>)}
                </select>
                {selectedJob && (
                  <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-soft">
                    <span className={cx('rounded-full border px-2 py-0.5 font-bold', domainStyle(selectedJob.domain_tag).chip)}>{selectedJob.domain_tag}</span>
                    Required: {selectedJob.required_skills.join(' · ')}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="studio-caption" className="label">Caption</label>
                <textarea id="studio-caption" rows={4} required value={caption} onChange={(event) => setCaption(event.target.value)} placeholder="What will a candidate see in their first 90 days? Mention the team, the problem and why this role is a strong start." className="input resize-none" maxLength={2000} />
                <p className="mt-1 text-right text-[10px] text-ink-soft/60">{caption.length}/2000</p>
              </div>

              <div>
                <label htmlFor="studio-domain" className="label">Reel track / domain</label>
                <select id="studio-domain" value={domainTag} onChange={(event) => setDomainTag(event.target.value)} className="input">
                  {domains.map((domain) => <option key={domain} value={domain}>{domain}</option>)}
                </select>
              </div>

              <div>
                <span className="label">Video file</span>
                <input ref={fileInputRef} type="file" accept=".mp4,.webm,.mov,.m4v" className="hidden" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
                {file ? (
                  <div className="flex items-center gap-3 rounded-2xl border border-violet/20 bg-violet/5 px-4 py-3">
                    <Video className="h-5 w-5 shrink-0 text-violet" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-ink">{file.name}</p>
                      <p className="text-[11px] text-ink-soft">{(file.size / (1024 * 1024)).toFixed(1)} MB · MP4 / WebM / MOV</p>
                    </div>
                    <button type="button" onClick={() => { setFile(null); if (fileInputRef.current) fileInputRef.current.value = ''; }} className="rounded-full p-1.5 text-ink-soft hover:bg-ink/5" aria-label="Remove file"><X className="h-4 w-4" /></button>
                  </div>
                ) : (
                  <button type="button" onClick={() => fileInputRef.current?.click()} className="flex w-full flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-ink/15 bg-cloud/30 px-4 py-5 text-center transition hover:border-violet/40 hover:bg-violet/[0.03]">
                    <Upload className="h-5 w-5 text-ink-soft" />
                    <span className="text-sm font-bold text-ink">Choose a short video</span>
                    <span className="text-[11px] text-ink-soft">Vertical 9:16 works best · up to 80 MB</span>
                  </button>
                )}
              </div>

              <div>
                <label htmlFor="studio-url" className="label">Or video URL</label>
                <input id="studio-url" value={videoUrl} onChange={(event) => setVideoUrl(event.target.value)} placeholder="https://cdn.example.com/teaser.mp4" className="input" disabled={Boolean(file)} />
              </div>

              <div className="rounded-2xl bg-cloud/60 px-4 py-3 text-[11px] leading-relaxed text-ink-soft">
                <Sparkles className="mr-1.5 inline h-3.5 w-3.5 text-violet" /> The reel is tagged with its domain so seekers who picked that track in their Interest Matrix see it earlier. Fit % is always calculated from the linked job’s requirements.
              </div>

              <button type="submit" disabled={publishing} className="btn-coral w-full !py-3">
                {publishing ? <Spinner label="Publishing teaser…" className="!text-white" /> : <><Video className="h-4 w-4" /> Publish teaser reel</>}
              </button>
            </form>
          )}
        </section>

        <section className="space-y-4">
          <SectionHeading kicker="Your studio" title="Published reels" text="Views, reactions and Quick Applies attributed to each reel link." />
          {myReels.length === 0 ? (
            <EmptyState icon={Video} title="No teasers published yet" text="Your reels appear here with live performance. Publish one on the left and it immediately enters the seeker feed in its track." />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {myReels.map((reel) => {
                const stats = analyticsByReel.get(reel.id);
                const source = mediaUrl(reel.video_url);
                const failed = videoErrors.has(reel.id);
                return (
                  <article key={reel.id} className="card overflow-hidden">
                    <div className="relative aspect-video bg-ink">
                      {!failed && source ? (
                        <video src={source} controls playsInline preload="metadata" className="h-full w-full object-cover" onError={() => setVideoErrors((current) => new Set(current).add(reel.id))} />
                      ) : (
                        <button type="button" className="mesh-dark grid-lines flex h-full w-full flex-col items-center justify-center gap-2 text-white" onClick={() => { if (source) window.open(source, '_blank', 'noopener'); }}>
                          <span className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-white/10"><Video className="h-5 w-5" /></span>
                          <span className="text-xs font-semibold text-white/80">{source ? 'Open video preview' : 'Uploaded video preview'}</span>
                        </button>
                      )}
                      <div className="absolute left-3 top-3"><span className={cx('rounded-full border px-2.5 py-1 text-[11px] font-bold backdrop-blur', domainStyle(reel.domain_tag).chip)}>{reel.domain_tag}</span></div>
                    </div>
                    <div className="p-4">
                      <h3 className="font-display text-sm font-extrabold leading-snug text-ink">{reel.linked_job?.title ?? 'Linked role'}</h3>
                      <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-ink-soft">{reel.caption}</p>
                      <p className="mt-2 text-[11px] text-ink-soft/70">Published {formatDate(reel.created_at)} · {timeAgo(reel.created_at)}</p>
                      <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-2xl bg-cloud/60 p-2.5 text-center">
                        <div><p className="inline-flex items-center gap-1 font-display text-sm font-extrabold text-ink"><Eye className="h-3.5 w-3.5 text-ink-soft" /> {compactNumber(reel.views_count)}</p><p className="text-[9px] font-bold uppercase tracking-wider text-ink-soft/65">Views</p></div>
                        <div><p className="inline-flex items-center gap-1 font-display text-sm font-extrabold text-ink"><Heart className="h-3.5 w-3.5 text-coral" /> {reel.likes_count}</p><p className="text-[9px] font-bold uppercase tracking-wider text-ink-soft/65">Likes</p></div>
                        <div><p className="inline-flex items-center gap-1 font-display text-sm font-extrabold text-ink"><Send className="h-3.5 w-3.5 text-violet" /> {stats?.quick_applies ?? 0}</p><p className="text-[9px] font-bold uppercase tracking-wider text-ink-soft/65">Quick Apply</p></div>
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-ink-soft">
                        <span className="inline-flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" /> {stats?.comments ?? reel.comments_count} comments</span>
                        <span className="inline-flex items-center gap-1"><Share2 className="h-3.5 w-3.5" /> {reel.shares_count} shares</span>
                        <span className="inline-flex items-center gap-1 font-bold text-emerald-700"><TrendingUp className="h-3.5 w-3.5" /> {stats?.conversion_pct ?? 0}% CVR</span>
                      </div>
                      <div className="mt-3.5 flex items-center gap-2 border-t border-ink/[0.06] pt-3">
                        <button type="button" className="btn-secondary btn-sm flex-1" onClick={() => navigate('/app/reels')}><Eye className="h-3.5 w-3.5" /> View in feed</button>
                        <button type="button" className="rounded-full p-2 text-ink-soft/60 transition hover:bg-rose-50 hover:text-rose-600" onClick={() => setDeleteTarget(reel)} aria-label="Delete reel"><Trash2 className="h-4 w-4" /></button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete this teaser reel?"
        subtitle="It will be removed from every feed. Seeker applications that came from this reel stay in the pipeline and in your analytics as historical applicants."
        size="sm"
        footer={<><button type="button" className="btn-secondary" onClick={() => setDeleteTarget(null)}>Keep reel</button><button type="button" className="btn-danger" disabled={deleting} onClick={() => void confirmDelete()}>{deleting ? 'Deleting…' : 'Delete reel'}</button></>}
      >
        <p className="text-sm leading-relaxed text-ink-soft">{deleteTarget?.caption}</p>
      </Modal>
    </div>
  );
}

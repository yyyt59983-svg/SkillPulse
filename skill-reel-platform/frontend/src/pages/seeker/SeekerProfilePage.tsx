import {
  AlertTriangle,
  ArrowRight,
  Award,
  BadgeCheck,
  Briefcase,
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Github,
  Globe,
  GraduationCap,
  Link2,
  Mail,
  Pencil,
  Phone,
  Plus,
  QrCode,
  RefreshCw,
  ScanLine,
  Sparkles,
  Target,
  Trash2,
  Upload,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ProfileCoverBanner, ProfileCoverModalRow, useCoverUpload } from '../../components/ProfileCover';
import { ProfileShareModal, profileShareUrl, QrScannerModal } from '../../components/QrToolsModal';
import { SkillAISummaryCard } from '../../components/SkillAISummaryCard';
import { FollowRequestsPanel, ProfileConnectionsModal } from '../../components/SocialConnectionsModal';
import { StarRatingBadge } from '../../components/UserProfileModal';
import {
  Avatar,
  EmptyState,
  FitPill,
  Modal,
  Notice,
  PageLoader,
  ScoreBreakdown,
  SectionHeading,
  SkillPicker,
  Spinner,
  StatusPill,
  VerifiedBadge,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { api, mediaUrl } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { cx, domainStyle, formatDate, timeAgo } from '../../lib/format';
import { prepareImageUpload } from '../../lib/imageUpload';
import type { Application, FollowRequestItem, Meta, ScoreBreakdown as Breakdown, User } from '../../types';

const FALLBACK_DOMAINS = ['Cybersecurity', 'Data Analysis', 'Full-Stack', 'AI/ML', 'Cloud/DevOps'];
const FALLBACK_TAGS = ['SQL', 'DSA', 'System Design', 'Cloud', 'Communication'];
const PIPELINE = [
  { key: 'quick_applied', label: 'Quick Applied' },
  { key: 'shortlisted', label: 'Shortlisted' },
  { key: 'interview', label: 'Interview' },
  { key: 'offer', label: 'Offer' },
] as const;

interface EditForm {
  name: string;
  headline: string;
  bio: string;
  phone: string;
  college: string;
  degree: string;
  grad_year: string;
  portfolio_url: string;
  github_url: string;
  interests: string[];
  skills: string[];
}

export default function SeekerProfilePage() {
  const { user, refreshUser, updateUser } = useAuth();
  const navigate = useNavigate();
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [profile, setProfile] = useState<User | null>(user);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [applications, setApplications] = useState<Application[]>([]);
  const [appsLoading, setAppsLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [banner, setBanner] = useState<{ tone: 'success' | 'info' | 'error'; text: string } | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [resumeOpen, setResumeOpen] = useState(false);

  const profileRef = useRef<User | null>(user);
  profileRef.current = profile;

  const cover = useCoverUpload({
    getAvatarUrl: () => profileRef.current?.avatar_url || '',
    onSuccess: (nextUser, text, tone) => {
      const prevAvatar = profileRef.current?.avatar_url || '';
      const merged = !nextUser.avatar_url && prevAvatar ? { ...nextUser, avatar_url: prevAvatar } : nextUser;
      updateUser(merged);
      setProfile(merged);
      setBanner({ tone, text });
      setEditError('');
    },
    onError: (text) => {
      setBanner({ tone: 'error', text });
      if (editOpen) setEditError(text);
    },
  });

  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<EditForm | null>(null);
  const [editError, setEditError] = useState('');
  const [saving, setSaving] = useState(false);

  const [fitApp, setFitApp] = useState<Application | null>(null);
  const [rejApp, setRejApp] = useState<Application | null>(null);
  const [rejTags, setRejTags] = useState<string[]>([]);
  const [rejNotes, setRejNotes] = useState('');
  const [rejError, setRejError] = useState('');
  const [rejBusy, setRejBusy] = useState(false);
  const [showAllUploads, setShowAllUploads] = useState(false);
  const [confirmDeleteUpload, setConfirmDeleteUpload] = useState<{ kind: 'cert' | 'showcase'; id: number; title: string } | null>(null);
  const [deletingUpload, setDeletingUpload] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [copiedProfileLink, setCopiedProfileLink] = useState(false);
  const [followRequests, setFollowRequests] = useState<FollowRequestItem[]>([]);
  const [requestBusyId, setRequestBusyId] = useState<number | null>(null);
  const [connectionsModal, setConnectionsModal] = useState<'followers' | 'following' | null>(null);

  useEffect(() => {
    if (user) {
      setProfile((current) =>
        current
          ? {
              ...user,
              avatar_url: user.avatar_url || current.avatar_url,
              cover_url: user.cover_url || current.cover_url,
            }
          : user,
      );
    }
  }, [user]);

  const loadApps = useCallback(async () => {
    setAppsLoading(true);
    try {
      const result = await api.jobs.myApplications();
      setApplications(result.items);
    } catch (err) {
      setPageError(errorMessage(err, 'Could not load your application pipeline.'));
    } finally {
      setAppsLoading(false);
    }
  }, []);

  const loadFollowRequests = useCallback(async () => {
    try {
      const res = await api.social.followRequests();
      setFollowRequests(res.incoming);
    } catch {
      // Optional supplementary social panel.
    }
  }, []);

  useEffect(() => {
    void api.meta().then(setMeta).catch(() => undefined);
    void (async () => {
      const fresh = await refreshUser();
      if (fresh) {
        setProfile((current) =>
          current
            ? {
                ...fresh,
                avatar_url: fresh.avatar_url || current.avatar_url,
                cover_url: fresh.cover_url || current.cover_url,
              }
            : fresh,
        );
      }
      await Promise.all([loadApps(), loadFollowRequests()]);
    })();
  }, [loadApps, loadFollowRequests, refreshUser]);

  const seeker = profile?.seeker_profile ?? null;
  const domains = meta?.domains ?? FALLBACK_DOMAINS;
  const rejectionTags = meta?.rejection_tags ?? FALLBACK_TAGS;
  const skillOptions = useMemo(() => (meta?.skills ?? []).map((item) => item.name), [meta]);

  const verifiedSkills = useMemo(
    () =>
      new Set(
        (seeker?.certificates ?? [])
          .filter((cert) => cert.verified_status === 'verified')
          .flatMap((cert) => cert.mapped_skills),
      ),
    [seeker],
  );

  const stats = useMemo(() => {
    const certs = seeker?.certificates ?? [];
    const showcases = seeker?.showcase ?? [];
    return {
      verifiedCerts: certs.filter((cert) => cert.verified_status === 'verified').length,
      totalCerts: certs.length,
      postsCount: profile?.posts_count ?? (certs.length + showcases.length),
      skills: seeker?.skills.length ?? 0,
      active: applications.filter((app) => app.status !== 'rejected' && app.status !== 'offer').length,
      interviews: applications.filter((app) => app.status === 'interview' || app.status === 'offer').length,
    };
  }, [seeker, applications, profile?.posts_count]);

  const checklist = useMemo(() => {
    if (!profile || !seeker) return [];
    return [
      { label: 'Headline added', done: Boolean(profile.headline) },
      { label: 'About section written', done: Boolean(profile.bio) },
      { label: 'Education added', done: Boolean(seeker.college && seeker.degree) },
      { label: 'Resume uploaded', done: Boolean(seeker.resume_url) },
      { label: 'Three or more skills', done: seeker.skills.length >= 3 },
      { label: 'Portfolio or GitHub link', done: Boolean(seeker.portfolio_url || seeker.github_url) },
      { label: 'Verified certificate', done: stats.verifiedCerts > 0 },
      { label: 'Showcase video added', done: seeker.showcase.length > 0 },
      { label: 'First application sent', done: applications.length > 0 },
    ];
  }, [profile, seeker, stats.verifiedCerts, applications.length]);

  const completeness = checklist.length ? Math.round((checklist.filter((item) => item.done).length / checklist.length) * 100) : 0;

  if (!profile || !seeker) return <PageLoader label="Loading your profile…" />;

  const openEdit = () => {
    setEditForm({
      name: profile.name,
      headline: profile.headline,
      bio: profile.bio,
      phone: profile.phone,
      college: seeker.college,
      degree: seeker.degree,
      grad_year: seeker.grad_year ? String(seeker.grad_year) : '',
      portfolio_url: seeker.portfolio_url,
      github_url: seeker.github_url,
      interests: [...profile.interests],
      skills: [...seeker.claimed_skills],
    });
    setEditError('');
    setEditOpen(true);
  };

  const changeAvatar = async (file: File | undefined) => {
    if (!file) return;
    const fail = (text: string) => {
      setBanner({ tone: 'error', text });
      if (editOpen) setEditError(text);
    };
    setAvatarBusy(true);
    setEditError('');
    try {
      const prepared = await prepareImageUpload(file, 'avatar');
      const form = new FormData();
      form.append('file', prepared);
      const currentCover = profileRef.current?.cover_url || '';
      if (currentCover) form.append('preserve_cover_url', currentCover);
      const result = await api.profile.uploadAvatar(form);
      const merged = !result.user.cover_url && currentCover ? { ...result.user, cover_url: currentCover } : result.user;
      updateUser(merged);
      setProfile(merged);
      setBanner({ tone: 'success', text: 'Profile photo updated.' });
    } catch (err) {
      fail(errorMessage(err, 'Could not upload your profile photo.'));
    } finally {
      setAvatarBusy(false);
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  const removeAvatar = async () => {
    setAvatarBusy(true);
    setEditError('');
    try {
      const currentCover = profileRef.current?.cover_url || '';
      const updated = await api.profile.update({ avatar_url: '' });
      const merged = !updated.cover_url && currentCover ? { ...updated, cover_url: currentCover } : updated;
      updateUser(merged);
      setProfile(merged);
      setBanner({ tone: 'info', text: 'Profile photo removed.' });
    } catch (err) {
      const text = errorMessage(err, 'Could not remove your profile photo.');
      setBanner({ tone: 'error', text });
      if (editOpen) setEditError(text);
    } finally {
      setAvatarBusy(false);
    }
  };

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (!editForm) return;
    if (editForm.name.trim().length < 2) return setEditError('Your name needs at least 2 characters.');
    setSaving(true);
    setEditError('');
    try {
      const updated = await api.profile.update({
        name: editForm.name.trim(),
        headline: editForm.headline.trim(),
        bio: editForm.bio.trim(),
        phone: editForm.phone.trim(),
        college: editForm.college.trim(),
        degree: editForm.degree.trim(),
        grad_year: editForm.grad_year ? Number(editForm.grad_year) : null,
        portfolio_url: editForm.portfolio_url.trim(),
        github_url: editForm.github_url.trim(),
        interests: editForm.interests,
        skills: editForm.skills,
      });
      updateUser(updated);
      setProfile(updated);
      setEditOpen(false);
      setBanner({ tone: 'success', text: 'Profile saved. Your vectors, reels feed and stored application scores were refreshed.' });
      await loadApps();
    } catch (err) {
      setEditError(errorMessage(err, 'Could not save your profile.'));
    } finally {
      setSaving(false);
    }
  };

  const openRejection = (app: Application) => {
    setRejApp(app);
    setRejTags([]);
    setRejNotes('');
    setRejError('');
  };

  const submitRejection = async () => {
    if (!rejApp) return;
    if (!rejTags.length) return setRejError('Pick at least one structured tag from the feedback.');
    setRejBusy(true);
    setRejError('');
    try {
      const result = await api.ai.logRejection({ application_id: rejApp.id, tags: rejTags, notes: rejNotes.trim() });
      setBanner({ tone: 'success', text: `Feedback logged for ${rejApp.job?.title ?? 'this application'}. Your roadmap is updated and matches were re-weighted — open Skill AI to see the new breakdown.` });
      setRejApp(null);
      await loadApps();
      await refreshUser();
      if (result.analysis) setProfile((current) => current);
    } catch (err) {
      setRejError(errorMessage(err, 'Could not log this feedback.'));
    } finally {
      setRejBusy(false);
    }
  };

  const handleAcceptRequest = async (requestId: number) => {
    setRequestBusyId(requestId);
    try {
      const res = await api.social.acceptFollowRequest(requestId);
      setFollowRequests((current) => current.filter((item) => item.id !== requestId));
      setProfile((current) =>
        current ? { ...current, followers_count: res.followers_count, following_count: res.following_count } : current,
      );
      setBanner({ tone: 'success', text: 'Follow request accepted.' });
      await refreshUser();
    } catch (err) {
      setBanner({ tone: 'error', text: errorMessage(err, 'Could not accept follow request.') });
    } finally {
      setRequestBusyId(null);
    }
  };

  const handleDeclineRequest = async (requestId: number) => {
    setRequestBusyId(requestId);
    try {
      await api.social.declineFollowRequest(requestId);
      setFollowRequests((current) => current.filter((item) => item.id !== requestId));
      setBanner({ tone: 'info', text: 'Follow request declined.' });
    } catch (err) {
      setBanner({ tone: 'error', text: errorMessage(err, 'Could not decline follow request.') });
    } finally {
      setRequestBusyId(null);
    }
  };

  const confirmDeleteUploadAction = async () => {
    if (!confirmDeleteUpload) return;
    setDeletingUpload(true);
    setBanner(null);
    try {
      if (confirmDeleteUpload.kind === 'cert') {
        await api.certs.remove(confirmDeleteUpload.id);
        setBanner({ tone: 'info', text: `Deleted certificate “${confirmDeleteUpload.title}”.` });
      } else {
        await api.certs.deleteShowcase(confirmDeleteUpload.id);
        setBanner({ tone: 'info', text: `Deleted video reel “${confirmDeleteUpload.title}”.` });
      }
      setConfirmDeleteUpload(null);
      const fresh = await refreshUser();
      if (fresh) setProfile(fresh);
      await loadApps();
    } catch (err) {
      setBanner({ tone: 'error', text: errorMessage(err, 'Could not delete that post.') });
    } finally {
      setDeletingUpload(false);
    }
  };

  const hasResume = Boolean(seeker.resume_url);
  const resumeLink = mediaUrl(seeker.resume_url);
  const resumeName = seeker.resume_url.startsWith('offline-resume:') ? seeker.resume_url.slice('offline-resume:'.length) : seeker.resume_file_name || 'Resume';

  return (
    <div className="min-w-0 max-w-full space-y-5 overflow-x-hidden">
      {pageError && <Notice tone="error" onClose={() => setPageError('')}>{pageError}</Notice>}
      {banner && <Notice tone={banner.tone} onClose={() => setBanner(null)}>{banner.text}</Notice>}

      <input
        ref={avatarInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => void changeAvatar(event.target.files?.[0])}
      />
      {cover.input}

      {/* Profile header */}
      <section className="card overflow-hidden">
        <ProfileCoverBanner
          coverUrl={profile.cover_url}
          alt={`${profile.name} background cover`}
          busy={cover.busy}
          onUploadClick={cover.openPicker}
          onRemoveClick={() => void cover.removeCover()}
          className="h-32 sm:h-40"
        />
        <div className="px-4 pb-4 sm:px-6 sm:pb-6">
          <div className="-mt-12 flex flex-wrap items-end justify-between gap-4 sm:-mt-14">
            <div className="relative z-10">
              <Avatar name={profile.name} src={profile.avatar_url ? mediaUrl(profile.avatar_url) : undefined} size="xl" className="rounded-2xl border-4 border-white shadow-card dark:border-slate-900" />
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                disabled={avatarBusy}
                className="absolute -bottom-1 -right-1 inline-flex h-8 w-8 items-center justify-center rounded-xl border-2 border-white bg-ink text-white shadow-card transition hover:bg-slate-800 disabled:opacity-60 dark:border-slate-900"
                aria-label="Change profile photo"
                title="Change profile photo"
              >
                {avatarBusy ? <Spinner className="!gap-0 !text-white" /> : <Camera className="h-4 w-4" />}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary btn-sm" onClick={() => setShareOpen(true)}><QrCode className="h-3.5 w-3.5" /> Share / QR</button>
              <button type="button" className="btn-secondary btn-sm" onClick={() => setScannerOpen(true)}><ScanLine className="h-3.5 w-3.5" /> Scan QR</button>
              <button type="button" className="btn-secondary btn-sm" onClick={openEdit}><Pencil className="h-3.5 w-3.5" /> Edit profile</button>
              {hasResume ? (
                <button type="button" className="btn-primary btn-sm" onClick={() => setResumeOpen(true)}><FileText className="h-3.5 w-3.5" /> View resume</button>
              ) : (
                <button type="button" className="btn-primary btn-sm" onClick={() => navigate('/app/skill-ai')}><Upload className="h-3.5 w-3.5" /> Upload resume</button>
              )}
            </div>
          </div>

          <div className="mt-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl font-bold tracking-tight text-ink">{profile.name}</h1>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Open to opportunities</span>
              <StarRatingBadge avg={profile.rating_avg ?? 0} count={profile.rating_count ?? 0} />
              <button
                type="button"
                onClick={() => setConnectionsModal('followers')}
                className="chip font-bold text-ink transition hover:border-ink/30 hover:bg-cloud"
              >
                <Users className="h-3.5 w-3.5" /> {profile.followers_count ?? 0} follower{(profile.followers_count ?? 0) === 1 ? '' : 's'}
              </button>
              <button
                type="button"
                onClick={() => setConnectionsModal('following')}
                className="chip font-bold text-ink transition hover:border-ink/30 hover:bg-cloud"
              >
                {profile.following_count ?? 0} following
              </button>
            </div>
            <p className="mt-1 text-sm text-ink-soft">{profile.headline || 'Add a headline to tell recruiters what you do.'}</p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-soft">
              <span className="inline-flex min-w-0 items-center gap-1.5 break-words"><GraduationCap className="h-3.5 w-3.5 shrink-0" /> {[seeker.degree, seeker.college, seeker.grad_year].filter(Boolean).join(' · ') || 'Add education'}</span>
              <span className="inline-flex min-w-0 items-center gap-1.5 break-all"><Mail className="h-3.5 w-3.5 shrink-0" /> {profile.email}</span>
              {profile.phone && <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Phone className="h-3.5 w-3.5 shrink-0" /> {profile.phone}</span>}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {seeker.portfolio_url && <a href={seeker.portfolio_url} target="_blank" rel="noreferrer" className="btn-secondary btn-sm"><Globe className="h-3.5 w-3.5" /> Portfolio <ExternalLink className="h-3 w-3" /></a>}
              {seeker.github_url && <a href={seeker.github_url} target="_blank" rel="noreferrer" className="btn-secondary btn-sm"><Github className="h-3.5 w-3.5" /> GitHub <ExternalLink className="h-3 w-3" /></a>}
              {profile.interests.map((item) => (
                <span key={item} className={cx('inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold', domainStyle(item).chip)}>
                  <span className={cx('h-1.5 w-1.5 rounded-full', domainStyle(item).dot)} /> {item}
                </span>
              ))}
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            {[
              { label: 'Posts & Reels', value: stats.postsCount, icon: Video, onClick: () => navigate('/app/cert-hub') },
              { label: 'Skills', value: stats.skills, icon: Target },
              { label: 'Verified credentials', value: `${stats.verifiedCerts}/${stats.totalCerts}`, icon: BadgeCheck },
              { label: 'Active applications', value: stats.active, icon: Briefcase },
              { label: 'Interviews / offers', value: stats.interviews, icon: CalendarDays },
            ].map((item) => (
              <div
                key={item.label}
                onClick={item.onClick}
                className={cx(
                  'flex min-w-0 items-center gap-2.5 overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50/60 p-3 sm:gap-3 sm:px-3.5',
                  item.onClick && 'cursor-pointer transition hover:border-ink/25 hover:bg-slate-100/70',
                )}
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-ink-soft shadow-sm sm:h-9 sm:w-9"><item.icon className="h-4 w-4" /></span>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-lg font-bold leading-none text-ink sm:text-xl">{item.value}</p>
                  <p className="mt-1 break-words text-[9.5px] font-semibold uppercase leading-tight tracking-wide text-ink-soft/75 sm:text-[10px]">{item.label}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Details + completeness */}
      <FollowRequestsPanel
        requests={followRequests}
        busyId={requestBusyId}
        onAccept={(id) => void handleAcceptRequest(id)}
        onDecline={(id) => void handleDeclineRequest(id)}
      />

      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          <section className="card card-pad">
            <SectionHeading title="About" className="mb-3" />
            <p className="whitespace-pre-line text-sm leading-relaxed text-ink-soft">{profile.bio || 'No bio yet. Use Edit profile to add a short summary of what you build and what role you want next.'}</p>
          </section>

          <section className="card card-pad">
            <SectionHeading title="Skills" text="Synced from your resume, claimed skills and mapped certificates. Blue badges mean a verified credential proves the skill." className="mb-4" />
            {seeker.skills.length === 0 ? (
              <p className="rounded-xl bg-slate-50 px-4 py-5 text-sm text-ink-soft">No skills yet. Upload a resume in Skill AI or add skills in Edit profile.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {seeker.skills.map((skill) => {
                  const verified = verifiedSkills.has(skill);
                  return (
                    <span key={skill} className={cx('inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium', verified ? 'border-sky-200 bg-sky-50 text-sky-800' : 'border-slate-200 bg-slate-50 text-ink-soft')}>
                      {verified && <BadgeCheck className="h-3.5 w-3.5" />} {skill}
                    </span>
                  );
                })}
              </div>
            )}
          </section>

          <section className="card card-pad">
            <SectionHeading title="Education & links" className="mb-4" />
            <div className="flex items-start gap-3 rounded-xl border border-slate-200 p-3.5 sm:gap-3.5 sm:p-4">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet/10 text-violet"><GraduationCap className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1 break-words">
                <p className="font-display text-sm font-bold text-ink">{seeker.degree || 'Degree not added'}</p>
                <p className="mt-0.5 text-sm text-ink-soft">{seeker.college || 'College not added'}</p>
                {seeker.grad_year && <p className="mt-1 text-xs text-ink-soft/80">Graduating class of {seeker.grad_year}</p>}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {seeker.portfolio_url ? <a href={seeker.portfolio_url} target="_blank" rel="noreferrer" className="chip max-w-full !px-3 !py-1.5"><Globe className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{seeker.portfolio_url.replace(/^https?:\/\//, '')}</span></a> : <span className="chip border-dashed">No portfolio link</span>}
              {seeker.github_url ? <a href={seeker.github_url} target="_blank" rel="noreferrer" className="chip max-w-full !px-3 !py-1.5"><Github className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{seeker.github_url.replace(/^https?:\/\//, '')}</span></a> : <span className="chip border-dashed">No GitHub link</span>}
              {hasResume ? <button type="button" onClick={() => setResumeOpen(true)} className="chip max-w-full !px-3 !py-1.5 hover:border-slate-300"><FileText className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{resumeName}</span></button> : <span className="chip border-dashed">No resume uploaded</span>}
            </div>
          </section>
        </div>

        <div className="min-w-0 space-y-5">
          <section className="card card-pad">
            <SectionHeading
              title="Share & QR Scan Spot"
              text="Share your profile link/QR or scan another member's QR code."
              className="mb-3"
            />
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-cloud/60 px-3 py-2 text-xs">
              <Link2 className="h-3.5 w-3.5 shrink-0 text-ink-soft" />
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-soft">
                {profileShareUrl(profile.id)}
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(profileShareUrl(profile.id))
                    .then(() => {
                      setCopiedProfileLink(true);
                      window.setTimeout(() => setCopiedProfileLink(false), 1600);
                    })
                    .catch(() => undefined);
                }}
                className="inline-flex shrink-0 items-center gap-1 font-bold text-linkedin hover:underline"
              >
                {copiedProfileLink ? <><Check className="h-3.5 w-3.5 text-emerald-600" /> Copied</> : <><Copy className="h-3.5 w-3.5" /> Copy</>}
              </button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setShareOpen(true)} className="btn-primary btn-sm">
                <QrCode className="h-3.5 w-3.5" /> My Profile QR
              </button>
              <button type="button" onClick={() => setScannerOpen(true)} className="btn-secondary btn-sm">
                <ScanLine className="h-3.5 w-3.5" /> QR Scan Spot
              </button>
            </div>
          </section>

          <section className="card card-pad">
            <div className="flex items-center justify-between gap-3">
              <SectionHeading title="Profile strength" className="mb-0" />
              <span className="font-display text-2xl font-bold tabular-nums text-ink">{completeness}%</span>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-violet transition-all duration-500" style={{ width: `${completeness}%` }} />
            </div>
            <ul className="mt-4 space-y-2">
              {checklist.map((item) => (
                <li key={item.label} className="flex items-center gap-2.5 text-xs">
                  <span className={cx('inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border', item.done ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-white text-slate-300')}>
                    {item.done ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                  </span>
                  <span className={item.done ? 'text-ink-soft' : 'font-medium text-ink'}>{item.label}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="card card-pad">
            <SectionHeading
              title="Uploaded Posts & Reels"
              text="Only your latest post is shown here by default."
              action={
                <button type="button" className="btn-ghost btn-sm" onClick={() => navigate('/app/cert-hub')}>
                  <Plus className="h-3.5 w-3.5" /> Post +
                </button>
              }
              className="mb-4"
            />
            {(() => {
              const combined = [
                ...seeker.certificates.map((cert) => ({
                  uid: `cert-${cert.id}`,
                  kind: 'certificate' as const,
                  date: cert.uploaded_at || '',
                  cert,
                })),
                ...seeker.showcase.map((item) => ({
                  uid: `reel-${item.id}`,
                  kind: 'showcase' as const,
                  date: item.created_at || '',
                  item,
                })),
              ].sort((a, b) => b.date.localeCompare(a.date));

              if (combined.length === 0) {
                return (
                  <EmptyState
                    icon={Video}
                    title="No posts or reels uploaded yet"
                    text="Share a certificate post or video reel from Post +."
                    className="!py-8"
                    action={
                      <button type="button" className="btn-coral btn-sm" onClick={() => navigate('/app/cert-hub')}>
                        Open Post +
                      </button>
                    }
                  />
                );
              }

              const shown = showAllUploads ? combined : combined.slice(0, 1);
              const remaining = combined.length - shown.length;

              return (
                <div className="space-y-3">
                  {shown.map((entry) => {
                    if (entry.kind === 'certificate') {
                      const cert = entry.cert;
                      const fileSrc = cert.file_url ? mediaUrl(cert.file_url) : '';
                      const isImg = Boolean(fileSrc && /\.(png|jpe?g|webp|gif)(\?|$)/i.test(fileSrc));
                      return (
                        <div key={entry.uid} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                          {isImg && <img src={fileSrc} alt={cert.title} className="max-h-56 w-full bg-slate-50 object-contain" />}
                          <div className="flex items-center gap-2.5 p-3 sm:gap-3 sm:p-3.5">
                            <span className={cx('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', cert.verified_status === 'verified' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700')}>
                              <Award className="h-4 w-4" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-display text-sm font-bold text-ink">{cert.title}</p>
                              <p className="truncate text-[11px] text-ink-soft">
                                {cert.issuer} · {timeAgo(cert.uploaded_at)}
                              </p>
                            </div>
                            <StatusPill status={cert.verified_status} />
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUpload({ kind: 'cert', id: cert.id, title: cert.title })}
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-ink-soft transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                              aria-label={`Delete ${cert.title}`}
                              title="Delete post"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    }
                    const item = entry.item;
                    const src = mediaUrl(item.video_url);
                    return (
                      <div key={entry.uid} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                        {src && /\.(mp4|webm|mov|m4v)(\?|$)/i.test(src) && (
                          <video src={src} controls playsInline preload="metadata" className="aspect-video w-full bg-black object-contain" />
                        )}
                        <div className="p-3.5">
                          <div className="flex items-start justify-between gap-2">
                            <p className="min-w-0 flex-1 font-display text-sm font-bold text-ink">{item.title}</p>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <StatusPill status={item.status} />
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUpload({ kind: 'showcase', id: item.id, title: item.title })}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-ink-soft transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                                aria-label={`Delete ${item.title}`}
                                title="Delete reel"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          {item.notes && <p className="mt-1 text-xs text-ink-soft">{item.notes}</p>}
                          {item.skill_tags.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {item.skill_tags.map((skill) => (
                                <span key={skill} className="chip !px-2 !py-0.5 !text-[10px]">{skill}</span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {combined.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setShowAllUploads((value) => !value)}
                      className="btn-secondary btn-sm w-full"
                    >
                      {showAllUploads
                        ? 'Show latest post only'
                        : `See more (${remaining} more post${remaining === 1 ? '' : 's'} & reel${remaining === 1 ? '' : 's'})`}
                    </button>
                  )}
                </div>
              );
            })()}
          </section>
        </div>
      </div>

      {/* Application tracker */}
      <section className="card card-pad">
        <SectionHeading title="Application tracker" text="Every Quick Apply lands here. Statuses are updated by providers; rejected roles prompt you to log structured feedback." className="mb-4" />
        {appsLoading ? (
          <div className="flex justify-center py-10"><Spinner label="Loading applications…" /></div>
        ) : applications.length === 0 ? (
          <EmptyState icon={Briefcase} title="No applications yet" text="Open a role in the Directory and press Quick Apply. Your match score and score breakdown are saved with every application." action={<button type="button" className="btn-coral btn-sm" onClick={() => navigate('/app/directory')}>Browse roles</button>} />
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {applications.map((app) => {
              const breakdown = app.score_breakdown as Breakdown;
              const hasBreakdown = Boolean(breakdown && 'components' in breakdown);
              const isRejected = app.status === 'rejected';
              const currentIndex = isRejected ? 0 : PIPELINE.findIndex((stage) => stage.key === app.status);
              return (
                <article key={app.id} className={cx('min-w-0 rounded-2xl border p-3.5 sm:p-4', isRejected ? 'border-rose-200 bg-rose-50/30' : 'border-slate-200 bg-white')}>
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">{app.job?.company?.company_name ?? 'Company'}</p>
                      <h3 className="mt-0.5 font-display text-base font-bold leading-snug text-ink">{app.job?.title ?? `Job #${app.job_id}`}</h3>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        {app.job?.company && <VerifiedBadge verified={Boolean(app.job.company.is_verified)} label={app.job.company.is_verified ? 'Verified recruiter' : 'Unverified'} />}
                        {app.job && <span className={cx('rounded-full border px-2 py-0.5 text-[10px] font-semibold', domainStyle(app.job.domain_tag).chip)}>{app.job.domain_tag}</span>}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <FitPill score={app.match_score} size="sm" onClick={hasBreakdown ? () => setFitApp(app) : undefined} />
                      <StatusPill status={app.status} />
                    </div>
                  </div>

                  <div className="mt-4">
                    <div className="flex items-center">
                      {PIPELINE.map((stage, index) => {
                        const complete = currentIndex >= index && !(isRejected && index > 0);
                        const current = currentIndex === index || (isRejected && index === 0);
                        return (
                          <div key={stage.key} className={cx('flex items-center', index < PIPELINE.length - 1 && 'flex-1')}>
                            <div className="flex flex-col items-center gap-1">
                              <span className={cx('inline-flex h-6 w-6 items-center justify-center rounded-full border-2 text-[10px] font-bold transition', complete ? 'border-ink bg-ink text-white' : 'border-slate-200 bg-white text-slate-400', current && !isRejected && stage.key === 'interview' && 'border-violet bg-violet')}>
                                {complete ? <Check className="h-3 w-3" /> : index + 1}
                              </span>
                              <span className={cx('whitespace-nowrap text-[9px] font-semibold uppercase tracking-wide sm:text-[10px]', complete ? 'text-ink' : 'text-slate-400')}>{stage.label}</span>
                            </div>
                            {index < PIPELINE.length - 1 && <span className={cx('mx-1 mb-4 h-0.5 flex-1 rounded-full', currentIndex > index && !isRejected ? 'bg-ink' : 'bg-slate-200')} />}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-soft">
                    <span>Applied {formatDate(app.applied_at)} · Updated {timeAgo(app.updated_at)}</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {app.source_reel_id && <span className="chip !py-0.5 !text-[10px]"><Video className="h-3 w-3" /> via reel</span>}
                      {hasBreakdown && <button type="button" className="btn-ghost btn-sm !py-1 !text-[11px]" onClick={() => setFitApp(app)}><Sparkles className="h-3.5 w-3.5" /> View fit</button>}
                    </div>
                  </div>

                  {isRejected && (
                    <div className="mt-3.5 rounded-xl border border-rose-200 bg-white p-3.5">
                      {app.latest_rejection ? (
                        <>
                          <div className="flex items-start gap-2.5">
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-ink">Feedback logged · roadmap updated</p>
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {app.latest_rejection.rejection_tags.map((tag) => <span key={tag} className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">{tag}</span>)}
                              </div>
                              {app.latest_rejection.notes && <p className="mt-1.5 text-[11px] leading-relaxed text-ink-soft">“{app.latest_rejection.notes}”</p>}
                            </div>
                          </div>
                          <button type="button" className="btn-coral btn-sm mt-3 w-full" onClick={() => navigate('/app/skill-ai')}>
                            Open updated breakdown & roadmap <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </>
                      ) : (
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                          <div className="flex min-w-0 flex-1 items-start gap-2.5">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                            <div>
                              <p className="text-xs font-semibold text-ink">This role closed after an interview. Turn it into a plan.</p>
                              <p className="mt-0.5 text-[11px] leading-relaxed text-ink-soft">Log the structured tags the interviewer gave you. The engine re-weights the gap and regenerates your roadmap.</p>
                            </div>
                          </div>
                          <button type="button" className="btn-primary btn-sm shrink-0" onClick={() => openRejection(app)}><RefreshCw className="h-3.5 w-3.5" /> Add rejection feedback</button>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-2 rounded-xl bg-slate-50 px-3.5 py-3 text-[11px] leading-relaxed text-ink-soft">
          <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet" />
          Match % is a live snapshot stored with each application. Uploading a certificate or logging feedback recalculates it automatically.
        </div>
      </section>

      {/* Overall AI Skill & Field Strength at end of profile (visible to companies & visitors too) */}
      <SkillAISummaryCard summary={profile.seeker_profile?.skill_ai_summary} viewerRole="self" />

      {/* Edit profile modal */}
      <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Edit seeker profile" subtitle="Changes update your profile vector, reel ranking and stored application scores." size="lg">
        {editForm && (
          <form onSubmit={(event) => void saveProfile(event)} className="space-y-4">
            {editError && <Notice tone="error" onClose={() => setEditError('')}>{editError}</Notice>}

            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <Avatar name={profile.name} src={profile.avatar_url ? mediaUrl(profile.avatar_url) : undefined} size="lg" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink">Profile photo</p>
                <p className="text-xs text-ink-soft">PNG, JPG, WebP or GIF up to 25 MB (auto-optimized).</p>
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn-secondary btn-sm" onClick={() => avatarInputRef.current?.click()} disabled={avatarBusy}>
                  <Camera className="h-3.5 w-3.5" /> {profile.avatar_url ? 'Change photo' : 'Upload photo'}
                </button>
                {profile.avatar_url && (
                  <button type="button" className="btn-ghost btn-sm" onClick={() => void removeAvatar()} disabled={avatarBusy}>Remove</button>
                )}
              </div>
            </div>

            <ProfileCoverModalRow
              coverUrl={profile.cover_url}
              busy={cover.busy}
              onUploadClick={cover.openPicker}
              onRemoveClick={() => void cover.removeCover()}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <div><label htmlFor="edit-name" className="label">Full name</label><input id="edit-name" required value={editForm.name} onChange={(event) => setEditForm({ ...editForm, name: event.target.value })} className="input" /></div>
              <div><label htmlFor="edit-phone" className="label">Phone</label><input id="edit-phone" value={editForm.phone} onChange={(event) => setEditForm({ ...editForm, phone: event.target.value })} className="input" /></div>
            </div>
            <div><label htmlFor="edit-headline" className="label">Headline</label><input id="edit-headline" value={editForm.headline} onChange={(event) => setEditForm({ ...editForm, headline: event.target.value })} placeholder="Full-Stack Developer | Data & Cloud" className="input" /></div>
            <div><label htmlFor="edit-bio" className="label">About</label><textarea id="edit-bio" rows={3} value={editForm.bio} onChange={(event) => setEditForm({ ...editForm, bio: event.target.value })} className="input resize-none" /></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label htmlFor="edit-college" className="label">College</label><input id="edit-college" value={editForm.college} onChange={(event) => setEditForm({ ...editForm, college: event.target.value })} className="input" /></div>
              <div><label htmlFor="edit-degree" className="label">Degree</label><input id="edit-degree" value={editForm.degree} onChange={(event) => setEditForm({ ...editForm, degree: event.target.value })} className="input" /></div>
            </div>
            <div className="grid gap-4 sm:grid-cols-[140px_1fr_1fr]">
              <div><label htmlFor="edit-grad" className="label">Grad year</label><input id="edit-grad" type="number" min={1950} max={2100} value={editForm.grad_year} onChange={(event) => setEditForm({ ...editForm, grad_year: event.target.value })} className="input" /></div>
              <div><label htmlFor="edit-portfolio" className="label">Portfolio</label><input id="edit-portfolio" value={editForm.portfolio_url} onChange={(event) => setEditForm({ ...editForm, portfolio_url: event.target.value })} placeholder="https://…" className="input" /></div>
              <div><label htmlFor="edit-github" className="label">GitHub</label><input id="edit-github" value={editForm.github_url} onChange={(event) => setEditForm({ ...editForm, github_url: event.target.value })} placeholder="https://github.com/…" className="input" /></div>
            </div>
            <div>
              <span className="label">Interest Matrix</span>
              <div className="flex flex-wrap gap-2">
                {domains.map((domain) => {
                  const active = editForm.interests.includes(domain);
                  return <button key={domain} type="button" onClick={() => setEditForm({ ...editForm, interests: active ? editForm.interests.filter((item) => item !== domain) : [...editForm.interests, domain] })} aria-pressed={active} className={cx('chip-button', active && 'chip-button-active')}>{active && <Check className="h-3.5 w-3.5" />} {domain}</button>;
                })}
              </div>
            </div>
            <div>
              <span className="label">Claimed skills</span>
              {skillOptions.length > 0 ? (
                <SkillPicker options={skillOptions} selected={editForm.skills} onChange={(next) => setEditForm({ ...editForm, skills: next })} placeholder="Search or add a skill…" />
              ) : (
                <p className="text-xs text-ink-soft">Skills can be added from your resume in Skill AI.</p>
              )}
              <p className="mt-1.5 text-[11px] leading-relaxed text-ink-soft/80">Certificates add their mapped skills automatically, even if they are not listed here.</p>
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setEditOpen(false)}>Cancel</button>
              <button type="submit" disabled={saving} className="btn-coral">{saving ? <Spinner label="Saving…" className="!text-white" /> : <><Check className="h-4 w-4" /> Save profile</>}</button>
            </div>
          </form>
        )}
      </Modal>

      {/* Resume preview modal */}
      <Modal
        open={resumeOpen}
        onClose={() => setResumeOpen(false)}
        title="Resume"
        subtitle={resumeName}
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setResumeOpen(false)}>Close</button>
            {resumeLink && (
              <a href={resumeLink} target="_blank" rel="noreferrer" className="btn-primary">
                <ExternalLink className="h-4 w-4" /> Open in new tab
              </a>
            )}
          </>
        }
      >
        {resumeLink ? (
          <iframe title="Resume preview" src={resumeLink} className="h-[65vh] w-full rounded-xl border border-slate-200 bg-white" />
        ) : (
          <div className="space-y-3">
            <Notice tone="info">File preview needs the live API. This is the resume text saved on your profile.</Notice>
            <p className="whitespace-pre-line rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-ink-soft">{seeker.resume_text_preview || 'No resume text stored yet.'}</p>
            <button type="button" className="btn-coral btn-sm" onClick={() => { setResumeOpen(false); navigate('/app/skill-ai'); }}>
              <Upload className="h-3.5 w-3.5" /> Upload a new resume
            </button>
          </div>
        )}
      </Modal>

      {/* Fit breakdown modal */}
      <Modal open={Boolean(fitApp)} onClose={() => setFitApp(null)} title={fitApp?.job ? `${fitApp.job.title} · application fit` : 'Application fit'} subtitle={fitApp ? `${fitApp.job?.company?.company_name ?? 'Company'} · ${fitApp.status_label} · applied ${formatDate(fitApp.applied_at)}` : undefined} size="lg" footer={<><button type="button" className="btn-secondary" onClick={() => setFitApp(null)}>Close</button><button type="button" className="btn-primary" onClick={() => navigate('/app/skill-ai')}>Open Skill AI <ArrowRight className="h-4 w-4" /></button></>}>
        {fitApp && 'components' in fitApp.score_breakdown && <ScoreBreakdown breakdown={fitApp.score_breakdown as Breakdown} />}
      </Modal>

      {/* Rejection feedback prompt modal */}
      <Modal open={Boolean(rejApp)} onClose={() => setRejApp(null)} title="Log interview feedback" subtitle={rejApp ? `${rejApp.job?.title ?? 'Role'} · ${rejApp.job?.company?.company_name ?? 'Company'}` : undefined} size="md">
        <div className="space-y-4">
          {rejError && <Notice tone="error" onClose={() => setRejError('')}>{rejError}</Notice>}
          <Notice tone="info">Logging this marks the application as Rejected, saves a new analysis snapshot with the feedback penalty, and regenerates your roadmap in Skill AI.</Notice>
          <div>
            <span className="label">Structured rejection tags</span>
            <div className="flex flex-wrap gap-2">
              {rejectionTags.map((tag) => {
                const active = rejTags.includes(tag);
                return <button key={tag} type="button" onClick={() => setRejTags((current) => (current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag]))} aria-pressed={active} className={cx('inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition', active ? 'border-rose-500 bg-rose-500 text-white' : 'border-slate-200 bg-white text-ink-soft hover:border-rose-300 hover:text-rose-700')}>{active && <Check className="h-3.5 w-3.5" />} {tag}</button>;
              })}
            </div>
          </div>
          <div>
            <label htmlFor="profile-rej-notes" className="label">Notes</label>
            <textarea id="profile-rej-notes" rows={3} value={rejNotes} onChange={(event) => setRejNotes(event.target.value)} placeholder="What did the interviewer say? Which answer would you improve?" className="input resize-none" maxLength={3000} />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setRejApp(null)}>Cancel</button>
            <button type="button" className="btn-coral" disabled={rejBusy} onClick={() => void submitRejection()}>{rejBusy ? <Spinner label="Re-weighting…" className="!text-white" /> : <><RefreshCw className="h-4 w-4" /> Log feedback & update roadmap</>}</button>
          </div>
        </div>
      </Modal>

      <ProfileShareModal
        open={shareOpen}
        target={{
          id: profile.id,
          name: profile.name,
          headline: profile.headline,
          roleLabel: 'Job Seeker',
          avatarSrc: profile.avatar_url ? mediaUrl(profile.avatar_url) : undefined,
          ratingAvg: profile.rating_avg,
          ratingCount: profile.rating_count,
        }}
        onClose={() => setShareOpen(false)}
        onOpenScanner={() => setScannerOpen(true)}
      />

      <QrScannerModal
        open={scannerOpen}
        mode="profile"
        title="QR Scan Spot"
        subtitle="Scan a SkillPulse profile QR or certificate verification QR"
        onClose={() => setScannerOpen(false)}
        onProfileFound={(id) => navigate(`/app/profile/${id}`)}
      />

      <ProfileConnectionsModal
        open={Boolean(connectionsModal)}
        userId={profile.id}
        userName={profile.name}
        initialKind={connectionsModal ?? 'followers'}
        onClose={() => setConnectionsModal(null)}
      />

      <Modal
        open={Boolean(confirmDeleteUpload)}
        onClose={() => setConfirmDeleteUpload(null)}
        title={confirmDeleteUpload?.kind === 'cert' ? 'Delete certificate post?' : 'Delete video reel?'}
        subtitle="This removes the item from your profile and feed immediately."
        size="sm"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setConfirmDeleteUpload(null)}>
              Cancel
            </button>
            <button type="button" className="btn-danger" disabled={deletingUpload} onClick={() => void confirmDeleteUploadAction()}>
              {deletingUpload ? 'Deleting…' : 'Delete'}
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-ink-soft">
          “{confirmDeleteUpload?.title}” will be removed permanently.
        </p>
      </Modal>
    </div>
  );
}

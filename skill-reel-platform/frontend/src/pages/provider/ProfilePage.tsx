import {
  ArrowRight,
  BarChart3,
  Briefcase,
  Building2,
  Camera,
  Check,
  Eye,
  ExternalLink,
  Globe,
  Heart,
  MapPin,
  MessageCircle,
  Pencil,
  QrCode,
  ScanLine,
  Send,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
  Video,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ProfileCoverBanner, ProfileCoverModalRow, useCoverUpload } from '../../components/ProfileCover';
import { ProfileShareModal, QrScannerModal } from '../../components/QrToolsModal';
import { FollowRequestsPanel, ProfileConnectionsModal } from '../../components/SocialConnectionsModal';
import { StarRatingBadge } from '../../components/UserProfileModal';
import {
  Avatar,
  EmptyState,
  Modal,
  Notice,
  PageLoader,
  ProviderBlueBadge,
  SectionHeading,
  Spinner,
  StatCard,
  StatusPill,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { api, mediaUrl } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { compactNumber, cx, domainStyle, formatDate } from '../../lib/format';
import { prepareImageUpload } from '../../lib/imageUpload';
import type { ApplicationStatus, FollowRequestItem, Meta, ProviderAnalytics, User } from '../../types';

const FALLBACK_DOMAINS = ['Cybersecurity', 'Data Analysis', 'Full-Stack', 'AI/ML', 'Cloud/DevOps'];
const FUNNEL_STAGES: Array<{ key: ApplicationStatus; label: string; bar: string; text: string }> = [
  { key: 'quick_applied', label: 'Quick Applied', bar: 'bg-slate-400', text: 'text-slate-700' },
  { key: 'shortlisted', label: 'Shortlisted', bar: 'bg-sky-500', text: 'text-sky-700' },
  { key: 'interview', label: 'Interview', bar: 'bg-violet', text: 'text-violet' },
  { key: 'offer', label: 'Offer', bar: 'bg-emerald-500', text: 'text-emerald-700' },
  { key: 'rejected', label: 'Rejected', bar: 'bg-rose-400', text: 'text-rose-700' },
];
const COMPANY_SIZES = ['1-10', '11-50', '51-120', '121-250', '251-1000', '1000+'];

interface EditForm {
  name: string;
  phone: string;
  headline: string;
  bio: string;
  company_name: string;
  industry: string;
  website_url: string;
  company_size: string;
  location: string;
  interests: string[];
}

export default function ProviderProfilePage() {
  const { user, refreshUser, updateUser } = useAuth();
  const navigate = useNavigate();
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [profile, setProfile] = useState<User | null>(user);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [analytics, setAnalytics] = useState<ProviderAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [banner, setBanner] = useState<{ tone: 'success' | 'info' | 'error'; text: string } | null>(null);
  const [verifying, setVerifying] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<EditForm | null>(null);
  const [editError, setEditError] = useState('');
  const [saving, setSaving] = useState(false);
  const [showAllReels, setShowAllReels] = useState(false);
  const [deleteReelTarget, setDeleteReelTarget] = useState<{ id: number; caption: string } | null>(null);
  const [deletingReel, setDeletingReel] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [followRequests, setFollowRequests] = useState<FollowRequestItem[]>([]);
  const [requestBusyId, setRequestBusyId] = useState<number | null>(null);
  const [connectionsModal, setConnectionsModal] = useState<'followers' | 'following' | null>(null);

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

  const reloadAnalytics = useCallback(async () => {
    try {
      setAnalytics(await api.profile.analytics());
    } catch (err) {
      setPageError(errorMessage(err, 'Could not refresh company analytics.'));
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      try {
        const [metaRes, analyticsRes, profileRes, reqRes] = await Promise.all([
          api.meta(),
          api.profile.analytics(),
          refreshUser(),
          api.social.followRequests().catch(() => ({ incoming: [], outgoing: [], incoming_count: 0 })),
        ]);
        if (!active) return;
        setMeta(metaRes);
        setAnalytics(analyticsRes);
        setFollowRequests(reqRes.incoming);
        if (profileRes) {
          setProfile((current) =>
            current
              ? {
                  ...profileRes,
                  avatar_url: profileRes.avatar_url || current.avatar_url,
                  cover_url: profileRes.cover_url || current.cover_url,
                }
              : profileRes,
          );
        }
      } catch (err) {
        if (active) setPageError(errorMessage(err, 'Could not load your company profile.'));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshUser]);

  const provider = profile?.provider_profile ?? null;
  const domains = meta?.domains ?? FALLBACK_DOMAINS;
  const totals = analytics?.totals;
  const funnel = analytics?.funnel;

  const maxFunnel = useMemo(() => Math.max(1, ...Object.values(funnel ?? {})), [funnel]);

  if (loading && !profile) return <PageLoader label="Loading company profile…" />;
  if (!profile || !provider) return <PageLoader label="Loading company profile…" />;

  const openEdit = () => {
    setEditForm({
      name: profile.name,
      phone: profile.phone,
      headline: profile.headline,
      bio: profile.bio,
      company_name: provider.company_name,
      industry: provider.industry,
      website_url: provider.website_url,
      company_size: provider.company_size,
      location: provider.location,
      interests: [...profile.interests],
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
      setBanner({ tone: 'success', text: 'Company logo updated.' });
      await reloadAnalytics();
    } catch (err) {
      fail(errorMessage(err, 'Could not upload the company logo.'));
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
      setBanner({ tone: 'info', text: 'Company logo removed.' });
    } catch (err) {
      const text = errorMessage(err, 'Could not remove the company logo.');
      setBanner({ tone: 'error', text });
      if (editOpen) setEditError(text);
    } finally {
      setAvatarBusy(false);
    }
  };

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (!editForm) return;
    if (editForm.name.trim().length < 2 || editForm.company_name.trim().length < 2) return setEditError('Contact name and company name are required.');
    setSaving(true);
    setEditError('');
    try {
      const updated = await api.profile.update({
        name: editForm.name.trim(),
        phone: editForm.phone.trim(),
        headline: editForm.headline.trim(),
        bio: editForm.bio.trim(),
        company_name: editForm.company_name.trim(),
        industry: editForm.industry.trim(),
        website_url: editForm.website_url.trim(),
        company_size: editForm.company_size,
        location: editForm.location.trim(),
        interests: editForm.interests,
      });
      updateUser(updated);
      setProfile(updated);
      setEditOpen(false);
      setBanner({ tone: 'success', text: 'Company profile saved. Your brand details now show on your jobs and reels.' });
      await reloadAnalytics();
    } catch (err) {
      setEditError(errorMessage(err, 'Could not save the company profile.'));
    } finally {
      setSaving(false);
    }
  };

  const verifyCompany = async () => {
    setVerifying(true);
    setBanner(null);
    try {
      const result = await api.profile.verifyCompany();
      updateUser(result.user);
      setProfile(result.user);
      setBanner({ tone: 'success', text: 'Company verified. Your reels now show the Verified Recruiter badge in every seeker feed.' });
      await reloadAnalytics();
    } catch (err) {
      setBanner({ tone: 'error', text: errorMessage(err, 'Could not verify the company.') });
    } finally {
      setVerifying(false);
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

  const confirmDeleteReel = async () => {
    if (!deleteReelTarget) return;
    setDeletingReel(true);
    setBanner(null);
    try {
      await api.reels.remove(deleteReelTarget.id);
      setDeleteReelTarget(null);
      setBanner({ tone: 'info', text: 'Reel deleted from your company profile and feed.' });
      await reloadAnalytics();
      const fresh = await refreshUser();
      if (fresh) setProfile(fresh);
    } catch (err) {
      setBanner({ tone: 'error', text: errorMessage(err, 'Could not delete this reel.') });
    } finally {
      setDeletingReel(false);
    }
  };

  const totalsForCards = totals ?? { views: 0, likes: 0, quick_applies: 0, conversion_pct: 0, applicants: 0, reels: 0, jobs: 0, open_jobs: 0, comments: 0, shares: 0, avg_engagement_pct: 0 };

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

      <section className="card overflow-hidden">
        <ProfileCoverBanner
          coverUrl={profile.cover_url}
          alt={`${provider.company_name} background cover`}
          busy={cover.busy}
          onUploadClick={cover.openPicker}
          onRemoveClick={() => void cover.removeCover()}
          buttonPlacement="bottom-right"
          className="grid-lines h-32 sm:h-40"
        >
          <div className="pointer-events-none absolute -right-10 top-2 h-40 w-40 rounded-full border border-white/10" />
          <div className="pointer-events-none absolute right-20 top-12 h-24 w-24 rounded-full border border-white/10" />
          <div className="absolute right-5 top-5 hidden rounded-2xl border border-white/15 bg-white/10 px-3.5 py-2.5 text-white backdrop-blur sm:block">
            <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-white/55">Quality gate</p>
            <p className="mt-1 inline-flex items-center gap-1.5 font-display text-sm font-extrabold">{provider.is_verified ? <><ShieldCheck className="h-4 w-4 text-emerald-300" /> Verified recruiter</> : <><ShieldAlert className="h-4 w-4 text-amber-300" /> Verification pending</>}</p>
          </div>
        </ProfileCoverBanner>
        <div className="px-5 pb-5 sm:px-6 sm:pb-6">
          <div className="-mt-12 flex flex-wrap items-end justify-between gap-4 sm:-mt-14">
            <div className="relative z-10">
              <Avatar name={provider.company_name} src={profile.avatar_url ? mediaUrl(profile.avatar_url) : undefined} size="xl" className="rounded-2xl border-4 border-white shadow-card dark:border-slate-900" />
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                disabled={avatarBusy}
                className="absolute -bottom-1 -right-1 inline-flex h-8 w-8 items-center justify-center rounded-xl border-2 border-white bg-ink text-white shadow-card transition hover:bg-slate-800 disabled:opacity-60 dark:border-slate-900"
                aria-label="Change company logo"
                title="Change company logo"
              >
                {avatarBusy ? <Spinner className="!gap-0 !text-white" /> : <Camera className="h-4 w-4" />}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary btn-sm" onClick={() => setShareOpen(true)}><QrCode className="h-3.5 w-3.5" /> Share / QR</button>
              <button type="button" className="btn-secondary btn-sm" onClick={() => setScannerOpen(true)}><ScanLine className="h-3.5 w-3.5" /> Scan QR</button>
              <button type="button" className="btn-secondary btn-sm" onClick={openEdit}><Pencil className="h-3.5 w-3.5" /> Edit brand profile</button>
              {!provider.is_verified && (
                <button type="button" className="btn-coral btn-sm" onClick={() => void verifyCompany()} disabled={verifying}>
                  {verifying ? <Spinner label="Checking…" className="!text-white" /> : <><ShieldCheck className="h-3.5 w-3.5" /> Get verified (demo check)</>}
                </button>
              )}
            </div>
          </div>

          <div className="mt-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">{provider.company_name}</h1>
              <ProviderBlueBadge
                size="lg"
                verified={provider.is_verified}
                title={provider.is_verified ? 'Verified Company · Job Provider' : 'Company · Job Provider'}
              />
              <StarRatingBadge avg={profile.rating_avg ?? 0} count={profile.rating_count ?? 0} />
              <span className="chip font-bold text-ink">
                <Video className="h-3.5 w-3.5" /> {profile.posts_count ?? totalsForCards.reels} post{(profile.posts_count ?? totalsForCards.reels) === 1 ? '' : 's'} & reel{(profile.posts_count ?? totalsForCards.reels) === 1 ? '' : 's'}
              </span>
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
            <p className="mt-1 text-sm font-medium text-ink-soft sm:text-base">{profile.headline || `${provider.industry || 'Company'} · hiring early-career talent`}</p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-soft">
              {provider.industry && <span className="inline-flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5" /> {provider.industry}</span>}
              {provider.location && <span className="inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" /> {provider.location}</span>}
              {provider.company_size && <span className="inline-flex items-center gap-1.5"><Users className="h-3.5 w-3.5" /> {provider.company_size} people</span>}
              <span className="inline-flex items-center gap-1.5"><Briefcase className="h-3.5 w-3.5" /> {provider.open_roles} open role{provider.open_roles === 1 ? '' : 's'}</span>
            </div>
            {provider.website_url && (
              <a href={provider.website_url} target="_blank" rel="noreferrer" className="btn-secondary btn-sm mt-3"><Globe className="h-3.5 w-3.5" /> {provider.website_url.replace(/^https?:\/\//, '')} <ExternalLink className="h-3 w-3" /></a>
            )}
            <p className="mt-3 max-w-3xl text-sm leading-relaxed text-ink-soft">{profile.bio || 'No company bio yet. Use Edit brand profile to tell candidates what your team builds and why they should join.'}</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {profile.interests.map((item) => (
                <span key={item} className={cx('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold', domainStyle(item).chip)}>
                  <span className={cx('h-1.5 w-1.5 rounded-full', domainStyle(item).dot)} /> {item}
                </span>
              ))}
            </div>
          </div>

          {!provider.is_verified && (
            <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 sm:flex-row sm:items-center">
              <ShieldAlert className="h-5 w-5 shrink-0" />
              <p className="flex-1 text-xs leading-relaxed sm:text-sm">
                <strong>Unverified providers stay visible in the directory but look different.</strong> Your reels do not show the Verified Recruiter badge until this quality gate passes. In this demo, “Get verified” runs the check immediately.
              </p>
            </div>
          )}
          {provider.is_verified && provider.verified_at && (
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800"><ShieldCheck className="h-3.5 w-3.5" /> Verified on {formatDate(provider.verified_at)}</p>
          )}
        </div>
      </section>

      <FollowRequestsPanel
        requests={followRequests}
        busyId={requestBusyId}
        onAccept={(id) => void handleAcceptRequest(id)}
        onDecline={(id) => void handleDeclineRequest(id)}
      />

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Reel views" value={compactNumber(totalsForCards.views)} hint={`${totalsForCards.reels} reel${totalsForCards.reels === 1 ? '' : 's'} published`} icon={Eye} tone="ink" />
        <StatCard label="Likes" value={compactNumber(totalsForCards.likes)} hint={`${totalsForCards.comments} comments · ${totalsForCards.shares} shares`} icon={Heart} tone="coral" />
        <StatCard label="Quick Applies" value={totalsForCards.quick_applies} hint="Applications attributed to reels" icon={Send} tone="violet" />
        <StatCard label="Conversion" value={`${totalsForCards.conversion_pct.toFixed(2)}%`} hint="Quick Applies ÷ reel views" icon={TrendingUp} tone="mint" />
        <StatCard label="Applicants" value={totalsForCards.applicants} hint={`${totalsForCards.open_jobs} open of ${totalsForCards.jobs} role${totalsForCards.jobs === 1 ? '' : 's'}`} icon={Users} tone="amber" />
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[0.82fr_1.18fr]">
        <section className="card card-pad">
          <SectionHeading kicker="Hiring funnel" title="Pipeline mix" text="Applicants across every role, by current stage." className="mb-4" />
          {!funnel || totalsForCards.applicants === 0 ? (
            <EmptyState icon={BarChart3} title="No applicants yet" text="Publish a teaser in Studio and link it to an open role. Quick Applies appear in this funnel." className="!py-8" action={<button type="button" className="btn-coral btn-sm" onClick={() => navigate('/app/studio')}><Video className="h-4 w-4" /> Open Studio</button>} />
          ) : (
            <div className="space-y-3">
              {FUNNEL_STAGES.map((stage) => {
                const value = funnel[stage.key] ?? 0;
                return (
                  <div key={stage.key}>
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className={cx('font-bold', stage.text)}>{stage.label}</span>
                      <span className="font-display text-sm font-extrabold tabular-nums text-ink">{value} <span className="text-[11px] font-medium text-ink-soft/60">({totalsForCards.applicants ? Math.round((value / totalsForCards.applicants) * 100) : 0}%)</span></span>
                    </div>
                    <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-ink/[0.06]">
                      <div className={cx('h-full rounded-full transition-all duration-700', stage.bar)} style={{ width: `${Math.max(value ? 4 : 0, (value / maxFunnel) * 100)}%` }} />
                    </div>
                  </div>
                );
              })}
              <div className="mt-3 flex flex-wrap gap-2 rounded-2xl bg-cloud/60 px-3.5 py-3 text-[11px] leading-relaxed text-ink-soft">
                <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet" /> Marking an applicant Rejected sends a feedback prompt to the seeker. They can log structured tags and refresh their roadmap.
              </div>
            </div>
          )}
        </section>

        <section className="card card-pad">
          <SectionHeading kicker="Role performance" title="Open & closed roles" text="Applicant volume and average read-only Match % by role." action={<button type="button" className="btn-secondary btn-sm" onClick={() => navigate('/app/jobs')}>Manage roles <ArrowRight className="h-3.5 w-3.5" /></button>} className="mb-4" />
          {!analytics || analytics.jobs.length === 0 ? (
            <EmptyState icon={Briefcase} title="No roles posted yet" text="Post a role in the Jobs tab to start collecting applicants and tracking Match %." className="!py-8" action={<button type="button" className="btn-coral btn-sm" onClick={() => navigate('/app/jobs')}>Post a role</button>} />
          ) : (
            <div className="space-y-3">
              {analytics.jobs.map((job) => (
                <div key={job.job_id} className="rounded-2xl border border-ink/[0.07] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-sm font-extrabold text-ink">{job.title}</h3>
                        <StatusPill status={job.is_active ? 'active' : 'closed'} />
                      </div>
                      <p className="mt-1 text-[11px] text-ink-soft"><span className={cx('mr-2 inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-bold', domainStyle(job.domain_tag).chip)}>{job.domain_tag}</span> {job.applicants} applicant{job.applicants === 1 ? '' : 's'}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-display text-xl font-extrabold leading-none text-ink">{job.avg_match_score.toFixed(1)}%</p>
                      <p className="mt-1 text-[10px] font-bold uppercase tracking-wider text-ink-soft/65">Avg Match %</p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {FUNNEL_STAGES.map((stage) => (
                      <span key={stage.key} className={cx('rounded-full border px-2.5 py-0.5 text-[10px] font-bold', (job.stages[stage.key] ?? 0) > 0 ? 'border-ink/10 bg-cloud/70 text-ink' : 'border-ink/[0.06] bg-white text-ink-soft/40')}>
                        {stage.label} {job.stages[stage.key] ?? 0}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="card card-pad">
        <SectionHeading kicker="Reel analytics" title="Teaser performance" text="Views, reactions, Quick Applies and conversion for every reel linked to your roles." action={<button type="button" className="btn-secondary btn-sm" onClick={() => navigate('/app/studio')}><Video className="h-3.5 w-3.5" /> Open Reel Studio</button>} className="mb-4" />
        {!analytics || analytics.reels.length === 0 ? (
          <EmptyState icon={Video} title="No reel analytics yet" text="Publish a teaser in Studio. Once seekers view it, like it or Quick Apply from it, this table shows the full funnel per reel." className="!py-8" action={<button type="button" className="btn-coral btn-sm" onClick={() => navigate('/app/studio')}>Publish a teaser</button>} />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead>
                  <tr className="border-b border-ink/[0.07] text-[10px] font-bold uppercase tracking-[0.12em] text-ink-soft/70">
                    <th className="pb-2.5 pr-4 font-bold">Reel</th>
                    <th className="pb-2.5 pr-4 text-right font-bold">Views</th>
                    <th className="pb-2.5 pr-4 text-right font-bold">Likes</th>
                    <th className="pb-2.5 pr-4 text-right font-bold">Comments</th>
                    <th className="pb-2.5 pr-4 text-right font-bold">Shares</th>
                    <th className="pb-2.5 pr-4 text-right font-bold">Quick Applies</th>
                    <th className="pb-2.5 pr-4 text-right font-bold">Conversion</th>
                    <th className="pb-2.5 text-right font-bold">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(showAllReels ? analytics.reels : analytics.reels.slice(0, 1)).map((reel) => (
                    <tr key={reel.reel_id} className="border-b border-ink/[0.05] last:border-0">
                      <td className="max-w-[320px] py-3.5 pr-4">
                        <p className="line-clamp-1 font-semibold text-ink">{reel.caption}</p>
                        <p className="mt-0.5 text-[11px] text-ink-soft">{reel.domain_tag} · {formatDate(reel.created_at)}</p>
                      </td>
                      <td className="py-3.5 pr-4 text-right font-semibold tabular-nums text-ink">{compactNumber(reel.views)}</td>
                      <td className="py-3.5 pr-4 text-right tabular-nums text-ink-soft">{compactNumber(reel.likes)}</td>
                      <td className="py-3.5 pr-4 text-right tabular-nums text-ink-soft">{reel.comments}</td>
                      <td className="py-3.5 pr-4 text-right tabular-nums text-ink-soft">{reel.shares}</td>
                      <td className="py-3.5 pr-4 text-right font-semibold tabular-nums text-ink">{reel.quick_applies}</td>
                      <td className="py-3.5 pr-4 text-right"><span className={cx('inline-flex rounded-full px-2.5 py-1 text-xs font-bold tabular-nums', reel.conversion_pct > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-cloud text-ink-soft')}>{reel.conversion_pct.toFixed(2)}%</span></td>
                      <td className="py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => setDeleteReelTarget({ id: reel.reel_id, caption: reel.caption })}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-ink-soft transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                          aria-label={`Delete reel ${reel.caption}`}
                          title="Delete reel"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="space-y-3 md:hidden">
              {(showAllReels ? analytics.reels : analytics.reels.slice(0, 1)).map((reel) => (
                <div key={reel.reel_id} className="rounded-2xl border border-ink/[0.07] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold leading-snug text-ink">{reel.caption}</p>
                      <p className="mt-1 text-[11px] text-ink-soft">{reel.domain_tag} · {formatDate(reel.created_at)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDeleteReelTarget({ id: reel.reel_id, caption: reel.caption })}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-ink-soft transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                      aria-label={`Delete reel ${reel.caption}`}
                      title="Delete reel"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="rounded-xl bg-cloud/60 p-2"><p className="font-display text-base font-extrabold text-ink">{compactNumber(reel.views)}</p><p className="text-[9px] font-bold uppercase tracking-wide text-ink-soft/65">Views</p></div>
                    <div className="rounded-xl bg-cloud/60 p-2"><p className="font-display text-base font-extrabold text-ink">{reel.quick_applies}</p><p className="text-[9px] font-bold uppercase tracking-wide text-ink-soft/65">Quick Apply</p></div>
                    <div className="rounded-xl bg-cloud/60 p-2"><p className="font-display text-base font-extrabold text-emerald-700">{reel.conversion_pct.toFixed(2)}%</p><p className="text-[9px] font-bold uppercase tracking-wide text-ink-soft/65">Conversion</p></div>
                  </div>
                  <p className="mt-2 flex flex-wrap gap-x-3 text-[11px] text-ink-soft"><span><Heart className="mr-1 inline h-3 w-3" />{reel.likes} likes</span><span><MessageCircle className="mr-1 inline h-3 w-3" />{reel.comments} comments</span><span><Share2 className="mr-1 inline h-3 w-3" />{reel.shares} shares</span></p>
                </div>
              ))}
            </div>
            {analytics.reels.length > 1 && (
              <button
                type="button"
                onClick={() => setShowAllReels((value) => !value)}
                className="btn-secondary btn-sm mt-3 w-full"
              >
                {showAllReels
                  ? 'Show latest reel only'
                  : `See more (${analytics.reels.length - 1} more reel${analytics.reels.length - 1 === 1 ? '' : 's'})`}
              </button>
            )}
            <p className="mt-4 rounded-2xl bg-cloud/60 px-3.5 py-3 text-[11px] leading-relaxed text-ink-soft">Conversion % = Quick Applies attributed to a reel ÷ that reel’s views. Direct job-page applications count in the pipeline but not in a reel’s conversion.</p>
          </>
        )}
      </section>

      <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Edit brand profile" subtitle="These details appear on your job cards, directory listing and reels." size="lg">
        {editForm && (
          <form onSubmit={(event) => void saveProfile(event)} className="space-y-4">
            {editError && <Notice tone="error" onClose={() => setEditError('')}>{editError}</Notice>}
            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <Avatar name={provider.company_name} src={profile.avatar_url ? mediaUrl(profile.avatar_url) : undefined} size="lg" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink">Company logo</p>
                <p className="text-xs text-ink-soft">PNG, JPG, WebP or GIF up to 25 MB (auto-optimized).</p>
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn-secondary btn-sm" onClick={() => avatarInputRef.current?.click()} disabled={avatarBusy}>
                  <Camera className="h-3.5 w-3.5" /> {profile.avatar_url ? 'Change logo' : 'Upload logo'}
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
              <div><label htmlFor="provider-company" className="label">Company name</label><input id="provider-company" required value={editForm.company_name} onChange={(event) => setEditForm({ ...editForm, company_name: event.target.value })} className="input" /></div>
              <div><label htmlFor="provider-industry" className="label">Industry</label><input id="provider-industry" value={editForm.industry} onChange={(event) => setEditForm({ ...editForm, industry: event.target.value })} className="input" /></div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label htmlFor="provider-website" className="label">Website</label><input id="provider-website" value={editForm.website_url} onChange={(event) => setEditForm({ ...editForm, website_url: event.target.value })} placeholder="https://company.com" className="input" /></div>
              <div><label htmlFor="provider-location" className="label">Headquarters</label><input id="provider-location" value={editForm.location} onChange={(event) => setEditForm({ ...editForm, location: event.target.value })} placeholder="Bengaluru, India" className="input" /></div>
            </div>
            <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
              <div>
                <label htmlFor="provider-size" className="label">Company size</label>
                <select id="provider-size" value={editForm.company_size} onChange={(event) => setEditForm({ ...editForm, company_size: event.target.value })} className="input">
                  <option value="">Select size</option>
                  {COMPANY_SIZES.map((size) => <option key={size} value={size}>{size} people</option>)}
                </select>
              </div>
              <div><label htmlFor="provider-headline" className="label">Recruiter / brand headline</label><input id="provider-headline" value={editForm.headline} onChange={(event) => setEditForm({ ...editForm, headline: event.target.value })} placeholder="Talent Partner at Acme Labs" className="input" /></div>
            </div>
            <div><label htmlFor="provider-bio" className="label">Company bio</label><textarea id="provider-bio" rows={4} value={editForm.bio} onChange={(event) => setEditForm({ ...editForm, bio: event.target.value })} placeholder="What does your company build? What is it like to join?" className="input resize-none" /></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label htmlFor="provider-contact" className="label">Contact name</label><input id="provider-contact" required value={editForm.name} onChange={(event) => setEditForm({ ...editForm, name: event.target.value })} className="input" /></div>
              <div><label htmlFor="provider-phone" className="label">Phone</label><input id="provider-phone" value={editForm.phone} onChange={(event) => setEditForm({ ...editForm, phone: event.target.value })} className="input" /></div>
            </div>
            <div>
              <span className="label">Hiring tracks · Interest Matrix for benchmarking</span>
              <div className="flex flex-wrap gap-2">
                {domains.map((domain) => {
                  const active = editForm.interests.includes(domain);
                  return <button key={domain} type="button" onClick={() => setEditForm({ ...editForm, interests: active ? editForm.interests.filter((item) => item !== domain) : [...editForm.interests, domain] })} aria-pressed={active} className={cx('chip-button', active && 'chip-button-active')}>{active && <Check className="h-3.5 w-3.5" />} {domain}</button>;
                })}
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setEditOpen(false)}>Cancel</button>
              <button type="submit" disabled={saving} className="btn-coral">{saving ? <Spinner label="Saving…" className="!text-white" /> : <><Check className="h-4 w-4" /> Save brand profile</>}</button>
            </div>
          </form>
        )}
      </Modal>

      <ProfileShareModal
        open={shareOpen}
        target={{
          id: profile.id,
          name: provider.company_name,
          headline: profile.headline,
          roleLabel: 'Company',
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
        userName={provider.company_name}
        initialKind={connectionsModal ?? 'followers'}
        onClose={() => setConnectionsModal(null)}
      />

      <Modal
        open={Boolean(deleteReelTarget)}
        onClose={() => setDeleteReelTarget(null)}
        title="Delete this reel?"
        subtitle="It will be removed from the feed and your company profile."
        size="sm"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setDeleteReelTarget(null)}>
              Keep reel
            </button>
            <button type="button" className="btn-danger" disabled={deletingReel} onClick={() => void confirmDeleteReel()}>
              {deletingReel ? 'Deleting…' : 'Delete reel'}
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-ink-soft">{deleteReelTarget?.caption}</p>
      </Modal>
    </div>
  );
}

import {
  ArrowUpRight,
  Award,
  BadgeCheck,
  Briefcase,
  Building2,
  Check,
  Clock,
  ExternalLink,
  Filter,
  Github,
  Globe,
  GraduationCap,
  MapPin,
  MessageSquare,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  UserCheck,
  UserPlus,
  UserRound,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Avatar, EmptyState, FitPill, Modal, Notice, ProviderBlueBadge, ScoreBreakdown, StatusPill, VerifiedBadge } from './ui';
import { FollowRequestsPanel } from './SocialConnectionsModal';
import { followButtonLabel, StarRatingBadge, UserProfileModal } from './UserProfileModal';
import { useAuth } from '../context/AuthContext';
import { api, mediaUrl } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { compactNumber, cx, domainStyle, formatDate, timeAgo } from '../lib/format';
import type { Application, DirectoryResponse, FollowRequestItem, Job, Meta, ProfileCard, SeekerCandidate } from '../types';

const FALLBACK_DOMAINS = ['Cybersecurity', 'Data Analysis', 'Full-Stack', 'AI/ML', 'Cloud/DevOps'];

type TabKey = 'roles' | 'companies' | 'people' | 'applications' | 'candidates';

function profileTitle(card: ProfileCard): string {
  return card.role === 'job_provider' ? card.company_name || card.name : card.name;
}

export function DirectoryView({ audience }: { audience: 'seeker' | 'provider' }) {
  const isSeeker = audience === 'seeker';
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const initialQuery =
    typeof (location.state as { query?: unknown } | null)?.query === 'string'
      ? String((location.state as { query?: string }).query)
      : '';
  const [meta, setMeta] = useState<Meta | null>(null);
  const [data, setData] = useState<DirectoryResponse | null>(null);
  const [applications, setApplications] = useState<Record<number, Application>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery.trim());
  const [domain, setDomain] = useState('');
  const [highMatch, setHighMatch] = useState(false);
  const [verified, setVerified] = useState(false);
  const [activeReels, setActiveReels] = useState(false);
  const [tab, setTab] = useState<TabKey>(isSeeker ? 'roles' : 'candidates');
  const [fitJob, setFitJob] = useState<Job | null>(null);
  const [candidate, setCandidate] = useState<SeekerCandidate | null>(null);
  const [applyingId, setApplyingId] = useState<number | null>(null);
  const [profileId, setProfileId] = useState<number | null>(null);
  const [followBusyId, setFollowBusyId] = useState<number | null>(null);
  const [chatBusyId, setChatBusyId] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [followRequests, setFollowRequests] = useState<FollowRequestItem[]>([]);
  const [requestBusyId, setRequestBusyId] = useState<number | null>(null);
  const preferPeopleInitial = Boolean((location.state as { preferPeople?: unknown } | null)?.preferPeople);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  // A search from the top bar sends its text here, even when this page is already open.
  useEffect(() => {
    const state = location.state as { query?: unknown; preferPeople?: unknown } | null;
    if (typeof state?.query === 'string') {
      setQuery(state.query);
      setDebouncedQuery(state.query.trim());
    }
    if (state?.preferPeople) setTab('people');
  }, [location.key]);

  useEffect(() => {
    void api.meta().then(setMeta).catch(() => undefined);
    void api.social
      .followRequests()
      .then((res) => setFollowRequests(res.incoming))
      .catch(() => undefined);
  }, []);

  const loadApplications = useCallback(async () => {
    if (!isSeeker) return;
    try {
      const result = await api.jobs.myApplications();
      setApplications(Object.fromEntries(result.items.map((application) => [application.job_id, application])));
    } catch {
      // The pipeline mapping is a convenience; the directory still works without it.
    }
  }, [isSeeker]);

  useEffect(() => {
    void loadApplications();
  }, [loadApplications]);

  const params = useMemo(
    () => ({ q: debouncedQuery, domain, high_match: isSeeker ? highMatch : false, verified, active_reels: activeReels }),
    [debouncedQuery, domain, highMatch, verified, activeReels, isSeeker],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    api
      .directory(params)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        if (debouncedQuery || preferPeopleInitial) {
          const activeCount =
            tab === 'roles'
              ? result.jobs.length
              : tab === 'companies'
                ? result.companies.length
                : tab === 'candidates'
                  ? result.candidates.length
                  : tab === 'applications'
                    ? result.applications?.length ?? 0
                    : result.profiles?.length ?? 0;
          if ((preferPeopleInitial || activeCount === 0) && (result.profiles?.length ?? 0) > 0) {
            setTab('people');
          } else if (activeCount === 0 && result.jobs.length > 0) {
            setTab('roles');
          } else if (activeCount === 0 && result.companies.length > 0) {
            setTab('companies');
          }
        }
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err, 'Could not load the directory.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [params, reloadKey]);

  const domains = meta?.domains ?? FALLBACK_DOMAINS;
  const hasFilters = Boolean(query || domain || highMatch || verified || activeReels);
  const people = data?.profiles ?? [];
  const searchApplications = data?.applications ?? [];
  const peopleById = useMemo(() => new Map(people.map((person) => [person.id, person])), [people]);

  const resetFilters = () => {
    setQuery('');
    setDomain('');
    setHighMatch(false);
    setVerified(false);
    setActiveReels(false);
  };

  const apply = async (job: Job) => {
    setApplyingId(job.id);
    setNotice('');
    try {
      const result = await api.jobs.apply(job.id);
      setApplications((current) => ({ ...current, [job.id]: result.application }));
      setNotice(
        result.already_applied
          ? `You already applied to ${job.title}. Track it in your Profile.`
          : `Application sent for ${job.title}. Match ${result.application.match_score.toFixed(1)}% is in your pipeline.`,
      );
      if (fitJob?.id === job.id) setFitJob({ ...job, match_breakdown: (result.application.score_breakdown as Job['match_breakdown']) ?? job.match_breakdown });
      setReloadKey((key) => key + 1);
    } catch (err) {
      setNotice(errorMessage(err, 'Could not send your application.'));
    } finally {
      setApplyingId(null);
    }
  };

  const toggleFollow = async (userId: number) => {
    setFollowBusyId(userId);
    setNotice('');
    try {
      const result = await api.social.follow(userId);
      const nextStatus = result.follow_status ?? (result.following ? 'accepted' : result.requested ? 'pending' : 'none');
      const patch = (card: ProfileCard): ProfileCard =>
        card.id === userId
          ? {
              ...card,
              is_following: result.following,
              follow_status: nextStatus,
              is_mutual: result.is_mutual ?? false,
              followers_count: result.followers_count,
              following_count: result.following_count,
            }
          : card;
      setData((current) => (current ? { ...current, profiles: (current.profiles ?? []).map(patch) } : current));
      await refreshUser();
      setNotice(
        result.following
          ? 'Now following this profile. Followers and following counts updated.'
          : 'Unfollowed profile.',
      );
    } catch (err) {
      setNotice(errorMessage(err, 'Could not update follow status.'));
    } finally {
      setFollowBusyId(null);
    }
  };

  const acceptIncomingRequest = async (requestId: number) => {
    setRequestBusyId(requestId);
    try {
      await api.social.acceptFollowRequest(requestId);
      setFollowRequests((current) => current.filter((item) => item.id !== requestId));
      setReloadKey((k) => k + 1);
      setNotice('Follow request accepted.');
    } catch (err) {
      setNotice(errorMessage(err, 'Could not accept follow request.'));
    } finally {
      setRequestBusyId(null);
    }
  };

  const declineIncomingRequest = async (requestId: number) => {
    setRequestBusyId(requestId);
    try {
      await api.social.declineFollowRequest(requestId);
      setFollowRequests((current) => current.filter((item) => item.id !== requestId));
      setNotice('Follow request declined.');
    } catch (err) {
      setNotice(errorMessage(err, 'Could not decline follow request.'));
    } finally {
      setRequestBusyId(null);
    }
  };

  const startChat = async (userId: number) => {
    setChatBusyId(userId);
    setNotice('');
    try {
      const conversation = await api.messages.open(userId);
      navigate(`/app/messages/${conversation.id}`);
    } catch (err) {
      setNotice(errorMessage(err, 'Could not open a chat.'));
    } finally {
      setChatBusyId(null);
    }
  };

  const openProfile = (userId: number) => {
    setProfileId(userId);
  };

  const closeProfile = () => {
    setProfileId(null);
  };

  const tabs = useMemo(() => {
    const base: Array<{ key: TabKey; label: string; count: number }> = [];
    if (!isSeeker) base.push({ key: 'candidates', label: 'Candidates', count: data?.candidates.length ?? 0 });
    base.push({ key: 'roles', label: 'Roles', count: data?.jobs.length ?? 0 });
    base.push({ key: 'companies', label: 'Companies', count: data?.companies.length ?? 0 });
    base.push({ key: 'people', label: 'People', count: data?.profiles?.length ?? 0 });
    if (isSeeker) base.push({ key: 'applications', label: 'Applications', count: data?.applications?.length ?? 0 });
    return base;
  }, [data, isSeeker]);

  const renderProfileActions = (card: ProfileCard, size: 'sm' | 'md' = 'sm') => {
    if (card.is_self) return null;
    const isPending = card.follow_status === 'pending';
    const isAccepted = card.is_following || card.follow_status === 'accepted';
    return (
      <>
        <button
          type="button"
          onClick={() => void toggleFollow(card.id)}
          disabled={followBusyId === card.id}
          aria-pressed={isAccepted || isPending}
          className={cx(size === 'sm' ? 'btn-sm' : '', isAccepted || isPending ? 'btn-secondary' : 'btn-primary')}
        >
          {isAccepted ? <UserCheck className="h-3.5 w-3.5" /> : isPending ? <Clock className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
          {followButtonLabel(card, followBusyId === card.id)}
        </button>
        <button type="button" onClick={() => void startChat(card.id)} disabled={chatBusyId === card.id} className={cx(size === 'sm' ? 'btn-sm' : '', 'btn-secondary')}>
          <MessageSquare className="h-3.5 w-3.5" /> {chatBusyId === card.id ? 'Opening…' : 'Message'}
        </button>
      </>
    );
  };

  return (
    <div className="space-y-5">
      <div className="card card-pad space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft/50" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search roles, companies, people, skills, applications…"
              className="input !pl-11"
              aria-label="Search directory"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-ink-soft/50 hover:bg-ink/5 hover:text-ink" aria-label="Clear search">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-0.5">
            {isSeeker && (
              <button type="button" onClick={() => setHighMatch((value) => !value)} aria-pressed={highMatch} className={cx('chip-button shrink-0', highMatch && 'chip-button-active')}>
                <Sparkles className="h-3.5 w-3.5" /> High Match 75%+
              </button>
            )}
            <button type="button" onClick={() => setVerified((value) => !value)} aria-pressed={verified} className={cx('chip-button shrink-0', verified && 'chip-button-active')}>
              <BadgeCheck className="h-3.5 w-3.5" /> {isSeeker ? 'Verified' : 'Verified only'}
            </button>
            <button type="button" onClick={() => setActiveReels((value) => !value)} aria-pressed={activeReels} className={cx('chip-button shrink-0', activeReels && 'chip-button-active')}>
              <Video className="h-3.5 w-3.5" /> Active reels
            </button>
            {hasFilters && (
              <button type="button" onClick={resetFilters} className="btn-ghost btn-sm shrink-0">
                <RotateCcw className="h-3.5 w-3.5" /> Reset
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 hidden items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-soft/70 sm:inline-flex">
            <Filter className="h-3.5 w-3.5" /> Track
          </span>
          <button type="button" onClick={() => setDomain('')} className={cx('chip-button', !domain && 'chip-button-active')}>All domains</button>
          {domains.map((item) => (
            <button key={item} type="button" onClick={() => setDomain(domain === item ? '' : item)} className={cx('chip-button', domain === item && 'chip-button-active')}>
              <span className={cx('h-1.5 w-1.5 rounded-full', domainStyle(item).dot)} /> {item}
            </button>
          ))}
        </div>
      </div>

      {notice && <Notice tone="info" onClose={() => setNotice('')}>{notice}</Notice>}
      {error && <Notice tone="error" onClose={() => setError('')}>{error}</Notice>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="no-scrollbar inline-flex max-w-full overflow-x-auto rounded-full border border-ink/10 bg-white p-1 shadow-sm">
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={cx(
                'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-2 text-xs font-bold transition sm:px-3.5',
                tab === item.key ? 'bg-ink text-white shadow-sm' : 'text-ink-soft hover:text-ink',
              )}
            >
              {item.label}
              <span className={cx('rounded-full px-1.5 py-0.5 text-[10px] tabular-nums', tab === item.key ? 'bg-white/15 text-white' : 'bg-ink/[0.06] text-ink-soft')}>{item.count}</span>
            </button>
          ))}
        </div>
        {debouncedQuery && (
          <p className="text-xs text-ink-soft">
            Results for “<span className="font-semibold text-ink">{debouncedQuery}</span>”
          </p>
        )}
      </div>

      {loading && !data ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="card card-pad space-y-3">
              <div className="skeleton h-11 w-11" />
              <div className="skeleton h-5 w-2/3" />
              <div className="skeleton h-4 w-full" />
              <div className="skeleton h-4 w-4/5" />
              <div className="skeleton h-9 w-full" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {/* ---------------------------------------------------------------- Roles */}
          {tab === 'roles' && (
            data && data.jobs.length > 0 ? (
              <div className={cx('grid gap-4', 'md:grid-cols-2 xl:grid-cols-3')}>
                {data.jobs.map((job) => {
                  const application = applications[job.id];
                  const style = domainStyle(job.domain_tag);
                  return (
                    <article key={job.id} className="card card-pad flex flex-col animate-fade-up">
                      <div className="flex items-start justify-between gap-3">
                        <button type="button" onClick={() => job.company && openProfile(job.company.id)} className="flex min-w-0 items-start gap-3 text-left">
                          <Avatar name={job.company?.company_name ?? 'Company'} src={job.company?.avatar_url ? mediaUrl(job.company.avatar_url) : undefined} size="md" />
                          <span className="min-w-0">
                            <span className="block truncate font-display text-sm font-bold text-ink hover:underline">{job.company?.company_name}</span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                              <VerifiedBadge verified={Boolean(job.company?.is_verified)} label={job.company?.is_verified ? 'Verified recruiter' : 'Unverified'} />
                              <span className="text-[11px] text-ink-soft">{job.company?.location}</span>
                            </span>
                          </span>
                        </button>
                        {isSeeker && job.match_score !== null && <FitPill score={job.match_score} onClick={() => setFitJob(job)} />}
                      </div>

                      <div className="mt-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={cx('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold', style.chip)}>
                            <span className={cx('h-1.5 w-1.5 rounded-full', style.dot)} /> {job.domain_tag}
                          </span>
                          {job.reels_count > 0 && <span className="chip"><Video className="h-3 w-3" /> {job.reels_count} reel{job.reels_count > 1 ? 's' : ''}</span>}
                        </div>
                        <h3 className="mt-2 font-display text-lg font-extrabold leading-snug text-ink">{job.title}</h3>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
                          <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" /> {job.location}</span>
                          <span className="inline-flex items-center gap-1"><Briefcase className="h-3.5 w-3.5" /> {job.experience_level}</span>
                          <span>{job.employment_type}</span>
                        </div>
                        <p className="mt-2.5 line-clamp-2 text-sm leading-relaxed text-ink-soft">{job.description}</p>
                      </div>

                      <div className="mt-3.5 space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {job.required_skills.slice(0, 5).map((skill) => (
                            <span key={skill} className={cx('rounded-full border px-2 py-0.5 text-[11px] font-semibold', job.match_breakdown?.components.hard_skills.required_missing.includes(skill) ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-ink/10 bg-cloud/60 text-ink-soft')}>{skill}</span>
                          ))}
                        </div>
                        {job.preferred_skills.length > 0 && (
                          <p className="text-[11px] leading-relaxed text-ink-soft/80"><span className="font-bold text-ink-soft">Preferred:</span> {job.preferred_skills.join(' · ')}</p>
                        )}
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-ink/[0.06] pt-4">
                        {isSeeker ? (
                          <>
                            {application ? (
                              <span className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
                                <Check className="h-3.5 w-3.5" /> Applied · <StatusPill status={application.status} />
                              </span>
                            ) : (
                              <button type="button" className="btn-coral btn-sm flex-1" disabled={applyingId === job.id || !job.is_active} onClick={() => void apply(job)}>
                                <Send className="h-3.5 w-3.5" /> {applyingId === job.id ? 'Applying…' : job.is_active ? 'Quick Apply' : 'Closed'}
                              </button>
                            )}
                            <button type="button" className="btn-secondary btn-sm" onClick={() => setFitJob(job)}>
                              <Sparkles className="h-3.5 w-3.5" /> Why this fits
                            </button>
                          </>
                        ) : (
                          <>
                            <span className="chip"><Users className="h-3 w-3" /> {job.applicants_count} applicant{job.applicants_count === 1 ? '' : 's'}</span>
                            {job.is_active && <span className="chip border-emerald-200 bg-emerald-50 text-emerald-700">Actively hiring</span>}
                          </>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                icon={Briefcase}
                title={hasFilters ? 'No roles match these filters' : 'No open roles yet'}
                text={
                  hasFilters
                    ? isSeeker && highMatch
                      ? 'High Match keeps roles at 75% or above. Verify a certificate or turn the filter off to see stretch roles.'
                      : 'Try a broader keyword, another track or reset the filters.'
                    : 'Open roles appear here after a company account posts one.'
                }
                action={hasFilters ? <button type="button" className="btn-secondary btn-sm" onClick={resetFilters}>Reset filters</button> : undefined}
              />
            )
          )}

          {/* ------------------------------------------------------------ Companies */}
          {tab === 'companies' && (
            data && data.companies.length > 0 ? (
              <div className="grid gap-4 md:grid-cols-2">
                {data.companies.map((company) => {
                  const card = peopleById.get(company.id);
                  const self = company.id === user?.id;
                  return (
                    <article key={company.id} className={cx('card card-pad flex flex-col animate-fade-up', !company.is_verified && 'border-dashed border-amber-300/70 bg-amber-50/20')}>
                      <div className="flex items-start gap-3.5">
                        <button type="button" onClick={() => openProfile(company.id)} aria-label={`Open ${company.company_name} profile`}>
                          <Avatar name={company.company_name} src={company.avatar_url ? mediaUrl(company.avatar_url) : undefined} size="lg" />
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <button type="button" onClick={() => openProfile(company.id)} className="text-left font-display text-lg font-extrabold text-ink hover:underline">
                              {company.company_name}
                            </button>
                            <VerifiedBadge verified={company.is_verified} label={company.is_verified ? 'Verified recruiter' : 'Unverified company'} />
                          </div>
                          <p className="mt-0.5 text-sm text-ink-soft">{company.industry || 'Industry not listed'}</p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
                            {company.location && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" /> {company.location}</span>}
                            {company.company_size && <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" /> {company.company_size} people</span>}
                          </div>
                        </div>
                      </div>
                      <p className="mt-3.5 line-clamp-3 text-sm leading-relaxed text-ink-soft">{company.bio || company.headline || 'This company has not added a brand bio yet.'}</p>
                      {!company.is_verified && (
                        <p className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
                          This recruiter has not completed the verification quality gate yet. Its reels do not show the Verified Recruiter badge.
                        </p>
                      )}
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {(company.domains ?? company.top_domains ?? []).map((item) => (
                          <span key={item} className={cx('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold', domainStyle(item).chip)}>
                            <span className={cx('h-1.5 w-1.5 rounded-full', domainStyle(item).dot)} /> {item}
                          </span>
                        ))}
                      </div>
                      <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl bg-cloud/60 p-3 text-center">
                        <div><p className="font-display text-lg font-extrabold text-ink">{company.open_roles ?? 0}</p><p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft/70">Open roles</p></div>
                        <div><p className="font-display text-lg font-extrabold text-ink">{company.reels_count ?? 0}</p><p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft/70">Reels</p></div>
                        <div><p className="font-display text-lg font-extrabold text-ink">{compactNumber(company.total_views ?? 0)}</p><p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft/70">Views</p></div>
                      </div>
                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        <button type="button" className="btn-primary btn-sm" onClick={() => { setQuery(company.company_name); setTab('roles'); }}>
                          <Briefcase className="h-3.5 w-3.5" /> Explore roles
                        </button>
                        {!self && card && renderProfileActions(card)}
                        {!card && !self && (
                          <button type="button" className="btn-secondary btn-sm" onClick={() => openProfile(company.id)}>
                            <UserPlus className="h-3.5 w-3.5" /> View & follow
                          </button>
                        )}
                        {company.website_url && (
                          <a href={company.website_url} target="_blank" rel="noreferrer" className="btn-secondary btn-sm">
                            <Globe className="h-3.5 w-3.5" /> Website <ArrowUpRight className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                icon={Building2}
                title={hasFilters ? 'No companies match these filters' : 'No companies yet'}
                text={hasFilters ? 'Try a broader keyword or reset the filters.' : 'Companies appear in the directory only after a company account posts a role or reel.'}
                action={hasFilters ? <button type="button" className="btn-secondary btn-sm" onClick={resetFilters}>Reset filters</button> : undefined}
              />
            )
          )}

          {/* --------------------------------------------------------------- People */}
          {tab === 'people' && (
            <>
              <FollowRequestsPanel
                requests={followRequests}
                busyId={requestBusyId}
                onAccept={(id) => void acceptIncomingRequest(id)}
                onDecline={(id) => void declineIncomingRequest(id)}
              />
              {people.length > 0 ? (
              <>
                <Notice tone="info">
                  Send a follow request to connect with people, or press Message to open a private chat. Public profiles never show email, phone or resume files.
                </Notice>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {people.map((person) => {
                    const isProvider = person.role === 'job_provider';
                    const display = profileTitle(person);
                    return (
                      <article key={person.id} className="card card-pad flex flex-col animate-fade-up">
                        <div className="flex items-start gap-3">
                          <button type="button" onClick={() => openProfile(person.id)} aria-label={`Open ${display} profile`}>
                            <Avatar name={display} src={person.avatar_url ? mediaUrl(person.avatar_url) : undefined} size="lg" />
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button type="button" onClick={() => openProfile(person.id)} className="truncate text-left font-display text-base font-extrabold text-ink hover:underline">
                                {display}
                              </button>
                              {isProvider && (
                                <ProviderBlueBadge
                                  size="sm"
                                  verified={Boolean(person.is_verified)}
                                  title={person.is_verified ? 'Verified Company · Job Provider' : 'Company · Job Provider'}
                                />
                              )}
                            </div>
                            <p className="mt-0.5 inline-flex items-center gap-1.5 text-xs text-ink-soft">
                              {isProvider ? <Building2 className="h-3.5 w-3.5" /> : <UserRound className="h-3.5 w-3.5" />}
                              {isProvider ? `${person.name}${person.industry ? ` · ${person.industry}` : ''}` : person.headline || 'SkillPulse Member'}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              <span className="rounded-full border border-ink/10 bg-cloud/70 px-2 py-0.5 text-[10px] font-bold text-ink">
                                {person.posts_count ?? 0} post{(person.posts_count ?? 0) === 1 ? '' : 's'}
                              </span>
                              <StarRatingBadge avg={person.rating_avg ?? 0} count={person.rating_count ?? 0} className="!px-2 !py-0 !text-[10px]" />
                            </div>
                            {person.follows_you && <p className="mt-1 text-[10px] font-semibold text-violet">Follows you</p>}
                          </div>
                        </div>

                        <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-ink-soft">{person.bio || 'No bio added yet.'}</p>

                        {isProvider ? (
                          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
                            {person.location && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" /> {person.location}</span>}
                            <span className="inline-flex items-center gap-1"><Briefcase className="h-3.5 w-3.5" /> {person.open_roles ?? 0} open role{(person.open_roles ?? 0) === 1 ? '' : 's'}</span>
                            <span className="inline-flex items-center gap-1"><Video className="h-3.5 w-3.5" /> {person.reels_count ?? 0} reel{(person.reels_count ?? 0) === 1 ? '' : 's'}</span>
                          </div>
                        ) : (
                          <>
                            <p className="mt-3 inline-flex flex-wrap items-center gap-1.5 text-xs text-ink-soft">
                              <GraduationCap className="h-3.5 w-3.5" /> {[person.degree, person.college, person.grad_year].filter(Boolean).join(' · ') || 'Education not listed'}
                            </p>
                            {(person.skills ?? []).length > 0 && (
                              <div className="mt-2.5 flex flex-wrap gap-1.5">
                                {(person.skills ?? []).slice(0, 6).map((skill) => (
                                  <span key={skill} className="rounded-full border border-ink/10 bg-cloud/60 px-2 py-0.5 text-[11px] font-medium text-ink-soft">{skill}</span>
                                ))}
                                {(person.skills ?? []).length > 6 && <span className="chip">+{(person.skills ?? []).length - 6}</span>}
                              </div>
                            )}
                          </>
                        )}

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <span className="chip"><Users className="h-3.5 w-3.5" /> {person.followers_count} follower{person.followers_count === 1 ? '' : 's'}</span>
                          <span className="chip">{person.following_count} following</span>
                          {!isProvider && (person.verified_certificates_count ?? 0) > 0 && (
                            <span className="chip border-sky-200 bg-sky-50 text-sky-800"><BadgeCheck className="h-3.5 w-3.5" /> {person.verified_certificates_count} verified</span>
                          )}
                        </div>

                        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-ink/[0.06] pt-4">
                          {renderProfileActions(person)}
                          <button type="button" onClick={() => openProfile(person.id)} className="btn-ghost btn-sm">
                            View profile <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </>
            ) : (
              <EmptyState
                icon={Users}
                title={hasFilters ? 'No people match these filters' : 'No profiles yet'}
                text={hasFilters ? 'Try a broader keyword, another track or reset the filters.' : 'Profiles appear here when members join SkillPulse.'}
                action={hasFilters ? <button type="button" className="btn-secondary btn-sm" onClick={resetFilters}>Reset filters</button> : undefined}
              />
            )}
            </>
          )}

          {/* --------------------------------------------------------- Applications */}
          {tab === 'applications' && isSeeker && (
            searchApplications.length > 0 ? (
              <div className="space-y-3">
                {searchApplications.map((application) => {
                  const job = application.job;
                  return (
                    <article key={application.id} className="card card-pad flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <Avatar name={job?.company?.company_name ?? 'Company'} src={job?.company?.avatar_url ? mediaUrl(job.company.avatar_url) : undefined} size="md" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-display text-base font-extrabold text-ink">{job?.title ?? `Application #${application.id}`}</h3>
                            <StatusPill status={application.status} />
                          </div>
                          <p className="mt-0.5 text-xs text-ink-soft">
                            {job?.company?.company_name} · {job?.location} · applied {timeAgo(application.applied_at)}
                          </p>
                          {job && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-2">
                              <span className={cx('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold', domainStyle(job.domain_tag).chip)}>
                                <span className={cx('h-1.5 w-1.5 rounded-full', domainStyle(job.domain_tag).dot)} /> {job.domain_tag}
                              </span>
                              <span className="chip">Match {application.match_score.toFixed(1)}%</span>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {job?.company && (
                          <>
                            <button type="button" className="btn-secondary btn-sm" onClick={() => openProfile(job.company!.id)}>
                              <UserRound className="h-3.5 w-3.5" /> Company
                            </button>
                            <button type="button" className="btn-secondary btn-sm" onClick={() => void startChat(job.company!.id)}>
                              <MessageSquare className="h-3.5 w-3.5" /> Message
                            </button>
                          </>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                icon={Send}
                title={hasFilters ? 'No applications match this search' : 'No applications yet'}
                text={hasFilters ? 'Search by role, company or status, or reset the filters.' : 'Quick Apply to a role from the Roles tab. Your applications show here with live status.'}
                action={hasFilters ? <button type="button" className="btn-secondary btn-sm" onClick={resetFilters}>Reset filters</button> : <button type="button" className="btn-secondary btn-sm" onClick={() => setTab('roles')}>Browse roles</button>}
              />
            )
          )}

          {/* ----------------------------------------------- Candidates (provider) */}
          {tab === 'candidates' && !isSeeker && (
            data && data.candidates.length > 0 ? (
              <>
                <Notice tone="info">Candidate profiles show reported and verified skills only. Fit percentages are not editable here, and the AI Resume & Skill Gap Engine is not available in the provider portal.</Notice>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {data.candidates.map((person) => {
                    const card = peopleById.get(person.id);
                    return (
                      <article key={person.id} className="card card-pad flex flex-col animate-fade-up">
                        <div className="flex items-start gap-3">
                          <Avatar name={person.name} src={person.avatar_url ? mediaUrl(person.avatar_url) : undefined} size="lg" />
                          <div className="min-w-0 flex-1">
                            <h3 className="font-display text-lg font-extrabold text-ink">{person.name}</h3>
                            <p className="mt-0.5 text-sm leading-snug text-ink-soft">{person.headline || 'Early-career candidate'}</p>
                            <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-ink-soft"><GraduationCap className="h-3.5 w-3.5" /> {[person.degree, person.college, person.grad_year].filter(Boolean).join(' · ')}</p>
                          </div>
                        </div>
                        <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-ink-soft">{person.bio || 'No bio added yet.'}</p>
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {person.skills.slice(0, 7).map((skill) => (
                            <span key={skill} className={cx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium', person.verified_skills.includes(skill) ? 'border-sky-200 bg-sky-50 text-sky-800' : 'border-ink/10 bg-cloud/60 text-ink-soft')}>
                              {person.verified_skills.includes(skill) && <BadgeCheck className="h-3 w-3" />} {skill}
                            </span>
                          ))}
                          {person.skills.length > 7 && <span className="chip">+{person.skills.length - 7}</span>}
                        </div>
                        <div className="mt-4 flex flex-wrap items-center gap-2">
                          <span className="chip"><BadgeCheck className="h-3.5 w-3.5 text-sky-600" /> {person.verified_certificates_count} verified cert{person.verified_certificates_count === 1 ? '' : 's'}</span>
                          <span className="chip"><Video className="h-3.5 w-3.5" /> {person.showcase_count} showcase{person.showcase_count === 1 ? '' : 's'}</span>
                          {person.interests.includes(domain || '') && <span className="chip border-violet/20 bg-violet/5 text-violet">Interested in {domain}</span>}
                        </div>
                        <div className="mt-4 flex flex-wrap items-center gap-2">
                          <button type="button" className="btn-primary btn-sm" onClick={() => setCandidate(person)}>
                            View candidate profile <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                          {card && renderProfileActions(card)}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </>
            ) : (
              <EmptyState
                icon={Users}
                title="No candidates match these filters"
                text="Try another track or keyword. Candidate profiles appear here only for provider accounts."
                action={hasFilters ? <button type="button" className="btn-secondary btn-sm" onClick={resetFilters}>Reset filters</button> : undefined}
              />
            )
          )}
        </>
      )}

      {/* Why this fits */}
      <Modal
        open={Boolean(fitJob)}
        onClose={() => setFitJob(null)}
        title={fitJob ? `${fitJob.title} · why this fits` : 'Why this fits'}
        subtitle={fitJob ? `${fitJob.company?.company_name} · live 4-part breakdown from your current profile` : undefined}
        size="lg"
        footer={
          fitJob && isSeeker ? (
            <>
              <button type="button" className="btn-secondary" onClick={() => setFitJob(null)}>Close</button>
              {applications[fitJob.id] ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700"><Check className="h-4 w-4" /> Applied · {applications[fitJob.id].status_label}</span>
              ) : (
                <button type="button" className="btn-coral" disabled={applyingId === fitJob.id || !fitJob.is_active} onClick={() => void apply(fitJob)}>
                  <Send className="h-4 w-4" /> {applyingId === fitJob.id ? 'Applying…' : 'Quick Apply'}
                </button>
              )}
            </>
          ) : (
            <button type="button" className="btn-secondary" onClick={() => setFitJob(null)}>Close</button>
          )
        }
      >
        {fitJob?.match_breakdown && <ScoreBreakdown breakdown={fitJob.match_breakdown} />}
      </Modal>

      {/* Provider candidate detail */}
      <Modal open={Boolean(candidate)} onClose={() => setCandidate(null)} title={candidate?.name ?? 'Candidate profile'} subtitle={candidate?.headline} size="lg">
        {candidate && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start gap-4">
              <Avatar name={candidate.name} src={candidate.avatar_url ? mediaUrl(candidate.avatar_url) : undefined} size="lg" />
              <div className="min-w-0 flex-1">
                <p className="inline-flex items-center gap-1.5 text-sm text-ink-soft"><GraduationCap className="h-4 w-4" /> {[candidate.degree, candidate.college, candidate.grad_year].filter(Boolean).join(' · ')}</p>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{candidate.bio || 'No bio added.'}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {candidate.portfolio_url && <a className="btn-secondary btn-sm" href={candidate.portfolio_url} target="_blank" rel="noreferrer"><Globe className="h-3.5 w-3.5" /> Portfolio</a>}
                  {candidate.github_url && <a className="btn-secondary btn-sm" href={candidate.github_url} target="_blank" rel="noreferrer"><Github className="h-3.5 w-3.5" /> GitHub</a>}
                </div>
              </div>
            </div>
            <div>
              <p className="label">Skills</p>
              <div className="flex flex-wrap gap-1.5">
                {candidate.skills.map((skill) => (
                  <span key={skill} className={cx('inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium', candidate.verified_skills.includes(skill) ? 'border-sky-200 bg-sky-50 text-sky-800' : 'border-ink/10 bg-cloud/60 text-ink-soft')}>
                    {candidate.verified_skills.includes(skill) && <BadgeCheck className="h-3.5 w-3.5" />} {skill}
                  </span>
                ))}
                {candidate.skills.length === 0 && <p className="text-sm text-ink-soft">No skills listed yet.</p>}
              </div>
            </div>
            <div>
              <p className="label">Certificates</p>
              {candidate.certificates.length === 0 ? (
                <p className="text-sm text-ink-soft">No certificates uploaded yet.</p>
              ) : (
                <div className="space-y-2">
                  {candidate.certificates.map((cert) => (
                    <div key={cert.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-ink/[0.07] bg-cloud/40 px-3.5 py-3">
                      <div className="flex items-start gap-2.5">
                        <Award className="mt-0.5 h-4 w-4 text-amber-600" />
                        <div>
                          <p className="text-sm font-bold text-ink">{cert.title}</p>
                          <p className="text-xs text-ink-soft">{cert.issuer} · {cert.mapped_skills.join(', ')}</p>
                        </div>
                      </div>
                      <StatusPill status={cert.verified_status} />
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div>
              <p className="label">Interest Matrix</p>
              <div className="flex flex-wrap gap-1.5">{candidate.interests.map((item) => <span key={item} className={cx('rounded-full border px-2.5 py-1 text-xs font-bold', domainStyle(item).chip)}>{item}</span>)}</div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {peopleById.get(candidate.id) && renderProfileActions(peopleById.get(candidate.id) as ProfileCard, 'md')}
              <button type="button" className="btn-secondary" onClick={() => openProfile(candidate.id)}>
                Open public profile
              </button>
            </div>
            <p className="flex items-start gap-2 rounded-2xl bg-cloud/60 px-3.5 py-3 text-xs leading-relaxed text-ink-soft">
              <Award className="mt-0.5 h-4 w-4 shrink-0 text-ink-soft" /> Profile created {formatDate(candidate.certificates[0]?.uploaded_at ?? null)} or earlier. No private contact details or AI analyzer results are exposed in provider search.
            </p>
          </div>
        )}
      </Modal>

      <UserProfileModal
        userId={profileId}
        onClose={closeProfile}
        onUpdated={(updated) => {
          setData((current) =>
            current
              ? {
                  ...current,
                  profiles: (current.profiles ?? []).map((p) => (p.id === updated.id ? { ...p, ...updated } : p)),
                }
              : current,
          );
        }}
      />
    </div>
  );
}

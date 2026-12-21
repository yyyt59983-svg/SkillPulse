import {
  Award,
  Bookmark,
  Briefcase,
  Check,
  ExternalLink,
  FileText,
  Globe,
  MapPin,
  MessageCircle,
  Play,
  Plus,
  Repeat2,
  Send,
  Sparkles,
  ThumbsUp,
  Trash2,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api, mediaUrl } from '../lib/api';
import { ApiError, errorMessage } from '../lib/errors';
import { compactNumber, cx, domainStyle, timeAgo } from '../lib/format';
import type { CommunityFeedItem, ProfileCard, Reel } from '../types';
import { Avatar, EmptyState, FitPill, Modal, Notice, ProviderBlueBadge, ScoreBreakdown, StatusPill } from './ui';
import { StarRatingBadge, UserProfileModal } from './UserProfileModal';

const DOMAINS = ['Cybersecurity', 'Data Analysis', 'Full-Stack', 'AI/ML', 'Cloud/DevOps'];

const PROMPT_KEY = 'skillpulse_job_prompt';
const PROMPT_HIDDEN_KEY = 'skillpulse_job_prompt_hidden';

type PromptAnswer = 'yes' | 'maybe' | 'no';

function readPrompt(): { answer: PromptAnswer; at: string } | null {
  try {
    const raw = localStorage.getItem(PROMPT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { answer?: unknown; at?: unknown };
    if (parsed && (parsed.answer === 'yes' || parsed.answer === 'maybe' || parsed.answer === 'no')) {
      return { answer: parsed.answer, at: typeof parsed.at === 'string' ? parsed.at : '' };
    }
  } catch {
    // Storage may be blocked; the prompt simply asks again.
  }
  return null;
}

function readPromptHidden(): boolean {
  try {
    return localStorage.getItem(PROMPT_HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

function shortAgo(value: string | null | undefined): string {
  return timeAgo(value).replace(' ago', '');
}

/** Shared card author header across certificates, showcase reels, and company reels. */
function FeedCardHeader({
  avatarName,
  avatarSrc,
  displayName,
  subtitle,
  postsCount,
  createdAt,
  kindLabel,
  ratingAvg,
  ratingCount,
  verifiedRecruiter,
  isProvider,
  onOpenProfile,
  rightSlot,
}: {
  avatarName: string;
  avatarSrc?: string;
  displayName: string;
  subtitle: string;
  postsCount: number;
  createdAt: string | null | undefined;
  kindLabel: ReactNode;
  ratingAvg?: number;
  ratingCount?: number;
  verifiedRecruiter?: boolean;
  isProvider?: boolean;
  onOpenProfile: () => void;
  rightSlot?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 px-4 pt-4">
      <button
        type="button"
        onClick={onOpenProfile}
        className="shrink-0"
        aria-label={`View ${displayName} profile`}
      >
        <Avatar name={avatarName} src={avatarSrc} size="md" className="!rounded-full" />
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              onClick={onOpenProfile}
              className="truncate text-left text-sm font-bold text-ink hover:underline"
            >
              {displayName}
            </button>
            {isProvider && (
              <ProviderBlueBadge
                size="sm"
                verified={Boolean(verifiedRecruiter)}
                title={verifiedRecruiter ? 'Verified Company · Job Provider' : 'Company · Job Provider'}
              />
            )}
          </div>
          {rightSlot && <div className="flex shrink-0 items-center gap-1">{rightSlot}</div>}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-soft">
          <StarRatingBadge avg={ratingAvg} count={ratingCount} compact className="!px-2 !py-0 !text-[10px]" />
          <span className="min-w-0 truncate">{subtitle}</span>
          <span className="whitespace-nowrap">· {postsCount} post{postsCount === 1 ? '' : 's'}</span>
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-soft">
          <span className="whitespace-nowrap">{shortAgo(createdAt)}</span>
          <span>·</span>
          {kindLabel}
        </p>
      </div>
    </div>
  );
}

// "Hi YASHWANTH, are you looking for a job right now?" card, like a social feed prompt.
function JobPromptCard({ name, onDismiss }: { name: string; onDismiss: () => void }) {
  const [answer, setAnswer] = useState<PromptAnswer | null>(() => readPrompt()?.answer ?? null);

  const choose = (choice: PromptAnswer) => {
    const record = { answer: choice, at: new Date().toISOString() };
    try {
      localStorage.setItem(PROMPT_KEY, JSON.stringify(record));
    } catch {
      // The answer still shows for this visit.
    }
    setAnswer(choice);
  };

  const firstName = (name.trim().split(/\s+/)[0] || 'there').toUpperCase();

  return (
    <section className="rounded-xl border border-slate-200 bg-cloud/70 p-4 animate-fade-up" aria-label="Job search question">
      <div className="flex items-start gap-3">
        <span className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white sm:inline-flex">
          <Briefcase className="h-6 w-6 text-linkedin" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-snug text-ink">
            Hi {firstName}, are you looking for a job right now?
          </p>
          <p className="mt-1 text-xs text-ink-soft">Your response is only visible to you.</p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="rounded-full p-1.5 text-ink-soft transition hover:bg-white hover:text-ink"
          aria-label="Dismiss job question"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {answer ? (
        <p className="mt-3 text-xs text-ink-soft">
          Your answer: <span className="font-bold capitalize text-ink">{answer}</span> · saved on this device automatically.
        </p>
      ) : (
        <div className="mt-3 grid grid-cols-3 gap-2">
          {(['yes', 'maybe', 'no'] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              onClick={() => choose(choice)}
              className="rounded-full border border-linkedin px-3 py-1.5 text-sm font-semibold capitalize text-linkedin transition hover:bg-linkedin/10 active:scale-[0.98]"
            >
              {choice}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

export function ReelFeed({ mode }: { mode: 'seeker' | 'provider' }) {
  const isSeeker = mode === 'seeker';
  const navigate = useNavigate();
  const { user } = useAuth();
  const [reels, setReels] = useState<Reel[]>([]);
  const [communityItems, setCommunityItems] = useState<CommunityFeedItem[]>([]);
  const [feedKind, setFeedKind] = useState<'all' | 'reels' | 'certificates'>('all');
  const [selectedProfileId, setSelectedProfileId] = useState<number | null>(null);
  const [domain, setDomain] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [commentReelId, setCommentReelId] = useState<number | null>(null);
  const [commentText, setCommentText] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [fitReel, setFitReel] = useState<Reel | null>(null);
  const [deleteReel, setDeleteReel] = useState<Reel | null>(null);
  const [failedVideos, setFailedVideos] = useState<Set<number>>(new Set());
  const [promptHidden, setPromptHidden] = useState(readPromptHidden);
  const viewedRef = useRef<Set<number>>(new Set());

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const data = await api.reels.list(domain);
      setReels(data.items);
      if (data.community_items) {
        setCommunityItems(data.community_items);
      } else {
        setCommunityItems(
          data.items.map((reel) => ({
            uid: `reel-${reel.id}`,
            kind: 'reel',
            item_id: reel.id,
            author_id: reel.author_id,
            author: {
              id: reel.author.id,
              name: reel.company?.company_name ?? reel.author.name,
              headline: reel.author.headline,
              role: reel.author.role,
              avatar_url: reel.company?.avatar_url ?? reel.author.avatar_url,
              is_verified: reel.is_verified_recruiter,
              posts_count: reel.author.posts_count ?? 1,
              rating_avg: reel.author.rating_avg ?? 0,
              rating_count: reel.author.rating_count ?? 0,
            },
            reel,
            created_at: reel.created_at,
            is_owner: reel.is_owner,
          })),
        );
      }
    } catch (err) {
      if (!silent) setError(errorMessage(err, 'Could not load reels.'));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [domain]);

  useEffect(() => {
    void load(false);
  }, [load]);

  // Real-time feed sync across all users & devices (WebSocket events + live polling + tab focus)
  useEffect(() => {
    const syncFeed = () => {
      if (document.visibilityState === 'visible') {
        void load(true);
      }
    };
    const interval = window.setInterval(syncFeed, 10_000);
    window.addEventListener('focus', syncFeed);
    document.addEventListener('visibilitychange', syncFeed);

    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ type?: string; reel_id?: number; likes_count?: number; comments_count?: number; views_count?: number }>).detail;
      if (!detail) return;
      if (detail.type === 'reel.new' || detail.type === 'reel.delete' || detail.type === 'feed.updated') void load(true);
      if (detail.type === 'reel.update' && typeof detail.reel_id === 'number') {
        const id = detail.reel_id;
        setReels((current) =>
          current.map((reel) =>
            reel.id === id
              ? {
                  ...reel,
                  likes_count: detail.likes_count ?? reel.likes_count,
                  comments_count: detail.comments_count ?? reel.comments_count,
                  views_count: detail.views_count ?? reel.views_count,
                }
              : reel,
          ),
        );
      }
    };
    window.addEventListener('skillpulse:realtime', onEvent);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncFeed);
      document.removeEventListener('visibilitychange', syncFeed);
      window.removeEventListener('skillpulse:realtime', onEvent);
    };
  }, [load]);

  const stats = useMemo(() => {
    const verified = reels.filter((reel) => reel.is_verified_recruiter).length;
    const views = reels.reduce((total, reel) => total + reel.views_count, 0);
    const own = reels.filter((reel) => reel.is_owner).length;
    const avgFit = isSeeker && reels.length ? reels.reduce((total, reel) => total + (reel.match_score ?? 0), 0) / reels.length : 0;
    return { verified, views, own, avgFit };
  }, [reels, isSeeker]);

  const patchReel = (id: number, updater: (reel: Reel) => Reel) => {
    setReels((current) => current.map((reel) => (reel.id === id ? updater(reel) : reel)));
  };

  const toggleLike = async (reel: Reel) => {
    try {
      const result = await api.reels.like(reel.id);
      patchReel(reel.id, (row) => ({ ...row, liked: result.liked, likes_count: result.likes_count }));
    } catch (err) {
      setNotice(errorMessage(err, 'Could not update like.'));
    }
  };

  const toggleInterest = async (reel: Reel) => {
    try {
      const result = await api.reels.interest(reel.id);
      patchReel(reel.id, (row) => ({ ...row, saved_interest: result.saved_interest }));
      setNotice(result.saved_interest ? 'Saved to your interests.' : 'Removed from your interests.');
    } catch (err) {
      setNotice(errorMessage(err, 'Could not update interest.'));
    }
  };

  const share = async (reel: Reel) => {
    try {
      const result = await api.reels.share(reel.id);
      patchReel(reel.id, (row) => ({ ...row, shares_count: result.shares_count }));
      let copied = false;
      try {
        await navigator.clipboard.writeText(`${window.location.origin}${result.share_path}`);
        copied = true;
      } catch {
        copied = false;
      }
      setCopiedId(reel.id);
      window.setTimeout(() => setCopiedId((current) => (current === reel.id ? null : current)), 1800);
      setNotice(copied ? 'Share link copied to your clipboard.' : `Share counted for “${reel.linked_job?.title ?? 'this reel'}”.`);
    } catch (err) {
      setNotice(errorMessage(err, 'Could not share this reel.'));
    }
  };

  const registerView = (reel: Reel) => {
    if (viewedRef.current.has(reel.id)) return;
    viewedRef.current.add(reel.id);
    void api.reels
      .view(reel.id)
      .then((result) => patchReel(reel.id, (row) => ({ ...row, views_count: result.views_count })))
      .catch(() => undefined);
  };

  const submitComment = async (reel: Reel) => {
    const text = commentText.trim();
    if (!text) return;
    setBusyId(reel.id);
    try {
      const result = await api.reels.comment(reel.id, text);
      patchReel(reel.id, (row) => ({ ...row, comments: result.comments, comments_count: result.comments_count }));
      setCommentText('');
    } catch (err) {
      setNotice(errorMessage(err, 'Could not post your comment.'));
    } finally {
      setBusyId(null);
    }
  };

  const quickApply = async (reel: Reel) => {
    setBusyId(reel.id);
    setNotice('');
    try {
      const result = await api.reels.apply(reel.id);
      patchReel(reel.id, (row) => ({ ...row, application: result.application }));
      setNotice(
        result.already_applied
          ? `You already applied to ${reel.linked_job?.title ?? 'this role'}. Track it in your Profile.`
          : `Quick Apply sent for ${reel.linked_job?.title ?? 'this role'}. Match ${result.application.match_score.toFixed(1)}% is now in your pipeline.`,
      );
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 400)) setNotice(err.message);
      else setNotice(errorMessage(err, 'Could not send your application.'));
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteReel) return;
    setBusyId(deleteReel.id);
    try {
      await api.reels.remove(deleteReel.id);
      setReels((current) => current.filter((reel) => reel.id !== deleteReel.id));
      setNotice('Reel deleted from your studio.');
      setDeleteReel(null);
    } catch (err) {
      setNotice(errorMessage(err, 'Could not delete this reel.'));
    } finally {
      setBusyId(null);
    }
  };

  const dismissPrompt = () => {
    try {
      localStorage.setItem(PROMPT_HIDDEN_KEY, '1');
    } catch {
      // The prompt is hidden for this visit only.
    }
    setPromptHidden(true);
  };

  const reelsById = new Map(reels.map((r) => [r.id, r]));
  const displayedCommunity = communityItems
    .filter((item) => {
      if (feedKind === 'reels') return item.kind === 'reel' || item.kind === 'showcase';
      if (feedKind === 'certificates') return item.kind === 'certificate';
      return true;
    })
    .map((item) => (item.kind === 'reel' && item.reel ? { ...item, reel: reelsById.get(item.reel.id) ?? item.reel } : item));

  const handleProfileUpdated = (updated: ProfileCard) => {
    setCommunityItems((current) =>
      current.map((item) =>
        item.author_id === updated.id
          ? {
              ...item,
              author: {
                ...item.author,
                rating_avg: updated.rating_avg ?? item.author.rating_avg,
                rating_count: updated.rating_count ?? item.author.rating_count,
                posts_count: updated.posts_count ?? item.author.posts_count,
              },
            }
          : item,
      ),
    );
  };

  const firstName = (user?.name?.trim().split(/\s+/)[0] || 'there').toUpperCase();
  const hour = new Date().getHours();
  const timeGreeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="mx-auto w-full max-w-[680px] space-y-3">
      <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
        <div className="min-w-0">
          <p className="truncate font-display text-sm font-extrabold text-ink sm:text-base">
            {timeGreeting}, {firstName}
          </p>
          <p className="text-xs text-ink-soft">Welcome back to SkillPulse · explore posts, reels & talent</p>
        </div>
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white">
          <img src="/skillpulse-logo.jpg" alt="SkillPulse" className="h-full w-full object-cover object-top" />
        </span>
      </div>

      {isSeeker && !promptHidden && (
        <JobPromptCard name={user?.name ?? 'there'} onDismiss={dismissPrompt} />
      )}

      <div className="flex gap-1.5 rounded-xl border border-slate-200 bg-white p-1">
        {([
          { key: 'all', label: 'All Posts & Reels' },
          { key: 'reels', label: 'Video Reels' },
          { key: 'certificates', label: 'Certificates' },
        ] as const).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFeedKind(tab.key)}
            className={cx(
              'flex-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition',
              feedKind === tab.key ? 'bg-ink text-white shadow-sm' : 'text-ink-soft hover:text-ink',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        <button type="button" onClick={() => setDomain('')} className={cx('chip-button shrink-0', !domain && 'chip-button-active')}>
          All tracks
        </button>
        {DOMAINS.map((item) => (
          <button key={item} type="button" onClick={() => setDomain(item)} className={cx('chip-button shrink-0', domain === item && 'chip-button-active')}>
            <span className={cx('h-1.5 w-1.5 rounded-full', domainStyle(item).dot)} /> {item}
          </button>
        ))}
      </div>

      {notice && <Notice tone="info" onClose={() => setNotice('')}>{notice}</Notice>}
      {error && <Notice tone="error" onClose={() => setError('')}>{error}</Notice>}

      {loading ? (
        <div className="space-y-3">
          {[0, 1].map((item) => (
            <div key={item} className="card overflow-hidden">
              <div className="flex items-center gap-3 p-4">
                <div className="skeleton h-11 w-11 !rounded-full" />
                <div className="flex-1 space-y-2">
                  <div className="skeleton h-3.5 w-1/3" />
                  <div className="skeleton h-3 w-1/2" />
                </div>
              </div>
              <div className="space-y-2 px-4 pb-3">
                <div className="skeleton h-3.5 w-full" />
                <div className="skeleton h-3.5 w-4/5" />
              </div>
              <div className="skeleton aspect-[4/3] !rounded-none sm:aspect-video" />
              <div className="flex gap-2 p-3">
                <div className="skeleton h-8 flex-1" />
                <div className="skeleton h-8 flex-1" />
                <div className="skeleton h-8 flex-1" />
              </div>
            </div>
          ))}
        </div>
      ) : displayedCommunity.length === 0 ? (
        <EmptyState
          icon={Play}
          title={domain ? 'Nothing in this track yet' : 'No posts or reels yet'}
          text={
            domain
              ? 'Try another career track or show all posts and reels.'
              : isSeeker
                ? 'Be the first to share a certificate post or video reel from Post +!'
                : 'Post a teaser in Studio or wait for members to share posts and video reels.'
          }
          action={
            domain ? (
              <button type="button" className="btn-secondary btn-sm" onClick={() => setDomain('')}>Show all tracks</button>
            ) : isSeeker ? (
              <button type="button" className="btn-coral btn-sm" onClick={() => navigate('/app/cert-hub')}>Open Post +</button>
            ) : (
              <button type="button" className="btn-coral btn-sm" onClick={() => navigate('/app/studio')}>Open Studio</button>
            )
          }
        />
      ) : (
        <div className="space-y-3">
          {displayedCommunity.map((feedItem, index) => {
            if (feedItem.kind === 'certificate') {
              const fileSrc = feedItem.file_url ? mediaUrl(feedItem.file_url) : '';
              const isImg = feedItem.media_type === 'image' && Boolean(fileSrc);
              return (
                <article
                  key={feedItem.uid}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-card animate-fade-up dark:border-slate-700"
                  style={{ animationDelay: `${Math.min(index, 5) * 40}ms` }}
                >
                  <FeedCardHeader
                    avatarName={feedItem.author.name}
                    avatarSrc={feedItem.author.avatar_url ? mediaUrl(feedItem.author.avatar_url) : undefined}
                    displayName={feedItem.author.name}
                    subtitle={feedItem.author.headline || 'SkillPulse Member'}
                    postsCount={feedItem.author.posts_count}
                    createdAt={feedItem.created_at}
                    kindLabel={<span className="whitespace-nowrap">Certificate Post</span>}
                    ratingAvg={feedItem.author.rating_avg}
                    ratingCount={feedItem.author.rating_count}
                    onOpenProfile={() => setSelectedProfileId(feedItem.author_id)}
                    rightSlot={feedItem.verified_status ? <StatusPill status={feedItem.verified_status} /> : undefined}
                  />

                  <div className="px-4 pt-3">
                    <p className="font-display text-base font-extrabold text-ink">{feedItem.title}</p>
                    <p className="text-xs text-ink-soft">Issued by {feedItem.issuer || 'Verified issuer'}</p>
                  </div>

                  {isImg ? (
                    <div className="mt-3 border-y border-slate-100 bg-slate-50">
                      <img src={fileSrc} alt={feedItem.title || 'Certificate'} className="max-h-96 w-full bg-white object-contain" />
                    </div>
                  ) : fileSrc ? (
                    <div className="mx-4 mt-3 flex items-center justify-between rounded-xl border border-slate-200 bg-cloud/60 px-3.5 py-2.5 text-xs">
                      <span className="inline-flex items-center gap-2 font-semibold text-ink">
                        <FileText className="h-4 w-4 text-violet" /> {feedItem.file_name || 'Certificate document'}
                      </span>
                      <a href={fileSrc} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-linkedin hover:underline">
                        Open <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {(feedItem.skills ?? []).map((skill) => (
                        <span key={skill} className="rounded-full border border-violet/20 bg-violet/5 px-2.5 py-0.5 text-[11px] font-semibold text-violet">
                          {skill}
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedProfileId(feedItem.author_id)}
                      className="btn-secondary btn-sm ml-auto"
                    >
                      View profile & rate
                    </button>
                  </div>
                </article>
              );
            }

            if (feedItem.kind === 'showcase') {
              const videoSrc = feedItem.video_url ? mediaUrl(feedItem.video_url) : '';
              return (
                <article
                  key={feedItem.uid}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-card animate-fade-up dark:border-slate-700"
                  style={{ animationDelay: `${Math.min(index, 5) * 40}ms` }}
                >
                  <FeedCardHeader
                    avatarName={feedItem.author.name}
                    avatarSrc={feedItem.author.avatar_url ? mediaUrl(feedItem.author.avatar_url) : undefined}
                    displayName={feedItem.author.name}
                    subtitle={feedItem.author.headline || 'SkillPulse Creator'}
                    postsCount={feedItem.author.posts_count}
                    createdAt={feedItem.created_at}
                    kindLabel={<span className="whitespace-nowrap">Video Reel</span>}
                    ratingAvg={feedItem.author.rating_avg}
                    ratingCount={feedItem.author.rating_count}
                    onOpenProfile={() => setSelectedProfileId(feedItem.author_id)}
                    rightSlot={feedItem.status ? <StatusPill status={feedItem.status} /> : undefined}
                  />

                  <p className="px-4 pt-2.5 text-sm font-semibold text-ink">{feedItem.title}</p>
                  {feedItem.notes && <p className="px-4 pt-1 text-xs text-ink-soft">{feedItem.notes}</p>}

                  <div className="mt-3 bg-black">
                    {videoSrc ? (
                      <video src={videoSrc} controls playsInline preload="metadata" className="aspect-[4/3] w-full object-contain sm:aspect-video" />
                    ) : (
                      <div className="flex aspect-video items-center justify-center text-white/70">
                        <Video className="h-8 w-8" />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {(feedItem.skills ?? []).map((skill) => (
                        <span key={skill} className="rounded-full border border-slate-200 bg-cloud/60 px-2.5 py-0.5 text-[11px] font-medium text-ink-soft">
                          {skill}
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedProfileId(feedItem.author_id)}
                      className="btn-secondary btn-sm ml-auto"
                    >
                      View profile & rate
                    </button>
                  </div>
                </article>
              );
            }

            const reel = feedItem.reel;
            if (!reel) return null;
            const style = domainStyle(reel.domain_tag);
            const videoError = failedVideos.has(reel.id);
            const commentsOpen = commentReelId === reel.id;
            const job = reel.linked_job;
            const source = mediaUrl(reel.video_url);
            const authorName = reel.company?.company_name ?? reel.author.name;
            const authorAvatar = reel.company?.avatar_url || reel.author.avatar_url
              ? mediaUrl(reel.company?.avatar_url || reel.author.avatar_url)
              : undefined;
            const authorLine = reel.company?.industry || reel.author.headline || 'SkillPulse creator';
            const actionClass =
              'inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-1.5 py-2 text-[11px] font-semibold transition hover:bg-cloud sm:text-xs';
            return (
              <article
                key={feedItem.uid}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-card animate-fade-up dark:border-slate-700"
                style={{ animationDelay: `${Math.min(index, 5) * 40}ms` }}
              >
                {/* Post header */}
                <FeedCardHeader
                  avatarName={authorName}
                  avatarSrc={authorAvatar}
                  displayName={authorName}
                  subtitle={authorLine}
                  postsCount={feedItem.author.posts_count}
                  createdAt={reel.created_at}
                  kindLabel={<Globe className="h-3 w-3" aria-label="Public" />}
                  ratingAvg={feedItem.author.rating_avg}
                  ratingCount={feedItem.author.rating_count}
                  verifiedRecruiter={reel.is_verified_recruiter}
                  isProvider
                  onOpenProfile={() => setSelectedProfileId(reel.author_id)}
                  rightSlot={
                    <>
                      {isSeeker && reel.match_score !== null ? (
                        <FitPill score={reel.match_score} size="sm" onClick={() => setFitReel(reel)} />
                      ) : reel.is_owner ? (
                        <span className="whitespace-nowrap rounded-full bg-coral/10 px-2 py-0.5 text-[10px] font-bold text-coral">Your reel</span>
                      ) : (
                        <span className="whitespace-nowrap rounded-full bg-cloud px-2 py-0.5 text-[10px] font-bold text-ink-soft">Benchmark</span>
                      )}
                      {!isSeeker && reel.is_owner && (
                        <button
                          type="button"
                          onClick={() => setDeleteReel(reel)}
                          className="rounded-full p-1.5 text-ink-soft/70 transition hover:bg-rose-50 hover:text-rose-600"
                          aria-label="Delete reel"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </>
                  }
                />

                <p className="px-4 pt-2.5 text-sm leading-relaxed text-ink">{reel.caption}</p>

                {/* Media */}
                <div className="relative mt-3 overflow-hidden bg-black">
                  <div className="relative aspect-[4/3] sm:aspect-video">
                    {!videoError && source ? (
                      <video
                        src={source}
                        className="h-full w-full object-contain"
                        controls
                        playsInline
                        preload="metadata"
                        onPlay={() => registerView(reel)}
                        onError={() => setFailedVideos((current) => new Set(current).add(reel.id))}
                      />
                    ) : (
                      <div className={cx('mesh-dark grid-lines flex h-full w-full flex-col items-center justify-center gap-2.5 p-6 text-center text-white')}>
                        <span className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-white/10 backdrop-blur">
                          <Play className="ml-0.5 h-5 w-5 fill-white" />
                        </span>
                        <p className="font-display text-base font-bold">Video preview is offline</p>
                        <p className="max-w-[240px] text-xs leading-relaxed text-white/65">The reel card and its job data are still available.</p>
                        {source && (
                          <a href={source} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-white/20 px-3 py-1.5 text-xs font-semibold text-white/90 hover:bg-white/10">
                            Open video <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    )}
                    <span className={cx('absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-ink/60 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-md', videoError || !source ? 'hidden' : '')}>
                      <span className={cx('h-1.5 w-1.5 rounded-full', style.dot)} /> {reel.domain_tag}
                    </span>
                  </div>
                </div>

                {/* Linked role card, like an embedded post */}
                {job && (
                  <div className="mx-4 mt-3 rounded-lg border border-slate-200 dark:border-slate-700">
                    <div className="flex items-start gap-3 p-3">
                      <Avatar name={authorName} src={authorAvatar} size="sm" className="!rounded-full" />
                      <div className="min-w-0 flex-1">
                        <h4 className="truncate text-sm font-bold text-ink">{job.title}</h4>
                        <p className="truncate text-xs text-ink-soft">{authorName}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-soft">
                          <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" /> {job.location}</span>
                          <span>· {job.experience_level}</span>
                          <span>· {job.employment_type}</span>
                        </div>
                      </div>
                      {isSeeker && (
                        reel.application ? (
                          <StatusPill status={reel.application.status} />
                        ) : (
                          <button
                            type="button"
                            onClick={() => void quickApply(reel)}
                            disabled={busyId === reel.id || !job.is_active}
                            className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-linkedin px-3 py-1 text-xs font-bold text-linkedin transition hover:bg-linkedin/10 disabled:opacity-50"
                          >
                            <Plus className="h-3.5 w-3.5" /> {busyId === reel.id ? 'Sending…' : job.is_active ? 'Apply' : 'Closed'}
                          </button>
                        )
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5 border-t border-slate-100 px-3 py-2.5 dark:border-slate-700">
                      {job.required_skills.slice(0, 4).map((skill) => (
                        <span key={skill} className="rounded-full border border-slate-200 bg-cloud/60 px-2 py-0.5 text-[11px] font-medium text-ink-soft dark:border-slate-700">
                          {skill}
                        </span>
                      ))}
                      {job.required_skills.length > 4 && (
                        <span className="px-1.5 py-0.5 text-[11px] font-semibold text-ink-soft">+{job.required_skills.length - 4}</span>
                      )}
                    </div>
                  </div>
                )}

                {/* Engagement line */}
                {(reel.likes_count > 0 || reel.comments_count > 0 || reel.shares_count > 0 || reel.views_count > 0) && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-4 pt-2.5 text-[11px] text-ink-soft">
                    {reel.likes_count > 0 && <span>{compactNumber(reel.likes_count)} likes</span>}
                    {reel.comments_count > 0 && <span>· {compactNumber(reel.comments_count)} comments</span>}
                    {reel.shares_count > 0 && <span>· {compactNumber(reel.shares_count)} reposts</span>}
                    <span className="ml-auto inline-flex items-center gap-1"><Volume2 className="h-3 w-3" /> {compactNumber(reel.views_count)} views</span>
                  </div>
                )}

                {/* Action row */}
                <div className="mx-1.5 mb-1.5 mt-1 flex items-center gap-0.5 border-t border-slate-100 pt-1 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => void toggleLike(reel)}
                    className={cx(actionClass, reel.liked ? 'text-linkedin' : 'text-ink-soft hover:text-ink')}
                    aria-label={reel.liked ? 'Unlike reel' : 'Like reel'}
                    aria-pressed={reel.liked}
                  >
                    <ThumbsUp className={cx('h-[18px] w-[18px] shrink-0', reel.liked && 'fill-linkedin')} strokeWidth={1.9} /> Like
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCommentReelId(commentsOpen ? null : reel.id);
                      setCommentText('');
                    }}
                    className={cx(actionClass, commentsOpen ? 'text-linkedin' : 'text-ink-soft hover:text-ink')}
                    aria-label="Open comments"
                    aria-expanded={commentsOpen}
                  >
                    <MessageCircle className="h-[18px] w-[18px] shrink-0" strokeWidth={1.9} /> Comment
                  </button>
                  <button
                    type="button"
                    onClick={() => void share(reel)}
                    className={cx(actionClass, 'text-ink-soft hover:text-ink')}
                    aria-label="Repost reel"
                  >
                    {copiedId === reel.id ? <Check className="h-[18px] w-[18px] shrink-0 text-mint" /> : <Repeat2 className="h-[18px] w-[18px] shrink-0" strokeWidth={1.9} />} Repost
                  </button>
                  {isSeeker && job && (
                    reel.application ? (
                      <span className={cx(actionClass, 'cursor-default text-emerald-600')}>
                        <Check className="h-[18px] w-[18px] shrink-0" strokeWidth={2} /> Applied
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void quickApply(reel)}
                        disabled={busyId === reel.id || !job.is_active}
                        className={cx(actionClass, 'text-ink-soft hover:text-ink disabled:opacity-50')}
                        aria-label="Quick Apply"
                      >
                        <Send className="h-[18px] w-[18px] shrink-0" strokeWidth={1.9} /> {busyId === reel.id ? 'Sending…' : job.is_active ? 'Send' : 'Closed'}
                      </button>
                    )
                  )}
                  <button
                    type="button"
                    onClick={() => void toggleInterest(reel)}
                    className={cx('inline-flex shrink-0 items-center justify-center rounded-lg px-2.5 py-2 transition hover:bg-cloud', reel.saved_interest ? 'text-linkedin' : 'text-ink-soft hover:text-ink')}
                    aria-label={reel.saved_interest ? 'Remove saved interest' : 'Save interest'}
                    aria-pressed={reel.saved_interest}
                    title={reel.saved_interest ? 'Saved' : 'Save'}
                  >
                    <Bookmark className={cx('h-[18px] w-[18px]', reel.saved_interest && 'fill-linkedin')} strokeWidth={1.9} />
                  </button>
                </div>

                {commentsOpen && (
                  <div className="border-t border-slate-100 px-4 pb-4 pt-3 dark:border-slate-700">
                    <div className="max-h-40 space-y-2.5 overflow-y-auto pr-1">
                      {reel.comments.length === 0 ? (
                        <p className="text-xs text-ink-soft">No comments yet. Ask a question about the team or role.</p>
                      ) : (
                        reel.comments.map((comment) => (
                          <div key={comment.id} className="rounded-lg bg-cloud/60 px-3 py-2">
                            <p className="text-[11px] font-bold text-ink">
                              {comment.author_name || 'SkillPulse member'} <span className="ml-1 font-normal text-ink-soft/70">{shortAgo(comment.created_at)}</span>
                            </p>
                            <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">{comment.text}</p>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="mt-2.5 flex items-center gap-2">
                      <input
                        value={commentText}
                        onChange={(event) => setCommentText(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') void submitComment(reel);
                        }}
                        placeholder="Add a comment…"
                        className="input !rounded-full !py-2 text-xs"
                        maxLength={1000}
                      />
                      <button
                        type="button"
                        onClick={() => void submitComment(reel)}
                        disabled={!commentText.trim() || busyId === reel.id}
                        className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold text-linkedin transition hover:bg-linkedin/10 disabled:opacity-40"
                        aria-label="Post comment"
                      >
                        <Send className="h-3.5 w-3.5" /> Post
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <Modal open={Boolean(fitReel)} onClose={() => setFitReel(null)} title={fitReel?.linked_job ? `${fitReel.linked_job.title} · fit breakdown` : 'Fit breakdown'} subtitle={fitReel ? `${fitReel.company?.company_name ?? fitReel.author.name} · live score from your current skills, certificates and feedback` : undefined} size="lg" footer={<><button type="button" className="btn-secondary" onClick={() => setFitReel(null)}>Close</button><button type="button" className="btn-primary" onClick={() => navigate('/app/skill-ai')}>Open Skill AI <Sparkles className="h-4 w-4" /></button></>}>
        {fitReel?.match_breakdown && <ScoreBreakdown breakdown={fitReel.match_breakdown} />}
      </Modal>

      <Modal
        open={Boolean(deleteReel)}
        onClose={() => setDeleteReel(null)}
        title="Delete this reel?"
        subtitle="It will be removed from the benchmarking feed for all users. Existing applications stay in your pipeline."
        size="sm"
        footer={<><button type="button" className="btn-secondary" onClick={() => setDeleteReel(null)}>Keep reel</button><button type="button" className="btn-danger" disabled={busyId === deleteReel?.id} onClick={() => void confirmDelete()}>{busyId === deleteReel?.id ? 'Deleting…' : 'Delete reel'}</button></>}
      >
        <p className="text-sm leading-relaxed text-ink-soft">{deleteReel?.caption}</p>
      </Modal>

      <UserProfileModal
        userId={selectedProfileId}
        onClose={() => setSelectedProfileId(null)}
        onUpdated={handleProfileUpdated}
      />
    </div>
  );
}

import {
  Award,
  Briefcase,
  ExternalLink,
  FileText,
  Github,
  Globe,
  GraduationCap,
  MessageSquare,
  QrCode,
  Star,
  UserCheck,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, mediaUrl } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { cx, domainStyle } from '../lib/format';
import type { ProfileCard } from '../types';
import { ProfileShareModal } from './QrToolsModal';
import { Avatar, Modal, Notice, ProviderBlueBadge, StatusPill } from './ui';

export function StarRatingBadge({
  avg = 0,
  count = 0,
  compact = false,
  className,
}: {
  avg?: number;
  count?: number;
  compact?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800',
        className,
      )}
    >
      <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-500" />
      {count > 0 ? `${avg.toFixed(1)} (${count})` : compact ? 'No ratings' : 'No ratings yet'}
    </span>
  );
}

export function StarRatingSelector({
  value,
  avg,
  count,
  busy,
  onSelect,
}: {
  value: number | null;
  avg: number;
  count: number;
  busy?: boolean;
  onSelect: (stars: number) => void;
}) {
  const [hovered, setHovered] = useState<number>(0);
  const shown = hovered || value || 0;

  return (
    <div className="rounded-2xl border border-amber-200/80 bg-amber-50/50 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-ink">Rate this profile (1–5 stars)</p>
          <p className="text-[11px] text-ink-soft">
            {count > 0 ? `Current rating: ${avg.toFixed(1)} / 5 from ${count} review${count === 1 ? '' : 's'}` : 'Be the first to rate this profile'}
            {value ? ` · Your rating: ${value}★` : ''}
          </p>
        </div>
        <div className="flex items-center gap-1" onMouseLeave={() => setHovered(0)}>
          {[1, 2, 3, 4, 5].map((star) => {
            const active = star <= shown;
            return (
              <button
                key={star}
                type="button"
                disabled={busy}
                onMouseEnter={() => setHovered(star)}
                onClick={() => onSelect(star)}
                aria-label={`Rate ${star} star${star === 1 ? '' : 's'}`}
                className="rounded-lg p-1 transition hover:scale-110 disabled:opacity-50"
              >
                <Star
                  className={cx(
                    'h-5 w-5 transition',
                    active ? 'fill-amber-400 text-amber-500' : 'text-slate-300 hover:text-amber-400',
                  )}
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function profileTitle(card: ProfileCard): string {
  return card.role === 'job_provider' ? card.company_name || card.name : card.name;
}

export function ProfileCardContent({
  profile,
  showAllPosts,
  rateBusy,
  onToggleShowAllPosts,
  onRate,
}: {
  profile: ProfileCard;
  showAllPosts: boolean;
  rateBusy: boolean;
  onToggleShowAllPosts: () => void;
  onRate: (stars: number) => void;
}) {
  const postsCount =
    profile.posts_count ??
    (profile.role === 'job_provider'
      ? profile.reels_count ?? 0
      : (profile.certificates?.length ?? 0) + (profile.showcase?.length ?? profile.showcase_count ?? 0));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start gap-4">
        <Avatar name={profileTitle(profile)} src={profile.avatar_url ? mediaUrl(profile.avatar_url) : undefined} size="xl" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="font-display text-xl font-extrabold text-ink">{profileTitle(profile)}</h3>
            {profile.role === 'job_provider' && (
              <ProviderBlueBadge
                size="md"
                verified={Boolean(profile.is_verified)}
                title={profile.is_verified ? 'Verified Company · Job Provider' : 'Company · Job Provider'}
              />
            )}
          </div>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">{profile.bio || 'No bio added yet.'}</p>

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <span className="chip border-ink/15 bg-ink/5 font-bold text-ink">
              <FileText className="h-3.5 w-3.5" /> {postsCount} post{postsCount === 1 ? '' : 's'} & reel{postsCount === 1 ? '' : 's'}
            </span>
            <StarRatingBadge avg={profile.rating_avg ?? 0} count={profile.rating_count ?? 0} />
            <span className="chip"><Users className="h-3.5 w-3.5" /> {profile.followers_count} follower{profile.followers_count === 1 ? '' : 's'}</span>
            <span className="chip">{profile.following_count} following</span>
            {profile.follows_you && <span className="chip border-violet/20 bg-violet/5 text-violet">Follows you</span>}
            {profile.role === 'job_provider' && (
              <span className="chip"><Briefcase className="h-3.5 w-3.5" /> {profile.open_roles ?? 0} open role{(profile.open_roles ?? 0) === 1 ? '' : 's'}</span>
            )}
          </div>
        </div>
      </div>

      {!profile.is_self && (
        <StarRatingSelector
          value={profile.my_rating ?? null}
          avg={profile.rating_avg ?? 0}
          count={profile.rating_count ?? 0}
          busy={rateBusy}
          onSelect={onRate}
        />
      )}

      {profile.role === 'job_provider' ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-ink/[0.07] bg-cloud/40 px-3.5 py-3">
              <p className="label">Industry</p>
              <p className="text-sm font-semibold text-ink">{profile.industry || 'Not listed'}</p>
            </div>
            <div className="rounded-2xl border border-ink/[0.07] bg-cloud/40 px-3.5 py-3">
              <p className="label">Location</p>
              <p className="text-sm font-semibold text-ink">{profile.location || 'Not listed'}</p>
            </div>
            <div className="rounded-2xl border border-ink/[0.07] bg-cloud/40 px-3.5 py-3">
              <p className="label">Company size</p>
              <p className="text-sm font-semibold text-ink">{profile.company_size ? `${profile.company_size} people` : 'Not listed'}</p>
            </div>
            <div className="rounded-2xl border border-ink/[0.07] bg-cloud/40 px-3.5 py-3">
              <p className="label">Reels posted</p>
              <p className="text-sm font-semibold text-ink">{profile.reels_count ?? 0} published</p>
            </div>
          </div>
          {profile.website_url && (
            <a className="btn-secondary btn-sm inline-flex" href={profile.website_url} target="_blank" rel="noreferrer">
              <Globe className="h-3.5 w-3.5" /> Website <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
          {(profile.reels ?? []).length > 0 && (() => {
            const reelsList = profile.reels ?? [];
            const visibleReels = showAllPosts ? reelsList : reelsList.slice(0, 1);
            return (
              <div className="space-y-2.5">
                <p className="label">Published reels ({reelsList.length})</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {visibleReels.map((reel) => {
                    const src = mediaUrl(reel.video_url);
                    return (
                      <div key={reel.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                        {src && <video src={src} controls playsInline preload="metadata" className="aspect-video w-full bg-black object-cover" />}
                        <div className="p-3">
                          <p className="text-xs font-bold text-ink">{reel.caption}</p>
                          <p className="mt-1 text-[11px] text-ink-soft">{reel.domain_tag} · {reel.views_count} views</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {reelsList.length > 1 && (
                  <button type="button" onClick={onToggleShowAllPosts} className="btn-secondary btn-sm w-full">
                    {showAllPosts ? 'Show latest reel only' : `See more (${reelsList.length - 1} more reel${reelsList.length - 1 === 1 ? '' : 's'})`}
                  </button>
                )}
              </div>
            );
          })()}
        </div>
      ) : (
        <>
          <div className="rounded-2xl border border-ink/[0.07] bg-cloud/40 px-3.5 py-3">
            <p className="inline-flex items-center gap-1.5 text-sm text-ink-soft">
              <GraduationCap className="h-4 w-4" />
              {[profile.degree, profile.college, profile.grad_year].filter(Boolean).join(' · ') || 'Education not listed'}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {profile.portfolio_url && (
                <a className="btn-secondary btn-sm" href={profile.portfolio_url} target="_blank" rel="noreferrer">
                  <Globe className="h-3.5 w-3.5" /> Portfolio
                </a>
              )}
              {profile.github_url && (
                <a className="btn-secondary btn-sm" href={profile.github_url} target="_blank" rel="noreferrer">
                  <Github className="h-3.5 w-3.5" /> GitHub
                </a>
              )}
            </div>
          </div>

          <div>
            <p className="label">Skills</p>
            <div className="flex flex-wrap gap-1.5">
              {(profile.skills ?? []).map((skill) => (
                <span key={skill} className="rounded-full border border-ink/10 bg-cloud/60 px-2.5 py-1 text-xs font-medium text-ink-soft">
                  {skill}
                </span>
              ))}
              {(profile.skills ?? []).length === 0 && <p className="text-sm text-ink-soft">No skills listed yet.</p>}
            </div>
          </div>

          {(() => {
            const combinedPosts = [
              ...(profile.certificates ?? []).map((cert) => ({
                uid: `cert-${cert.id}`,
                kind: 'certificate' as const,
                date: cert.uploaded_at || '',
                cert,
              })),
              ...(profile.showcase ?? []).map((item) => ({
                uid: `reel-${item.id}`,
                kind: 'showcase' as const,
                date: item.created_at || '',
                item,
              })),
            ].sort((a, b) => b.date.localeCompare(a.date));

            const visiblePosts = showAllPosts ? combinedPosts : combinedPosts.slice(0, 1);

            return (
              <div className="space-y-3">
                <p className="label">Uploaded Posts & Reels ({combinedPosts.length})</p>
                {combinedPosts.length === 0 ? (
                  <p className="text-sm text-ink-soft">No certificates or video reels uploaded yet.</p>
                ) : (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {visiblePosts.map((entry) => {
                        if (entry.kind === 'certificate') {
                          const cert = entry.cert;
                          const fileSrc = cert.file_url ? mediaUrl(cert.file_url) : '';
                          const isImg = Boolean(fileSrc && /\.(png|jpe?g|webp|gif)(\?|$)/i.test(fileSrc));
                          return (
                            <div key={entry.uid} className="overflow-hidden rounded-2xl border border-ink/[0.08] bg-white">
                              {isImg && <img src={fileSrc} alt={cert.title} className="aspect-[16/10] w-full bg-slate-100 object-cover" />}
                              <div className="p-3">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-start gap-2">
                                    <Award className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                                    <div>
                                      <p className="text-xs font-bold text-ink">{cert.title}</p>
                                      <p className="text-[11px] text-ink-soft">{cert.issuer}</p>
                                    </div>
                                  </div>
                                  <StatusPill status={cert.verified_status} />
                                </div>
                              </div>
                            </div>
                          );
                        }
                        const item = entry.item;
                        const src = mediaUrl(item.video_url);
                        return (
                          <div key={entry.uid} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                            {src ? (
                              <video src={src} controls playsInline preload="metadata" className="aspect-video w-full bg-black object-cover" />
                            ) : (
                              <div className="flex aspect-video items-center justify-center bg-slate-100 text-ink-soft">
                                <Video className="h-6 w-6" />
                              </div>
                            )}
                            <div className="p-3">
                              <p className="text-xs font-bold text-ink">{item.title}</p>
                              {item.notes && <p className="mt-0.5 text-[11px] text-ink-soft">{item.notes}</p>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {combinedPosts.length > 1 && (
                      <button type="button" onClick={onToggleShowAllPosts} className="btn-secondary btn-sm w-full">
                        {showAllPosts
                          ? 'Show latest post only'
                          : `See more (${combinedPosts.length - 1} more post${combinedPosts.length - 1 === 1 ? '' : 's'} & reel${combinedPosts.length - 1 === 1 ? '' : 's'})`}
                      </button>
                    )}
                  </>
                )}
              </div>
            );
          })()}

          {(profile.interests ?? []).length > 0 && (
            <div>
              <p className="label">Interests</p>
              <div className="flex flex-wrap gap-1.5">
                {(profile.interests ?? []).map((item) => (
                  <span key={item} className={cx('rounded-full border px-2.5 py-1 text-xs font-bold', domainStyle(item).chip)}>
                    {item}
                  </span>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function UserProfileModal({
  userId,
  onClose,
  onUpdated,
}: {
  userId: number | null;
  onClose: () => void;
  onUpdated?: (updated: ProfileCard) => void;
}) {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<ProfileCard | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [followBusy, setFollowBusy] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [rateBusy, setRateBusy] = useState(false);
  const [showAllPosts, setShowAllPosts] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  useEffect(() => {
    setShowAllPosts(false);
    if (!userId) {
      setProfile(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    api.social
      .profile(userId)
      .then((data) => {
        if (active) setProfile(data);
      })
      .catch((err) => {
        if (active) setError(errorMessage(err, 'Could not load this profile.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const toggleFollow = async () => {
    if (!profile) return;
    setFollowBusy(true);
    try {
      const res = await api.social.follow(profile.id);
      const next: ProfileCard = {
        ...profile,
        is_following: res.following,
        followers_count: res.followers_count,
        following_count: res.following_count,
      };
      setProfile(next);
      onUpdated?.(next);
    } catch (err) {
      setError(errorMessage(err, 'Could not update follow status.'));
    } finally {
      setFollowBusy(false);
    }
  };

  const rateProfile = async (stars: number) => {
    if (!profile) return;
    setRateBusy(true);
    setError('');
    try {
      const res = await api.social.rate(profile.id, stars);
      const next: ProfileCard = {
        ...profile,
        rating_avg: res.rating_avg,
        rating_count: res.rating_count,
        my_rating: res.my_rating,
      };
      setProfile(next);
      onUpdated?.(next);
    } catch (err) {
      setError(errorMessage(err, 'Could not save your rating.'));
    } finally {
      setRateBusy(false);
    }
  };

  const startChat = async () => {
    if (!profile) return;
    setChatBusy(true);
    try {
      const conversation = await api.messages.open(profile.id);
      onClose();
      navigate(`/app/messages/${conversation.id}`);
    } catch (err) {
      setError(errorMessage(err, 'Could not start conversation.'));
    } finally {
      setChatBusy(false);
    }
  };

  return (
    <>
      <Modal
        open={Boolean(userId)}
        onClose={onClose}
        title={profile ? profileTitle(profile) : 'Member profile'}
        subtitle={profile?.headline || undefined}
        size="lg"
        footer={
          profile ? (
            <>
              <button type="button" onClick={onClose} className="btn-secondary">
                Close
              </button>
              <button type="button" onClick={() => setShareOpen(true)} className="btn-secondary">
                <QrCode className="h-4 w-4" /> Share QR
              </button>
              {!profile.is_self && (
                <>
                  <button
                    type="button"
                    onClick={() => void toggleFollow()}
                    disabled={followBusy}
                    aria-pressed={profile.is_following}
                    className={profile.is_following ? 'btn-secondary' : 'btn-primary'}
                  >
                    {profile.is_following ? <UserCheck className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
                    {followBusy ? '…' : profile.is_following ? 'Following' : 'Follow'}
                  </button>
                  <button type="button" onClick={() => void startChat()} disabled={chatBusy} className="btn-coral">
                    <MessageSquare className="h-4 w-4" /> {chatBusy ? 'Opening…' : 'Message'}
                  </button>
                </>
              )}
            </>
          ) : undefined
        }
      >
        {loading || !profile ? (
          error ? (
            <Notice tone="error">{error}</Notice>
          ) : (
            <div className="space-y-3">
              <div className="skeleton h-16 w-16 rounded-2xl" />
              <div className="skeleton h-5 w-1/2" />
              <div className="skeleton h-4 w-full" />
              <div className="skeleton h-4 w-3/4" />
            </div>
          )
        ) : (
          <div className="space-y-4">
            {error && <Notice tone="error" onClose={() => setError('')}>{error}</Notice>}
            <ProfileCardContent
              profile={profile}
              showAllPosts={showAllPosts}
              rateBusy={rateBusy}
              onToggleShowAllPosts={() => setShowAllPosts((v) => !v)}
              onRate={(stars) => void rateProfile(stars)}
            />
          </div>
        )}
      </Modal>

      <ProfileShareModal
        open={shareOpen && Boolean(profile)}
        target={
          profile
            ? {
                id: profile.id,
                name: profileTitle(profile),
                headline: profile.headline,
                roleLabel: profile.role === 'job_provider' ? 'Company' : 'Job Seeker',
                avatarSrc: profile.avatar_url ? mediaUrl(profile.avatar_url) : undefined,
                ratingAvg: profile.rating_avg,
                ratingCount: profile.rating_count,
              }
            : null
        }
        onClose={() => setShareOpen(false)}
      />
    </>
  );
}

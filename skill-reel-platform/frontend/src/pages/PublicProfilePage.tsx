import { ArrowLeft, Clock, MessageSquare, QrCode, ScanLine, UserCheck, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { ProfileCoverBanner } from '../components/ProfileCover';
import { ProfileShareModal, QrScannerModal } from '../components/QrToolsModal';
import { ProfileConnectionsModal } from '../components/SocialConnectionsModal';
import { EmptyState, Notice, PageLoader } from '../components/ui';
import { followButtonLabel, ProfileCardContent, profileTitle } from '../components/UserProfileModal';
import { useAuth } from '../context/AuthContext';
import { api, mediaUrl } from '../lib/api';
import { errorMessage } from '../lib/errors';
import type { ProfileCard } from '../types';

export default function PublicProfilePage() {
  const { user, refreshUser } = useAuth();
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();

  const targetId = Number(userId || '0');
  const [profile, setProfile] = useState<ProfileCard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [followBusy, setFollowBusy] = useState(false);
  const [acceptBusy, setAcceptBusy] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [rateBusy, setRateBusy] = useState(false);
  const [showAllPosts, setShowAllPosts] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [connectionsKind, setConnectionsKind] = useState<'followers' | 'following' | null>(null);

  useEffect(() => {
    setShowAllPosts(false);
    setConnectionsKind(null);
    if (!Number.isFinite(targetId) || targetId <= 0) {
      setLoading(false);
      setError('Invalid profile link.');
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    api.social
      .profile(targetId)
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
  }, [targetId]);

  if (user && targetId === user.id) {
    return <Navigate to="/app/profile" replace />;
  }

  if (loading) return <PageLoader label="Opening shared profile…" />;

  if (!profile) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <button type="button" onClick={() => navigate('/app/reels')} className="btn-secondary btn-sm">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Home
        </button>
        <EmptyState
          title="Profile unavailable"
          text={error || 'This profile link could not be opened.'}
          action={
            <button type="button" className="btn-primary btn-sm" onClick={() => setScannerOpen(true)}>
              <ScanLine className="h-3.5 w-3.5" /> Scan another QR
            </button>
          }
        />
        <QrScannerModal
          open={scannerOpen}
          mode="profile"
          onClose={() => setScannerOpen(false)}
          onProfileFound={(id) => navigate(`/app/profile/${id}`)}
        />
      </div>
    );
  }

  const toggleFollow = async () => {
    setFollowBusy(true);
    setError('');
    try {
      const res = await api.social.follow(profile.id);
      setProfile({
        ...profile,
        is_following: res.following,
        follow_status: res.follow_status ?? (res.following ? 'accepted' : res.requested ? 'pending' : 'none'),
        is_mutual: res.is_mutual ?? false,
        followers_count: res.followers_count,
        following_count: res.following_count,
      });
      await refreshUser();
    } catch (err) {
      setError(errorMessage(err, 'Could not update follow status.'));
    } finally {
      setFollowBusy(false);
    }
  };

  const acceptIncomingRequest = async (requestId: number) => {
    setAcceptBusy(true);
    setError('');
    try {
      await api.social.acceptFollowRequest(requestId);
      setProfile(await api.social.profile(profile.id));
    } catch (err) {
      setError(errorMessage(err, 'Could not accept follow request.'));
    } finally {
      setAcceptBusy(false);
    }
  };

  const rateProfile = async (stars: number) => {
    setRateBusy(true);
    setError('');
    try {
      const res = await api.social.rate(profile.id, stars);
      setProfile({
        ...profile,
        rating_avg: res.rating_avg,
        rating_count: res.rating_count,
        my_rating: res.my_rating,
      });
    } catch (err) {
      setError(errorMessage(err, 'Could not save your rating.'));
    } finally {
      setRateBusy(false);
    }
  };

  const startChat = async () => {
    setChatBusy(true);
    setError('');
    try {
      const conversation = await api.messages.open(profile.id);
      navigate(`/app/messages/${conversation.id}`);
    } catch (err) {
      setError(errorMessage(err, 'Could not start conversation.'));
    } finally {
      setChatBusy(false);
    }
  };

  const isPending = profile.follow_status === 'pending';
  const isAccepted = Boolean(profile.is_following || profile.follow_status === 'accepted');

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={() => navigate('/app/reels')} className="btn-secondary btn-sm">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Home
        </button>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setShareOpen(true)} className="btn-secondary btn-sm">
            <QrCode className="h-3.5 w-3.5" /> Share / QR
          </button>
          <button type="button" onClick={() => setScannerOpen(true)} className="btn-secondary btn-sm">
            <ScanLine className="h-3.5 w-3.5" /> Scan QR
          </button>
        </div>
      </div>

      {error && <Notice tone="error" onClose={() => setError('')}>{error}</Notice>}

      <section className="card overflow-hidden">
        <ProfileCoverBanner coverUrl={profile.cover_url} alt={`${profileTitle(profile)} cover`} readOnly className="h-28 sm:h-32" />
        <div className="space-y-5 p-5 sm:p-6">
          {!profile.is_self && (
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => void toggleFollow()}
                disabled={followBusy}
                className={isAccepted || isPending ? 'btn-secondary btn-sm' : 'btn-primary btn-sm'}
              >
                {isAccepted ? (
                  <UserCheck className="h-3.5 w-3.5" />
                ) : isPending ? (
                  <Clock className="h-3.5 w-3.5" />
                ) : (
                  <UserPlus className="h-3.5 w-3.5" />
                )}
                {followButtonLabel(profile, followBusy)}
              </button>
              <button type="button" onClick={() => void startChat()} disabled={chatBusy} className="btn-coral btn-sm">
                <MessageSquare className="h-3.5 w-3.5" /> {chatBusy ? 'Opening…' : 'Message'}
              </button>
            </div>
          )}

          <ProfileCardContent
            profile={profile}
            showAllPosts={showAllPosts}
            rateBusy={rateBusy}
            requestActionBusy={acceptBusy}
            onToggleShowAllPosts={() => setShowAllPosts((v) => !v)}
            onRate={(stars) => void rateProfile(stars)}
            onOpenConnections={(kind) => setConnectionsKind(kind)}
            onAcceptIncomingRequest={(requestId) => void acceptIncomingRequest(requestId)}
          />
        </div>
      </section>

      <ProfileShareModal
        open={shareOpen}
        target={{
          id: profile.id,
          name: profileTitle(profile),
          headline: profile.headline,
          roleLabel: profile.role === 'job_provider' ? 'Company' : 'Job Seeker',
          avatarSrc: profile.avatar_url ? mediaUrl(profile.avatar_url) : undefined,
          ratingAvg: profile.rating_avg,
          ratingCount: profile.rating_count,
        }}
        onClose={() => setShareOpen(false)}
        onOpenScanner={() => setScannerOpen(true)}
      />

      <ProfileConnectionsModal
        open={Boolean(connectionsKind)}
        userId={profile.id}
        userName={profileTitle(profile)}
        initialKind={connectionsKind ?? 'followers'}
        onClose={() => setConnectionsKind(null)}
      />

      <QrScannerModal
        open={scannerOpen}
        mode="profile"
        onClose={() => setScannerOpen(false)}
        onProfileFound={(id) => navigate(`/app/profile/${id}`)}
      />
    </div>
  );
}

import { ArrowLeft, MessageSquare, QrCode, ScanLine, UserCheck, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { ProfileCoverBanner } from '../components/ProfileCover';
import { ProfileShareModal, QrScannerModal } from '../components/QrToolsModal';
import { EmptyState, Notice, PageLoader } from '../components/ui';
import { ProfileCardContent, profileTitle } from '../components/UserProfileModal';
import { useAuth } from '../context/AuthContext';
import { api, mediaUrl } from '../lib/api';
import { errorMessage } from '../lib/errors';
import type { ProfileCard } from '../types';

export default function PublicProfilePage() {
  const { user } = useAuth();
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();

  const targetId = Number(userId || '0');
  const [profile, setProfile] = useState<ProfileCard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [followBusy, setFollowBusy] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [rateBusy, setRateBusy] = useState(false);
  const [showAllPosts, setShowAllPosts] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  useEffect(() => {
    setShowAllPosts(false);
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
        followers_count: res.followers_count,
        following_count: res.following_count,
      });
    } catch (err) {
      setError(errorMessage(err, 'Could not update follow status.'));
    } finally {
      setFollowBusy(false);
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
                className={profile.is_following ? 'btn-secondary btn-sm' : 'btn-primary btn-sm'}
              >
                {profile.is_following ? <UserCheck className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
                {followBusy ? '…' : profile.is_following ? 'Following' : 'Follow'}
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
            onToggleShowAllPosts={() => setShowAllPosts((v) => !v)}
            onRate={(stars) => void rateProfile(stars)}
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

      <QrScannerModal
        open={scannerOpen}
        mode="profile"
        onClose={() => setScannerOpen(false)}
        onProfileFound={(id) => navigate(`/app/profile/${id}`)}
      />
    </div>
  );
}

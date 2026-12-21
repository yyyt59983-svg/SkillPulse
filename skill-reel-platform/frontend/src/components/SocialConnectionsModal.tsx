import { Check, Lock, UserPlus, Users, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, mediaUrl } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { cx } from '../lib/format';
import type { FollowRequestItem, ProfileConnectionsResponse } from '../types';
import { Avatar, EmptyState, Modal, Notice, ProviderBlueBadge, Spinner } from './ui';

export function ProfileConnectionsModal({
  open,
  userId,
  userName,
  initialKind = 'followers',
  onClose,
}: {
  open: boolean;
  userId: number;
  userName: string;
  initialKind?: 'followers' | 'following';
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [kind, setKind] = useState<'followers' | 'following'>(initialKind);
  const [data, setData] = useState<ProfileConnectionsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) setKind(initialKind);
  }, [open, initialKind]);

  useEffect(() => {
    if (!open || !userId) return;
    let active = true;
    setLoading(true);
    setError('');
    api.social
      .connections(userId, kind)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(errorMessage(err, 'Could not load connections.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, userId, kind]);

  const openPerson = (id: number) => {
    onClose();
    navigate(`/app/profile/${id}`);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${userName} · Connections`}
      subtitle="Followers & Following lists are mutual-follow protected."
      size="md"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-ink/10 bg-cloud/60 p-1">
          {(['followers', 'following'] as const).map((tabKey) => {
            const count =
              tabKey === 'followers' ? data?.followers_count ?? 0 : data?.following_count ?? 0;
            return (
              <button
                key={tabKey}
                type="button"
                onClick={() => setKind(tabKey)}
                className={cx(
                  'rounded-lg px-3 py-2 text-xs font-bold capitalize transition',
                  kind === tabKey ? 'bg-ink text-white shadow-sm' : 'text-ink-soft hover:text-ink',
                )}
              >
                {tabKey} ({count})
              </button>
            );
          })}
        </div>

        {error && <Notice tone="error">{error}</Notice>}

        {loading ? (
          <div className="flex justify-center py-8">
            <Spinner label="Loading connections…" />
          </div>
        ) : data && !data.allowed ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5 text-center">
            <span className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-amber-700 shadow-sm">
              <Lock className="h-5 w-5" />
            </span>
            <p className="mt-3 font-display text-sm font-bold text-ink">Mutual follow required</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-soft">
              {data.message ||
                `You and ${userName} must follow each other before viewing their ${kind} list.`}
            </p>
          </div>
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon={Users}
            title={kind === 'followers' ? 'No followers yet' : 'Not following anyone yet'}
            text={
              kind === 'followers'
                ? 'Accepted followers appear here.'
                : 'Accounts whose follow requests were accepted appear here.'
            }
            className="!py-8"
          />
        ) : (
          <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {data.items.map((person) => {
              const title = person.role === 'job_provider' ? person.company_name || person.name : person.name;
              return (
                <li key={person.id}>
                  <button
                    type="button"
                    onClick={() => openPerson(person.id)}
                    className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left transition hover:border-ink/25 hover:bg-cloud/50"
                  >
                    <Avatar name={title} src={person.avatar_url ? mediaUrl(person.avatar_url) : undefined} size="sm" className="!rounded-full" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate font-display text-sm font-bold text-ink">{title}</p>
                        {person.role === 'job_provider' && (
                          <ProviderBlueBadge size="sm" verified={person.is_verified} />
                        )}
                      </div>
                      <p className="truncate text-xs text-ink-soft">
                        {person.headline || (person.role === 'job_provider' ? 'Company' : 'SkillPulse Member')}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-linkedin">View</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}

export function FollowRequestsPanel({
  requests,
  busyId,
  onAccept,
  onDecline,
}: {
  requests: FollowRequestItem[];
  busyId: number | null;
  onAccept: (id: number) => void;
  onDecline: (id: number) => void;
}) {
  const navigate = useNavigate();
  if (requests.length === 0) return null;

  return (
    <section className="card card-pad space-y-3 border-sky-200/80 bg-sky-50/30">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
            <UserPlus className="h-4 w-4" />
          </span>
          <div>
            <h2 className="font-display text-sm font-bold text-ink">
              Follow requests ({requests.length})
            </h2>
            <p className="text-xs text-ink-soft">Accept requests so users can follow your updates.</p>
          </div>
        </div>
      </div>

      <ul className="space-y-2">
        {requests.map((req) => {
          const person = req.user;
          const title = person.role === 'job_provider' ? person.company_name || person.name : person.name;
          const busy = busyId === req.id;
          return (
            <li
              key={req.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3"
            >
              <button
                type="button"
                onClick={() => navigate(`/app/profile/${person.id}`)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <Avatar name={title} src={person.avatar_url ? mediaUrl(person.avatar_url) : undefined} size="sm" className="!rounded-full" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-display text-sm font-bold text-ink">{title}</span>
                    {person.role === 'job_provider' && (
                      <ProviderBlueBadge size="sm" verified={person.is_verified} />
                    )}
                  </div>
                  <p className="truncate text-xs text-ink-soft">
                    {person.headline || (person.role === 'job_provider' ? 'Company · Job Provider' : 'SkillPulse Member')}
                  </p>
                </div>
              </button>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onAccept(req.id)}
                  className="btn-primary btn-sm"
                >
                  <Check className="h-3.5 w-3.5" /> Accept
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onDecline(req.id)}
                  className="btn-secondary btn-sm"
                >
                  <X className="h-3.5 w-3.5" /> Decline
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

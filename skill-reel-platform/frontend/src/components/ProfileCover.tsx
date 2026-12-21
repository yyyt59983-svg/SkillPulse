import { Camera, ImagePlus, X } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { api, mediaUrl } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { cx } from '../lib/format';
import { prepareImageUpload } from '../lib/imageUpload';
import type { User } from '../types';
import { Spinner } from './ui';

interface UseCoverActionsArgs {
  onSuccess: (user: User, message: string, tone: 'success' | 'info') => void;
  onError: (message: string) => void;
  getAvatarUrl?: () => string;
}

/** Shared upload/remove state and hidden input ref for profile background cover images. */
export function useCoverUpload({ onSuccess, onError, getAvatarUrl }: UseCoverActionsArgs) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);

  const openPicker = () => inputRef.current?.click();

  const uploadCover = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const prepared = await prepareImageUpload(file, 'cover');
      const form = new FormData();
      form.append('file', prepared);
      const preservedAvatar = getAvatarUrl?.() || '';
      if (preservedAvatar) form.append('preserve_avatar_url', preservedAvatar);
      const result = await api.profile.uploadCover(form);
      const nextUser =
        !result.user.avatar_url && preservedAvatar ? { ...result.user, avatar_url: preservedAvatar } : result.user;
      onSuccess(nextUser, 'Background cover updated.', 'success');
    } catch (err) {
      onError(errorMessage(err, 'Could not upload your background cover.'));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const removeCover = async () => {
    setBusy(true);
    try {
      const updated = await api.profile.update({ cover_url: '' });
      const preservedAvatar = getAvatarUrl?.() || '';
      const nextUser = !updated.avatar_url && preservedAvatar ? { ...updated, avatar_url: preservedAvatar } : updated;
      onSuccess(nextUser, 'Background cover removed.', 'info');
    } catch (err) {
      onError(errorMessage(err, 'Could not remove your background cover.'));
    } finally {
      setBusy(false);
    }
  };

  const input = (
    <input
      ref={inputRef}
      type="file"
      accept="image/*"
      className="hidden"
      onChange={(event) => void uploadCover(event.target.files?.[0])}
    />
  );

  return { busy, openPicker, removeCover, input };
}

interface ProfileCoverBannerProps {
  coverUrl?: string | null;
  alt: string;
  busy?: boolean;
  readOnly?: boolean;
  onUploadClick?: () => void;
  onRemoveClick?: () => void;
  className?: string;
  buttonPlacement?: 'top-right' | 'bottom-right';
  children?: ReactNode;
}

/** Profile header cover banner with image preview and optional upload/remove controls. */
export function ProfileCoverBanner({
  coverUrl,
  alt,
  busy = false,
  readOnly = false,
  onUploadClick,
  onRemoveClick,
  className,
  buttonPlacement = 'top-right',
  children,
}: ProfileCoverBannerProps) {
  const hasCover = Boolean(coverUrl);
  return (
    <div className={cx('mesh-dark relative overflow-hidden', className)}>
      {hasCover && (
        <>
          <img src={mediaUrl(coverUrl)} alt={alt} className="absolute inset-0 h-full w-full object-cover" />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/40 via-transparent to-slate-950/20" />
        </>
      )}
      {children}
      {!readOnly && onUploadClick && (
        <div
          className={cx(
            'absolute right-3 z-10 flex items-center gap-1.5',
            buttonPlacement === 'bottom-right' ? 'bottom-3' : 'top-3',
          )}
        >
          <button
            type="button"
            onClick={onUploadClick}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-slate-950/65 px-2.5 py-1.5 text-[11px] font-semibold text-white backdrop-blur transition hover:bg-slate-950/85 disabled:opacity-60"
            aria-label={hasCover ? 'Change background cover' : 'Add background cover'}
            title={hasCover ? 'Change background cover' : 'Add background cover'}
          >
            {busy ? <Spinner className="!gap-0 !text-white" /> : <Camera className="h-3.5 w-3.5" />}
            <span>{hasCover ? 'Change cover' : 'Add cover'}</span>
          </button>
          {hasCover && onRemoveClick && (
            <button
              type="button"
              onClick={onRemoveClick}
              disabled={busy}
              className="inline-flex h-7 w-7 items-center justify-center rounded-xl border border-white/20 bg-slate-950/65 text-white backdrop-blur transition hover:bg-rose-600/85 disabled:opacity-60"
              aria-label="Remove background cover"
              title="Remove background cover"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface ProfileCoverModalRowProps {
  coverUrl?: string | null;
  busy: boolean;
  onUploadClick: () => void;
  onRemoveClick: () => void;
}

/** Cover upload/remove row inside the Edit Profile modal. */
export function ProfileCoverModalRow({ coverUrl, busy, onUploadClick, onRemoveClick }: ProfileCoverModalRowProps) {
  const hasCover = Boolean(coverUrl);
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
      <div className="mesh-dark relative h-12 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-200/80">
        {hasCover ? (
          <img src={mediaUrl(coverUrl)} alt="Background cover preview" className="h-full w-full object-cover" />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-white/60">
            <ImagePlus className="h-4 w-4" />
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-ink">Background cover</p>
        <p className="text-xs text-ink-soft">PNG, JPG, WebP or GIF up to 25 MB (auto-optimized).</p>
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn-secondary btn-sm" onClick={onUploadClick} disabled={busy}>
          <Camera className="h-3.5 w-3.5" /> {hasCover ? 'Change cover' : 'Upload cover'}
        </button>
        {hasCover && (
          <button type="button" className="btn-ghost btn-sm" onClick={onRemoveClick} disabled={busy}>
            Remove
          </button>
        )}
      </div>
    </div>
  );
}

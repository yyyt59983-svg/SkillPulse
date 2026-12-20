import jsQR from 'jsqr';
import {
  Camera,
  Check,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  Link2,
  QrCode,
  ScanLine,
  Share2,
  Sparkles,
  UserRound,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isValidHttpUrl, scanQrFromFile } from '../lib/certAnalyzer';
import { cx } from '../lib/format';
import { StarRatingBadge } from './UserProfileModal';
import { Avatar, Modal, Notice, Spinner } from './ui';

export function profileShareUrl(userId: number): string {
  if (typeof window === 'undefined') return `/app/profile/${userId}`;
  return `${window.location.origin}/app/profile/${userId}`;
}

export function parseScannedProfileId(payload: string): number | null {
  const text = payload.trim();
  if (!text) return null;
  const direct = text.match(/\/app\/profile\/(\d+)/i) || text.match(/[?&]profile=(\d+)/i) || text.match(/^skillpulse:profile:(\d+)$/i);
  if (direct) {
    const id = Number(direct[1]);
    return Number.isFinite(id) && id > 0 ? id : null;
  }
  return null;
}

export interface ShareProfileTarget {
  id: number;
  name: string;
  headline?: string;
  roleLabel: string;
  avatarSrc?: string;
  ratingAvg?: number;
  ratingCount?: number;
}

export function ProfileShareModal({
  open,
  target,
  onClose,
  onOpenScanner,
}: {
  open: boolean;
  target: ShareProfileTarget | null;
  onClose: () => void;
  onOpenScanner?: () => void;
}) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrError, setQrError] = useState('');
  const [copied, setCopied] = useState(false);

  const shareUrl = target ? profileShareUrl(target.id) : '';

  useEffect(() => {
    if (!open || !shareUrl) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    setQrError('');
    QRCode.toDataURL(shareUrl, {
      width: 320,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrError('Could not generate profile QR code.');
      });
    return () => {
      active = false;
    };
  }, [open, shareUrl]);

  const copyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const nativeShare = async () => {
    if (!target || !shareUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${target.name} · SkillPulse`,
          text: `Check out ${target.name}'s profile on SkillPulse`,
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback to copy if cancelled or blocked.
      }
    }
    await copyLink();
  };

  const downloadQr = () => {
    if (!qrDataUrl || !target) return;
    const anchor = document.createElement('a');
    anchor.href = qrDataUrl;
    anchor.download = `skillpulse-profile-${target.id}.png`;
    anchor.click();
  };

  return (
    <Modal
      open={open && Boolean(target)}
      onClose={onClose}
      title="Share Profile & QR"
      subtitle="Share your profile link or let anyone scan this QR code"
      size="md"
      footer={
        <>
          {onOpenScanner && (
            <button
              type="button"
              className="btn-secondary mr-auto"
              onClick={() => {
                onClose();
                onOpenScanner();
              }}
            >
              <ScanLine className="h-4 w-4" /> QR Scan Spot
            </button>
          )}
          <button type="button" className="btn-secondary" onClick={onClose}>
            Close
          </button>
        </>
      }
    >
      {target && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-cloud/50 p-3.5">
            <Avatar name={target.name} src={target.avatarSrc} size="md" className="!rounded-full" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate font-display text-base font-extrabold text-ink">{target.name}</p>
                <StarRatingBadge avg={target.ratingAvg ?? 0} count={target.ratingCount ?? 0} compact />
              </div>
              <p className="truncate text-xs text-ink-soft">
                {target.headline || target.roleLabel}
              </p>
            </div>
          </div>

          <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            {qrError ? (
              <Notice tone="error">{qrError}</Notice>
            ) : qrDataUrl ? (
              <div className="rounded-2xl border-2 border-ink/10 bg-white p-3">
                <img src={qrDataUrl} alt={`${target.name} SkillPulse QR code`} className="h-52 w-52 object-contain" />
              </div>
            ) : (
              <div className="flex h-52 w-52 items-center justify-center">
                <Spinner label="Building QR…" />
              </div>
            )}
            <p className="mt-3 text-center text-xs text-ink-soft">
              Scan with the <strong>SkillPulse QR Scan Spot</strong> or any camera to open this profile.
            </p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <button type="button" onClick={() => void nativeShare()} className="btn-primary btn-sm">
                <Share2 className="h-3.5 w-3.5" /> Share profile
              </button>
              <button type="button" onClick={downloadQr} disabled={!qrDataUrl} className="btn-secondary btn-sm">
                <Download className="h-3.5 w-3.5" /> Save QR
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-cloud/50 p-3">
            <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-soft">
              <Link2 className="h-3.5 w-3.5" /> Profile link
            </label>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={shareUrl}
                onFocus={(event) => event.currentTarget.select()}
                className="input !py-2 font-mono text-xs"
              />
              <button type="button" onClick={() => void copyLink()} className="btn-secondary btn-sm shrink-0">
                {copied ? <><Check className="h-3.5 w-3.5 text-emerald-600" /> Copied</> : <><Copy className="h-3.5 w-3.5" /> Copy</>}
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function QrScannerModal({
  open,
  mode = 'any',
  title = 'QR Scan Spot',
  subtitle = 'Scan a SkillPulse profile QR or a certificate verification QR code',
  onClose,
  onScanPayload,
  onProfileFound,
}: {
  open: boolean;
  mode?: 'profile' | 'certificate' | 'any';
  title?: string;
  subtitle?: string;
  onClose: () => void;
  onScanPayload?: (payload: string) => void;
  onProfileFound?: (userId: number) => void;
}) {
  const [sourceTab, setSourceTab] = useState<'camera' | 'image'>('camera');
  const [cameraError, setCameraError] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [scanError, setScanError] = useState('');
  const [decoded, setDecoded] = useState('');
  const [manualInput, setManualInput] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const handleDecoded = useCallback(
    (raw: string) => {
      const value = raw.trim();
      if (!value) return;
      stopCamera();
      setDecoded(value);
      setScanError('');

      const profileId = parseScannedProfileId(value);
      if (profileId && onProfileFound && (mode === 'profile' || mode === 'any')) {
        onProfileFound(profileId);
        onClose();
        return;
      }

      if (onScanPayload) {
        onScanPayload(value);
        if (mode === 'certificate') {
          onClose();
        }
      }
    },
    [mode, onClose, onProfileFound, onScanPayload, stopCamera],
  );

  useEffect(() => {
    if (!open) {
      stopCamera();
      setDecoded('');
      setScanError('');
      setCameraError('');
      setManualInput('');
      return;
    }
  }, [open, stopCamera]);

  useEffect(() => {
    if (!open || sourceTab !== 'camera') {
      stopCamera();
      return;
    }

    let cancelled = false;
    setCameraError('');
    setScanError('');

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Live camera access is unavailable in this browser. Switch to Upload QR image or paste the link below.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        if (cancelled) return;
        setCameraActive(true);

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        const tick = () => {
          if (cancelled) return;
          if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0 && ctx) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const hit = jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: 'dontInvert' });
            if (hit?.data?.trim()) {
              handleDecoded(hit.data.trim());
              return;
            }
          }
          rafRef.current = window.requestAnimationFrame(tick);
        };
        rafRef.current = window.requestAnimationFrame(tick);
      } catch {
        if (!cancelled) {
          setCameraError('Camera permission denied or no webcam found. Use Upload QR image or paste a link below.');
        }
      }
    };

    void start();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, sourceTab, handleDecoded, stopCamera]);

  const handleImagePick = async (file: File | undefined) => {
    if (!file) return;
    setImageBusy(true);
    setScanError('');
    try {
      const hit = await scanQrFromFile(file);
      if (!hit) {
        setScanError('No QR code could be read from that image. Try cropping closer to the QR square.');
      } else {
        handleDecoded(hit);
      }
    } catch {
      setScanError('Could not inspect that image file.');
    } finally {
      setImageBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const scannedProfileId = decoded ? parseScannedProfileId(decoded) : null;
  const scannedIsUrl = decoded ? isValidHttpUrl(decoded) : false;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      size="md"
      footer={
        <button type="button" className="btn-secondary" onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-200 bg-cloud/70 p-1">
          <button
            type="button"
            onClick={() => setSourceTab('camera')}
            className={cx(
              'inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition',
              sourceTab === 'camera' ? 'bg-ink text-white shadow-sm' : 'text-ink-soft hover:text-ink',
            )}
          >
            <Camera className="h-3.5 w-3.5" /> Camera scan
          </button>
          <button
            type="button"
            onClick={() => setSourceTab('image')}
            className={cx(
              'inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition',
              sourceTab === 'image' ? 'bg-ink text-white shadow-sm' : 'text-ink-soft hover:text-ink',
            )}
          >
            <ImagePlus className="h-3.5 w-3.5" /> Upload QR photo
          </button>
        </div>

        {scanError && <Notice tone="warn" onClose={() => setScanError('')}>{scanError}</Notice>}

        {sourceTab === 'camera' ? (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-ink">
            {cameraError ? (
              <div className="flex flex-col items-center justify-center gap-3 bg-cloud/60 p-6 text-center">
                <QrCode className="h-10 w-10 text-ink-soft" />
                <p className="text-xs leading-relaxed text-ink-soft">{cameraError}</p>
                <button type="button" onClick={() => setSourceTab('image')} className="btn-primary btn-sm">
                  <ImagePlus className="h-3.5 w-3.5" /> Scan from image instead
                </button>
              </div>
            ) : (
              <div className="relative aspect-[4/3] w-full bg-slate-950">
                <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="h-44 w-44 rounded-2xl border-2 border-coral/90 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]" />
                </div>
                <div className="absolute inset-x-0 bottom-2 text-center text-[11px] font-semibold text-white/90">
                  {cameraActive ? 'Point camera at QR code inside the frame' : 'Starting camera…'}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => void handleImagePick(event.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={imageBusy}
              className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-cloud/40 px-4 py-8 text-center transition hover:border-ink/40 hover:bg-cloud"
            >
              {imageBusy ? (
                <Spinner label="Decoding QR code…" />
              ) : (
                <>
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-white text-ink shadow-sm">
                    <ScanLine className="h-6 w-6" />
                  </span>
                  <span className="text-sm font-bold text-ink">Select a screenshot or QR image</span>
                  <span className="text-xs text-ink-soft">Works with certificate images, badges, or saved profile QRs</span>
                </>
              )}
            </button>
          </div>
        )}

        {decoded && (
          <div className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs">
            <p className="inline-flex items-center gap-1.5 font-bold text-emerald-900">
              <Sparkles className="h-3.5 w-3.5" /> QR code detected
            </p>
            <p className="break-all font-mono text-[11px] text-emerald-800">{decoded}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {scannedProfileId && onProfileFound && (
                <button
                  type="button"
                  onClick={() => {
                    onProfileFound(scannedProfileId);
                    onClose();
                  }}
                  className="btn-primary btn-sm"
                >
                  <UserRound className="h-3.5 w-3.5" /> Open SkillPulse profile
                </button>
              )}
              {scannedIsUrl && (
                <a href={decoded} target="_blank" rel="noreferrer" className="btn-secondary btn-sm">
                  <ExternalLink className="h-3.5 w-3.5" /> Open link
                </a>
              )}
            </div>
          </div>
        )}

        <div className="rounded-2xl border border-slate-200 bg-cloud/50 p-3">
          <label className="mb-1.5 block text-[11px] font-bold text-ink-soft">
            Or paste scanned profile / certificate link directly
          </label>
          <div className="flex gap-2">
            <input
              value={manualInput}
              onChange={(event) => setManualInput(event.target.value)}
              placeholder={mode === 'profile' ? 'https://…/app/profile/1' : 'https://…'}
              className="input !py-2 text-xs"
            />
            <button
              type="button"
              disabled={!manualInput.trim()}
              onClick={() => handleDecoded(manualInput)}
              className="btn-secondary btn-sm shrink-0"
            >
              Use link
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

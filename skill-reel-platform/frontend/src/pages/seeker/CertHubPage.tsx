import {
  AlertTriangle,
  Award,
  BadgeCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Plus,
  QrCode,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { QrScannerModal } from '../../components/QrToolsModal';
import {
  EmptyState,
  Modal,
  Notice,
  PageLoader,
  SkillPicker,
  Spinner,
  StatusPill,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { api, mediaUrl } from '../../lib/api';
import { analyzeCertificateDraft, inferIssuerFromUrl, isValidHttpUrl, type CertificateAnalysis } from '../../lib/certAnalyzer';
import { errorMessage } from '../../lib/errors';
import { cx, formatDate, timeAgo } from '../../lib/format';
import type { Certification, Meta, PublicVerification, ShowcaseItem } from '../../types';

const FALLBACK_SKILLS = [
  'SQL',
  'PostgreSQL',
  'Python',
  'Excel',
  'Power BI',
  'Statistics',
  'Data Visualization',
  'AWS',
  'Docker',
  'Kubernetes',
  'Linux',
  'Communication',
  'Cloud Security',
  'Terraform',
  'Network Security',
  'SIEM',
];

const SHOWCASE_STATUSES: Array<{ value: ShowcaseItem['status']; label: string }> = [
  { value: 'showcase', label: 'Project Reel' },
  { value: 'learning', label: 'Learning Update' },
  { value: 'completed', label: 'Course Completed' },
];

export default function CertHubPage() {
  const { refreshUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab') === 'reel' ? 'reel' : 'certificate';

  const [meta, setMeta] = useState<Meta | null>(null);
  const [certs, setCerts] = useState<Certification[]>([]);
  const [showcase, setShowcase] = useState<ShowcaseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [banner, setBanner] = useState<{ tone: 'info' | 'success' | 'warn' | 'error'; text: string } | null>(null);

  // Composer state: simple social post / reel flow
  const [composerTab, setComposerTab] = useState<'certificate' | 'reel'>(tabParam);
  const [feedFilter, setFeedFilter] = useState<'all' | 'certificates' | 'reels'>('all');

  // Certificate Post state
  const certFileRef = useRef<HTMLInputElement | null>(null);
  const [certTitle, setCertTitle] = useState('');
  const [certFile, setCertFile] = useState<File | null>(null);
  const [certIssuer, setCertIssuer] = useState('');
  const [certId, setCertId] = useState('');
  const [certUrl, setCertUrl] = useState('');
  const [certSkills, setCertSkills] = useState<string[]>([]);
  const [certExtrasOpen, setCertExtrasOpen] = useState(false);
  const [certError, setCertError] = useState('');
  const [certBusy, setCertBusy] = useState(false);
  const [scannedQrPayload, setScannedQrPayload] = useState('');
  const [certAnalysis, setCertAnalysis] = useState<CertificateAnalysis | null>(null);
  const [certAnalyzing, setCertAnalyzing] = useState(false);
  const [qrModalCert, setQrModalCert] = useState<Certification | 'composer' | null>(null);

  // Video Reel state
  const reelFileRef = useRef<HTMLInputElement | null>(null);
  const [reelTitle, setReelTitle] = useState('');
  const [reelFile, setReelFile] = useState<File | null>(null);
  const [reelUrl, setReelUrl] = useState('');
  const [reelNotes, setReelNotes] = useState('');
  const [reelStatus, setReelStatus] = useState<ShowcaseItem['status']>('showcase');
  const [reelSkills, setReelSkills] = useState<string[]>([]);
  const [reelExtrasOpen, setReelExtrasOpen] = useState(false);
  const [reelError, setReelError] = useState('');
  const [reelBusy, setReelBusy] = useState(false);

  // Card action modals
  const [verifyingId, setVerifyingId] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ kind: 'cert' | 'showcase'; id: number; title: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [verifyCert, setVerifyCert] = useState<Certification | null>(null);
  const [verifyData, setVerifyData] = useState<PublicVerification | null>(null);
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [copiedHash, setCopiedHash] = useState('');

  useEffect(() => {
    setComposerTab(tabParam);
  }, [tabParam]);

  const certPreviewUrl = useMemo(() => {
    if (!certFile || !certFile.type.startsWith('image/')) return '';
    return URL.createObjectURL(certFile);
  }, [certFile]);

  useEffect(() => {
    return () => {
      if (certPreviewUrl) URL.revokeObjectURL(certPreviewUrl);
    };
  }, [certPreviewUrl]);

  const reelPreviewUrl = useMemo(() => {
    if (!reelFile) return '';
    return URL.createObjectURL(reelFile);
  }, [reelFile]);

  useEffect(() => {
    return () => {
      if (reelPreviewUrl) URL.revokeObjectURL(reelPreviewUrl);
    };
  }, [reelPreviewUrl]);

  useEffect(() => {
    if (!certFile && !certUrl.trim() && !certId.trim() && !scannedQrPayload.trim()) {
      setCertAnalysis(null);
      setCertAnalyzing(false);
      return;
    }
    let active = true;
    setCertAnalyzing(true);
    void analyzeCertificateDraft({
      file: certFile,
      verificationUrl: certUrl,
      credentialId: certId,
      scannedQrText: scannedQrPayload,
    })
      .then((res) => {
        if (!active) return;
        setCertAnalysis(res);
        if (res.detectedUrl && !certUrl.trim()) {
          setCertUrl(res.detectedUrl);
          const inferred = inferIssuerFromUrl(res.detectedUrl);
          if (inferred && !certIssuer.trim()) setCertIssuer(inferred);
        }
        if (res.detectedCredentialId && !certId.trim()) {
          setCertId(res.detectedCredentialId);
        }
      })
      .finally(() => {
        if (active) setCertAnalyzing(false);
      });
    return () => {
      active = false;
    };
  }, [certFile, certUrl, certId, scannedQrPayload, certIssuer]);

  const load = useCallback(async () => {
    setLoading(true);
    setPageError('');
    try {
      const [metaRes, certRes, showcaseRes] = await Promise.all([api.meta(), api.certs.list(), api.certs.showcase()]);
      setMeta(metaRes);
      setCerts(certRes.items);
      setShowcase(showcaseRes.items);
    } catch (err) {
      setPageError(errorMessage(err, 'Could not load posts and reels.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const refreshData = useCallback(async () => {
    const [certRes, showcaseRes] = await Promise.all([api.certs.list(), api.certs.showcase()]);
    setCerts(certRes.items);
    setShowcase(showcaseRes.items);
    await refreshUser();
  }, [refreshUser]);

  const skillOptions = useMemo(
    () => (meta?.skills ?? FALLBACK_SKILLS.map((name) => ({ name, domain: '' }))).map((item) => item.name),
    [meta],
  );

  const switchComposer = (next: 'certificate' | 'reel') => {
    setComposerTab(next);
    setSearchParams(next === 'reel' ? { tab: 'reel' } : {}, { replace: true });
  };

  const handlePostCertificate = async (event: FormEvent) => {
    event.preventDefault();
    setCertError('');
    const title = certTitle.trim();
    if (title.length < 2) return setCertError('Add a title or caption for your certificate post.');
    const effectiveUrl = certUrl.trim() || certAnalysis?.effectiveUrl || '';
    const effectiveQr = scannedQrPayload.trim() || certAnalysis?.detectedQr || '';
    const effectiveCredId = certId.trim() || certAnalysis?.detectedCredentialId || '';
    if (!certFile && !effectiveUrl && !effectiveCredId && !effectiveQr) {
      return setCertError('Upload a certificate image/PDF (or scan QR / add a verification link or ID).');
    }

    const payload = new FormData();
    payload.append('title', title);
    payload.append('issuer', certIssuer.trim() || (effectiveUrl ? inferIssuerFromUrl(effectiveUrl) : ''));
    payload.append('credential_id', effectiveCredId);
    payload.append('verification_url', effectiveUrl);
    payload.append('mapped_skills', certSkills.join(', '));
    payload.append('declaration_type', 'upload');
    payload.append('qr_payload', effectiveQr);
    payload.append('auto_verify', certAnalysis?.canAutoVerify ? 'true' : 'false');
    if (certFile) payload.append('file', certFile);

    setCertBusy(true);
    try {
      const result = await api.certs.upload(payload);
      setBanner({
        tone: result.certificate.verified_status === 'verified' ? 'success' : 'info',
        text:
          result.certificate.verified_status === 'verified'
            ? `Posted & verified “${result.certificate.title}” via device check + ${effectiveQr ? 'QR' : effectiveUrl ? 'link' : 'ID'}.`
            : `Posted certificate “${result.certificate.title}” (${result.certificate.status_label}).`,
      });
      setCertTitle('');
      setCertFile(null);
      setCertIssuer('');
      setCertId('');
      setCertUrl('');
      setCertSkills([]);
      setScannedQrPayload('');
      setCertAnalysis(null);
      setCertExtrasOpen(false);
      if (certFileRef.current) certFileRef.current.value = '';
      await refreshData();
    } catch (err) {
      setCertError(errorMessage(err, 'Could not upload certificate.'));
    } finally {
      setCertBusy(false);
    }
  };

  const handlePostReel = async (event: FormEvent) => {
    event.preventDefault();
    setReelError('');
    const title = reelTitle.trim();
    if (title.length < 2) return setReelError('Add a short caption for your video reel.');
    if (!reelFile && !reelUrl.trim()) {
      return setReelError('Select a video file (MP4, WebM, MOV) or paste a video link.');
    }

    const payload = new FormData();
    payload.append('title', title);
    payload.append('status', reelStatus);
    payload.append('skill_tags', reelSkills.join(', '));
    payload.append('notes', reelNotes.trim());
    payload.append('video_url', reelUrl.trim());
    if (reelFile) payload.append('file', reelFile);

    setReelBusy(true);
    try {
      await api.certs.addShowcase(payload);
      setBanner({ tone: 'success', text: `Posted video reel “${title}”.` });
      setReelTitle('');
      setReelFile(null);
      setReelUrl('');
      setReelNotes('');
      setReelStatus('showcase');
      setReelSkills([]);
      setReelExtrasOpen(false);
      if (reelFileRef.current) reelFileRef.current.value = '';
      await refreshData();
    } catch (err) {
      setReelError(errorMessage(err, 'Could not upload video reel.'));
    } finally {
      setReelBusy(false);
    }
  };

  const verify = async (
    cert: Certification,
    proof?: { credential_id?: string; verification_url?: string; qr_payload?: string; qr_verified?: boolean },
  ) => {
    setVerifyingId(cert.id);
    setBanner(null);
    try {
      const result = await api.certs.verify(cert.id, proof);
      setBanner({ tone: 'success', text: `${result.certificate.title} is now Verified.` });
      await refreshData();
    } catch (err) {
      setBanner({ tone: 'error', text: errorMessage(err, 'Could not verify this certificate.') });
    } finally {
      setVerifyingId(null);
    }
  };

  const openPublicVerify = async (cert: Certification) => {
    setVerifyCert(cert);
    setVerifyData(null);
    setVerifyError('');
    setVerifyLoading(true);
    try {
      setVerifyData(await api.certs.publicVerify(cert.verification_hash));
    } catch (err) {
      setVerifyError(errorMessage(err, 'Could not load verification details.'));
    } finally {
      setVerifyLoading(false);
    }
  };

  const copyHash = async (hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedHash(hash);
      window.setTimeout(() => setCopiedHash((current) => (current === hash ? '' : current)), 1600);
    } catch {
      setCopiedHash('');
    }
  };

  const confirmDeleteAction = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    setBanner(null);
    try {
      if (confirmDelete.kind === 'cert') {
        await api.certs.remove(confirmDelete.id);
        setBanner({ tone: 'info', text: `Removed “${confirmDelete.title}”.` });
      } else {
        await api.certs.deleteShowcase(confirmDelete.id);
        setBanner({ tone: 'info', text: `Removed video reel “${confirmDelete.title}”.` });
      }
      setConfirmDelete(null);
      await refreshData();
    } catch (err) {
      setBanner({ tone: 'error', text: errorMessage(err, 'Could not remove that post.') });
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <PageLoader label="Opening create studio…" />;

  const showCerts = feedFilter === 'all' || feedFilter === 'certificates';
  const showReels = feedFilter === 'all' || feedFilter === 'reels';

  return (
    <div className="min-w-0 space-y-5">
      {pageError && <Notice tone="error" onClose={() => setPageError('')}>{pageError}</Notice>}
      {banner && <Notice tone={banner.tone} onClose={() => setBanner(null)}>{banner.text}</Notice>}

      {/* Simple 2-tab middle '+' composer */}
      <section className="card card-pad mx-auto max-w-2xl">
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-ink/10 bg-cloud/70 p-1">
          <button
            type="button"
            onClick={() => switchComposer('certificate')}
            aria-pressed={composerTab === 'certificate'}
            className={cx(
              'inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition',
              composerTab === 'certificate' ? 'bg-ink text-white shadow-sm' : 'text-ink-soft hover:text-ink',
            )}
          >
            <Award className="h-4 w-4" /> Certificate Post
          </button>
          <button
            type="button"
            onClick={() => switchComposer('reel')}
            aria-pressed={composerTab === 'reel'}
            className={cx(
              'inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition',
              composerTab === 'reel' ? 'bg-ink text-white shadow-sm' : 'text-ink-soft hover:text-ink',
            )}
          >
            <Video className="h-4 w-4" /> Video Reel
          </button>
        </div>

        {composerTab === 'certificate' ? (
          <form onSubmit={(event) => void handlePostCertificate(event)} className="mt-4 space-y-4">
            {certError && <Notice tone="error" onClose={() => setCertError('')}>{certError}</Notice>}

            <input
              ref={certFileRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              className="hidden"
              onChange={(event) => setCertFile(event.target.files?.[0] ?? null)}
            />

            {certFile ? (
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50">
                {certPreviewUrl ? (
                  <img src={certPreviewUrl} alt="Certificate preview" className="max-h-64 w-full object-contain bg-white" />
                ) : (
                  <div className="flex items-center gap-3 px-4 py-5">
                    <FileText className="h-7 w-7 shrink-0 text-violet" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-ink">{certFile.name}</p>
                      <p className="text-xs text-ink-soft">{(certFile.size / 1024).toFixed(0)} KB · PDF</p>
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between border-t border-slate-200 bg-white px-3.5 py-2 text-xs">
                  <span className="truncate font-medium text-ink-soft">{certFile.name}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setCertFile(null);
                      setScannedQrPayload('');
                      if (certFileRef.current) certFileRef.current.value = '';
                    }}
                    className="inline-flex items-center gap-1 font-semibold text-rose-600 hover:underline"
                  >
                    <X className="h-3.5 w-3.5" /> Remove
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => certFileRef.current?.click()}
                  className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-cloud/40 px-4 py-8 text-center transition hover:border-ink/40 hover:bg-cloud"
                >
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-white text-ink shadow-sm">
                    <ImageIcon className="h-6 w-6" />
                  </span>
                  <span className="text-sm font-bold text-ink">Tap to upload certificate photo or PDF</span>
                  <span className="text-xs text-ink-soft">Device checks authenticity look & embedded QR before posting</span>
                </button>
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setQrModalCert('composer')}
                    className="btn-secondary btn-sm"
                  >
                    <ScanLine className="h-3.5 w-3.5" /> Scan certificate QR with scanner
                  </button>
                </div>
              </div>
            )}

            {(certAnalyzing || certAnalysis) && (
              <div
                className={cx(
                  'rounded-2xl border p-3.5 text-xs',
                  certAnalysis?.verdict === 'original'
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                    : certAnalysis?.verdict === 'suspicious'
                      ? 'border-rose-200 bg-rose-50/80 text-rose-950'
                      : 'border-amber-200 bg-amber-50/70 text-amber-950',
                )}
              >
                {certAnalyzing ? (
                  <div className="flex items-center gap-2 py-1">
                    <Spinner label="Analyzing certificate look & scanning QR code on device…" />
                  </div>
                ) : certAnalysis ? (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-bold">
                        {certAnalysis.verdict === 'original' ? (
                          <ShieldCheck className="h-4 w-4 text-emerald-600" />
                        ) : certAnalysis.verdict === 'suspicious' ? (
                          <AlertTriangle className="h-4 w-4 text-rose-600" />
                        ) : (
                          <QrCode className="h-4 w-4 text-amber-700" />
                        )}
                        {certAnalysis.verdict === 'original'
                          ? 'Looks Original · Auto-verifies on post'
                          : certAnalysis.verdict === 'suspicious'
                            ? 'Suspicious Look · Inspect before posting'
                            : 'Authenticity Pre-Check'}
                      </span>
                      <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-[11px] font-extrabold tabular-nums text-ink shadow-sm">
                        Look & Proof {certAnalysis.score}/100
                      </span>
                    </div>
                    <p className="leading-relaxed opacity-90">{certAnalysis.summary}</p>
                    <ul className="space-y-1.5 border-t border-black/10 pt-2">
                      <li className="flex items-start gap-2">
                        {certAnalysis.checks.visual.passed ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        ) : (
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                        )}
                        <span><strong>Visual look:</strong> {certAnalysis.checks.visual.detail}</span>
                      </li>
                      <li className="flex items-start gap-2">
                        {certAnalysis.checks.qr.passed ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        ) : (
                          <QrCode className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-soft" />
                        )}
                        <span className="min-w-0 flex-1 break-all">
                          <strong>QR scanner:</strong> {certAnalysis.checks.qr.detail}
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        {certAnalysis.checks.proof.passed ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        ) : (
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                        )}
                        <span className="min-w-0 flex-1 break-all">
                          <strong>Proof link / ID:</strong> {certAnalysis.checks.proof.detail}
                        </span>
                      </li>
                    </ul>
                    {!certAnalysis.checks.qr.passed && (
                      <button
                        type="button"
                        onClick={() => setQrModalCert('composer')}
                        className="btn-secondary btn-sm bg-white"
                      >
                        <ScanLine className="h-3.5 w-3.5" /> Scan QR with camera or close-up crop
                      </button>
                    )}
                  </div>
                ) : null}
              </div>
            )}

            <div>
              <label htmlFor="post-cert-title" className="label">Title or caption</label>
              <input
                id="post-cert-title"
                required
                value={certTitle}
                onChange={(event) => setCertTitle(event.target.value)}
                placeholder="e.g. AWS Cloud Practitioner Certificate"
                className="input"
              />
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70">
              <button
                type="button"
                onClick={() => setCertExtrasOpen((open) => !open)}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-ink-soft hover:text-ink"
              >
                <span>Add issuer, verification link, QR or ID (optional)</span>
                {certExtrasOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
              {certExtrasOpen && (
                <div className="space-y-3 border-t border-slate-200 p-3.5">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="post-cert-issuer" className="label">Issuer</label>
                      <input
                        id="post-cert-issuer"
                        value={certIssuer}
                        onChange={(event) => setCertIssuer(event.target.value)}
                        placeholder="e.g. Infosys Springboard, Coursera"
                        className="input"
                      />
                    </div>
                    <div>
                      <label htmlFor="post-cert-id" className="label">Credential ID (optional)</label>
                      <input
                        id="post-cert-id"
                        value={certId}
                        onChange={(event) => setCertId(event.target.value)}
                        placeholder="Leave blank if no ID"
                        className="input"
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="post-cert-url" className="label">Verification link (from QR or issuer)</label>
                      <button
                        type="button"
                        onClick={() => setQrModalCert('composer')}
                        className="mb-1 inline-flex items-center gap-1 text-[11px] font-bold text-violet hover:underline"
                      >
                        <ScanLine className="h-3 w-3" /> Scan QR
                      </button>
                    </div>
                    <input
                      id="post-cert-url"
                      value={certUrl}
                      onChange={(event) => setCertUrl(event.target.value)}
                      placeholder="https://…"
                      className="input"
                    />
                  </div>
                  <div>
                    <label className="label">Skill tags</label>
                    <SkillPicker
                      options={skillOptions}
                      selected={certSkills}
                      onChange={setCertSkills}
                      placeholder="Tag skills shown on this certificate…"
                    />
                  </div>
                </div>
              )}
            </div>

            <button type="submit" disabled={certBusy} className="btn-coral w-full !py-3">
              {certBusy ? <Spinner label="Posting certificate…" className="!text-white" /> : <><Upload className="h-4 w-4" /> Post certificate</>}
            </button>
          </form>
        ) : (
          <form onSubmit={(event) => void handlePostReel(event)} className="mt-4 space-y-4">
            {reelError && <Notice tone="error" onClose={() => setReelError('')}>{reelError}</Notice>}

            <input
              ref={reelFileRef}
              type="file"
              accept=".mp4,.webm,.mov,.m4v"
              className="hidden"
              onChange={(event) => setReelFile(event.target.files?.[0] ?? null)}
            />

            {reelFile ? (
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-ink">
                {reelPreviewUrl && (
                  <video src={reelPreviewUrl} controls playsInline className="max-h-72 w-full object-contain" />
                )}
                <div className="flex items-center justify-between border-t border-slate-200 bg-white px-3.5 py-2 text-xs">
                  <span className="truncate font-medium text-ink-soft">{reelFile.name}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setReelFile(null);
                      if (reelFileRef.current) reelFileRef.current.value = '';
                    }}
                    className="inline-flex items-center gap-1 font-semibold text-rose-600 hover:underline"
                  >
                    <X className="h-3.5 w-3.5" /> Remove
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => reelFileRef.current?.click()}
                className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-cloud/40 px-4 py-8 text-center transition hover:border-ink/40 hover:bg-cloud"
              >
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-white text-ink shadow-sm">
                  <Video className="h-6 w-6" />
                </span>
                <span className="text-sm font-bold text-ink">Tap to upload a short video reel</span>
                <span className="text-xs text-ink-soft">MP4, WebM or MOV</span>
              </button>
            )}

            <div>
              <label htmlFor="post-reel-title" className="label">Video caption</label>
              <input
                id="post-reel-title"
                required
                value={reelTitle}
                onChange={(event) => setReelTitle(event.target.value)}
                placeholder="e.g. Quick walkthrough of my Python project"
                className="input"
              />
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70">
              <button
                type="button"
                onClick={() => setReelExtrasOpen((open) => !open)}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-ink-soft hover:text-ink"
              >
                <span>Add video URL, skills or notes (optional)</span>
                {reelExtrasOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
              {reelExtrasOpen && (
                <div className="space-y-3 border-t border-slate-200 p-3.5">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="post-reel-type" className="label">Category</label>
                      <select
                        id="post-reel-type"
                        value={reelStatus}
                        onChange={(event) => setReelStatus(event.target.value as ShowcaseItem['status'])}
                        className="input"
                      >
                        {SHOWCASE_STATUSES.map((item) => (
                          <option key={item.value} value={item.value}>{item.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="post-reel-url" className="label">Or paste video link</label>
                      <input
                        id="post-reel-url"
                        value={reelUrl}
                        onChange={(event) => setReelUrl(event.target.value)}
                        placeholder="https://…/video.mp4"
                        className="input"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="label">Skill tags</label>
                    <SkillPicker
                      options={skillOptions}
                      selected={reelSkills}
                      onChange={setReelSkills}
                      placeholder="Tag skills shown in this video…"
                    />
                  </div>
                  <div>
                    <label htmlFor="post-reel-notes" className="label">Notes</label>
                    <textarea
                      id="post-reel-notes"
                      rows={2}
                      value={reelNotes}
                      onChange={(event) => setReelNotes(event.target.value)}
                      placeholder="Anything else you want to highlight…"
                      className="input resize-none"
                    />
                  </div>
                </div>
              )}
            </div>

            <button type="submit" disabled={reelBusy} className="btn-coral w-full !py-3">
              {reelBusy ? <Spinner label="Uploading video reel…" className="!text-white" /> : <><Plus className="h-4 w-4" /> Post video reel</>}
            </button>
          </form>
        )}
      </section>

      {/* Posts & Reels Feed */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-extrabold text-ink">Your Posts & Reels</h2>
            <p className="text-xs text-ink-soft">
              {certs.length} certificate{certs.length === 1 ? '' : 's'} · {showcase.length} video reel{showcase.length === 1 ? '' : 's'}
            </p>
          </div>
          <div className="flex gap-1.5 rounded-full border border-slate-200 bg-white p-1">
            {([
              { key: 'all', label: 'All' },
              { key: 'certificates', label: 'Certificates' },
              { key: 'reels', label: 'Video Reels' },
            ] as const).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFeedFilter(tab.key)}
                className={cx(
                  'rounded-full px-3 py-1 text-xs font-bold transition',
                  feedFilter === tab.key ? 'bg-ink text-white' : 'text-ink-soft hover:text-ink',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {(showCerts ? certs.length : 0) + (showReels ? showcase.length : 0) === 0 ? (
          <EmptyState
            icon={composerTab === 'reel' ? Video : Award}
            title="Nothing posted yet"
            text="Upload a certificate photo/PDF or share a short project video reel above."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {showCerts &&
              certs.map((cert) => {
                const fileSrc = cert.file_url ? mediaUrl(cert.file_url) : '';
                const isImage = Boolean(fileSrc && /\.(png|jpe?g|webp)(\?|$)/i.test(fileSrc));
                const hasLinkOrId = Boolean(cert.credential_id.trim() || isValidHttpUrl(cert.verification_url));
                const needsVerification = cert.verified_status !== 'verified';
                return (
                  <article key={`cert-${cert.id}`} className="card flex flex-col overflow-hidden">
                    {isImage ? (
                      <div className="relative aspect-[16/10] bg-slate-100">
                        <img src={fileSrc} alt={cert.title} className="h-full w-full object-cover" />
                        <div className="absolute left-3 top-3"><StatusPill status={cert.verified_status} /></div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-3">
                        <span className="inline-flex items-center gap-2 text-xs font-bold text-ink-soft">
                          <FileText className="h-4 w-4 text-violet" /> Certificate {cert.file_name ? `· ${cert.file_name}` : ''}
                        </span>
                        <StatusPill status={cert.verified_status} />
                      </div>
                    )}

                    <div className="flex flex-1 flex-col p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-display text-base font-extrabold leading-snug text-ink">{cert.title}</h3>
                          <p className="mt-0.5 text-xs text-ink-soft">
                            {cert.issuer} · {timeAgo(cert.uploaded_at)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete({ kind: 'cert', id: cert.id, title: cert.title })}
                          className="rounded-full p-1.5 text-ink-soft/60 transition hover:bg-rose-50 hover:text-rose-600"
                          aria-label={`Remove ${cert.title}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      {cert.mapped_skills.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {cert.mapped_skills.map((skill) => (
                            <span key={skill} className="rounded-full border border-violet/20 bg-violet/5 px-2.5 py-0.5 text-[11px] font-semibold text-violet">
                              {skill}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
                        {needsVerification && hasLinkOrId && (
                          <button type="button" onClick={() => void verify(cert)} disabled={verifyingId === cert.id} className="btn-primary btn-sm">
                            {verifyingId === cert.id ? 'Checking…' : <><ShieldCheck className="h-3.5 w-3.5" /> Verify</>}
                          </button>
                        )}
                        {needsVerification && !hasLinkOrId && (
                          <button
                            type="button"
                            onClick={() => setQrModalCert(cert)}
                            disabled={verifyingId === cert.id}
                            className="btn-primary btn-sm"
                          >
                            <ScanLine className="h-3.5 w-3.5" /> Scan QR to verify
                          </button>
                        )}
                        <button type="button" onClick={() => void openPublicVerify(cert)} className="btn-secondary btn-sm">
                          <BadgeCheck className="h-3.5 w-3.5" /> Details
                        </button>
                        {fileSrc && (
                          <a href={fileSrc} target="_blank" rel="noreferrer" className="btn-ghost btn-sm ml-auto">
                            <ExternalLink className="h-3.5 w-3.5" /> Open
                          </a>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}

            {showReels &&
              showcase.map((item) => {
                const source = mediaUrl(item.video_url);
                return (
                  <article key={`reel-${item.id}`} className="card flex flex-col overflow-hidden">
                    <div className="relative aspect-video bg-ink">
                      {source && /\.(mp4|webm|mov|m4v)(\?|$)/i.test(source) ? (
                        <video src={source} controls playsInline preload="metadata" className="h-full w-full object-cover" />
                      ) : (
                        <div className="mesh-dark grid-lines flex h-full w-full flex-col items-center justify-center gap-2 text-white">
                          <span className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-white/10">
                            <Video className="h-5 w-5" />
                          </span>
                          <span className="text-xs font-semibold text-white/80">Video Reel</span>
                        </div>
                      )}
                      <div className="absolute left-3 top-3"><StatusPill status={item.status} /></div>
                    </div>

                    <div className="flex flex-1 flex-col p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-display text-base font-extrabold leading-snug text-ink">{item.title}</h3>
                          <p className="mt-0.5 text-xs text-ink-soft">{timeAgo(item.created_at)}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete({ kind: 'showcase', id: item.id, title: item.title })}
                          className="rounded-full p-1.5 text-ink-soft/60 transition hover:bg-rose-50 hover:text-rose-600"
                          aria-label={`Remove ${item.title}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      {item.notes && <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">{item.notes}</p>}
                      {item.skill_tags.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {item.skill_tags.map((skill) => (
                            <span key={skill} className="rounded-full border border-ink/10 bg-cloud/60 px-2.5 py-0.5 text-[11px] font-semibold text-ink-soft">
                              {skill}
                            </span>
                          ))}
                        </div>
                      )}
                      {source && (
                        <div className="mt-auto pt-3 text-right">
                          <a href={source} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-violet hover:underline">
                            Open video <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
          </div>
        )}
      </section>

      {/* Public verification details modal */}
      <Modal
        open={Boolean(verifyCert)}
        onClose={() => setVerifyCert(null)}
        title="Certificate details"
        subtitle={verifyCert ? verifyCert.title : undefined}
        size="md"
        footer={<button type="button" className="btn-secondary" onClick={() => setVerifyCert(null)}>Close</button>}
      >
        {verifyLoading ? (
          <div className="flex justify-center py-8"><Spinner label="Loading details…" /></div>
        ) : verifyError ? (
          <Notice tone="error">{verifyError}</Notice>
        ) : verifyData ? (
          <div className="space-y-4">
            <div className={cx('flex items-start gap-3 rounded-2xl border p-4', verifyData.verified_status === 'verified' ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50')}>
              {verifyData.verified_status === 'verified' ? <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" /> : <RefreshCw className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />}
              <div>
                <p className="font-display text-base font-extrabold text-ink">{verifyData.title}</p>
                <p className="mt-0.5 text-sm text-ink-soft">Issued by {verifyData.issuer} · {verifyData.holder}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <StatusPill status={verifyData.verified_status} />
                  <span className="chip"><CheckCircle2 className="h-3.5 w-3.5 text-mint" /> Hash valid</span>
                </div>
              </div>
            </div>
            <div className="rounded-2xl bg-cloud/60 p-3.5 text-[11px] leading-relaxed text-ink-soft">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-ink">SHA-256 verification hash</strong>
                <button type="button" onClick={() => void copyHash(verifyData.hash)} className="btn-ghost btn-sm !px-2">
                  {copiedHash === verifyData.hash ? <Check className="h-3.5 w-3.5 text-mint" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedHash === verifyData.hash ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="mt-1 break-all font-mono text-[10px]">{verifyData.hash}</p>
              <p className="mt-1.5">Uploaded {formatDate(verifyData.uploaded_at)}{verifyData.verified_at ? ` · Verified ${formatDate(verifyData.verified_at)}` : ''}.</p>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Delete confirmation */}
      <Modal
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        title={confirmDelete?.kind === 'cert' ? 'Remove certificate post?' : 'Remove video reel?'}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setConfirmDelete(null)}>Cancel</button>
            <button type="button" className="btn-danger" disabled={deleting} onClick={() => void confirmDeleteAction()}>
              {deleting ? 'Removing…' : 'Remove'}
            </button>
          </>
        }
      >
        <p className="text-sm font-semibold text-ink">{confirmDelete?.title}</p>
      </Modal>

      <QrScannerModal
        open={Boolean(qrModalCert)}
        mode="certificate"
        title={qrModalCert === 'composer' ? 'Scan Certificate QR' : 'Scan QR to Verify Certificate'}
        subtitle="Use camera, upload a QR crop, or paste the verification link"
        onClose={() => setQrModalCert(null)}
        onScanPayload={(payload) => {
          if (qrModalCert === 'composer') {
            setScannedQrPayload(payload);
            if (isValidHttpUrl(payload)) {
              setCertUrl(payload);
              const inferred = inferIssuerFromUrl(payload);
              if (inferred && !certIssuer.trim()) setCertIssuer(inferred);
            } else if (!certId.trim()) {
              setCertId(payload);
            }
          } else if (qrModalCert) {
            void verify(qrModalCert, { qr_payload: payload, qr_verified: true });
          }
        }}
      />
    </div>
  );
}

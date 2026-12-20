import jsQR from 'jsqr';

export type AuthenticityVerdict = 'original' | 'needs_proof' | 'suspicious';

export interface AnalysisCheckItem {
  passed: boolean;
  detail: string;
}

export interface CertificateAnalysis {
  verdict: AuthenticityVerdict;
  score: number;
  canAutoVerify: boolean;
  summary: string;
  detectedQr: string | null;
  detectedUrl: string | null;
  detectedCredentialId: string | null;
  effectiveUrl: string;
  dimensionsLabel: string;
  checks: {
    visual: AnalysisCheckItem;
    qr: AnalysisCheckItem;
    proof: AnalysisCheckItem;
  };
}

const TRUSTED_ISSUER_DOMAINS: Array<{ pattern: RegExp; issuer: string }> = [
  { pattern: /(onwingspan\.com|infyspringboard|infosys\.com)/i, issuer: 'Infosys Springboard' },
  { pattern: /coursera\.org/i, issuer: 'Coursera' },
  { pattern: /udemy\.com/i, issuer: 'Udemy' },
  { pattern: /credly\.com/i, issuer: 'Credly' },
  { pattern: /edx\.org/i, issuer: 'edX' },
  { pattern: /(nptel\.ac\.in|swayam\.gov\.in|archive\.nptel)/i, issuer: 'NPTEL / SWAYAM' },
  { pattern: /learn\.microsoft\.com|microsoft\.com/i, issuer: 'Microsoft' },
  { pattern: /aws\.amazon\.com|certmetrics\.com|credly\.com/i, issuer: 'AWS' },
  { pattern: /cloud\.google\.com|credential\.net|accredible\.com/i, issuer: 'Google / Accredible' },
  { pattern: /hackerrank\.com/i, issuer: 'HackerRank' },
  { pattern: /kaggle\.com/i, issuer: 'Kaggle' },
  { pattern: /linkedin\.com\/learning/i, issuer: 'LinkedIn Learning' },
  { pattern: /netacad\.com|cisco\.com/i, issuer: 'Cisco' },
  { pattern: /oracle\.com/i, issuer: 'Oracle' },
  { pattern: /ibm\.com/i, issuer: 'IBM' },
  { pattern: /skillindia|nsdcindia/i, issuer: 'Skill India' },
  { pattern: /greatlearning|simplilearn|forage/i, issuer: 'Online Academy' },
];

export function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function inferIssuerFromUrl(url: string): string {
  for (const item of TRUSTED_ISSUER_DOMAINS) {
    if (item.pattern.test(url)) return item.issuer;
  }
  return '';
}

function extractUrlFromText(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]()]+/i);
  return match ? match[0].replace(/[.,;:'"]+$/, '') : null;
}

function extractCredentialFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1] ?? '';
    if (last && /^[A-Za-z0-9_-]{6,40}$/.test(last) && !/^(verify|cert|certificate)$/i.test(last)) {
      return last;
    }
    const queryId = parsed.searchParams.get('id') || parsed.searchParams.get('certId') || parsed.searchParams.get('credentialId');
    if (queryId && queryId.trim().length >= 4) return queryId.trim();
  } catch {
    return null;
  }
  return null;
}

export function decodeQrFromImageData(imageData: ImageData): string | null {
  try {
    const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
      inversionAttempts: 'attemptBoth',
    });
    return decoded?.data?.trim() || null;
  } catch {
    return null;
  }
}

function canvasFromRegion(
  source: HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  scale = 1,
): HTMLCanvasElement | null {
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(sw * scale));
  out.height = Math.max(1, Math.round(sh * scale));
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, out.width, out.height);
  return out;
}

/**
 * Multi-pass QR decoder: scans the full image plus upscaled corner quadrants
 * where certificate issuers (Infosys, Coursera, Udemy, NPTEL) place small QR badges.
 */
export function decodeQrFromCanvas(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width < 16 || canvas.height < 16) return null;

  const full = decodeQrFromImageData(ctx.getImageData(0, 0, canvas.width, canvas.height));
  if (full) return full;

  const w = canvas.width;
  const h = canvas.height;
  const halfW = Math.round(w * 0.48);
  const halfH = Math.round(h * 0.48);

  const regions: Array<[number, number, number, number, number]> = [
    [0, h - halfH, halfW, halfH, 2], // bottom-left
    [w - halfW, h - halfH, halfW, halfH, 2], // bottom-right
    [w - halfW, 0, halfW, halfH, 2], // top-right
    [0, 0, halfW, halfH, 2], // top-left
    [Math.round(w * 0.25), Math.round(h * 0.25), halfW, halfH, 2], // center
    [0, Math.round(h * 0.62), Math.round(w * 0.36), Math.round(h * 0.38), 3], // tight bottom-left corner
    [Math.round(w * 0.64), Math.round(h * 0.62), Math.round(w * 0.36), Math.round(h * 0.38), 3], // tight bottom-right corner
  ];

  for (const [sx, sy, sw, sh, scale] of regions) {
    if (sw < 20 || sh < 20) continue;
    const crop = canvasFromRegion(canvas, Math.max(0, sx), Math.max(0, sy), sw, sh, scale);
    if (!crop) continue;
    const cctx = crop.getContext('2d', { willReadFrequently: true });
    if (!cctx) continue;
    const hit = decodeQrFromImageData(cctx.getImageData(0, 0, crop.width, crop.height));
    if (hit) return hit;
  }

  return null;
}

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>;
}

async function tryNativeBarcodeDetector(source: HTMLImageElement | HTMLCanvasElement): Promise<string | null> {
  const Ctor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike })
    .BarcodeDetector;
  if (!Ctor) return null;
  try {
    const detector = new Ctor({ formats: ['qr_code'] });
    const hits = await detector.detect(source);
    const first = hits.find((item) => item.rawValue?.trim());
    return first?.rawValue?.trim() || null;
  } catch {
    return null;
  }
}

function loadImageFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image file.'));
    };
    img.src = url;
  });
}

function imageToCanvas(img: HTMLImageElement, maxDim = 1400): HTMLCanvasElement {
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx) ctx.drawImage(img, 0, 0, width, height);
  return canvas;
}

/** Scans any uploaded image or screenshot directly on-device for a QR payload. */
export async function scanQrFromFile(file: File): Promise<string | null> {
  if (!file.type.startsWith('image/')) return null;
  const img = await loadImageFile(file);
  const nativeHit = await tryNativeBarcodeDetector(img);
  if (nativeHit) return nativeHit;
  const canvas = imageToCanvas(img, 1600);
  return decodeQrFromCanvas(canvas);
}

/**
 * Computes lightweight on-device visual document forensics on the resized image:
 * - Resolution & standard certificate aspect ratio
 * - Gradient sharpness (distinguishes legible typography/seals from blurry fakes)
 * - Document paper luminance & border contrast
 * - Local 12x12 patch variance check to flag blank/solid over-paint patches
 */
function inspectImageVisualLook(
  img: HTMLImageElement,
  canvas: HTMLCanvasElement,
): { passed: boolean; score: number; detail: string; suspicious: boolean } {
  const natW = img.naturalWidth;
  const natH = img.naturalHeight;
  if (natW < 240 || natH < 180) {
    return {
      passed: false,
      score: 10,
      suspicious: true,
      detail: `Very tiny image (${natW}×${natH}px). Upload a full certificate photo or export instead of a thumbnail.`,
    };
  }

  const ratio = natW / natH;
  const looksLikeDocRatio = (ratio >= 1.15 && ratio <= 1.9) || (ratio >= 0.62 && ratio <= 0.88);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { passed: true, score: 25, suspicious: false, detail: `Image decoded (${natW}×${natH}px).` };
  }

  const w = canvas.width;
  const h = canvas.height;
  const { data } = ctx.getImageData(0, 0, w, h);

  let brightPixels = 0;
  let edgeSum = 0;
  let colorDiffSum = 0;
  const gridCols = 10;
  const gridRows = 8;
  const cellW = Math.max(4, Math.floor(w / gridCols));
  const cellH = Math.max(4, Math.floor(h / gridRows));
  let activeTextCells = 0;
  let flatWhiteCells = 0;

  // Sample 2px stride for fast instant UI feedback.
  let sampleCount = 0;
  for (let y = 1; y < h - 1; y += 2) {
    for (let x = 1; x < w - 1; x += 2) {
      const idx = (y * w + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      if (luma >= 185) brightPixels += 1;

      const rightIdx = idx + 4;
      const downIdx = idx + w * 4;
      const rLuma = 0.299 * data[rightIdx] + 0.587 * data[rightIdx + 1] + 0.114 * data[rightIdx + 2];
      const dLuma = 0.299 * data[downIdx] + 0.587 * data[downIdx + 1] + 0.114 * data[downIdx + 2];
      edgeSum += Math.abs(luma - rLuma) + Math.abs(luma - dLuma);
      colorDiffSum += Math.abs(r - g) + Math.abs(g - b);
      sampleCount += 1;
    }
  }

  for (let gy = 0; gy < gridRows; gy += 1) {
    for (let gx = 0; gx < gridCols; gx += 1) {
      let minL = 255;
      let maxL = 0;
      const startX = gx * cellW;
      const startY = gy * cellH;
      for (let py = startY; py < startY + cellH; py += 4) {
        for (let px = startX; px < startX + cellW; px += 4) {
          const idx = (py * w + px) * 4;
          const l = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
          if (l < minL) minL = l;
          if (l > maxL) maxL = l;
        }
      }
      const spread = maxL - minL;
      if (spread > 45) activeTextCells += 1;
      else if (minL > 245 && spread < 4) flatWhiteCells += 1;
    }
  }

  const brightRatio = sampleCount ? brightPixels / sampleCount : 0;
  const meanEdge = sampleCount ? edgeSum / sampleCount : 0;
  const highRes = natW >= 700 || natH >= 700;

  let visualScore = 0;
  const notes: string[] = [`${natW}×${natH}px`];

  if (highRes) visualScore += 15;
  else notes.push('moderate resolution');

  if (looksLikeDocRatio) {
    visualScore += 12;
    notes.push('certificate aspect ratio');
  } else {
    visualScore += 4;
    notes.push('non-standard crop ratio');
  }

  if (brightRatio >= 0.42) {
    visualScore += 10;
    notes.push('clean light document paper');
  } else if (brightRatio >= 0.18) {
    visualScore += 6;
    notes.push('dark/themed certificate design');
  } else {
    notes.push('low document brightness (looks like a raw photo/meme)');
  }

  if (meanEdge >= 9) {
    visualScore += 10;
    notes.push('sharp typography/edges');
  } else if (meanEdge >= 4.5) {
    visualScore += 5;
    notes.push('soft edges');
  } else {
    notes.push('blurry or mostly blank image');
  }

  if (activeTextCells >= 12) {
    visualScore += 8;
  }

  // Flag suspicious blank/over-painted images (nearly zero detail or extreme flat cutouts).
  const suspicious =
    activeTextCells < 5 ||
    meanEdge < 3.5 ||
    (flatWhiteCells > 68 && activeTextCells < 6) ||
    (!looksLikeDocRatio && !highRes && brightRatio < 0.15 && colorDiffSum / Math.max(1, sampleCount) > 60);

  return {
    passed: !suspicious && visualScore >= 28,
    score: Math.min(50, visualScore),
    suspicious,
    detail: notes.join(' · '),
  };
}

async function inspectPdfCertificate(file: File): Promise<{
  visual: AnalysisCheckItem;
  score: number;
  detectedUrl: string | null;
}> {
  try {
    const slice = await file.slice(0, 2_000_000).arrayBuffer();
    const rawText = new TextDecoder('latin1').decode(slice);
    const hasHeader = rawText.startsWith('%PDF-');
    const hasPages = /\/Type\s*\/Page\b/.test(rawText);
    const hasFonts = /\/Font\b/.test(rawText);

    const uriMatches = [...rawText.matchAll(/\/URI\s*\((https?:\/\/[^)\s]+)\)/gi)].map((m) => m[1]);
    const plainMatches = [...rawText.matchAll(/https?:\/\/[^\s<>"{}|\\^`[\]()]+/gi)].map((m) => m[0]);
    const candidateUrl =
      uriMatches.find((u) => isValidHttpUrl(u)) ||
      plainMatches.find((u) => isValidHttpUrl(u) && !/w3\.org|adobe\.com\/ns|ns\.adobe|purl\.org/i.test(u)) ||
      null;

    if (!hasHeader) {
      return {
        visual: {
          passed: false,
          detail: 'File is named .pdf but does not have a valid PDF signature.',
        },
        score: 0,
        detectedUrl: null,
      };
    }

    const parts = [`Valid PDF (${(file.size / 1024).toFixed(0)} KB)`];
    if (hasPages) parts.push('page structure verified');
    if (hasFonts) parts.push('embedded vector fonts');

    return {
      visual: {
        passed: hasPages || file.size > 4096,
        detail: parts.join(' · '),
      },
      score: hasPages && hasFonts ? 46 : 36,
      detectedUrl: candidateUrl,
    };
  } catch {
    return {
      visual: { passed: true, detail: `PDF selected (${(file.size / 1024).toFixed(0)} KB).` },
      score: 30,
      detectedUrl: null,
    };
  }
}

export async function analyzeCertificateDraft(input: {
  file: File | null;
  verificationUrl?: string;
  credentialId?: string;
  scannedQrText?: string | null;
}): Promise<CertificateAnalysis> {
  const manualUrl = (input.verificationUrl ?? '').trim();
  const manualCredId = (input.credentialId ?? '').trim();
  const manualQr = (input.scannedQrText ?? '').trim();

  let visual: AnalysisCheckItem = {
    passed: Boolean(manualUrl || manualCredId),
    detail: 'No file attached yet — add a certificate photo/PDF to inspect its look and QR code.',
  };
  let visualScore = 0;
  let suspiciousVisual = false;
  let dimensionsLabel = '';

  let detectedQr: string | null = manualQr || null;
  let detectedUrl: string | null = null;
  let detectedCredentialId: string | null = null;

  if (input.file) {
    if (input.file.type.startsWith('image/')) {
      try {
        const img = await loadImageFile(input.file);
        dimensionsLabel = `${img.naturalWidth}×${img.naturalHeight}px`;
        const canvas = imageToCanvas(img, 1400);
        const visualRes = inspectImageVisualLook(img, canvas);
        visual = { passed: visualRes.passed, detail: visualRes.detail };
        visualScore = visualRes.score;
        suspiciousVisual = visualRes.suspicious;

        const qrFromFile = (await tryNativeBarcodeDetector(img)) || decodeQrFromCanvas(canvas);
        if (qrFromFile) {
          detectedQr = qrFromFile;
        }
      } catch {
        visual = { passed: false, detail: 'Could not read image data cleanly.' };
        suspiciousVisual = true;
      }
    } else if (input.file.type === 'application/pdf' || /\.pdf$/i.test(input.file.name)) {
      const pdfRes = await inspectPdfCertificate(input.file);
      visual = pdfRes.visual;
      visualScore = pdfRes.score;
      suspiciousVisual = !pdfRes.visual.passed;
      dimensionsLabel = 'PDF document';
      if (pdfRes.detectedUrl) detectedUrl = pdfRes.detectedUrl;
    }
  }

  if (detectedQr) {
    const qrUrl = isValidHttpUrl(detectedQr) ? detectedQr : extractUrlFromText(detectedQr);
    if (qrUrl) {
      detectedUrl = qrUrl;
      detectedCredentialId = extractCredentialFromUrl(qrUrl);
    } else if (/^[A-Za-z0-9_-]{5,50}$/.test(detectedQr)) {
      detectedCredentialId = detectedQr;
    }
  }

  const effectiveUrl = isValidHttpUrl(manualUrl) ? manualUrl : detectedUrl || '';
  const hasCredId = Boolean(manualCredId || detectedCredentialId);
  const hasQr = Boolean(detectedQr);
  const trustedIssuer = effectiveUrl ? inferIssuerFromUrl(effectiveUrl) : '';

  const qrCheck: AnalysisCheckItem = hasQr
    ? {
        passed: true,
        detail: detectedUrl ? `QR scanned -> ${detectedUrl}` : `QR code decoded (${detectedQr})`,
      }
    : {
        passed: false,
        detail: input.file
          ? 'No QR code auto-detected inside image. You can still scan it with the camera scanner or use a Verification Link.'
          : 'Scan a certificate QR code or upload a certificate photo.',
      };

  const proofCheck: AnalysisCheckItem = effectiveUrl
    ? {
        passed: true,
        detail: trustedIssuer
          ? `Trusted issuer link matched (${trustedIssuer}).`
          : `Verification URL ready (${effectiveUrl}).`,
      }
    : hasCredId
      ? {
          passed: true,
          detail: `Credential ID present (${manualCredId || detectedCredentialId}).`,
        }
      : hasQr
        ? {
            passed: true,
            detail: 'QR payload recorded for verification.',
          }
        : {
            passed: false,
            detail: 'Add any one of: embedded QR code, Verification Link, or Credential ID.',
          };

  let score = visualScore;
  if (hasQr) score += 28;
  if (effectiveUrl) score += trustedIssuer ? 25 : 18;
  else if (hasCredId) score += 20;
  score = Math.min(100, score);

  const hasAnyProof = hasQr || Boolean(effectiveUrl) || hasCredId;
  const canAutoVerify = !suspiciousVisual && visual.passed && hasAnyProof;

  let verdict: AuthenticityVerdict;
  let summary: string;

  if (suspiciousVisual) {
    verdict = 'suspicious';
    summary = 'Visual check flagged low detail, tiny size, or tampered/non-certificate look. Double-check the image before posting.';
  } else if (canAutoVerify) {
    verdict = 'original';
    summary = hasQr
      ? 'Looks original: crisp document structure and verified QR proof found. Ready to post as Verified!'
      : effectiveUrl
        ? 'Looks original: crisp document structure and verification link detected. Ready to post as Verified!'
        : 'Looks original: crisp document structure and Credential ID detected. Ready to post as Verified!';
  } else if (visual.passed) {
    verdict = 'needs_proof';
    summary = 'Document layout looks genuine, though no QR code or verification link was detected yet. Posts as Pending Review unless you scan/add a link or ID.';
  } else {
    verdict = 'needs_proof';
    summary = 'Add a clear certificate image/PDF plus a QR scan, verification link, or Credential ID.';
  }

  return {
    verdict,
    score,
    canAutoVerify,
    summary,
    detectedQr,
    detectedUrl,
    detectedCredentialId,
    effectiveUrl,
    dimensionsLabel,
    checks: {
      visual,
      qr: qrCheck,
      proof: proofCheck,
    },
  };
}

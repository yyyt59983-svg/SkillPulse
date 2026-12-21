export const MAX_IMAGE_UPLOAD_MB = 25;
const MAX_IMAGE_BYTES = MAX_IMAGE_UPLOAD_MB * 1024 * 1024;
const ALLOWED_IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i;

type ImageKind = 'avatar' | 'cover';

const DIMENSIONS: Record<ImageKind, { maxW: number; maxH: number; maxTargetBytes: number }> = {
  // Keep optimized payloads well under Starlette's 1 MB multipart field limit so both DP & cover persist safely across serverless containers.
  avatar: { maxW: 720, maxH: 720, maxTargetBytes: 420_000 },
  cover: { maxW: 1600, maxH: 720, maxTargetBytes: 620_000 },
};

function loadHtmlImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode that image file.'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

/**
 * Validate up to 25 MB and auto-optimize large photos in the browser so high-res
 * mobile/DSLR images upload reliably locally and stay well under Vercel's 4.5 MB limit.
 */
export async function prepareImageUpload(file: File, kind: ImageKind): Promise<File> {
  const isImageMime = file.type.startsWith('image/');
  const isImageExt = ALLOWED_IMAGE_EXT.test(file.name || '');
  if (!isImageMime && !isImageExt) {
    throw new Error('Choose an image file (PNG, JPG, WebP or GIF).');
  }
  if (file.size === 0) {
    throw new Error('The selected image file is empty.');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error(`Image is larger than ${MAX_IMAGE_UPLOAD_MB} MB.`);
  }

  const limits = DIMENSIONS[kind];
  // Preserve small animated GIFs or already-compact images untouched.
  if (file.type === 'image/gif' && file.size <= 3_000_000) {
    return file;
  }

  let img: HTMLImageElement;
  try {
    img = await loadHtmlImage(file);
  } catch {
    // If browser decoding fails for an exotic type, still allow <= 4 MB originals through to backend.
    if (file.size <= 4_000_000) return file;
    throw new Error('Could not process that image format. Try PNG, JPG or WebP.');
  }

  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) return file;

  const scale = Math.min(1, limits.maxW / srcW, limits.maxH / srcH);
  const needsResize = scale < 1;
  const needsCompress = file.size > limits.maxTargetBytes;
  if (!needsResize && !needsCompress) {
    return file;
  }

  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const outputMime = file.type === 'image/png' && file.size <= 2_500_000 ? 'image/webp' : 'image/jpeg';
  for (const quality of [0.88, 0.78, 0.68, 0.56]) {
    const blob = await canvasToBlob(canvas, outputMime, quality);
    if (!blob) continue;
    if (blob.size <= limits.maxTargetBytes || quality === 0.56) {
      const ext = outputMime === 'image/webp' ? '.webp' : '.jpg';
      const stem = (file.name || kind).replace(/\.[^.]+$/, '') || kind;
      return new File([blob], `${stem}${ext}`, { type: outputMime, lastModified: Date.now() });
    }
  }
  return file;
}

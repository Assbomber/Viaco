/** Photo formats the picker accepts (the API stores JPEG, PNG or WebP). */
export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
/** For the file input's `accept`: MIME types plus extensions, as some systems only match one. */
export const ACCEPT_ATTRIBUTE = [...ACCEPTED_IMAGE_TYPES, ".jpg", ".jpeg", ".png", ".webp"].join(",");
/** How the formats are named to people. */
export const ACCEPTED_FORMATS_LABEL = "JPG, JPEG, PNG or WebP";

/** Largest stored cover; the API enforces the same (upload.rules, 2 MiB). */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
/** Largest original photo we try to process (phone photos are 3–12 MB; we compress them). */
const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
/** Width and height of a trip cover: every place shows it in this frame (5:2). */
export const COVER_ASPECT = 5 / 2;
/** Widest stored cover; a photo is never enlarged beyond its own pixels. */
const MAX_COVER_WIDTH = 1600;
/** Encoder qualities tried in turn until the photo fits MAX_UPLOAD_BYTES. */
const QUALITIES = [0.9, 0.82, 0.74, 0.66];
/** If no quality fits, the photo is scaled down by this much and tried again. */
const SHRINK = 0.8;
const MIN_COVER_WIDTH = 480;
/** Zoom range of the cover editor (1 = the photo just fills, or just fits, the frame). */
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 2.5;

export class ImageError extends Error {}


const EXTENSION_TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** The file's image type: its MIME type, or from its extension when the system gives none. */
function imageType(file: File): string | null {
  if (ACCEPTED_IMAGE_TYPES.includes(file.type)) return file.type;
  if (file.type) return null;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_TYPES[ext] ?? null;
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** WebP where the browser can encode it (it returns PNG when it can't), else JPEG. */
async function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  const webp = await canvasToBlob(canvas, "image/webp", quality);
  if (webp?.type === "image/webp") return webp;
  return canvasToBlob(canvas, "image/jpeg", quality);
}

/** Human-readable size: "820 KB", "3.4 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A picked photo, decoded and ready to frame. Close `bitmap` when done. */
export interface CoverSource {
  bitmap: ImageBitmap;
  /** Object URL of the picked file, for the on-screen preview. Revoke when done. */
  url: string;
  name: string;
  bytes: number;
}

/** How the host framed the photo. */
export interface CoverAdjust {
  /** fill: the photo covers the frame (cropped). fit: the whole photo, on a blurred backdrop. */
  fit: "fill" | "fit";
  /** 1 to MAX_ZOOM, on top of the fill/fit size. */
  zoom: number;
  /** Offset of the photo's centre from the frame's centre, as fractions of the frame's width and height. */
  x: number;
  y: number;
}

export const DEFAULT_ADJUST: CoverAdjust = { fit: "fill", zoom: 1, x: 0, y: 0 };

/** The photo's size relative to the frame (1 = the frame's width / height). */
export function coverLayout(width: number, height: number, adjust: CoverAdjust) {
  const ratio = width / height / COVER_ASPECT;
  const base = adjust.fit === "fill" ? Math.max(1, ratio) : Math.min(1, ratio);
  const w = base * adjust.zoom;
  const h = (w * COVER_ASPECT * height) / width;
  return { w, h };
}

/** Keeps the photo where it can be moved to: in fill mode it never uncovers the frame. */
export function clampAdjust(width: number, height: number, adjust: CoverAdjust): CoverAdjust {
  const { w, h } = coverLayout(width, height, adjust);
  const maxX = Math.abs(w - 1) / 2;
  const maxY = Math.abs(h - 1) / 2;
  const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));
  return { ...adjust, x: clamp(adjust.x, maxX), y: clamp(adjust.y, maxY) };
}

/** Checks and decodes a picked photo (applies its EXIF rotation). */
export async function loadCoverSource(file: File): Promise<CoverSource> {
  if (!imageType(file)) throw new ImageError(`Choose a ${ACCEPTED_FORMATS_LABEL} photo.`);
  if (file.size > MAX_SOURCE_BYTES) {
    throw new ImageError(`That photo is too large to process. Choose one under ${formatBytes(MAX_SOURCE_BYTES)}.`);
  }
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { bitmap, url: URL.createObjectURL(file), name: file.name, bytes: file.size };
  } catch {
    throw new ImageError("Couldn't read that photo. Try another one.");
  }
}

/**
 * Renders the framed cover exactly as previewed and compresses it to at most
 * MAX_UPLOAD_BYTES (lower quality first, then smaller). Re-encoding drops all
 * metadata, including EXIF GPS, so a cover never reveals where it was taken.
 */
export async function renderCover(source: CoverSource, adjust: CoverAdjust): Promise<Blob> {
  const { bitmap } = source;
  const { w, h } = coverLayout(bitmap.width, bitmap.height, adjust);
  // Source pixels across the frame: the output never has more (no enlarging).
  let width = Math.round(Math.min(MAX_COVER_WIDTH, bitmap.width / w));

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ImageError("Couldn't process that photo in this browser.");

  for (;;) {
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, Math.round(width / COVER_ASPECT));
    const W = canvas.width;
    const H = canvas.height;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    if (adjust.fit === "fit") drawBlurredBackdrop(ctx, bitmap, W, H);
    const dw = w * W;
    const dh = h * H;
    ctx.drawImage(bitmap, W / 2 + adjust.x * W - dw / 2, H / 2 + adjust.y * H - dh / 2, dw, dh);

    for (const quality of QUALITIES) {
      const blob = await encode(canvas, quality);
      if (!blob) throw new ImageError("Couldn't process that photo in this browser.");
      if (blob.size <= MAX_UPLOAD_BYTES) return blob;
    }
    if (width * SHRINK < MIN_COVER_WIDTH) {
      throw new ImageError(`Couldn't get that photo under ${formatBytes(MAX_UPLOAD_BYTES)}. Try another one.`);
    }
    width = Math.round(width * SHRINK);
  }
}

/** Largest stored postcard; the API enforces the same (upload.rules, 1 MiB). */
export const MAX_POSTCARD_BYTES = 1024 * 1024;
/** Longest side of a stored postcard: sharp on a large screen, small on disk. */
const MAX_POSTCARD_EDGE = 1600;
/** Below about 0.7 photos visibly break up, so size drops before quality does further. */
const POSTCARD_QUALITIES = [0.82, 0.76, 0.7];
const MIN_POSTCARD_EDGE = 640;

/**
 * Resizes a photo (never enlarging it) and compresses it to at most
 * MAX_POSTCARD_BYTES. Re-encoding drops all metadata, including EXIF GPS.
 */
export async function renderPostcard(file: File): Promise<Blob> {
  const { bitmap, url } = await loadCoverSource(file);
  URL.revokeObjectURL(url);
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ImageError("Couldn't process that photo in this browser.");

    const longest = Math.max(bitmap.width, bitmap.height);
    for (let edge = Math.min(MAX_POSTCARD_EDGE, longest); ; edge = Math.round(edge * SHRINK)) {
      canvas.width = Math.max(1, Math.round((bitmap.width / longest) * edge));
      canvas.height = Math.max(1, Math.round((bitmap.height / longest) * edge));
      ctx.imageSmoothingQuality = "high";
      // JPEG has no transparency; without this a clear PNG would turn black.
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      for (const quality of POSTCARD_QUALITIES) {
        const blob = await encode(canvas, quality);
        if (!blob) throw new ImageError("Couldn't process that photo in this browser.");
        if (blob.size <= MAX_POSTCARD_BYTES) return blob;
      }
      if (edge * SHRINK < MIN_POSTCARD_EDGE) {
        throw new ImageError(`Couldn't get that photo under ${formatBytes(MAX_POSTCARD_BYTES)}. Try another one.`);
      }
    }
  } finally {
    bitmap.close();
  }
}

/**
 * Fit mode's backdrop: the photo covering the frame, blurred and darkened.
 * Blurred by drawing it tiny and scaling it back up, which every browser
 * supports (canvas `filter` is missing in Safari).
 */
function drawBlurredBackdrop(ctx: CanvasRenderingContext2D, bitmap: ImageBitmap, W: number, H: number) {
  const small = document.createElement("canvas");
  small.width = 40;
  small.height = Math.max(1, Math.round(40 / COVER_ASPECT));
  const sctx = small.getContext("2d");
  if (sctx) {
    const scale = Math.max(small.width / bitmap.width, small.height / bitmap.height);
    const sw = bitmap.width * scale;
    const sh = bitmap.height * scale;
    sctx.drawImage(bitmap, (small.width - sw) / 2, (small.height - sh) / 2, sw, sh);
    ctx.drawImage(small, 0, 0, W, H);
  }
  ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
  ctx.fillRect(0, 0, W, H);
}

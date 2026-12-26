/** Photo formats the picker accepts (the API stores JPEG, PNG or WebP). */
export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
/** For the file input's `accept`: MIME types plus extensions, as some systems only match one. */
export const ACCEPT_ATTRIBUTE = [...ACCEPTED_IMAGE_TYPES, ".jpg", ".jpeg", ".png", ".webp"].join(",");
/** How the formats are named to people. */
export const ACCEPTED_FORMATS_LABEL = "JPG, JPEG, PNG or WebP";

/** Largest stored cover; the API enforces the same (upload.rules, 1 MiB). */
export const MAX_UPLOAD_BYTES = 1024 * 1024;
/** Largest original photo we try to process (phone photos are 3–12 MB; we compress them). */
const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
/** Longest edge of the stored image: plenty for a cover. Smaller photos keep their size. */
const MAX_EDGE_PX = 2048;
/** Encoder qualities tried in turn until the photo fits MAX_UPLOAD_BYTES. */
const QUALITIES = [0.9, 0.82, 0.74, 0.66];
/** If no quality fits, the photo is scaled down by this much and tried again. */
const SHRINK = 0.8;
const MIN_EDGE_PX = 480;

export class ImageError extends Error {}

export interface PreparedImage {
  blob: Blob;
  /** Pixel size of the stored image. */
  width: number;
  height: number;
  /** Size of the picked file, to show how much it was compressed. */
  originalBytes: number;
}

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

/**
 * Prepares a photo for upload: re-encodes it (which drops all metadata,
 * including EXIF GPS location, so a cover never reveals exactly where it was
 * taken) and compresses it to at most MAX_UPLOAD_BYTES, lowering quality
 * first and then size. Photos are never enlarged: a small photo stays small.
 */
export async function prepareCoverImage(file: File): Promise<PreparedImage> {
  if (!imageType(file)) throw new ImageError(`Choose a ${ACCEPTED_FORMATS_LABEL} photo.`);
  if (file.size > MAX_SOURCE_BYTES) {
    throw new ImageError(`That photo is too large to process. Choose one under ${formatBytes(MAX_SOURCE_BYTES)}.`);
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ImageError("Couldn't read that photo. Try another one.");
  }

  try {
    let scale = Math.min(1, MAX_EDGE_PX / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ImageError("Couldn't process that photo in this browser.");

    for (;;) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      for (const quality of QUALITIES) {
        const blob = await encode(canvas, quality);
        if (!blob) throw new ImageError("Couldn't process that photo in this browser.");
        if (blob.size <= MAX_UPLOAD_BYTES) {
          return { blob, width: canvas.width, height: canvas.height, originalBytes: file.size };
        }
      }
      if (Math.max(canvas.width, canvas.height) * SHRINK < MIN_EDGE_PX) {
        throw new ImageError(`Couldn't get that photo under ${formatBytes(MAX_UPLOAD_BYTES)}. Try another one.`);
      }
      scale *= SHRINK;
    }
  } finally {
    bitmap.close();
  }
}

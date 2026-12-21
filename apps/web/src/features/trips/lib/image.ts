/** Photos the picker accepts (the API stores JPEG, PNG or WebP). */
export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

/** Largest original photo we try to process (phone photos are 3–12 MB). */
const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
/** Longest edge of the stored image: plenty for a cover, small to load. */
const MAX_EDGE_PX = 1600;
const QUALITY = 0.85;
/** API limit for trip covers (upload.rules). */
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export class ImageError extends Error {}

function canvasToBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, QUALITY));
}

/**
 * Resizes and re-encodes a photo before upload. Re-encoding drops all
 * metadata, including EXIF GPS location, so a cover photo never reveals
 * exactly where it was taken. WebP where the browser can encode it, else JPEG.
 */
export async function prepareCoverImage(file: File): Promise<Blob> {
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
    throw new ImageError("Choose a JPG, PNG or WebP photo.");
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new ImageError("That photo is too large. Choose one under 25 MB.");
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ImageError("Couldn't read that photo. Try another one.");
  }

  const scale = Math.min(1, MAX_EDGE_PX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ImageError("Couldn't process that photo in this browser.");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  // Browsers that can't encode WebP silently return PNG; fall back to JPEG instead.
  let blob = await canvasToBlob(canvas, "image/webp");
  if (!blob || blob.type !== "image/webp") blob = await canvasToBlob(canvas, "image/jpeg");
  if (!blob) throw new ImageError("Couldn't process that photo in this browser.");
  if (blob.size > MAX_UPLOAD_BYTES) throw new ImageError("That photo is still too large after resizing.");
  return blob;
}

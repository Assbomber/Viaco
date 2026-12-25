import { ApiError, apiFetch } from "@/lib/api/client";
import type { City, CreateTripRequest, PresignedUpload, Trip } from "./types";

/** Fired on `window` after a trip is published, so open maps can refresh. */
export const TRIP_PUBLISHED_EVENT = "viaco:trip-published";

/** Cities matching what the visitor typed, best match first (`GET /v1/cities?q=`). */
export async function searchCities(query: string, signal?: AbortSignal): Promise<City[]> {
  const params = new URLSearchParams({ q: query, limit: "8" });
  const res = await apiFetch<{ data: City[] }>(`/v1/cities?${params}`, { signal });
  return res.data;
}

/** Publishes a trip for the signed-in user (`POST /v1/trips`). */
export async function createTrip(body: CreateTripRequest): Promise<Trip> {
  const trip = await apiFetch<Trip>("/v1/trips", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    timeoutMs: 10_000,
  });
  window.dispatchEvent(new CustomEvent(TRIP_PUBLISHED_EVENT, { detail: trip }));
  return trip;
}

/**
 * Uploads a trip cover image: asks the API for a presigned URL, then PUTs the
 * file straight to object storage. Returns the key to send as cover_image_key.
 */
export async function uploadTripCover(file: Blob, signal?: AbortSignal): Promise<string> {
  const upload = await apiFetch<PresignedUpload>("/v1/uploads", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ purpose: "trip_cover", content_type: file.type, content_length: file.size }),
    signal,
  });

  let response: Response;
  try {
    response = await fetch(upload.upload_url, { method: upload.method, headers: upload.headers, body: file, signal });
  } catch (err) {
    throw new ApiError(`Upload failed: ${err instanceof Error ? err.message : String(err)}`, 0, "upload");
  }
  if (!response.ok) throw new ApiError(`Upload failed (${response.status})`, response.status, "upload");
  return upload.key;
}

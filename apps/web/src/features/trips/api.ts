import { ApiError, apiFetch } from "@/lib/api/client";
import type {
  City,
  CreateTripRequest,
  PresignedUpload,
  SearchCalendarParams,
  SearchCalendarResponse,
  SearchTripsParams,
  SearchTripsResponse,
  Trip,
  UpdateTripRequest,
} from "./types";

/** Fired on `window` after a trip is published or changed, so open maps and search views can refresh. */
export const TRIP_PUBLISHED_EVENT = "viaco:trip-published";

const PUBLISHED_AT_KEY = "viaco:published-at";
/** How long the browser may reuse a cached map response (API: max-age=15, stale-while-revalidate=60). */
const MAP_CACHE_WINDOW_MS = 90_000;

/**
 * True shortly after this browser published a trip: map reads should then
 * skip the HTTP cache, or a cached response could hide the new trip.
 */
export function publishedRecently(): boolean {
  try {
    const at = Number(sessionStorage.getItem(PUBLISHED_AT_KEY));
    return at > 0 && Date.now() - at < MAP_CACHE_WINDOW_MS;
  } catch {
    return false;
  }
}

function noteTripsChanged(trip: Trip): void {
  try {
    sessionStorage.setItem(PUBLISHED_AT_KEY, String(Date.now()));
  } catch {
    // Storage blocked: open maps still refresh through the event below.
  }
  window.dispatchEvent(new CustomEvent(TRIP_PUBLISHED_EVENT, { detail: trip }));
}

/** Cities matching what the visitor typed, best match first (`GET /v1/cities?q=`). */
export async function searchCities(query: string, signal?: AbortSignal): Promise<City[]> {
  const params = new URLSearchParams({ q: query, limit: "8" });
  const res = await apiFetch<{ data: City[] }>(`/v1/cities?${params}`, { signal });
  return res.data;
}

/** Matches published, bookable trips (`GET /v1/trips/search`). */
export async function searchTrips(
  params: SearchTripsParams,
  signal?: AbortSignal
): Promise<SearchTripsResponse> {
  const qs = new URLSearchParams();
  if (params.origin) qs.set("origin", params.origin);
  if (params.destination) qs.set("destination", params.destination);
  if (params.date) qs.set("date", params.date);
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.cursor) qs.set("cursor", params.cursor);
  return apiFetch<SearchTripsResponse>(`/v1/trips/search?${qs}`, { signal });
}

/** Pre-aggregated per-day bookable trip, traveler, and seat counts (`GET /v1/trips/calendar`). */
export async function getSearchCalendar(
  params: SearchCalendarParams,
  signal?: AbortSignal
): Promise<SearchCalendarResponse> {
  const qs = new URLSearchParams({ from: params.from, to: params.to });
  if (params.origin) qs.set("origin", params.origin);
  if (params.destination) qs.set("destination", params.destination);
  return apiFetch<SearchCalendarResponse>(`/v1/trips/calendar?${qs}`, {
    signal,
    cache: "no-store",
  });
}

/** Fetches one trip with its itinerary (`GET /v1/trips/:id`). */
export async function getTrip(id: string, signal?: AbortSignal): Promise<Trip> {
  return apiFetch<Trip>(`/v1/trips/${encodeURIComponent(id)}`, { signal });
}

/** Publishes a trip for the signed-in user (`POST /v1/trips`). */
export async function createTrip(body: CreateTripRequest): Promise<Trip> {
  const trip = await sendTrip("POST", "/v1/trips", body);
  noteTripsChanged(trip);
  return trip;
}

/** Edits one of the signed-in user's open trips (`PUT /v1/trips/:id`). */
export async function updateTrip(id: string, body: UpdateTripRequest): Promise<Trip> {
  const trip = await sendTrip("PUT", `/v1/trips/${encodeURIComponent(id)}`, body);
  noteTripsChanged(trip);
  return trip;
}

/** Cancels the signed-in host's trip for good (`DELETE /v1/trips/:id`). */
export async function cancelTrip(trip: Trip): Promise<void> {
  await apiFetch<void>(`/v1/trips/${encodeURIComponent(trip.id)}`, { method: "DELETE", credentials: "include", timeoutMs: 10_000 });
  noteTripsChanged(trip);
}

function sendTrip(method: "POST" | "PUT", path: string, body: CreateTripRequest): Promise<Trip> {
  return apiFetch<Trip>(path, {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    timeoutMs: 10_000,
  });
}

/** Uploads a trip cover image; returns the key to send as cover_image_key. */
export function uploadTripCover(file: Blob, signal?: AbortSignal): Promise<string> {
  return uploadImage(file, "trip_cover", signal);
}

/**
 * Asks the API for a presigned URL, then PUTs the file straight to object
 * storage. Returns the object's key.
 */
export async function uploadImage(file: Blob, purpose: "trip_cover" | "postcard", signal?: AbortSignal): Promise<string> {
  const upload = await apiFetch<PresignedUpload>("/v1/uploads", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ purpose, content_type: file.type, content_length: file.size }),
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

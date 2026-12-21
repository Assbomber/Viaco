/**
 * Minimal typed HTTP client for the Viaco Go API.
 *
 * In the browser every call goes through this app's `/api` proxy (the rewrite
 * in next.config.ts), so the HttpOnly session cookie is first-party and no
 * CORS is needed. On the server (rendering, `"use cache"`) there is no origin
 * to be relative to, so it calls the API directly at `API_ORIGIN`, falling
 * back to `NEXT_PUBLIC_API_URL` and then the local API.
 */

const BROWSER_API_BASE = "/api";
const DEFAULT_API_URL = "http://localhost:8080";
const DEFAULT_TIMEOUT_MS = 6000;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly path: string,
    /** Per-field messages from a 422 response, e.g. `{ open_seats: "must be between 1 and 50" }`. */
    readonly fields: Record<string, string> = {}
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Body of an API error response: `{"error": "...", "fields": {...}}`. */
interface ApiErrorBody {
  error?: string;
  fields?: Record<string, string>;
}

export function getApiBaseUrl(): string {
  if (typeof window !== "undefined") return BROWSER_API_BASE;
  const raw = process.env.API_ORIGIN?.trim() || process.env.NEXT_PUBLIC_API_URL?.trim() || DEFAULT_API_URL;
  return raw.replace(/\/+$/, "");
}

/** URL for a call to the API from wherever this code runs (fetch). */
export function apiUrl(path: string): string {
  return `${getApiBaseUrl()}${path}`;
}

/**
 * URL for a browser navigation to the API (links, redirects), through this
 * app's `/api` proxy. The same on the server and in the browser, so it is safe
 * to render into HTML (`href`) without a hydration mismatch.
 */
export function browserApiUrl(path: string): string {
  return `${BROWSER_API_BASE}${path}`;
}

interface ApiFetchOptions extends Omit<RequestInit, "signal"> {
  timeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * Calls the API and parses JSON. Throws `ApiError` on network failure,
 * timeout, or non-2xx status (`status` is 0 when the request never landed).
 * Returns `undefined` for 204 No Content.
 */
export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal, headers, ...init } = options;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

  let response: Response;
  try {
    response = await fetch(apiUrl(path), {
      ...init,
      headers: { Accept: "application/json", ...headers },
      signal: combinedSignal,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new ApiError(`Request failed: ${reason}`, 0, path);
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(body?.error || `API responded ${response.status}`, response.status, path, body?.fields ?? {});
  }
  if (response.status === 204) return undefined as T;

  return (await response.json()) as T;
}

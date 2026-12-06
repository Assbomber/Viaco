/**
 * Minimal typed HTTP client for the Viaco Go API.
 *
 * Base URL: `NEXT_PUBLIC_API_URL` (set in the repo-root `.env`), defaulting to
 * the local API. It is public because the browser calls the API directly
 * (auth uses an HttpOnly session cookie, so requests opt into credentials).
 */

const DEFAULT_API_URL = "http://localhost:8080";
const DEFAULT_TIMEOUT_MS = 6000;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly path: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function getApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL?.trim() || DEFAULT_API_URL;
  return raw.replace(/\/+$/, "");
}

/** Absolute URL for a path on the API, e.g. for full-page redirects. */
export function apiUrl(path: string): string {
  return `${getApiBaseUrl()}${path}`;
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
    throw new ApiError(`API responded ${response.status}`, response.status, path);
  }
  if (response.status === 204) return undefined as T;

  return (await response.json()) as T;
}

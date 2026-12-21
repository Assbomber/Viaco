import { ApiError, apiFetch, browserApiUrl } from "@/lib/api/client";
import type { AuthUser } from "./types";

/**
 * Auth is a server-side session in an HttpOnly cookie set by the Go API, so
 * every call opts into credentials. There is no separate signup: the first
 * Google sign-in creates the account.
 */

/** Full-page redirect target that starts Sign in with Google. */
export function getGoogleLoginUrl(): string {
  return browserApiUrl("/auth/google/login");
}

/** Current user, or `null` when signed out (401). Throws on other failures. */
export async function fetchCurrentUser(signal?: AbortSignal): Promise<AuthUser | null> {
  try {
    return await apiFetch<AuthUser>("/auth/me", { credentials: "include", signal });
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

/** Revokes the session server-side and clears the cookie. */
export async function logout(): Promise<void> {
  await apiFetch<void>("/auth/logout", { method: "POST", credentials: "include" });
}

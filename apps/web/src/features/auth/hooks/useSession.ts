"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchCurrentUser, logout } from "../api";
import type { AuthUser } from "../types";

export type SessionState =
  | { status: "loading"; user: null }
  | { status: "authenticated"; user: AuthUser }
  | { status: "anonymous"; user: null };

/** Fired on `window` after signing out, so every part of the page forgets the user. */
const SIGNED_OUT_EVENT = "viaco:signed-out";

/**
 * Loads the signed-in user once on mount. If the API is unreachable the
 * visitor is treated as signed out, so the page never blocks on auth.
 */
export function useSession() {
  const [session, setSession] = useState<SessionState>({ status: "loading", user: null });
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchCurrentUser(controller.signal)
      .then((user) =>
        setSession(user ? { status: "authenticated", user } : { status: "anonymous", user: null })
      )
      .catch(() => {
        if (!controller.signal.aborted) setSession({ status: "anonymous", user: null });
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const forget = () => setSession({ status: "anonymous", user: null });
    window.addEventListener(SIGNED_OUT_EVENT, forget);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, forget);
  }, []);

  const signOut = useCallback(async () => {
    setSigningOut(true);
    try {
      await logout();
      window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    } finally {
      setSigningOut(false);
    }
  }, []);

  return { ...session, signingOut, signOut };
}

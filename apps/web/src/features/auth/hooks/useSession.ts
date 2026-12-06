"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchCurrentUser, logout } from "../api";
import type { AuthUser } from "../types";

export type SessionState =
  | { status: "loading"; user: null }
  | { status: "authenticated"; user: AuthUser }
  | { status: "anonymous"; user: null };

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

  const signOut = useCallback(async () => {
    setSigningOut(true);
    try {
      await logout();
      setSession({ status: "anonymous", user: null });
    } finally {
      setSigningOut(false);
    }
  }, []);

  return { ...session, signingOut, signOut };
}

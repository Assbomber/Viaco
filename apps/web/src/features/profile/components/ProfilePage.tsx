"use client";

import { useEffect, useState } from "react";
import { LoginDialog } from "@/features/auth/components/LoginDialog";
import { useSession } from "@/features/auth/hooks/useSession";
import { ApiError } from "@/lib/api/client";
import { getProfile } from "../api";
import type { Profile } from "../types";
import { Backdrop } from "./Backdrop";
import { ProfileView } from "./ProfileView";

/** A traveler's profile: their own when `userId` is null, else the public one. */
export function ProfilePage({ userId }: { userId: string | null }) {
  const own = userId === null;
  const session = useSession();
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ key: string | null; profile?: Profile; error?: string }>({ key: null });
  const [loginOpen, setLoginOpen] = useState(false);
  const signedOut = own && session.status === "anonymous";
  const key = userId ?? "me";

  useEffect(() => {
    if (own && session.status !== "authenticated") return;
    const controller = new AbortController();
    getProfile(userId, controller.signal)
      .then((profile) => setResult({ key, profile }))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setResult({ key, error: err instanceof ApiError ? err.message : "Couldn't load this profile." });
      });
    return () => controller.abort();
  }, [own, userId, key, session.status, version]);

  // A reload after saving keeps the current profile on screen.
  const current = result.key === key && !signedOut ? result : null;

  return (
    <div className="surface-flat mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <Backdrop />
      {signedOut ? (
        <div className="rounded-3xl border-2 border-dashed border-line p-10 text-center">
          <h1 className="font-display text-xl font-bold text-fg">Log in to open your passport</h1>
          <button type="button" onClick={() => setLoginOpen(true)} className="btn btn-primary mt-4 px-5 py-2.5 text-sm font-bold">
            Log in or sign up
          </button>
        </div>
      ) : current?.profile ? (
        <ProfileView profile={current.profile} own={own} reload={() => setVersion((v) => v + 1)} />
      ) : current?.error ? (
        <p role="alert" className="rounded-3xl border border-line p-6 text-sm text-danger">
          {current.error}
        </p>
      ) : (
        <div aria-busy="true" aria-label="Loading profile" className="space-y-6">
          <div className="h-80 animate-pulse rounded-3xl bg-tint/[0.05]" />
          <div className="h-24 animate-pulse rounded-2xl bg-tint/[0.05]" />
        </div>
      )}
      <LoginDialog open={loginOpen} onClose={() => setLoginOpen(false)} />
    </div>
  );
}

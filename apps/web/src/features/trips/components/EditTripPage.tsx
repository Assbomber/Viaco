"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { LoginDialog } from "@/features/auth/components/LoginDialog";
import { useSession } from "@/features/auth/hooks/useSession";
import { getTrip } from "../api";
import type { Trip } from "../types";
import { HostRouteForm } from "./HostRouteForm";

/** Why the trip can't be edited by this visitor, or null if it can. */
function refusal(trip: Trip, userId: string | null): string | null {
  if (userId !== trip.host.id) return "Only the host can edit this trip.";
  if (trip.status !== "published" || Date.parse(trip.closes_at) <= Date.now()) {
    return "This trip has ended or was cancelled, so it can't be edited.";
  }
  return null;
}

/** The /trips/[id]/edit page: the host form, filled with the trip. */
export function EditTripPage() {
  const { id } = useParams<{ id: string }>();
  const session = useSession();
  const [loginOpen, setLoginOpen] = useState(false);
  const [loaded, setLoaded] = useState<{ id: string; trip: Trip | null; blocked: string | null } | null>(null);
  const userId = session.status === "authenticated" ? session.user.id : null;
  const ready = session.status !== "loading";

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    getTrip(id, controller.signal)
      .then((trip) => setLoaded({ id, trip, blocked: refusal(trip, userId) }))
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ id, trip: null, blocked: "Couldn't load this trip." });
      });
    return () => controller.abort();
  }, [id, ready, userId]);

  const current = loaded?.id === id ? loaded : null;

  return (
    <div className="surface-flat mx-auto w-full max-w-6xl px-4 pt-5 pb-32 sm:px-6 lg:px-8 lg:pb-16">
      <Link href={`/trips/${id}`} className="text-xs text-fg-muted hover:text-fg">
        ← Back to the trip
      </Link>
      <h1 className="mt-4 mb-6 font-display text-2xl font-bold tracking-tight text-fg sm:text-3xl">Edit your route</h1>

      {!current ? (
        <div className="h-80 animate-pulse rounded-2xl bg-tint/[0.05]" aria-busy="true" aria-label="Loading" />
      ) : current.trip && !current.blocked ? (
        <HostRouteForm
          key={current.trip.updated_at}
          trip={current.trip}
          onUnauthorized={() => setLoginOpen(true)}
          // Forget this copy, so that coming back loads the saved trip.
          onPublished={() => setLoaded(null)}
        />
      ) : (
        <p role="alert" className="rounded-2xl border border-line bg-raised p-6 text-sm text-fg-muted">
          {current.blocked}
        </p>
      )}
      <LoginDialog open={loginOpen} onClose={() => setLoginOpen(false)} />
    </div>
  );
}

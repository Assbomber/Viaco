"use client";

import Link from "next/link";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { refreshHomeAfterPublish } from "@/features/home/api/refreshHome";
import { ApiError } from "@/lib/api/client";
import { cancelTrip } from "../api";
import type { Trip } from "../types";

interface HostControlsProps {
  trip: Trip;
  onCancelled: () => void;
}

/** The host's actions on an open trip: edit it, or cancel it after confirming. */
export function HostControls({ trip, onCancelled }: HostControlsProps) {
  const [confirming, setConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const joined = trip.seats_filled;

  const confirm = async () => {
    setCancelling(true);
    setError(null);
    try {
      await cancelTrip(trip);
      await refreshHomeAfterPublish().catch(() => undefined);
      setConfirming(false);
      onCancelled();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't cancel the trip. Try again.");
    } finally {
      setCancelling(false);
    }
  };

  return (
    <section aria-label="Manage trip" className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-500/25 bg-amber-500/10 p-4">
      <p className="mr-auto text-sm font-semibold text-fg">Manage your trip</p>
      <Link href={`/trips/${trip.id}/edit`} className="btn btn-secondary px-4 py-2 text-sm">
        Edit trip
      </Link>
      <button type="button" onClick={() => setConfirming(true)} className="btn btn-secondary px-4 py-2 text-sm text-danger">
        Cancel trip
      </button>

      <Modal
        open={confirming}
        onClose={() => setConfirming(false)}
        size="sm"
        title="Cancel this trip?"
        description={`${trip.origin.name} → ${trip.destination.name}`}
        footer={
          <>
            <button type="button" onClick={() => setConfirming(false)} className="btn btn-secondary px-4 py-2.5 text-sm">
              Keep trip
            </button>
            <button type="button" disabled={cancelling} onClick={() => void confirm()} className="btn btn-primary px-4 py-2.5 text-sm font-bold">
              {cancelling ? "Cancelling…" : "Cancel trip"}
            </button>
          </>
        }
      >
        <p className="text-sm text-fg-secondary">
          This can&apos;t be undone. The route leaves the map and search, and the chat closes
          {joined > 0 ? ` for you and ${joined} ${joined === 1 ? "traveler" : "travelers"} who joined` : ""}.
        </p>
        {error ? (
          <p role="alert" className="mt-3 text-xs text-danger">
            {error}
          </p>
        ) : null}
      </Modal>
    </section>
  );
}

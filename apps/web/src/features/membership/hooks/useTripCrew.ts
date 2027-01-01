"use client";

import { useCallback, useState } from "react";
import { useLiveResource } from "@/features/chat/hooks/useLiveResource";
import { ApiError } from "@/lib/api/client";
import { getTripCrew } from "../api";

/**
 * The viewer's place on a trip, and the crew and requests they may see. Pass a
 * null userId when signed out or when the trip is closed. `run` performs a
 * change, reloads, and reports failures through `onError`.
 */
export function useTripCrew(tripId: string, userId: string | null, onChanged: () => void, onError: (message: string) => void) {
  const { data, failed, reload } = useLiveResource(
    userId ? `${userId}:${tripId}` : null,
    (signal) => getTripCrew(tripId, signal),
    (signal) => signal.type === "resync" || (signal.type === "membership" && signal.trip_id === tripId)
  );
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    reload();
    onChanged();
  }, [reload, onChanged]);

  const run = useCallback(
    async (change: () => Promise<void>) => {
      setBusy(true);
      try {
        await change();
      } catch (err) {
        onError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
      } finally {
        setBusy(false);
        refresh();
      }
    },
    [refresh, onError]
  );

  return { crew: data, failed, busy, refresh, run };
}

export type TripCrewState = ReturnType<typeof useTripCrew>;

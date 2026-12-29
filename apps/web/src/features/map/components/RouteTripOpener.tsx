"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { fetchLegTrips } from "../api/fetchMapRoutes";
import { useMapStore } from "../store/useMapStore";

/**
 * Opens the trip behind a clicked map line. Each corridor is drawn as one
 * line per trip, in the order GET /v1/map/legs lists them, so line k opens
 * trip k. If the list changed since the map loaded (a trip was cancelled, say),
 * the first trip on the route opens instead; when none is left, the map is
 * reloaded so the stale line goes away. A multi-stop highlight (one trip, its
 * id known) opens directly. Renders nothing.
 */
export function RouteTripOpener() {
  const router = useRouter();
  const routeClick = useMapStore((s) => s.routeClick);
  const tripToOpen = useMapStore((s) => s.tripToOpen);

  // A multi-stop highlight names its trip directly.
  useEffect(() => {
    if (!tripToOpen) return;
    useMapStore.getState().clearTripToOpen();
    router.push(`/trips/${tripToOpen.tripId}`);
  }, [tripToOpen, router]);

  useEffect(() => {
    if (!routeClick) return;
    const { route, tripIndex } = routeClick;
    const { dateWindowDays, clearRouteClick, showToast, loadRoutes } = useMapStore.getState();
    const controller = new AbortController();

    fetchLegTrips(route.fromId, route.toId, dateWindowDays, controller.signal)
      .then((trips) => {
        const trip = trips[tripIndex] ?? trips[0];
        if (trip) router.push(`/trips/${trip.trip_id}`);
        else {
          // The line was out of date: say so, and redraw the map without it.
          showToast(`No trips on ${route.fromName} → ${route.toName} any more`);
          void loadRoutes({ fresh: true });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) showToast("Couldn't open that trip. Try again.");
      })
      .finally(() => {
        if (!controller.signal.aborted) clearRouteClick();
      });

    return () => controller.abort();
  }, [routeClick, router]);

  return null;
}

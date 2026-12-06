"use client";

import { useEffect, useState } from "react";
import { isHomeLiveDataEnabled } from "../api/config";
import { fetchLiveStats } from "../api/fetchLiveStats";
import type { LiveStats } from "../types";

const POLL_INTERVAL_MS = 15_000;
const SIMULATION_INTERVAL_MS = 3_500;

export type LiveStatsSource = "api" | "simulated";

/**
 * Keeps the homepage counters alive.
 *
 * - Live data enabled → polls `GET /v1/stats/live` every 15s while the tab is
 *   visible; on failure it keeps the last good value.
 * - Not enabled yet → nudges the server snapshot with small random drift so the
 *   "now moving" band behaves like it will in production. Remove the
 *   simulation branch once the endpoint is live.
 */
export function useLiveStats(initial: LiveStats): {
  stats: LiveStats;
  source: LiveStatsSource;
} {
  const [stats, setStats] = useState<LiveStats>(initial);
  const source: LiveStatsSource = isHomeLiveDataEnabled() ? "api" : "simulated";

  useEffect(() => {
    if (source === "api") {
      let controller: AbortController | null = null;

      const poll = async () => {
        if (document.visibilityState !== "visible") return;
        controller?.abort();
        controller = new AbortController();
        try {
          setStats(await fetchLiveStats(controller.signal));
        } catch {
          // Keep showing the last good numbers; the next poll retries.
        }
      };

      const interval = window.setInterval(poll, POLL_INTERVAL_MS);
      document.addEventListener("visibilitychange", poll);
      return () => {
        window.clearInterval(interval);
        document.removeEventListener("visibilitychange", poll);
        controller?.abort();
      };
    }

    const drift = (spread: number, bias = 0) =>
      Math.round((Math.random() - 0.5 + bias) * spread);

    const interval = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      setStats((prev) => ({
        tripsLive: Math.max(0, prev.tripsLive + drift(6, 0.15)),
        travelersMoving: Math.max(0, prev.travelersMoving + drift(18, 0.2)),
        openSeats: Math.max(0, prev.openSeats + drift(8)),
        citiesConnected: prev.citiesConnected + (Math.random() < 0.06 ? 1 : 0),
        updatedAt: new Date().toISOString(),
      }));
    }, SIMULATION_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [source]);

  return { stats, source };
}

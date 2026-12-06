"use client";

import { createContext, use, type ReactNode } from "react";
import { useLiveStats, type LiveStatsSource } from "../hooks/useLiveStats";
import type { LiveStats } from "../types";

interface LiveStatsContextValue {
  stats: LiveStats;
  /** Values at page load, used for "+N since you arrived" deltas. */
  baseline: LiveStats;
  source: LiveStatsSource;
}

const LiveStatsContext = createContext<LiveStatsContextValue | null>(null);

/** One polling loop shared by every live counter on the page. */
export function LiveStatsProvider({
  initial,
  children,
}: {
  initial: LiveStats;
  children: ReactNode;
}) {
  const { stats, source } = useLiveStats(initial);
  return (
    <LiveStatsContext value={{ stats, baseline: initial, source }}>{children}</LiveStatsContext>
  );
}

export function useLiveStatsContext(): LiveStatsContextValue {
  const ctx = use(LiveStatsContext);
  if (!ctx) throw new Error("useLiveStatsContext must be used inside <LiveStatsProvider>");
  return ctx;
}

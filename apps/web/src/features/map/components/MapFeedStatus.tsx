"use client";

import { useMapStore } from "../store/useMapStore";

/**
 * Explains an empty or stale map: loading, the API being unreachable (with
 * retry), or no trips departing in the selected window. Renders nothing when
 * live routes are showing normally.
 */
export function MapFeedStatus({ className = "" }: { className?: string }) {
  const status = useMapStore((s) => s.feedStatus);
  const routeCount = useMapStore((s) => s.routes.length);
  const days = useMapStore((s) => s.dateWindowDays);
  const loadRoutes = useMapStore((s) => s.loadRoutes);

  let dot = "bg-emerald-400 animate-pulse";
  let message: string;
  let canRetry = false;

  if (status === "error") {
    dot = "bg-amber-400";
    message = routeCount > 0 ? "Live updates paused, showing the last routes" : "Couldn't load live routes";
    canRetry = true;
  } else if (status === "loading" && routeCount === 0) {
    message = "Loading live routes…";
  } else if (status === "ready" && routeCount === 0) {
    dot = "bg-slate-500";
    message = `No trips departing in the next ${days} days yet`;
  } else {
    return null;
  }

  return (
    <div
      role="status"
      className={`pointer-events-auto flex items-center gap-2 rounded-full border border-white/[0.08] bg-obsidian-900/85 px-3.5 py-1.5 text-[11px] text-slate-300 shadow-lg backdrop-blur-md ${className}`}
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
      <span>{message}</span>
      {canRetry ? (
        <button
          type="button"
          onClick={() => void loadRoutes()}
          className="cursor-pointer rounded-full px-1.5 font-semibold text-emerald-300 transition-colors hover:text-emerald-200"
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}

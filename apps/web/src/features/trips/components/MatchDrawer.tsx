"use client";

import { useEffect } from "react";
import { formatMinorUnits } from "../lib/money";
import { formatShortDate } from "../lib/tripDates";
import type { SearchMode, TripMatch } from "../types";

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("") || "?";
}

interface MatchDrawerProps {
  open: boolean;
  title: string;
  dateLabel: string;
  mode: SearchMode | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  matches: TripMatch[];
  totalMatches: number;
  hasMore: boolean;
  onLoadMore: () => void;
  onClose: () => void;
  onSelectTrip: (tripId: string) => void;
  onHostRoute: () => void;
  fromLabel: string;
  toLabel: string;
}

const TIER_STYLES = {
  emerald: {
    hover: "hover:border-emerald-500/50",
    badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    avatar: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
  },
  amber: {
    hover: "hover:border-amber-500/50",
    badge: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    avatar: "bg-amber-500/20 text-amber-300 border-amber-500/30",
  },
  violet: {
    hover: "hover:border-violet-500/50",
    badge: "bg-violet-500/15 text-violet-300 border-violet-500/30",
    avatar: "bg-violet-500/20 text-violet-300 border-violet-500/30",
  },
} as const;

function DrawerCard({
  match,
  color,
  onClick,
}: {
  match: TripMatch;
  color: keyof typeof TIER_STYLES;
  onClick: () => void;
}) {
  const s = TIER_STYLES[color];
  const stopsTrail =
    match.stops.length > 2 ? match.stops.map((st) => st.city.name).join(" → ") : null;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full cursor-pointer space-y-2.5 rounded-xl border border-white/[0.08] bg-[#0E1525] p-3.5 text-left transition-all ${s.hover}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${s.avatar}`}
          >
            {initials(match.host.name)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white">
              <span className="truncate">
                {match.origin.name} → {match.destination.name}
              </span>
              <span className="text-[10px] font-semibold text-emerald-400">✓</span>
            </div>
            <div className="truncate text-[11px] text-slate-400">
              {match.host.name} · {formatShortDate(match.departure_date)} – {formatShortDate(match.end_date)}
            </div>
          </div>
        </div>
        <span className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${s.badge}`}>
          {formatMinorUnits(match.cost_per_seat_minor, match.currency)}
        </span>
      </div>

      {stopsTrail ? (
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-300/90">
          {stopsTrail}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-1.5">
          {match.join_at ? (
            <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-slate-200">
              Join: {match.join_at.city.name} ({formatShortDate(match.join_at.date)})
            </span>
          ) : null}
          {match.leave_at ? (
            <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-slate-200">
              Leave: {match.leave_at.city.name} ({formatShortDate(match.leave_at.date)})
            </span>
          ) : null}
        </div>
        <span className="font-mono-num shrink-0 text-emerald-300">
          {match.seats_available}/{match.open_seats} seats
        </span>
      </div>
    </button>
  );
}

/**
 * Right slide-over 3-Tier Live Match Drawer matching the POC (`index.html`).
 */
export function MatchDrawer({
  open,
  title,
  dateLabel,
  mode,
  loading,
  loadingMore,
  error,
  matches,
  totalMatches,
  hasMore,
  onLoadMore,
  onClose,
  onSelectTrip,
  onHostRoute,
  fromLabel,
  toLabel,
}: MatchDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const exact = matches.filter((m) => m.match_type === "exact");
  const overlap = matches.filter((m) => m.match_type === "overlap");
  const convergence = matches.filter((m) => m.match_type === "convergence");

  return (
    <>
      {open ? (
        <div
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px] transition-opacity"
          aria-hidden
        />
      ) : null}

      <aside
        aria-label="3-Tier Live Match results"
        className={`fixed top-0 right-0 z-50 flex h-full w-full max-w-md flex-col border-l border-white/[0.09] bg-[#0A101D] shadow-2xl transition-transform duration-300 ${
          open ? "translate-x-0" : "pointer-events-none translate-x-full"
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.07] bg-[#070B14]/90 p-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                3-Tier Live Match
              </span>
              <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                {dateLabel}
              </span>
            </div>
            <h2 className="mt-0.5 truncate font-display text-lg font-bold text-white">{title}</h2>
            {!loading && !error ? (
              <p className="mt-0.5 text-[11px] text-slate-400">
                {totalMatches} {totalMatches === 1 ? "match" : "matches"}
                {mode ? ` · ${mode.replace("_", " ")}` : ""}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close match drawer"
            className="cursor-pointer rounded-xl p-2 text-slate-400 transition-colors hover:bg-white/[0.07] hover:text-white"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {loading ? (
            <div className="space-y-3" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded-xl border border-white/[0.06] bg-white/[0.03]" />
              ))}
            </div>
          ) : error ? (
            <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
              {error}
            </div>
          ) : (
            <>
              {/* Tier 1: Exact */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#10B981]" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                      Tier 1 · Exact Route
                    </h3>
                  </div>
                  <span className="text-xs font-bold text-slate-300">{exact.length} found</span>
                </div>
                {exact.length === 0 ? (
                  <div className="space-y-2 rounded-xl border border-dashed border-slate-700 bg-slate-900/60 p-4 text-center">
                    <p className="text-xs font-semibold text-white">
                      No exact {fromLabel || "origin"} → {toLabel || "destination"} route
                      {dateLabel !== "Any date" ? ` on ${dateLabel}` : ""} yet
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Viaco automatically pulled{" "}
                      <strong className="text-amber-400">{overlap.length} overlapping</strong> &amp;{" "}
                      <strong className="text-violet-400">{convergence.length} destination</strong> matches below.
                    </p>
                    <button
                      type="button"
                      onClick={onHostRoute}
                      className="mt-1 cursor-pointer rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25"
                    >
                      + Be the first to host this route
                    </button>
                  </div>
                ) : (
                  exact.map((m) => (
                    <DrawerCard key={m.id} match={m} color="emerald" onClick={() => onSelectTrip(m.id)} />
                  ))
                )}
              </section>

              {/* Tier 2: Overlapping */}
              <section className="space-y-2.5 border-t border-white/[0.06] pt-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400 shadow-[0_0_8px_#F59E0B]" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400">
                      Tier 2 · Overlapping Corridor
                    </h3>
                  </div>
                  <span className="text-xs font-bold text-slate-300">{overlap.length} found</span>
                </div>
                {overlap.length === 0 ? (
                  <p className="text-xs italic text-slate-500">
                    No multi-stop corridors overlapping this window right now.
                  </p>
                ) : (
                  overlap.map((m) => (
                    <DrawerCard key={m.id} match={m} color="amber" onClick={() => onSelectTrip(m.id)} />
                  ))
                )}
              </section>

              {/* Tier 3: Destination Convergence */}
              <section className="space-y-2.5 border-t border-white/[0.06] pt-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-violet-400 shadow-[0_0_8px_#8B5CF6]" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-violet-400">
                      Tier 3 · Destination Convergence
                    </h3>
                  </div>
                  <span className="text-xs font-bold text-slate-300">{convergence.length} found</span>
                </div>
                {convergence.length === 0 ? (
                  <p className="text-xs italic text-slate-500">
                    No other travelers converging on {toLabel || "this destination"} in this window yet.
                  </p>
                ) : (
                  convergence.map((m) => (
                    <DrawerCard key={m.id} match={m} color="violet" onClick={() => onSelectTrip(m.id)} />
                  ))
                )}
              </section>

              {hasMore ? (
                <button
                  type="button"
                  onClick={onLoadMore}
                  disabled={loadingMore}
                  className="w-full cursor-pointer rounded-xl border border-white/[0.1] bg-obsidian-800 py-2.5 text-xs font-semibold text-white transition-colors hover:border-emerald-500/40 disabled:opacity-60"
                >
                  {loadingMore ? "Loading more…" : `Load more (${matches.length} of ${totalMatches})`}
                </button>
              ) : null}
            </>
          )}
        </div>

        {/* Footer CTA */}
        <div className="flex items-center justify-between gap-3 border-t border-white/[0.07] bg-[#070B14]/90 p-4">
          <span className="text-xs text-slate-400">Don&apos;t see your exact timing?</span>
          <button
            type="button"
            onClick={onHostRoute}
            className="cursor-pointer rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition-all hover:bg-emerald-400"
          >
            + Host This Route
          </button>
        </div>
      </aside>
    </>
  );
}

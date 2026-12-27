"use client";

import { formatMinorUnits } from "../lib/money";
import { formatShortDate } from "../lib/tripDates";
import type { MatchType, TripMatch } from "../types";

function initials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

const TIER_META: Record<
  MatchType,
  {
    label: string;
    dot: string;
    badge: string;
    borderHover: string;
    borderActive: string;
    avatar: string;
    gradient: string;
  }
> = {
  exact: {
    label: "Exact",
    dot: "bg-emerald-400",
    badge: "border-emerald-500/35 bg-emerald-500/15 text-accent-soft",
    borderHover: "hover:border-emerald-500/45",
    borderActive: "border-emerald-400/70 ring-1 ring-emerald-400/30 bg-raised",
    avatar: "border-emerald-500/30 bg-emerald-500/20 text-accent-soft",
    gradient: "from-emerald-500/20 via-teal-500/10 to-canvas",
  },
  overlap: {
    label: "Overlap",
    dot: "bg-amber-400",
    badge: "border-amber-500/35 bg-amber-500/15 text-warning",
    borderHover: "hover:border-amber-500/45",
    borderActive: "border-amber-400/70 ring-1 ring-amber-400/30 bg-raised",
    avatar: "border-amber-500/30 bg-amber-500/20 text-warning",
    gradient: "from-amber-500/20 via-orange-500/10 to-canvas",
  },
  convergence: {
    label: "Convergence",
    dot: "bg-violet-400",
    badge: "border-violet-500/35 bg-violet-500/15 text-highlight",
    borderHover: "hover:border-violet-500/45",
    borderActive: "border-violet-400/70 ring-1 ring-violet-400/30 bg-raised",
    avatar: "border-violet-500/30 bg-violet-500/20 text-highlight",
    gradient: "from-violet-500/20 via-indigo-500/10 to-canvas",
  },
};

interface SearchResultCardProps {
  match: TripMatch;
  highlighted?: boolean;
  compact?: boolean;
  onSelect: (tripId: string) => void;
  onHover?: (tripId: string | null) => void;
}

export function SearchResultCard({
  match,
  highlighted = false,
  compact = false,
  onSelect,
  onHover,
}: SearchResultCardProps) {
  const tier = TIER_META[match.match_type];
  const seatsFillPct =
    match.open_seats > 0
      ? Math.round(((match.open_seats - match.seats_available) / match.open_seats) * 100)
      : 0;

  return (
    <article
      onMouseEnter={() => onHover?.(match.id)}
      onMouseLeave={() => onHover?.(null)}
      onFocus={() => onHover?.(match.id)}
      onBlur={() => onHover?.(null)}
      className={`group relative overflow-hidden rounded-2xl border transition-all ${
        highlighted
          ? tier.borderActive
          : `border-tint/[0.08] bg-surface/90 ${tier.borderHover} hover:bg-raised`
      }`}
    >
      <button
        type="button"
        onClick={() => onSelect(match.id)}
        className={`flex w-full cursor-pointer flex-col text-left sm:flex-row ${
          compact ? "gap-3.5 p-3.5" : "gap-4 p-4"
        }`}
      >
        {/* Cover image or stylized route fallback */}
        <div
          className={`relative shrink-0 overflow-hidden rounded-xl border border-tint/[0.08] bg-sunken ${
            compact ? "h-32 w-full sm:h-auto sm:w-36" : "h-40 w-full sm:h-auto sm:w-48"
          }`}
        >
          {match.cover_image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={match.cover_image_url}
              alt={`${match.origin.name} to ${match.destination.name}`}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <div
              className={`flex h-full min-h-[112px] w-full flex-col justify-between bg-gradient-to-br p-3 ${tier.gradient}`}
            >
              <span className="text-[10px] font-semibold uppercase tracking-wider text-fg-muted">
                {match.duration_days} {match.duration_days === 1 ? "day" : "days"}
              </span>
              <div className="space-y-0.5">
                <p className="truncate font-display text-sm font-bold text-fg">
                  {match.origin.name}
                </p>
                <p className="truncate text-xs text-fg-secondary">→ {match.destination.name}</p>
              </div>
            </div>
          )}

          {/* Tier pill overlay */}
          <span
            className={`absolute top-2 left-2 inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold backdrop-blur-md ${tier.badge}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${tier.dot}`} aria-hidden />
            {tier.label}
          </span>
        </div>

        {/* Main details */}
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-2.5">
          <div className="space-y-1.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="truncate font-display text-base font-bold text-fg">
                  {match.origin.name} → {match.destination.name}
                </h3>
                <p className="mt-0.5 text-xs text-fg-muted">
                  {formatShortDate(match.departure_date)} – {formatShortDate(match.end_date)} ·{" "}
                  {match.duration_days} {match.duration_days === 1 ? "day" : "days"}
                </p>
              </div>

              <div className="shrink-0 text-right">
                <p className="font-mono-num text-base font-bold text-accent-soft">
                  {formatMinorUnits(match.cost_per_seat_minor, match.currency)}
                </p>
                <p className="text-[10px] text-fg-subtle">per seat</p>
              </div>
            </div>

            {/* Multi-stop trail */}
            {match.stops.length > 2 ? (
              <div className="flex flex-wrap items-center gap-1 text-[11px] text-fg-secondary">
                {match.stops.map((st, idx) => {
                  const isJoin = match.join_at?.city.id === st.city.id;
                  const isLeave = match.leave_at?.city.id === st.city.id;
                  return (
                    <span key={st.city.id} className="inline-flex items-center gap-1">
                      <span
                        className={
                          isJoin || isLeave
                            ? "rounded bg-tint/[0.08] px-1.5 py-0.5 font-semibold text-fg"
                            : "text-fg-muted"
                        }
                      >
                        {st.city.name}
                      </span>
                      {idx < match.stops.length - 1 ? (
                        <span className="text-fg-subtle" aria-hidden>
                          →
                        </span>
                      ) : null}
                    </span>
                  );
                })}
              </div>
            ) : null}

            {/* Join / Leave pills for Overlap & Convergence */}
            {match.join_at || match.leave_at ? (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
                {match.join_at ? (
                  <span className="rounded-md border border-tint/[0.08] bg-canvas/70 px-2 py-0.5 text-fg-soft">
                    Join: <strong className="text-fg">{match.join_at.city.name}</strong> (
                    {formatShortDate(match.join_at.date)})
                  </span>
                ) : null}
                {match.leave_at ? (
                  <span className="rounded-md border border-tint/[0.08] bg-canvas/70 px-2 py-0.5 text-fg-soft">
                    Leave: <strong className="text-fg">{match.leave_at.city.name}</strong> (
                    {formatShortDate(match.leave_at.date)})
                  </span>
                ) : null}
              </div>
            ) : null}

            {match.summary ? (
              <p className="line-clamp-2 text-xs leading-relaxed text-fg-muted">{match.summary}</p>
            ) : null}
          </div>

          {/* Footer: Host + Seats */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-tint/[0.06] pt-2.5">
            <div className="flex min-w-0 items-center gap-2">
              {match.host.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={match.host.avatar_url}
                  alt={match.host.name}
                  className="h-6 w-6 shrink-0 rounded-full border border-tint/[0.12] object-cover"
                />
              ) : (
                <div
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold ${tier.avatar}`}
                >
                  {initials(match.host.name)}
                </div>
              )}
              <span className="truncate text-xs font-medium text-fg-soft">{match.host.name}</span>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <div className="h-1.5 w-12 overflow-hidden rounded-full bg-tint/[0.08]">
                  <div
                    className={`h-full rounded-full ${tier.dot}`}
                    style={{ width: `${Math.max(12, 100 - seatsFillPct)}%` }}
                  />
                </div>
                <span className="font-mono-num text-[11px] font-semibold text-accent-soft">
                  {match.seats_available}/{match.open_seats} seats
                </span>
              </div>
              <span className="text-xs font-semibold text-fg-muted transition-colors group-hover:text-fg">
                View →
              </span>
            </div>
          </div>
        </div>
      </button>
    </article>
  );
}

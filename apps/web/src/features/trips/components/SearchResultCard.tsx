"use client";

import { useId, useState } from "react";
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
    rail: string;
    nodeGlow: string;
    pill: string;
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
    rail: "bg-emerald-400",
    nodeGlow: "shadow-[0_0_8px_rgba(52,211,153,0.65)]",
    pill: "border-emerald-500/35 bg-emerald-500/15 text-accent-soft",
    badge: "border-emerald-500/35 bg-emerald-500/15 text-accent-soft",
    borderHover: "hover:border-emerald-500/45",
    borderActive: "border-emerald-400/70 ring-1 ring-emerald-400/30 bg-raised",
    avatar: "border-emerald-500/30 bg-emerald-500/20 text-accent-soft",
    gradient: "from-emerald-500/20 via-teal-500/10 to-canvas",
  },
  overlap: {
    label: "Overlap",
    dot: "bg-amber-400",
    rail: "bg-amber-400",
    nodeGlow: "shadow-[0_0_8px_rgba(251,191,36,0.65)]",
    pill: "border-amber-500/35 bg-amber-500/15 text-warning",
    badge: "border-amber-500/35 bg-amber-500/15 text-warning",
    borderHover: "hover:border-amber-500/45",
    borderActive: "border-amber-400/70 ring-1 ring-amber-400/30 bg-raised",
    avatar: "border-amber-500/30 bg-amber-500/20 text-warning",
    gradient: "from-amber-500/20 via-orange-500/10 to-canvas",
  },
  convergence: {
    label: "Convergence",
    dot: "bg-violet-400",
    rail: "bg-violet-400",
    nodeGlow: "shadow-[0_0_8px_rgba(167,139,250,0.65)]",
    pill: "border-violet-500/35 bg-violet-500/15 text-highlight",
    badge: "border-violet-500/35 bg-violet-500/15 text-highlight",
    borderHover: "hover:border-violet-500/45",
    borderActive: "border-violet-400/70 ring-1 ring-violet-400/30 bg-raised",
    avatar: "border-violet-500/30 bg-violet-500/20 text-highlight",
    gradient: "from-violet-500/20 via-indigo-500/10 to-canvas",
  },
};

function formatStopDate(arrival: string | null, departure: string | null): string {
  if (arrival && departure && arrival !== departure) {
    return `${formatShortDate(arrival)} – ${formatShortDate(departure)}`;
  }
  if (departure) return formatShortDate(departure);
  if (arrival) return formatShortDate(arrival);
  return "";
}

interface SearchResultCardProps {
  match: TripMatch;
  highlighted?: boolean;
  compact?: boolean;
  initiallyExpanded?: boolean;
  onSelect: (tripId: string) => void;
  onHover?: (tripId: string | null) => void;
}

export function SearchResultCard({
  match,
  highlighted = false,
  compact = false,
  initiallyExpanded = false,
  onSelect,
  onHover,
}: SearchResultCardProps) {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const timelineId = useId();
  const tier = TIER_META[match.match_type];
  const isMultiStop = match.stops.length > 2;

  const seatsFillPct =
    match.open_seats > 0
      ? Math.round(((match.open_seats - match.seats_available) / match.open_seats) * 100)
      : 0;

  // Determine matched segment bounds inside ordered stops
  const joinIdx = match.join_at
    ? match.stops.findIndex((s) => s.city.id === match.join_at?.city.id)
    : -1;
  const leaveIdx = match.leave_at
    ? match.stops.findIndex((s) => s.city.id === match.leave_at?.city.id)
    : -1;

  const startLegIdx = joinIdx >= 0 ? joinIdx : 0;
  const endLegIdx = leaveIdx >= 0 ? leaveIdx : match.stops.length - 1;
  const hasMatchedLegInfo = joinIdx >= 0 || leaveIdx >= 0;

  const timelineStops = match.stops.map((st, idx) => {
    const isMatchedLeg = hasMatchedLegInfo
      ? idx >= startLegIdx && idx <= endLegIdx
      : true;
    let badge: string | null = null;
    if (idx === joinIdx) badge = "Pickup";
    else if (hasMatchedLegInfo && isMatchedLeg && idx > startLegIdx && idx < endLegIdx) {
      badge = "On your leg";
    }
    return {
      stop: st,
      isMatchedLeg,
      isEndpoint: idx === joinIdx || idx === leaveIdx,
      badge,
      dateLabel: formatStopDate(st.arrival_date, st.departure_date),
    };
  });

  // Scannable headline reflects the matched leg (never a cramped 9-city chain)
  const headlineFrom = match.join_at?.city.name ?? match.origin.name;
  const headlineTo = match.leave_at?.city.name ?? match.destination.name;
  const showParentRoute =
    isMultiStop &&
    (headlineFrom !== match.origin.name || headlineTo !== match.destination.name);
  const hiddenStopsCount = Math.max(0, match.stops.length - 2);

  return (
    <article
      onMouseEnter={() => onHover?.(match.id)}
      onMouseLeave={() => onHover?.(null)}
      onFocus={(e) => {
        if (e.target instanceof Element && e.target.closest("[data-route-toggle]")) return;
        onHover?.(match.id);
      }}
      onBlur={(e) => {
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
        onHover?.(null);
      }}
      className={`group relative overflow-hidden rounded-2xl border transition-all duration-200 ${
        highlighted || expanded
          ? tier.borderActive
          : `border-tint/[0.08] bg-surface/90 ${tier.borderHover} hover:bg-raised`
      }`}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={() => onSelect(match.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(match.id);
          }
        }}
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
          <div className="space-y-2">
            {/* Headline (matched leg) + Price */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="truncate font-display text-base font-bold text-fg">
                  {headlineFrom} → {headlineTo}
                </h3>
                <p className="mt-0.5 truncate text-xs text-fg-muted">
                  {showParentRoute
                    ? `Part of ${match.origin.name} → ${match.destination.name} · `
                    : ""}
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

            {/* Join / Leave pills + collapsed multi-stop count hint */}
            {(match.join_at || match.leave_at || isMultiStop) ? (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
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
                {isMultiStop && !expanded ? (
                  <span className="px-1 text-fg-subtle">
                    {hiddenStopsCount} intermediate stops
                  </span>
                ) : null}
              </div>
            ) : null}

            {/* Progressive disclosure: full multi-stop vertical timeline */}
            {isMultiStop ? (
              <div
                id={timelineId}
                className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                  expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                }`}
              >
                <div className="overflow-hidden">
                  <div className="mt-1 rounded-xl border border-tint/[0.07] bg-canvas/75 p-3">
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-fg-subtle">
                        Full journey timeline · {match.stops.length} stops
                      </span>
                      {hasMatchedLegInfo ? (
                        <span className="inline-flex items-center gap-1.5 text-[10px] text-fg-muted">
                          <span className={`h-2 w-2 rounded-full ${tier.dot}`} aria-hidden />
                          Matched leg
                        </span>
                      ) : null}
                    </div>

                    <ol className="space-y-0" aria-label="Full journey stops">
                      {timelineStops.map((item, i) => {
                        const isFirst = i === 0;
                        const isLast = i === timelineStops.length - 1;
                        const prevMatched = !isFirst && timelineStops[i - 1].isMatchedLeg;
                        const nextMatched = !isLast && timelineStops[i + 1].isMatchedLeg;
                        const topActive = item.isMatchedLeg && prevMatched;
                        const bottomActive = item.isMatchedLeg && nextMatched;

                        return (
                          <li key={`${item.stop.position}-${item.stop.city.id}`} className="flex items-stretch gap-2.5">
                            {/* Rail + Node */}
                            <div className="flex w-4 shrink-0 flex-col items-center">
                              <span
                                className={`flex-1 ${
                                  isFirst
                                    ? "w-0"
                                    : topActive
                                      ? `w-[2.5px] ${tier.rail}`
                                      : "w-[1.5px] bg-tint/[0.14]"
                                }`}
                                aria-hidden
                              />
                              <span
                                className={`shrink-0 rounded-full border-2 ${
                                  item.isEndpoint
                                    ? `h-3 w-3 ${tier.dot} border-transparent ${tier.nodeGlow}`
                                    : item.isMatchedLeg
                                      ? `h-2.5 w-2.5 ${tier.dot} border-transparent`
                                      : "h-2.5 w-2.5 border-slate-500 bg-surface"
                                }`}
                                aria-hidden
                              />
                              <span
                                className={`flex-1 ${
                                  isLast
                                    ? "w-0"
                                    : bottomActive
                                      ? `w-[2.5px] ${tier.rail}`
                                      : "w-[1.5px] bg-tint/[0.14]"
                                }`}
                                aria-hidden
                              />
                            </div>

                            {/* Stop label + badge + date */}
                            <div className="flex min-w-0 flex-1 items-center justify-between gap-2 py-1.5">
                              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                <span
                                  className={`truncate text-xs ${
                                    item.isMatchedLeg
                                      ? "font-semibold text-fg"
                                      : "font-medium text-fg-muted"
                                  }`}
                                >
                                  {item.stop.city.name}
                                </span>
                                {item.badge ? (
                                  <span
                                    className={`rounded-full border px-1.5 py-0 text-[9.5px] font-semibold ${
                                      item.isMatchedLeg
                                        ? tier.pill
                                        : "border-tint/[0.1] bg-tint/[0.05] text-fg-muted"
                                    }`}
                                  >
                                    {item.badge}
                                  </span>
                                ) : null}
                              </div>
                              <span
                                className={`font-mono-num shrink-0 text-[11px] ${
                                  item.isMatchedLeg ? "text-fg-soft" : "text-fg-subtle"
                                }`}
                              >
                                {item.dateLabel}
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                </div>
              </div>
            ) : null}

            {match.summary ? (
              <p className="line-clamp-2 text-xs leading-relaxed text-fg-muted">{match.summary}</p>
            ) : null}
          </div>

          {/* Footer: Host + Seats + Timeline toggle + View */}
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

            <div className="flex flex-wrap items-center gap-2.5">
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

              {isMultiStop ? (
                <button
                  type="button"
                  data-route-toggle
                  aria-expanded={expanded}
                  aria-controls={timelineId}
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpanded((v) => !v);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-tint/[0.1] bg-tint/[0.04] px-2 py-1 text-[11px] font-semibold text-fg-soft transition-colors hover:border-tint/[0.2] hover:text-fg"
                >
                  <span>{expanded ? "Hide route" : "Full route"}</span>
                  <svg
                    className={`h-3.5 w-3.5 transition-transform duration-200 ${
                      expanded ? "rotate-180" : ""
                    }`}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    viewBox="0 0 24 24"
                    aria-hidden
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                  </svg>
                </button>
              ) : null}

              <span className="text-xs font-semibold text-fg-muted transition-colors group-hover:text-fg">
                View →
              </span>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}

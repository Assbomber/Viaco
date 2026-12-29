"use client";

import { GlassPanel } from "@/components/ui/GlassPanel";
import { useMapTheme } from "../hooks/useMapTheme";
import { tierHex } from "../lib/palettes";
import { formatShortDate } from "@/lib/format";
import { formatMinorUnits } from "@/features/trips/lib/money";
import type { HoverInfo } from "../types";

const TOOLTIP_W = 272;
const TOOLTIP_H = 112;

interface MapTooltipProps {
  hoverInfo: HoverInfo | null;
  /** Size of the map container, used to keep the tooltip inside it. */
  width: number;
  height: number;
}

/**
 * Hover card for a route, a multi-stop trip or a city. Absolutely positioned inside the map's
 * container (deck.gl hover coordinates are container-relative).
 */
export function MapTooltip({ hoverInfo, width, height }: MapTooltipProps) {
  const { routes: palette, hexMultiStop } = useMapTheme();
  if (!hoverInfo) return null;

  // Flip to the other side of the cursor near the right/bottom edges.
  const left = hoverInfo.x + 14 + TOOLTIP_W > width ? hoverInfo.x - 14 - TOOLTIP_W : hoverInfo.x + 14;
  const top = hoverInfo.y + 14 + TOOLTIP_H > height ? hoverInfo.y - 14 - TOOLTIP_H : hoverInfo.y + 14;

  return (
    <div
      style={{ left: Math.max(8, left), top: Math.max(8, top), width: TOOLTIP_W }}
      className="pointer-events-none absolute z-40"
      role="tooltip"
    >
      <GlassPanel className="rounded-xl border-emerald-400/30 px-3.5 py-2.5">
        {hoverInfo.kind === "trip" ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-fg">
                <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: hexMultiStop }} />
                <span className="truncate">
                  {hoverInfo.trip.originName} &rarr; {hoverInfo.trip.destinationName}
                </span>
              </span>
              <span className="shrink-0 text-[11px] font-semibold" style={{ color: hexMultiStop }}>
                {hoverInfo.trip.stops.length - 2} {hoverInfo.trip.stops.length === 3 ? "stop" : "stops"} on the way
              </span>
            </div>
            <div className="mt-1 truncate text-[11px] text-fg-muted">{hoverInfo.trip.stops.map((s) => s.name).join(" → ")}</div>
            <div className="mt-1.5 flex items-center justify-between gap-3 border-t border-line/80 pt-1.5 text-[11px] text-fg-muted">
              <span>
                <span className="font-mono-num text-fg">{formatShortDate(hoverInfo.trip.departureDate)}</span> ·{" "}
                {formatMinorUnits(hoverInfo.trip.costPerSeatMinor, hoverInfo.trip.currency)}/seat
              </span>
              <span className="font-medium text-accent">Click to view trip</span>
            </div>
          </>
        ) : hoverInfo.kind === "route" ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-fg">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: tierHex(hoverInfo.route.tier, palette) }} />
                <span className="truncate">
                  {hoverInfo.route.fromName} &rarr; {hoverInfo.route.toName}
                </span>
              </span>
              <span className="font-mono-num shrink-0 text-[11px] font-semibold text-accent-soft">
                {hoverInfo.route.travelers} {hoverInfo.route.travelers === 1 ? "traveler" : "travelers"}
              </span>
            </div>
            <div className="mt-1 truncate text-[11px] text-fg-muted">
              <span className="font-mono-num text-fg">{hoverInfo.route.trips}</span>{" "}
              {hoverInfo.route.trips === 1 ? "trip" : "trips"} ·{" "}
              <span className="font-mono-num text-fg">{hoverInfo.route.seatsAvailable}</span>{" "}
              {hoverInfo.route.seatsAvailable === 1 ? "seat" : "seats"} open
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-3 border-t border-line/80 pt-1.5 text-[11px] text-fg-muted">
              <span>
                Next departure{" "}
                <span className="font-mono-num text-fg">{formatShortDate(hoverInfo.route.nextDeparture)}</span>
              </span>
              <span className="font-medium text-accent">
                {hoverInfo.route.trips > 1 && hoverInfo.userIndex
                  ? `Click to view trip ${hoverInfo.userIndex} of ${hoverInfo.route.trips}`
                  : "Click to view trip"}
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-fg">{hoverInfo.hub.name}</span>
              <span className="text-[11px] text-fg-muted">{hoverInfo.hub.region}</span>
            </div>
            <div className="mt-1 text-[11px] text-fg-muted">
              <span className="font-mono-num font-semibold text-accent-soft">
                {hoverInfo.hub.throughput.toLocaleString()}
              </span>{" "}
              travelers passing through
            </div>
            <div className="mt-1.5 border-t border-line/80 pt-1.5 text-[10px] font-medium text-accent">
              Click to zoom in
            </div>
          </>
        )}
      </GlassPanel>
    </div>
  );
}

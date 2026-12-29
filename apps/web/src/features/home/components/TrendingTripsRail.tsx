"use client";

import Link from "next/link";
import { useRef } from "react";
import { buildMapUrl } from "@/features/map/lib/mapUrl";
import type { TripSummary } from "../types";
import { SectionHeading } from "./SectionHeading";

const AVATAR_TINTS = [
  "bg-emerald-500/20 text-accent-soft",
  "bg-teal-500/20 text-info",
  "bg-cyan-500/20 text-info",
  "bg-amber-500/20 text-warning",
  "bg-violet-500/20 text-highlight",
];

function TripCard({ trip, index }: { trip: TripSummary; index: number }) {
  const seatsPct = Math.round(((trip.totalSeats - trip.seatsLeft) / trip.totalSeats) * 100);
  return (
    <article className="trip-card flex w-[290px] shrink-0 snap-start flex-col justify-between gap-4 rounded-2xl border border-tint/[0.08] bg-raised/95 p-5 hover:border-emerald-500/40 sm:w-[320px]">
      <div className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="rounded-lg border border-tint/[0.08] bg-tint/[0.05] px-2.5 py-1 text-[11px] font-semibold text-fg-soft">
            {trip.mode}
          </span>
          <time dateTime={trip.departsOn} className="text-xs font-medium text-fg-muted">
            {trip.dateLabel}
          </time>
        </div>

        <div>
          <h3 className="flex items-center gap-2 font-display text-lg font-extrabold tracking-tight text-fg">
            <span>{trip.from}</span>
            <span aria-label="to" className="text-sm text-accent">→</span>
            <span>{trip.to}</span>
          </h3>
          <p className={`mt-0.5 text-[11px] ${trip.via.length ? "text-warning/90" : "text-fg-subtle"}`}>
            {trip.via.length ? `Via ${trip.via.join(", ")}` : "Direct leg"}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-xl border border-tint/[0.05] bg-canvas p-2.5">
          <div>
            <span className="block text-[10px] uppercase tracking-wider text-fg-subtle">Est. split</span>
            <span className="text-sm font-bold text-fg">
              {trip.costPerSeat}
              <span className="text-xs font-medium text-fg-subtle">/seat</span>
            </span>
          </div>
          <div className="border-l border-tint/[0.06] pl-2.5">
            <span className="block text-[10px] uppercase tracking-wider text-fg-subtle">Availability</span>
            <span className="text-sm font-bold text-accent">
              {trip.seatsLeft} seat{trip.seatsLeft === 1 ? "" : "s"} left
            </span>
          </div>
          <div className="col-span-2 mt-1 h-1 overflow-hidden rounded-full bg-tint/[0.06]" aria-hidden>
            <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-300" style={{ width: `${seatsPct}%` }} />
          </div>
        </div>

        <div className="flex items-center gap-2.5 pt-1">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-tint/10 text-xs font-bold ${AVATAR_TINTS[index % AVATAR_TINTS.length]}`}
            aria-hidden
          >
            {trip.host.initials}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-semibold text-fg">{trip.host.name}</span>
              {trip.host.verified ? (
                <span className="shrink-0 rounded border border-emerald-500/30 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-accent">
                  ID verified
                </span>
              ) : null}
            </div>
            <p className="text-[11px] text-fg-muted">{trip.host.vouches} verified route vouches</p>
          </div>
        </div>
      </div>

      <Link
        href={buildMapUrl({ place: trip.to })}
        className="w-full rounded-xl border border-tint/[0.08] bg-tint/[0.06] py-2.5 text-center text-xs font-semibold text-fg transition-all hover:border-emerald-400 hover:bg-emerald-500 hover:text-slate-950"
      >
        View route
      </Link>
    </article>
  );
}

export function TrendingTripsRail({ trips }: { trips: TripSummary[] }) {
  const railRef = useRef<HTMLDivElement | null>(null);
  const scrollBy = (dir: 1 | -1) =>
    railRef.current?.scrollBy({ left: dir * 340, behavior: "smooth" });

  return (
    <section id="moving" aria-labelledby="moving-title" className="mx-auto max-w-7xl scroll-mt-16 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <SectionHeading
          id="moving-title"
          eyebrow="Departing soon"
          title="Moving this week"
          description="Verified travelers with open seats, ready to split transport, stays and guides."
        />
        <div className="flex items-center gap-2">
          {([-1, 1] as const).map((dir) => (
            <button
              key={dir}
              type="button"
              onClick={() => scrollBy(dir)}
              aria-label={dir < 0 ? "Scroll trips left" : "Scroll trips right"}
              className="rounded-xl border border-tint/[0.08] bg-raised p-2.5 text-fg-secondary transition-colors hover:bg-elevated hover:text-fg"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d={dir < 0 ? "M15.75 19.5L8.25 12l7.5-7.5" : "M8.25 4.5l7.5 7.5-7.5 7.5"} />
              </svg>
            </button>
          ))}
        </div>
      </div>

      <div ref={railRef} className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-5 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">
        {trips.map((trip, i) => (
          <TripCard key={trip.id} trip={trip} index={i} />
        ))}
      </div>
    </section>
  );
}

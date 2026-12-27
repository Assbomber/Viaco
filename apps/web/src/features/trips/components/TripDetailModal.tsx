"use client";

import { useEffect, useState } from "react";
import { ApiError } from "@/lib/api/client";
import { getTrip } from "../api";
import { formatMinorUnits } from "../lib/money";
import { formatShortDate } from "../lib/tripDates";
import type { Trip } from "../types";

interface TripDetailModalProps {
  tripId: string | null;
  onClose: () => void;
}

/**
 * POC-style Trip Details modal backed by GET /v1/trips/:id.
 */
export function TripDetailModal({ tripId, onClose }: TripDetailModalProps) {
  const [trip, setTrip] = useState<Trip | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!tripId) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      setTrip(null);
      getTrip(tripId, controller.signal)
        .then((data) => {
          setTrip(data);
          setLoading(false);
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setError(err instanceof ApiError ? err.message : "Could not load trip details.");
          setLoading(false);
        });
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [tripId]);

  useEffect(() => {
    if (!tripId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tripId, onClose]);

  if (!tripId) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Trip details"
      onClick={onClose}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0A101D] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#070B14] px-5 py-4">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
              Trip details
            </p>
            <h3 className="truncate font-display text-lg font-bold text-white">
              {trip ? `${trip.origin.name} → ${trip.destination.name}` : "Loading route…"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trip details"
            className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/[0.07] hover:text-white"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
          {loading ? (
            <div className="space-y-3" aria-busy="true">
              <div className="h-36 animate-pulse rounded-xl bg-white/[0.04]" />
              <div className="h-20 animate-pulse rounded-xl bg-white/[0.04]" />
            </div>
          ) : error ? (
            <p role="alert" className="text-rose-300">
              {error}
            </p>
          ) : trip ? (
            <>
              {trip.cover_image_url ? (
                <div className="h-44 w-full overflow-hidden rounded-xl border border-white/[0.08] bg-obsidian-950">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={trip.cover_image_url}
                    alt={`${trip.origin.name} to ${trip.destination.name}`}
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : null}

              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-xl border border-white/[0.07] bg-obsidian-900/70 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-slate-500">Cost / seat</p>
                  <p className="mt-1 font-mono-num text-sm font-bold text-emerald-300">
                    {formatMinorUnits(trip.cost_per_seat_minor, trip.currency)}
                  </p>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-obsidian-900/70 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-slate-500">Seats open</p>
                  <p className="mt-1 font-mono-num text-sm font-bold text-white">
                    {trip.seats_available} / {trip.open_seats}
                  </p>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-obsidian-900/70 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-slate-500">Duration</p>
                  <p className="mt-1 font-mono-num text-sm font-bold text-white">
                    {trip.duration_days} {trip.duration_days === 1 ? "day" : "days"}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5 rounded-xl border border-white/[0.07] bg-obsidian-900/60 p-3.5">
                <p className="text-xs font-semibold text-slate-300">
                  Hosted by <span className="text-white">{trip.host.name}</span>
                </p>
                <p className="text-xs text-slate-400">
                  {formatShortDate(trip.departure_date)} – {formatShortDate(trip.end_date)} · Total split (incl. host):{" "}
                  <span className="font-mono-num text-slate-200">
                    {formatMinorUnits(trip.estimated_total_minor, trip.currency)}
                  </span>
                </p>
              </div>

              {trip.summary ? (
                <div>
                  <h4 className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    About this route
                  </h4>
                  <p className="text-sm leading-relaxed text-slate-300">{trip.summary}</p>
                </div>
              ) : null}

              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Stops in travel order
                </h4>
                <ol className="space-y-2">
                  {trip.stops.map((st) => (
                    <li
                      key={`${st.position}-${st.city.id}`}
                      className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-obsidian-950/70 px-3.5 py-2 text-xs"
                    >
                      <span className="font-medium text-white">
                        <span className="mr-2 font-mono-num text-emerald-400">{st.position + 1}.</span>
                        {st.city.name}
                      </span>
                      <span className="text-slate-400">
                        {st.arrival_date ? `Arr ${formatShortDate(st.arrival_date)}` : "Origin"}
                        {st.arrival_date && st.departure_date ? " · " : ""}
                        {st.departure_date ? `Dep ${formatShortDate(st.departure_date)}` : ""}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>

              {trip.itinerary && trip.itinerary.length > 0 ? (
                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Itinerary
                  </h4>
                  <ol className="space-y-2">
                    {trip.itinerary.map((item) => (
                      <li
                        key={item.position}
                        className="rounded-xl border border-white/[0.06] bg-obsidian-950/70 px-3.5 py-2.5 text-xs"
                      >
                        <p className="font-semibold text-white">{item.title}</p>
                        {item.description ? <p className="mt-1 text-slate-400">{item.description}</p> : null}
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

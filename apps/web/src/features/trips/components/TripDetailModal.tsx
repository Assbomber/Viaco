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
        className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-tint/[0.1] bg-surface shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-tint/[0.08] bg-canvas px-5 py-4">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-accent">
              Trip details
            </p>
            <h3 className="truncate font-display text-lg font-bold text-fg">
              {trip ? `${trip.origin.name} → ${trip.destination.name}` : "Loading route…"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trip details"
            className="cursor-pointer rounded-lg p-1.5 text-fg-muted transition-colors hover:bg-tint/[0.07] hover:text-fg"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
          {loading ? (
            <div className="space-y-3" aria-busy="true">
              <div className="h-36 animate-pulse rounded-xl bg-tint/[0.04]" />
              <div className="h-20 animate-pulse rounded-xl bg-tint/[0.04]" />
            </div>
          ) : error ? (
            <p role="alert" className="text-danger">
              {error}
            </p>
          ) : trip ? (
            <>
              {trip.cover_image_url ? (
                <div className="h-44 w-full overflow-hidden rounded-xl border border-tint/[0.08] bg-sunken">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={trip.cover_image_url}
                    alt={`${trip.origin.name} to ${trip.destination.name}`}
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : null}

              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-xl border border-tint/[0.07] bg-canvas/70 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-fg-subtle">Cost / seat</p>
                  <p className="mt-1 font-mono-num text-sm font-bold text-accent-soft">
                    {formatMinorUnits(trip.cost_per_seat_minor, trip.currency)}
                  </p>
                </div>
                <div className="rounded-xl border border-tint/[0.07] bg-canvas/70 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-fg-subtle">Seats open</p>
                  <p className="mt-1 font-mono-num text-sm font-bold text-fg">
                    {trip.seats_available} / {trip.open_seats}
                  </p>
                </div>
                <div className="rounded-xl border border-tint/[0.07] bg-canvas/70 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-fg-subtle">Duration</p>
                  <p className="mt-1 font-mono-num text-sm font-bold text-fg">
                    {trip.duration_days} {trip.duration_days === 1 ? "day" : "days"}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5 rounded-xl border border-tint/[0.07] bg-canvas/60 p-3.5">
                <p className="text-xs font-semibold text-fg-secondary">
                  Hosted by <span className="text-fg">{trip.host.name}</span>
                </p>
                <p className="text-xs text-fg-muted">
                  {formatShortDate(trip.departure_date)} – {formatShortDate(trip.end_date)} · Total split (incl. host):{" "}
                  <span className="font-mono-num text-fg-soft">
                    {formatMinorUnits(trip.estimated_total_minor, trip.currency)}
                  </span>
                </p>
              </div>

              {trip.summary ? (
                <div>
                  <h4 className="mb-1 text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                    About this route
                  </h4>
                  <p className="text-sm leading-relaxed text-fg-secondary">{trip.summary}</p>
                </div>
              ) : null}

              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                  Stops in travel order
                </h4>
                <ol className="space-y-2">
                  {trip.stops.map((st) => (
                    <li
                      key={`${st.position}-${st.city.id}`}
                      className="flex items-center justify-between rounded-xl border border-tint/[0.06] bg-sunken/70 px-3.5 py-2 text-xs"
                    >
                      <span className="font-medium text-fg">
                        <span className="mr-2 font-mono-num text-accent">{st.position + 1}.</span>
                        {st.city.name}
                      </span>
                      <span className="text-fg-muted">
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
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-fg-subtle">
                    Itinerary
                  </h4>
                  <ol className="space-y-2">
                    {trip.itinerary.map((item) => (
                      <li
                        key={item.position}
                        className="rounded-xl border border-tint/[0.06] bg-sunken/70 px-3.5 py-2.5 text-xs"
                      >
                        <p className="font-semibold text-fg">{item.title}</p>
                        {item.description ? <p className="mt-1 text-fg-muted">{item.description}</p> : null}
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

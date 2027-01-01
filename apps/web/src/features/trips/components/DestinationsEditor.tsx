"use client";

import { addDays, formatShortDate, type StopDates } from "../lib/tripDates";
import type { City } from "../types";
import { CityPicker } from "./CityPicker";
import { FieldError, inputClass, panelClass } from "./formParts";

/** One destination row; `id` is stable across reorders and removals. */
export interface DestinationRow extends StopDates {
  id: number;
  city: City | null;
  /**
   * Parts of a trip under way that can no longer change: the stop itself (city
   * and arrival, once reached) and its departure.
   */
  locked?: { stop: boolean; departure: boolean };
}

export type DestinationField = "city_id" | "arrival_date" | "departure_date";

/** Error keys for a row, matching how the dialog maps API errors. */
export const destinationErrorKey = (rowId: number, field: DestinationField) => `dest:${rowId}.${field}`;

interface DestinationsEditorProps {
  /** Prefix for DOM ids (from useId). */
  idPrefix: string;
  origin: City | null;
  departure: string;
  rows: DestinationRow[];
  max: number;
  /** Latest allowed stop date (the trip's day limit), or "" without a departure. */
  maxStopDate: string;
  errors: Record<string, string>;
  /** Error for the list as a whole (e.g. "must have at least 1 destination"). */
  listError?: string;
  onCityChange: (rowId: number, city: City | null) => void;
  onArrivalChange: (rowId: number, arrival: string) => void;
  onDepartureChange: (rowId: number, departure: string) => void;
  onAdd: () => void;
  onRemove: (rowId: number) => void;
}

/**
 * "Destinations (in travel order)": 1 to `max` stops, each with tentative
 * arrival and departure dates. The final destination has only an arrival: the
 * trip ends there. One row is a simple A -> B trip.
 */
export function DestinationsEditor({
  idPrefix,
  origin,
  departure,
  rows,
  max,
  maxStopDate,
  errors,
  listError,
  onCityChange,
  onArrivalChange,
  onDepartureChange,
  onAdd,
  onRemove,
}: DestinationsEditorProps) {
  const full = rows.length >= max;
  const preview = [
    origin?.name,
    ...rows.map((r) => {
      const name = r.city?.name;
      if (!name) return undefined;
      if (!r.arrival) return name;
      const stay =
        r.departure && r.departure !== r.arrival
          ? `${formatShortDate(r.arrival)}–${formatShortDate(r.departure)}`
          : formatShortDate(r.arrival);
      return `${name} (${stay})`;
    }),
  ].filter(Boolean);

  // Prototype layout: one line per stop from sm up (number, city, arrival,
  // departure, remove); on phones the dates wrap under the city.
  const dateInputClass = `${inputClass} px-2.5 py-2 sm:text-xs`;
  const smallLabel = "mb-0.5 block text-[10px] font-medium text-fg-subtle";

  return (
    <div
      role="group"
      aria-labelledby={`${idPrefix}-dest-title`}
      aria-describedby={`${idPrefix}-dest-help`}
      className={`${panelClass} space-y-2.5`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p id={`${idPrefix}-dest-title`} className="text-xs font-semibold text-fg">
            Destinations <span className="font-normal text-fg-muted">(in travel order)</span>
          </p>
          <p id={`${idPrefix}-dest-help`} className="mt-0.5 text-[11px] text-fg-muted">
            Add a destination with its tentative arrival and departure dates. Going to one place? Just keep one.
            Visiting more? Add up to {max} stops.
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold ${
            full
              ? "border-amber-400/30 bg-amber-500/15 text-warning"
              : "border-emerald-500/30 bg-emerald-500/15 text-accent-soft"
          }`}
          aria-label={`${rows.length} of ${max} destinations`}
        >
          {rows.length} / {max}
        </span>
      </div>

      <ol className="space-y-2">
        {rows.map((row, index) => {
          const isFinal = index === rows.length - 1;
          const cityId = `${idPrefix}-dest-${row.id}-city`;
          const arriveId = `${idPrefix}-dest-${row.id}-arrive`;
          const leaveId = `${idPrefix}-dest-${row.id}-leave`;
          const cityKey = destinationErrorKey(row.id, "city_id");
          const arriveKey = destinationErrorKey(row.id, "arrival_date");
          const leaveKey = destinationErrorKey(row.id, "departure_date");
          // Earliest arrival: the day the trip leaves the stop before (or departs).
          const prevDate = rows
            .slice(0, index)
            .flatMap((r) => [r.arrival, r.departure])
            .reverse()
            .find(Boolean);
          const arriveMin = prevDate || departure || undefined;
          // Cities already on the route can't be picked again.
          const unavailable = new Map<string, string>();
          for (const r of rows) if (r.id !== row.id && r.city) unavailable.set(r.city.id, "already added");
          if (origin) unavailable.set(origin.id, "your origin");

          return (
            <li key={row.id} className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
              <span
                className="mt-[1.4rem] flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-violet-500/30 bg-violet-500/20 text-[11px] font-bold text-highlight"
                aria-hidden
              >
                {index + 1}
              </span>

              <div className="min-w-0 flex-1 basis-[calc(100%-4.75rem)] sm:basis-0">
                <label htmlFor={cityId} className={smallLabel}>
                  {isFinal ? "Final destination" : "Destination"}
                </label>
                <CityPicker
                  id={cityId}
                  value={row.city}
                  onChange={(city) => onCityChange(row.id, city)}
                  placeholder={isFinal ? "Final destination…" : "Select destination…"}
                  unavailable={unavailable}
                  disabled={row.locked?.stop}
                  className="px-3 py-2 sm:text-sm"
                  aria-invalid={errors[cityKey] ? true : undefined}
                  aria-describedby={errors[cityKey] ? `${cityId}-error` : undefined}
                />
                <FieldError id={`${cityId}-error`} message={errors[cityKey]} />
              </div>

              <div className="order-last ml-8 min-w-0 flex-1 sm:order-none sm:ml-0 sm:w-[8.25rem] sm:flex-none">
                <label htmlFor={arriveId} className={smallLabel}>
                  Tentative Arrival
                </label>
                <input
                  id={arriveId}
                  type="date"
                  value={row.arrival}
                  disabled={row.locked?.stop}
                  min={arriveMin}
                  max={maxStopDate || undefined}
                  onChange={(e) => onArrivalChange(row.id, e.target.value)}
                  className={dateInputClass}
                  aria-invalid={errors[arriveKey] ? true : undefined}
                  aria-describedby={errors[arriveKey] ? `${arriveId}-error` : undefined}
                />
                <FieldError id={`${arriveId}-error`} message={errors[arriveKey]} />
              </div>

              {/* The final destination has no departure: the trip ends there. Its
                  slot stays empty on wide screens so the rows line up. */}
              {isFinal ? (
                <div aria-hidden className="hidden shrink-0 sm:block sm:w-[8.25rem]" />
              ) : (
                <div className="order-last min-w-0 flex-1 sm:order-none sm:w-[8.25rem] sm:flex-none">
                  <label htmlFor={leaveId} className={smallLabel}>
                    Tentative Departure
                  </label>
                  <input
                    id={leaveId}
                    type="date"
                    value={row.departure}
                    disabled={row.locked?.departure}
                    min={row.arrival || arriveMin}
                    max={maxStopDate || undefined}
                    onChange={(e) => onDepartureChange(row.id, e.target.value)}
                    className={dateInputClass}
                    aria-invalid={errors[leaveKey] ? true : undefined}
                    aria-describedby={errors[leaveKey] ? `${leaveId}-error` : undefined}
                  />
                  <FieldError id={`${leaveId}-error`} message={errors[leaveKey]} />
                </div>
              )}

              <button
                type="button"
                onClick={() => onRemove(row.id)}
                disabled={rows.length <= 1 || row.locked?.stop}
                aria-label={`Remove destination ${index + 1}`}
                title="Remove destination"
                className="mt-3.5 flex h-11 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-tint/[0.06] hover:text-danger disabled:cursor-not-allowed disabled:opacity-30"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </li>
          );
        })}
      </ol>

      {preview.length > 1 ? (
        <p className="truncate text-[11px] text-fg-muted" title={preview.join(" → ")}>
          {preview.join(" → ")}
        </p>
      ) : null}

      <FieldError id={`${idPrefix}-dest-list-error`} message={listError} />

      <button
        type="button"
        onClick={onAdd}
        disabled={full}
        className="w-full cursor-pointer rounded-xl border border-dashed border-emerald-500/40 py-2.5 text-xs font-semibold text-accent-soft transition-colors hover:border-emerald-400 hover:bg-emerald-500/10 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {full ? `Maximum ${max} destinations reached` : "+ Add destination"}
      </button>
    </div>
  );
}

/** Latest stop date allowed for a trip departing on `departure` ("" if unknown). */
export function maxStopDateFor(departure: string, maxDurationDays: number): string {
  return departure ? addDays(departure, maxDurationDays - 1) : "";
}

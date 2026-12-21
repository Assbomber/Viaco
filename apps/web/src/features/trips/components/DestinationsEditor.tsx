"use client";

import { addDays, formatShortDate, type StopDates } from "../lib/tripDates";
import type { City } from "../types";
import { CityPicker } from "./CityPicker";
import { FieldError, inputClass, panelClass } from "./formParts";

/** One destination row; `id` is stable across reorders and removals. */
export interface DestinationRow extends StopDates {
  id: number;
  city: City | null;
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

  return (
    <div
      role="group"
      aria-labelledby={`${idPrefix}-dest-title`}
      aria-describedby={`${idPrefix}-dest-help`}
      className={panelClass}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p id={`${idPrefix}-dest-title`} className="text-sm font-semibold text-white">
            Destinations <span className="font-normal text-slate-400">(in travel order)</span>
          </p>
          <p id={`${idPrefix}-dest-help`} className="mt-0.5 text-sm text-slate-400">
            Add each stop with its tentative arrival and departure dates; the final destination only needs an
            arrival. Going to one place? Just keep one. Visiting more? Add up to {max} stops.
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-bold ${
            full
              ? "border-amber-400/30 bg-amber-500/15 text-amber-300"
              : "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
          }`}
          aria-label={`${rows.length} of ${max} destinations`}
        >
          {rows.length} / {max}
        </span>
      </div>

      <ol className="mt-4 space-y-3">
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
            <li key={row.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2">
              <span
                className="mt-7 flex h-7 w-7 items-center justify-center rounded-full border border-violet-400/30 bg-violet-500/20 text-xs font-bold text-violet-200"
                aria-hidden
              >
                {index + 1}
              </span>

              <div>
                <label htmlFor={cityId} className="mb-1 block text-xs font-medium text-slate-500">
                  {isFinal ? "Final destination" : "Destination"}
                </label>
                <CityPicker
                  id={cityId}
                  value={row.city}
                  onChange={(city) => onCityChange(row.id, city)}
                  placeholder={isFinal ? "Final destination, e.g. Goa" : "Destination, e.g. Hampi"}
                  unavailable={unavailable}
                  className="py-2.5"
                  aria-invalid={errors[cityKey] ? true : undefined}
                  aria-describedby={errors[cityKey] ? `${cityId}-error` : undefined}
                />
                <FieldError id={`${cityId}-error`} message={errors[cityKey]} />
              </div>

              <button
                type="button"
                onClick={() => onRemove(row.id)}
                disabled={rows.length <= 1}
                aria-label={`Remove destination ${index + 1}`}
                title="Remove destination"
                className="mt-5 flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-30"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>

              {/* Phones: the dates use the full row width (one per line on the narrowest
                  screens, so a full date always fits); wider screens align them under the city. */}
              <div className="col-span-3 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 sm:col-span-1 sm:col-start-2">
                <div>
                  <label htmlFor={arriveId} className="mb-1 block text-xs font-medium text-slate-500">
                    Tentative Arrival
                  </label>
                  <input
                    id={arriveId}
                    type="date"
                    value={row.arrival}
                    min={arriveMin}
                    max={maxStopDate || undefined}
                    onChange={(e) => onArrivalChange(row.id, e.target.value)}
                    className={`${inputClass} px-3 py-2.5 text-base sm:text-sm [color-scheme:dark]`}
                    aria-invalid={errors[arriveKey] ? true : undefined}
                    aria-describedby={errors[arriveKey] ? `${arriveId}-error` : undefined}
                  />
                  <FieldError id={`${arriveId}-error`} message={errors[arriveKey]} />
                </div>
                {isFinal ? (
                  <p className="self-start text-sm text-slate-500 min-[420px]:mt-6 min-[420px]:py-2.5">Trip ends here: no departure.</p>
                ) : (
                  <div>
                    <label htmlFor={leaveId} className="mb-1 block text-xs font-medium text-slate-500">
                      Tentative Departure
                    </label>
                    <input
                      id={leaveId}
                      type="date"
                      value={row.departure}
                      min={row.arrival || arriveMin}
                      max={maxStopDate || undefined}
                      onChange={(e) => onDepartureChange(row.id, e.target.value)}
                      className={`${inputClass} px-3 py-2.5 text-base sm:text-sm [color-scheme:dark]`}
                      aria-invalid={errors[leaveKey] ? true : undefined}
                      aria-describedby={errors[leaveKey] ? `${leaveId}-error` : undefined}
                    />
                    <FieldError id={`${leaveId}-error`} message={errors[leaveKey]} />
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {preview.length > 1 ? (
        <p className="mt-3 truncate text-sm text-slate-400" title={preview.join(" → ")}>
          {preview.join(" → ")}
        </p>
      ) : null}

      <FieldError id={`${idPrefix}-dest-list-error`} message={listError} />

      <button
        type="button"
        onClick={onAdd}
        disabled={full}
        className="mt-4 w-full cursor-pointer rounded-xl border border-dashed border-emerald-500/40 py-3 text-sm font-semibold text-emerald-300 transition-colors hover:border-emerald-400 hover:bg-emerald-500/10 disabled:cursor-not-allowed disabled:opacity-40"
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

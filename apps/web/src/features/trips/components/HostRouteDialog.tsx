"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "@/lib/api/client";
import { createTrip, uploadTripCover } from "../api";
import { ACCEPTED_IMAGE_TYPES, ImageError, prepareCoverImage } from "../lib/image";
import { CURRENCIES, currencySymbol, formatMinorUnits, minorUnitDigits, toMinorUnits } from "../lib/money";
import { addDays, alignStopDates, minDuration, nextStopDates } from "../lib/tripDates";
import { TRIP_RULES } from "../lib/tripRules";
import type { City, CreateTripRequest, CurrencyCode, Trip } from "../types";
import { CityPicker } from "./CityPicker";
import {
  DestinationsEditor,
  destinationErrorKey,
  maxStopDateFor,
  type DestinationField,
  type DestinationRow,
} from "./DestinationsEditor";
import { Field, FieldError, SelectChevron, inputClass, panelClass } from "./formParts";

const {
  minSeats: MIN_SEATS,
  maxSeats: MAX_SEATS,
  maxDestinations: MAX_DESTINATIONS,
  minDurationDays: MIN_DURATION,
  maxDurationDays: MAX_DURATION,
  maxDepartureDaysOut: MAX_DAYS_OUT,
  maxSummaryLength: MAX_SUMMARY,
  maxItineraryItems: MAX_ROWS,
  maxItineraryTitleLength: MAX_ROW_TITLE,
  maxItineraryDescriptionLength: MAX_ROW_DESC,
} = TRIP_RULES;

interface ItineraryRow {
  id: number;
  title: string;
  description: string;
}

interface FormState {
  origin: City | null;
  date: string;
  /** Trip Duration (days), as typed. */
  duration: string;
  seats: string;
  currency: CurrencyCode;
  cost: string;
  summary: string;
}

const EMPTY_FORM: FormState = {
  origin: null,
  date: "",
  duration: "",
  seats: "3",
  currency: "INR",
  cost: "",
  summary: "",
};

/** Cover photo: processed and uploaded as soon as it is picked. */
type CoverState =
  | { status: "empty" }
  | { status: "uploading"; previewUrl: string }
  | { status: "ready"; previewUrl: string; key: string }
  | { status: "error"; message: string };

/**
 * Field errors keyed by API field name; itinerary rows use `row:<id>.title`
 * and destination rows `dest:<id>.city_id` / `dest:<id>.arrival_date`.
 */
type FieldErrors = Record<string, string>;

const blankRow = (id: number): ItineraryRow => ({ id, title: "", description: "" });
const blankDestination = (id: number, dates = { arrival: "", departure: "" }): DestinationRow => ({
  id,
  city: null,
  ...dates,
});

/** Local calendar date as YYYY-MM-DD, `daysAhead` from today. */
function localDate(daysAhead = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function capitalize(message: string): string {
  return message.charAt(0).toUpperCase() + message.slice(1);
}

interface HostRouteDialogProps {
  open: boolean;
  onClose: () => void;
  onPublished: (trip: Trip) => void;
  /** The session expired while the form was open. */
  onUnauthorized: () => void;
}

/**
 * "Host a Live Route" form: publishes a trip with `POST /v1/trips`.
 * Native <dialog> gives focus trapping, Escape to close and an inert page.
 * A cancelled draft is kept until it is published.
 */
export function HostRouteDialog({ open, onClose, onPublished, onUnauthorized }: HostRouteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  // Row ids feed the inputs' DOM ids, so the first row has a fixed id that
  // matches between the server render and hydration. Later rows are added only
  // from event handlers, so they take ids from a per-instance counter.
  const [rows, setRows] = useState<ItineraryRow[]>(() => [blankRow(0)]);
  const nextRowId = useRef(1);
  const newRow = () => blankRow(nextRowId.current++);
  // Same rule for destination rows.
  const [destRows, setDestRows] = useState<DestinationRow[]>(() => [blankDestination(0)]);
  const nextDestId = useRef(1);
  // Duration follows the arrival at the final destination until the host types their own.
  const [durationTouched, setDurationTouched] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cover, setCover] = useState<CoverState>({ status: "empty" });
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const coverUploadRef = useRef<AbortController | null>(null);

  // Free the preview's object URL when it is replaced or the dialog unmounts.
  const previewUrl = cover.status === "uploading" || cover.status === "ready" ? cover.previewUrl : null;
  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);
  useEffect(() => () => coverUploadRef.current?.abort(), []);

  // Date picker bounds come from the visitor's clock, so they are read when the
  // dialog opens, never while rendering: the header is prerendered on the server.
  const [dateBounds, setDateBounds] = useState<{ min: string; max: string } | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setDateBounds({ min: localDate(0), max: localDate(MAX_DAYS_OUT) });
      dialog.showModal();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
  };

  const clearError = (...keys: string[]) => {
    setErrors((prev) => {
      if (!keys.some((k) => k in prev)) return prev;
      const next = { ...prev };
      for (const k of keys) delete next[k];
      return next;
    });
  };

  const seats = Number(form.seats);
  const seatsValid = Number.isInteger(seats) && seats >= MIN_SEATS && seats <= MAX_SEATS;
  const costMinor = toMinorUnits(form.cost, form.currency);
  const totalMinor = seatsValid && costMinor !== null ? costMinor * (seats + 1) : null;

  const duration = Number(form.duration);
  const shortestDuration = minDuration(form.date, destRows);

  /**
   * Applies new destination rows, keeps dates in travel order and the duration
   * in step. The final destination never has a departure: the trip ends there.
   */
  const applyDestinations = (rowsNext: DestinationRow[], departure = form.date) => {
    const last = rowsNext.length - 1;
    const dates = alignStopDates(
      departure,
      rowsNext.map((r, i) => (i === last ? { arrival: r.arrival, departure: "" } : r)),
    );
    const ordered = rowsNext.map((r, i) => ({ ...r, ...dates[i] }));
    setDestRows(ordered);
    if (!durationTouched) {
      const d = minDuration(departure, ordered);
      if (d !== null) set("duration", String(Math.min(d, MAX_DURATION)));
    }
  };

  /** Error keys of every destination date, cleared together since dates move together. */
  const destinationDateKeys = () =>
    destRows.flatMap((r) => [destinationErrorKey(r.id, "arrival_date"), destinationErrorKey(r.id, "departure_date")]);

  const changeDeparture = (date: string) => {
    set("date", date);
    clearError("departure_date", "duration_days");
    // Rows without dates get the defaults (arrive as the previous stop is left, stay a night).
    const filled: DestinationRow[] = [];
    for (const r of destRows) {
      filled.push(r.arrival || !date ? r : { ...r, ...nextStopDates(date, filled) });
    }
    applyDestinations(filled, date);
  };

  const changeDestinationCity = (rowId: number, city: City | null) => {
    setDestRows((rs) => rs.map((r) => (r.id === rowId ? { ...r, city } : r)));
    clearError(destinationErrorKey(rowId, "city_id"), "destinations");
  };

  const changeArrival = (rowId: number, arrival: string) => {
    // Leaving can't come before arriving: a departure left behind moves with the arrival.
    applyDestinations(destRows.map((r) => (r.id === rowId ? { ...r, arrival } : r)));
    clearError(...destinationDateKeys(), "duration_days");
  };

  const changeStopDeparture = (rowId: number, departure: string) => {
    applyDestinations(destRows.map((r) => (r.id === rowId ? { ...r, departure } : r)));
    clearError(...destinationDateKeys(), "duration_days");
  };

  const addDestination = () => {
    if (destRows.length >= MAX_DESTINATIONS) return;
    // The old final destination becomes a stop on the way, so it needs a
    // departure: default to one night after arriving.
    const earlier = destRows.map((r, i) =>
      i === destRows.length - 1 && r.arrival && !r.departure ? { ...r, departure: addDays(r.arrival, 1) } : r,
    );
    applyDestinations([...earlier, blankDestination(nextDestId.current++, nextStopDates(form.date, earlier))]);
    clearError("destinations");
  };

  const removeDestination = (rowId: number) => {
    if (destRows.length <= 1) return;
    applyDestinations(destRows.filter((r) => r.id !== rowId));
    clearError(
      destinationErrorKey(rowId, "city_id"),
      destinationErrorKey(rowId, "arrival_date"),
      destinationErrorKey(rowId, "departure_date"),
      "duration_days",
    );
  };

  const updateRow = (rowId: number, patch: Partial<ItineraryRow>) => {
    setRows((rs) => rs.map((r) => (r.id === rowId ? { ...r, ...patch } : r)));
  };

  const removeRow = (rowId: number) => {
    setRows((rs) => (rs.length === 1 ? [newRow()] : rs.filter((r) => r.id !== rowId)));
    clearError(`row:${rowId}.title`, `row:${rowId}.description`);
  };

  const handleCoverPicked = async (file: File | undefined) => {
    if (!file) return;
    coverUploadRef.current?.abort();
    const controller = new AbortController();
    coverUploadRef.current = controller;
    clearError("cover_image_key");

    let blob: Blob;
    try {
      blob = await prepareCoverImage(file);
    } catch (err) {
      setCover({ status: "error", message: err instanceof ImageError ? err.message : "Couldn't read that photo." });
      return;
    }
    if (controller.signal.aborted) return;

    const preview = URL.createObjectURL(blob);
    setCover({ status: "uploading", previewUrl: preview });
    try {
      const key = await uploadTripCover(blob, controller.signal);
      if (!controller.signal.aborted) setCover({ status: "ready", previewUrl: preview, key });
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      setCover({
        status: "error",
        message:
          err instanceof ApiError && err.status === 503
            ? "Photo uploads aren't available right now. You can publish without one."
            : "Couldn't upload that photo. Try again or publish without one.",
      });
    }
  };

  const removeCover = () => {
    coverUploadRef.current?.abort();
    setCover({ status: "empty" });
    clearError("cover_image_key");
  };

  const validate = (): FieldErrors => {
    const errs: FieldErrors = {};
    if (!form.origin) errs.origin_city_id = "Choose where you're leaving from";
    if (!form.date) errs.departure_date = "Pick a departure date";
    else if (form.date < localDate(0)) errs.departure_date = "Must not be in the past";
    else if (form.date > localDate(MAX_DAYS_OUT)) errs.departure_date = `Must be within ${MAX_DAYS_OUT} days`;

    const seen = new Set([form.origin?.id]);
    // previous: the latest date so far (the trip's departure, then each stop's dates).
    let previous = form.date;
    const lastAllowed = maxStopDateFor(form.date, MAX_DURATION);
    destRows.forEach((row, i) => {
      const cityKey = destinationErrorKey(row.id, "city_id");
      const dateKey = destinationErrorKey(row.id, "arrival_date");
      const leaveKey = destinationErrorKey(row.id, "departure_date");
      if (!row.city) errs[cityKey] = i === destRows.length - 1 ? "Choose your final destination" : "Choose a destination or remove this row";
      else if (row.city.id === form.origin?.id) errs[cityKey] = "This is your origin; pick a different destination";
      else if (seen.has(row.city.id)) errs[cityKey] = "Already on this trip";
      if (row.city) seen.add(row.city.id);

      if (!row.arrival) errs[dateKey] = "Pick a tentative arrival date";
      else if (previous && row.arrival < previous)
        errs[dateKey] = i === 0 ? "Can't be before the departure date" : "Can't be before leaving the previous stop";
      else if (lastAllowed && row.arrival > lastAllowed) errs[dateKey] = `Must be within ${MAX_DURATION} days of departure`;
      if (row.arrival) previous = row.arrival;

      if (i === destRows.length - 1) return; // the trip ends at the final destination: no departure
      if (!row.departure) errs[leaveKey] = "Pick a tentative departure date";
      else if (row.arrival && row.departure < row.arrival) errs[leaveKey] = "Can't be before the arrival date";
      else if (previous && row.departure < previous) errs[leaveKey] = "Can't be before leaving the previous stop";
      else if (lastAllowed && row.departure > lastAllowed) errs[leaveKey] = `Must be within ${MAX_DURATION} days of departure`;
      if (row.departure) previous = row.departure;
    });

    if (!Number.isInteger(duration) || duration < MIN_DURATION || duration > MAX_DURATION)
      errs.duration_days = `Between ${MIN_DURATION} and ${MAX_DURATION} days`;
    else if (shortestDuration !== null && shortestDuration <= MAX_DURATION && duration < shortestDuration)
      errs.duration_days = `At least ${shortestDuration} days to cover your arrival at the final destination`;

    if (!seatsValid) errs.open_seats = `Between ${MIN_SEATS} and ${MAX_SEATS}`;
    if (costMinor === null || costMinor < 10 ** minorUnitDigits(form.currency))
      errs.cost_per_seat_minor = `Enter a cost per seat of at least ${currencySymbol(form.currency)}1`;
    if (!form.summary.trim()) errs.summary = "Add a short summary of the trip";

    const filledRows = rows.filter((r) => r.title.trim() || r.description.trim());
    if (filledRows.length === 0) errs[`row:${rows[0].id}.title`] = "Add at least one itinerary item";
    for (const row of rows) {
      if (!row.title.trim() && row.description.trim()) errs[`row:${row.id}.title`] = "Give this row a title";
    }
    return errs;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);

    const clientErrors = validate();
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length > 0) return;

    // The API drops blank rows and reports errors by index in what remains.
    const sentRows = rows.filter((r) => r.title.trim() || r.description.trim());
    const body: CreateTripRequest = {
      origin_city_id: form.origin?.id ?? "",
      destinations: destRows.map((r, i) => ({
        city_id: r.city?.id ?? "",
        arrival_date: r.arrival,
        departure_date: i === destRows.length - 1 ? null : r.departure,
      })),
      departure_date: form.date,
      duration_days: duration,
      open_seats: seats,
      currency: form.currency,
      cost_per_seat_minor: costMinor ?? 0,
      summary: form.summary.trim(),
      cover_image_key: cover.status === "ready" ? cover.key : null,
      itinerary: sentRows.map((r) => ({ title: r.title.trim(), description: r.description.trim() })),
    };

    setSubmitting(true);
    try {
      const trip = await createTrip(body);
      setForm(EMPTY_FORM);
      setRows([newRow()]);
      setDestRows([blankDestination(nextDestId.current++)]);
      setDurationTouched(false);
      setCover({ status: "empty" });
      setErrors({});
      onPublished(trip);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setFormError("Your session has expired. Log in again to publish; your draft is kept.");
        onUnauthorized();
      } else if (err instanceof ApiError && err.status === 422) {
        const mapped: FieldErrors = {};
        for (const [key, message] of Object.entries(err.fields)) {
          const row = /^itinerary\[(\d+)\]\.(title|description)$/.exec(key);
          const target = row && sentRows[Number(row[1])];
          const dest = /^destinations\[(\d+)\]\.(city_id|arrival_date|departure_date)$/.exec(key);
          const destRow = dest && destRows[Number(dest[1])];
          if (target) mapped[`row:${target.id}.${row[2]}`] = capitalize(message);
          else if (destRow) mapped[destinationErrorKey(destRow.id, dest[2] as DestinationField)] = capitalize(message);
          else if (key === "itinerary") mapped[`row:${rows[0].id}.title`] = capitalize(message);
          else mapped[key] = capitalize(message);
        }
        setErrors(mapped);
        setFormError("Some details need fixing before this route can go live.");
      } else if (err instanceof ApiError && err.status === 0) {
        setFormError("Couldn't reach Viaco. Check your connection and try again.");
      } else {
        setFormError("Something went wrong publishing your route. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const errorProps = (key: string, inputId: string) =>
    errors[key] ? { "aria-invalid": true as const, "aria-describedby": `${inputId}-error` } : {};

  // Server errors without a field of their own.
  const fieldKeys = new Set([
    "origin_city_id",
    "destinations",
    "departure_date",
    "duration_days",
    "open_seats",
    "currency",
    "cost_per_seat_minor",
    "summary",
    "cover_image_key",
  ]);
  const otherErrors = Object.entries(errors).filter(
    ([k]) => !fieldKeys.has(k) && !k.startsWith("row:") && !k.startsWith("dest:"),
  );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={id("title")}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-3xl border border-white/[0.08] bg-obsidian-800 p-0 text-slate-50 shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-6 p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id={id("title")} className="font-display text-2xl font-bold text-white">
              Host a Live Route
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Publish your leg to the radar &amp; traveler calendar immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-m-1.5 cursor-pointer rounded-lg p-2.5 text-slate-400 transition-colors hover:bg-white/[0.07] hover:text-white"
          >
            <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field label="From City" htmlFor={id("origin")} error={errors.origin_city_id}>
            <CityPicker
              id={id("origin")}
              value={form.origin}
              onChange={(city) => {
                set("origin", city);
                clearError("origin_city_id");
              }}
              placeholder="Search a city, e.g. Bengaluru"
              {...errorProps("origin_city_id", id("origin"))}
            />
          </Field>

          <Field label="Departure Date" htmlFor={id("date")} error={errors.departure_date}>
            <input
              id={id("date")}
              type="date"
              value={form.date}
              min={dateBounds?.min}
              max={dateBounds?.max}
              onChange={(e) => changeDeparture(e.target.value)}
              className={`${inputClass} [color-scheme:dark]`}
              {...errorProps("departure_date", id("date"))}
            />
          </Field>
        </div>

        <DestinationsEditor
          idPrefix={uid}
          origin={form.origin}
          departure={form.date}
          rows={destRows}
          max={MAX_DESTINATIONS}
          maxStopDate={maxStopDateFor(form.date, MAX_DURATION)}
          errors={errors}
          listError={errors.destinations}
          onCityChange={changeDestinationCity}
          onArrivalChange={changeArrival}
          onDepartureChange={changeStopDeparture}
          onAdd={addDestination}
          onRemove={removeDestination}
        />

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field
            label={
              <>
                Trip Duration <span className="font-normal text-slate-500">(days)</span>
              </>
            }
            htmlFor={id("duration")}
            error={errors.duration_days}
          >
            <input
              id={id("duration")}
              type="number"
              inputMode="numeric"
              min={shortestDuration ?? MIN_DURATION}
              max={MAX_DURATION}
              step={1}
              placeholder="3"
              value={form.duration}
              onChange={(e) => {
                set("duration", e.target.value);
                setDurationTouched(true);
                clearError("duration_days");
              }}
              className={inputClass}
              {...errorProps("duration_days", id("duration"))}
            />
          </Field>

          <Field label="Open Seats" htmlFor={id("seats")} error={errors.open_seats}>
            <input
              id={id("seats")}
              type="number"
              inputMode="numeric"
              min={MIN_SEATS}
              max={MAX_SEATS}
              step={1}
              value={form.seats}
              onChange={(e) => {
                set("seats", e.target.value);
                clearError("open_seats");
              }}
              className={inputClass}
              {...errorProps("open_seats", id("seats"))}
            />
          </Field>
        </div>

        <div className={panelClass}>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Field label="Currency" htmlFor={id("currency")} error={errors.currency}>
              <div className="relative">
                <select
                  id={id("currency")}
                  value={form.currency}
                  onChange={(e) => {
                    set("currency", e.target.value as CurrencyCode);
                    clearError("currency", "cost_per_seat_minor");
                  }}
                  className={`${inputClass} cursor-pointer appearance-none pr-10 font-medium`}
                  {...errorProps("currency", id("currency"))}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} ({c.symbol}) — {c.name}
                    </option>
                  ))}
                </select>
                <SelectChevron />
              </div>
            </Field>

            <Field
              label={
                <>
                  Est. Cost Split (<span className="text-emerald-400">{form.currency}</span>) / seat
                </>
              }
              htmlFor={id("cost")}
              error={errors.cost_per_seat_minor}
            >
              <div className="relative">
                <span
                  className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-sm font-semibold text-emerald-400"
                  aria-hidden
                >
                  {currencySymbol(form.currency)}
                </span>
                <input
                  id={id("cost")}
                  type="number"
                  inputMode="decimal"
                  min={1}
                  step={minorUnitDigits(form.currency) === 0 ? 1 : 0.01}
                  placeholder="1800"
                  value={form.cost}
                  onChange={(e) => {
                    set("cost", e.target.value);
                    clearError("cost_per_seat_minor");
                  }}
                  className={`${inputClass} pl-14 [color-scheme:dark]`}
                  {...errorProps("cost_per_seat_minor", id("cost"))}
                />
              </div>
            </Field>
          </div>

          <div className="mt-5 flex items-center justify-between gap-4 border-t border-white/[0.07] pt-4 text-sm">
            <span className="text-slate-400">
              Total Trip Estimate ({seatsValid ? seats + 1 : "–"} seats incl. host)
            </span>
            <span className="font-semibold text-emerald-400" aria-live="polite">
              {totalMinor !== null ? formatMinorUnits(totalMinor, form.currency) : "—"}
            </span>
          </div>
        </div>

        <div className={panelClass}>
          <p className="text-sm font-semibold text-white">
            Trip Cover Image <span className="font-normal text-slate-500">(Optional)</span>
          </p>
          <p className="mt-0.5 text-sm text-slate-400">Attach a destination or vehicle photo to display in Trip Details.</p>
          <input
            ref={coverInputRef}
            id={id("cover")}
            type="file"
            accept={ACCEPTED_IMAGE_TYPES.join(",")}
            className="sr-only"
            onChange={(e) => {
              void handleCoverPicked(e.target.files?.[0]);
              e.target.value = ""; // allow picking the same file again
            }}
          />

          {cover.status === "uploading" || cover.status === "ready" ? (
            <div className="relative mt-4 overflow-hidden rounded-2xl border border-white/[0.08]">
              {/* Local object URL preview; next/image can't optimise blob: URLs. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={cover.previewUrl} alt="Trip cover preview" className="h-48 w-full object-cover" />
              {cover.status === "uploading" ? (
                <div className="absolute inset-0 flex items-center justify-center gap-2 bg-black/55 text-sm font-medium text-white">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden />
                  Uploading photo…
                </div>
              ) : null}
              <div className="absolute top-3 right-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => coverInputRef.current?.click()}
                  disabled={cover.status === "uploading"}
                  className="cursor-pointer rounded-lg bg-black/60 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur transition-colors hover:bg-black/75 disabled:opacity-50"
                >
                  Replace
                </button>
                <button
                  type="button"
                  onClick={removeCover}
                  className="cursor-pointer rounded-lg bg-black/60 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur transition-colors hover:bg-rose-500/80"
                >
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => coverInputRef.current?.click()}
              aria-describedby={errors.cover_image_key || cover.status === "error" ? id("cover-error") : undefined}
              className="mt-4 flex w-full cursor-pointer items-center justify-center gap-4 rounded-2xl border border-dashed border-white/[0.12] px-4 py-6 text-left transition-colors hover:border-emerald-400/50 hover:bg-emerald-500/[0.04]"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <circle cx="8.5" cy="10" r="1.5" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 16l-5-5-6 6-2-2-5 5" />
                </svg>
              </span>
              <span>
                <span className="block text-sm font-semibold text-white">Click to attach a trip photo</span>
                <span className="block text-sm text-slate-400">JPG, PNG, or WebP</span>
              </span>
            </button>
          )}
          <FieldError
            id={id("cover-error")}
            message={errors.cover_image_key ?? (cover.status === "error" ? cover.message : undefined)}
          />
        </div>

        <Field label="Trip Summary" htmlFor={id("summary")} error={errors.summary}>
          <textarea
            id={id("summary")}
            rows={2}
            maxLength={MAX_SUMMARY}
            placeholder="Leaving early morning, splitting fuel and highway tolls equally. Good music and photo stops welcome!"
            value={form.summary}
            onChange={(e) => {
              set("summary", e.target.value);
              clearError("summary");
            }}
            className={`${inputClass} resize-y`}
            {...errorProps("summary", id("summary"))}
          />
        </Field>

        <div className={panelClass}>
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-white">Trip Itinerary &amp; Item Descriptions</p>
              <p className="mt-0.5 text-sm text-slate-400">Add each day or stop as its own row with its description right beside it.</p>
            </div>
            <button
              type="button"
              onClick={() => setRows((rs) => [...rs, newRow()])}
              disabled={rows.length >= MAX_ROWS}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2 text-sm font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" d="M12 5v14M5 12h14" />
              </svg>
              Add Row
            </button>
          </div>

          <div className="mt-4 hidden grid-cols-[minmax(0,2fr)_minmax(0,3fr)_2.5rem] gap-3 px-2 text-xs font-semibold tracking-wider text-slate-500 sm:grid">
            <span>ITINERARY ITEM</span>
            <span>ITEM DESCRIPTION</span>
          </div>

          <ol className="mt-2 space-y-3">
            {rows.map((row, index) => {
              const titleId = id(`row-${row.id}-title`);
              const descId = id(`row-${row.id}-desc`);
              const titleKey = `row:${row.id}.title`;
              const descKey = `row:${row.id}.description`;
              return (
                <li key={row.id} className="rounded-2xl border border-white/[0.07] bg-obsidian-850 p-3 sm:p-4">
                  <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 sm:grid-cols-[auto_minmax(0,2fr)_minmax(0,3fr)_auto]">
                    <span className="mt-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 font-mono text-xs font-semibold text-emerald-300">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <div>
                      <label htmlFor={titleId} className="sr-only">
                        Itinerary item {index + 1}
                      </label>
                      <input
                        id={titleId}
                        maxLength={MAX_ROW_TITLE}
                        placeholder={`Day ${index + 1}: Early Departure`}
                        value={row.title}
                        onChange={(e) => {
                          updateRow(row.id, { title: e.target.value });
                          clearError(titleKey);
                        }}
                        className={`${inputClass} py-2.5 font-semibold`}
                        {...errorProps(titleKey, titleId)}
                      />
                      <FieldError id={`${titleId}-error`} message={errors[titleKey]} />
                    </div>
                    <button
                      type="button"
                      onClick={() => removeRow(row.id)}
                      aria-label={`Remove itinerary item ${index + 1}`}
                      className="order-last mt-0.5 flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border border-white/[0.08] text-slate-400 transition-colors hover:border-rose-400/40 hover:text-rose-300 sm:order-none sm:col-start-4 sm:row-start-1"
                    >
                      <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                    <div className="col-span-3 sm:col-span-1 sm:col-start-3 sm:row-start-1">
                      <label htmlFor={descId} className="sr-only">
                        Description for item {index + 1}
                      </label>
                      <textarea
                        id={descId}
                        rows={2}
                        maxLength={MAX_ROW_DESC}
                        placeholder="6:00 AM meetup at central hub with a scenic breakfast stop en route."
                        value={row.description}
                        onChange={(e) => {
                          updateRow(row.id, { description: e.target.value });
                          clearError(descKey);
                        }}
                        className={`${inputClass} resize-y py-2.5`}
                        {...errorProps(descKey, descId)}
                      />
                      <FieldError id={`${descId}-error`} message={errors[descKey]} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>

        {formError || otherErrors.length > 0 ? (
          <div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {formError ? <p>{formError}</p> : null}
            {otherErrors.map(([key, message]) => (
              <p key={key}>
                {key.replace(/_/g, " ")}: {message}
              </p>
            ))}
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-xl px-5 py-3 text-base font-medium text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || cover.status === "uploading"}
            aria-busy={submitting}
            className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-emerald-400 px-6 py-3 text-base font-bold text-slate-950 shadow-lg shadow-emerald-500/25 transition-all hover:bg-emerald-300 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-900/30 border-t-slate-900" aria-hidden />
            ) : null}
            {submitting ? "Publishing…" : "Publish Live on Radar"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AutoGrowTextarea } from "@/components/ui/AutoGrowTextarea";
import { Modal } from "@/components/ui/Modal";
import { ApiError } from "@/lib/api/client";
import { createTrip, uploadTripCover } from "../api";
import { ImageError, prepareCoverImage, type PreparedImage } from "../lib/image";
import { CoverImageField, type CoverState } from "./CoverImageField";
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
 * Built on the shared Modal (native <dialog>: focus trap, Escape, inert page).
 * A cancelled draft is kept until it is published.
 */
export function HostRouteDialog({ open, onClose, onPublished, onUnauthorized }: HostRouteDialogProps) {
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
  const coverUploadRef = useRef<AbortController | null>(null);

  // Free the preview's object URL when it is replaced or the dialog unmounts.
  const previewUrl = cover.status === "uploading" || cover.status === "ready" ? cover.photo.previewUrl : null;
  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);
  useEffect(() => () => coverUploadRef.current?.abort(), []);

  // Date picker bounds come from the visitor's clock, so they are read when the
  // dialog opens, never while rendering: the header is prerendered on the server.
  const [dateBounds, setDateBounds] = useState<{ min: string; max: string } | null>(null);

  // After a failed publish, bring the first problem into view (the actions are
  // pinned below the form, so it may be scrolled away): focus the first invalid
  // field, else show the form-level message.
  const [revealRequest, setRevealRequest] = useState(0);
  useEffect(() => {
    if (revealRequest === 0) return;
    const form = document.getElementById(id("form"));
    const target =
      form?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? form?.querySelector<HTMLElement>('[role="alert"]');
    if (!target) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
    if (target.matches("input, select, textarea")) target.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- id() is stable for this instance
  }, [revealRequest]);
  const revealProblem = () => setRevealRequest((n) => n + 1);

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

  // "Add day" puts the cursor in the new row's title once it is on screen.
  const focusRowId = useRef<number | null>(null);
  useEffect(() => {
    if (focusRowId.current === null) return;
    document.getElementById(id(`row-${focusRowId.current}-title`))?.focus();
    focusRowId.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- id() is stable for this instance
  }, [rows]);
  const addRow = () => {
    const row = newRow();
    focusRowId.current = row.id;
    setRows((rs) => [...rs, row]);
  };

  const removeRow = (rowId: number) => {
    setRows((rs) => (rs.length === 1 ? [newRow()] : rs.filter((r) => r.id !== rowId)));
    clearError(`row:${rowId}.title`, `row:${rowId}.description`);
  };

  const handleCoverPicked = async (file: File) => {
    coverUploadRef.current?.abort();
    const controller = new AbortController();
    coverUploadRef.current = controller;
    clearError("cover_image_key");
    setCover({ status: "processing" });

    let prepared: PreparedImage;
    try {
      prepared = await prepareCoverImage(file);
    } catch (err) {
      if (controller.signal.aborted) return;
      setCover({ status: "error", message: err instanceof ImageError ? err.message : "Couldn't read that photo." });
      return;
    }
    if (controller.signal.aborted) return;

    const { blob } = prepared;
    const previewUrl = URL.createObjectURL(blob);
    // Decode before showing, so the thumbnail appears with the box, not a beat later.
    const decoder = new Image();
    decoder.src = previewUrl;
    await decoder.decode().catch(() => {});
    if (controller.signal.aborted) {
      URL.revokeObjectURL(previewUrl);
      return;
    }
    const photo = {
      previewUrl,
      width: prepared.width,
      height: prepared.height,
      bytes: blob.size,
      originalBytes: prepared.originalBytes,
      type: blob.type === "image/webp" ? "WebP" : "JPEG",
    };
    setCover({ status: "uploading", photo });
    try {
      const key = await uploadTripCover(blob, controller.signal);
      if (!controller.signal.aborted) setCover({ status: "ready", photo, key });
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

    // The itinerary is optional; a row with a description needs a title.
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
    if (Object.keys(clientErrors).length > 0) {
      revealProblem();
      return;
    }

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
      revealProblem();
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
    <Modal
      open={open}
      onClose={onClose}
      onOpen={() => setDateBounds({ min: localDate(0), max: localDate(MAX_DAYS_OUT) })}
      title="Host a Live Route"
      description="Publish your leg to the radar & traveler calendar immediately."
      icon={
        <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
          <circle cx="6" cy="18" r="2.2" />
          <circle cx="18" cy="6" r="2.2" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 17.5c4-.5 3-5.5 5-8s3-1.5 3-1.5" />
        </svg>
      }
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary px-5 py-3 text-base">
            Cancel
          </button>
          <button
            type="submit"
            form={id("form")}
            disabled={submitting || cover.status === "uploading" || cover.status === "processing"}
            aria-busy={submitting}
            className="btn btn-primary px-5 py-3 text-base font-bold sm:px-6"
          >
            {submitting ? (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-900/30 border-t-slate-900" aria-hidden />
            ) : null}
            {submitting ? (
              "Publishing…"
            ) : cover.status === "uploading" || cover.status === "processing" ? (
              "Uploading photo…"
            ) : (
              <>
                Publish<span className="hidden sm:inline"> Live on Radar</span>
              </>
            )}
          </button>
        </>
      }
    >
      <form id={id("form")} onSubmit={handleSubmit} noValidate className="space-y-6">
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
              className={inputClass}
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
                Trip Duration <span className="font-normal text-fg-subtle">(days)</span>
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
                  Est. Cost Split (<span className="text-accent-soft">{form.currency}</span>) / seat
                </>
              }
              htmlFor={id("cost")}
              error={errors.cost_per_seat_minor}
            >
              <div className="relative">
                <span
                  className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-sm font-semibold text-accent"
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
                  className={`${inputClass} pl-14`}
                  {...errorProps("cost_per_seat_minor", id("cost"))}
                />
              </div>
            </Field>
          </div>

          <div className="mt-5 flex items-center justify-between gap-4 border-t border-tint/[0.07] pt-4 text-sm">
            <span className="text-fg-muted">
              Total Trip Estimate ({seatsValid ? seats + 1 : "–"} seats incl. host)
            </span>
            <span className="font-semibold text-accent-soft" aria-live="polite">
              {totalMinor !== null ? formatMinorUnits(totalMinor, form.currency) : "—"}
            </span>
          </div>
        </div>

        <CoverImageField
          id={id("cover")}
          cover={cover}
          error={errors.cover_image_key}
          onPick={(file) => void handleCoverPicked(file)}
          onRemove={removeCover}
        />

        <Field label="Trip Summary" htmlFor={id("summary")} error={errors.summary}>
          <AutoGrowTextarea
            id={id("summary")}
            maxLength={MAX_SUMMARY}
            placeholder="Leaving early morning, splitting fuel and highway tolls equally. Good music and photo stops welcome!"
            value={form.summary}
            onChange={(e) => {
              set("summary", e.target.value);
              clearError("summary");
            }}
            className={`${inputClass} min-h-[4.75rem] max-h-56`}
            {...errorProps("summary", id("summary"))}
          />
        </Field>

        <div className={panelClass}>
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-fg">
                Trip Itinerary <span className="font-normal text-fg-subtle">(Optional)</span>
              </p>
              <p className="mt-0.5 text-sm text-fg-muted">Plan it day by day or stop by stop, in order.</p>
            </div>
            <button
              type="button"
              onClick={addRow}
              disabled={rows.length >= MAX_ROWS}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-2 text-sm font-semibold text-accent-soft transition-colors hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" d="M12 5v14M5 12h14" />
              </svg>
              Add day
            </button>
          </div>

          {/* A timeline: numbered dots joined by a line, each with its title and plan. */}
          <ol className="mt-5">
            {rows.map((row, index) => {
              const titleId = id(`row-${row.id}-title`);
              const descId = id(`row-${row.id}-desc`);
              const titleKey = `row:${row.id}.title`;
              const descKey = `row:${row.id}.description`;
              const last = index === rows.length - 1;
              return (
                <li key={row.id} className={`relative grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 ${last ? "" : "pb-6"}`}>
                  {!last ? (
                    <span aria-hidden className="absolute top-11 bottom-1 left-4 w-px -translate-x-1/2 bg-emerald-500/30" />
                  ) : null}
                  <span
                    aria-hidden
                    className="mt-1.5 flex h-8 w-8 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/15 font-mono text-xs font-semibold text-accent-soft"
                  >
                    {index + 1}
                  </span>
                  <div className="min-w-0 space-y-2">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <label htmlFor={titleId} className="sr-only">
                          Itinerary item {index + 1} title
                        </label>
                        <input
                          id={titleId}
                          maxLength={MAX_ROW_TITLE}
                          placeholder={`Day ${index + 1}: Early departure`}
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
                        className="-mr-2 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-fg-subtle transition-colors hover:bg-rose-500/10 hover:text-danger sm:mr-0"
                      >
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                    <div className="sm:pr-[3.25rem]">
                      <label htmlFor={descId} className="sr-only">
                        Itinerary item {index + 1} description
                      </label>
                      <AutoGrowTextarea
                        id={descId}
                        maxLength={MAX_ROW_DESC}
                        placeholder="What's planned: meetup time and place, stops, stays…"
                        value={row.description}
                        onChange={(e) => {
                          updateRow(row.id, { description: e.target.value });
                          clearError(descKey);
                        }}
                        className={`${inputClass} min-h-24 max-h-56 py-2.5`}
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
          <div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-danger">
            {formError ? <p>{formError}</p> : null}
            {otherErrors.map(([key, message]) => (
              <p key={key}>
                {key.replace(/_/g, " ")}: {message}
              </p>
            ))}
          </div>
        ) : null}

      </form>
    </Modal>
  );
}

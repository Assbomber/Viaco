"use client";

import { startTransition, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AutoGrowTextarea } from "@/components/ui/AutoGrowTextarea";
import { refreshHomeAfterPublish } from "@/features/home/api/refreshHome";
import { ApiError } from "@/lib/api/client";
import { createTrip, updateTrip, uploadTripCover } from "../api";
import { DEFAULT_ADJUST, ImageError, loadCoverSource, renderCover, type CoverAdjust, type CoverSource } from "../lib/image";
import { CURRENCIES, currencySymbol, formatMinorUnits, minorUnitDigits, toMinorUnits } from "../lib/money";
import { addDays, alignStopDates, formatShortDate, minDuration, nextStopDates } from "../lib/tripDates";
import { editableStops, hasDeparted } from "../lib/tripEdit";
import { TRIP_RULES } from "../lib/tripRules";
import type { City, CreateTripRequest, CurrencyCode, Trip } from "../types";
import { CityPicker } from "./CityPicker";
import { CoverImageField, FramedCover, type CoverState } from "./CoverImageField";
import {
  DestinationsEditor,
  destinationErrorKey,
  maxStopDateFor,
  type DestinationField,
  type DestinationRow,
} from "./DestinationsEditor";
import { Field, FieldError, SelectChevron, inputClass, panelClass, panelHelpClass, panelTitleClass } from "./formParts";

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

/** The form filled with an existing trip. */
function formFor(trip: Trip): FormState {
  return {
    origin: trip.origin,
    date: trip.departure_date,
    duration: String(trip.duration_days),
    seats: String(trip.open_seats),
    currency: trip.currency,
    cost: String(trip.cost_per_seat_minor / 10 ** minorUnitDigits(trip.currency)),
    summary: trip.summary,
  };
}

/**
 * Field errors keyed by API field name; itinerary rows use `row:<id>.title`
 * and destination rows `dest:<id>.city_id` / `dest:<id>.arrival_date`.
 */
type FieldErrors = Record<string, string>;

/** What Publish is doing: the cover is rendered and uploaded first, then the trip is created. */
type Phase = "idle" | "uploading" | "publishing";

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

const sameAdjust = (a: CoverAdjust, b: CoverAdjust) => a.fit === b.fit && a.zoom === b.zoom && a.x === b.x && a.y === b.y;

interface HostRouteFormProps {
  /** The trip to edit; without it the form publishes a new one. */
  trip?: Trip;
  /** The session expired while the form was open. */
  onUnauthorized: () => void;
  /**
   * The trip is saved and its page is opening. Called inside the navigation's
   * transition, so the page can swap in a fresh form without a flash.
   */
  onPublished: () => void;
}

/**
 * "Host a Live Route" form: publishes a trip with `POST /v1/trips` (/host), or
 * saves an existing one with `PUT /v1/trips/:id` (/trips/:id/edit), then opens
 * the trip's page. Laid out as the prototype.
 */
export function HostRouteForm({ trip: editing, onUnauthorized, onPublished }: HostRouteFormProps) {
  const router = useRouter();
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  // Once a trip is under way, its departure, price, seats and past stops are fixed.
  const departed = editing ? hasDeparted(editing) : false;
  const minSeats = Math.max(MIN_SEATS, editing?.seats_filled ?? 0);

  const [form, setForm] = useState<FormState>(() => (editing ? formFor(editing) : EMPTY_FORM));
  // Row ids feed the inputs' DOM ids, so the first rows have fixed ids that
  // match between the server render and hydration. Later rows are added only
  // from event handlers, so they take ids from a per-instance counter.
  const [rows, setRows] = useState<ItineraryRow[]>(() =>
    editing?.itinerary?.length
      ? editing.itinerary.map((item, i) => ({ id: i, title: item.title, description: item.description }))
      : [blankRow(0)],
  );
  const nextRowId = useRef(rows.length);
  const newRow = () => blankRow(nextRowId.current++);
  // Same rule for destination rows.
  const [destRows, setDestRows] = useState<DestinationRow[]>(() =>
    editing ? editableStops(editing).map((stop, i) => ({ id: i, ...stop })) : [blankDestination(0)],
  );
  const nextDestId = useRef(destRows.length);
  // Duration follows the arrival at the final destination until the host types their own.
  const [durationTouched, setDurationTouched] = useState(Boolean(editing));
  const [keepCover, setKeepCover] = useState(Boolean(editing?.cover_image_url));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [cover, setCover] = useState<CoverState>({ status: "empty" });
  const coverPickRef = useRef(0);
  // The last upload, so a retried publish doesn't upload the same framing again.
  const uploaded = useRef<{ source: CoverSource; adjust: CoverAdjust; key: string } | null>(null);

  // Free the decoded photo and its preview URL when it is replaced or the page unmounts.
  const source = cover.status === "ready" ? cover.source : null;
  useEffect(() => {
    if (!source) return;
    return () => {
      URL.revokeObjectURL(source.url);
      source.bitmap.close();
    };
  }, [source]);

  // Date picker bounds come from the visitor's clock, so they are read after
  // mounting, never while rendering on the server.
  const [dateBounds, setDateBounds] = useState<{ min: string; max: string } | null>(null);
  useEffect(() => {
    setDateBounds({ min: localDate(0), max: localDate(MAX_DAYS_OUT) });
  }, []);

  // After a failed publish, bring the first problem into view: focus the first
  // invalid field, else show the form-level message.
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
  const seatsValid = Number.isInteger(seats) && seats >= minSeats && seats <= MAX_SEATS;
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

  // "Add Row" puts the cursor in the new row's title once it is on screen.
  const focusRowId = useRef<number | null>(null);
  useEffect(() => {
    if (focusRowId.current === null) return;
    document.getElementById(id(`row-${focusRowId.current}-title`))?.focus();
    focusRowId.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- id() is stable for this instance
  }, [rows]);
  const addRow = () => {
    if (rows.length >= MAX_ROWS) return;
    const row = newRow();
    focusRowId.current = row.id;
    setRows((rs) => [...rs, row]);
  };

  const removeRow = (rowId: number) => {
    setRows((rs) => (rs.length === 1 ? [newRow()] : rs.filter((r) => r.id !== rowId)));
    clearError(`row:${rowId}.title`, `row:${rowId}.description`);
  };

  const handleCoverPicked = async (file: File) => {
    const pick = ++coverPickRef.current;
    clearError("cover_image_key");
    setCover({ status: "loading" });
    try {
      const picked = await loadCoverSource(file);
      if (pick !== coverPickRef.current) {
        URL.revokeObjectURL(picked.url);
        picked.bitmap.close();
        return;
      }
      setCover({ status: "ready", source: picked, adjust: DEFAULT_ADJUST });
    } catch (err) {
      if (pick !== coverPickRef.current) return;
      setCover({ status: "error", message: err instanceof ImageError ? err.message : "Couldn't read that photo." });
    }
  };

  const adjustCover = (adjust: CoverAdjust) => {
    setCover((c) => (c.status === "ready" ? { ...c, adjust } : c));
  };

  const removeCover = () => {
    coverPickRef.current++;
    setCover({ status: "empty" });
    clearError("cover_image_key");
  };

  const validate = (): FieldErrors => {
    const errs: FieldErrors = {};
    if (!form.origin) errs.origin_city_id = "Choose where you're leaving from";
    if (!form.date) errs.departure_date = "Pick a departure date";
    else if (!departed && form.date < localDate(0)) errs.departure_date = "Must not be in the past";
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

    if (!seatsValid) errs.open_seats = `Between ${minSeats} and ${MAX_SEATS}`;
    if (costMinor === null || costMinor < 10 ** minorUnitDigits(form.currency))
      errs.cost_per_seat_minor = `Enter a cost per seat of at least ${currencySymbol(form.currency)}1`;
    if (!form.summary.trim()) errs.summary = "Add a short summary of the trip";

    // The itinerary is optional; a row with a description needs a title.
    for (const row of rows) {
      if (!row.title.trim() && row.description.trim()) errs[`row:${row.id}.title`] = "Give this row a title";
    }
    return errs;
  };

  /** Renders the framed cover and uploads it; returns its storage key, or null and shows why. */
  const uploadCover = async (): Promise<string | null | undefined> => {
    if (cover.status !== "ready") return undefined;
    const last = uploaded.current;
    if (last && last.source === cover.source && sameAdjust(last.adjust, cover.adjust)) return last.key;
    try {
      const blob = await renderCover(cover.source, cover.adjust);
      const key = await uploadTripCover(blob);
      uploaded.current = { source: cover.source, adjust: cover.adjust, key };
      return key;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setFormError("Your session has expired. Log in again to continue; your draft is kept.");
        onUnauthorized();
        return null;
      }
      setErrors((prev) => ({
        ...prev,
        cover_image_key:
          err instanceof ImageError
            ? err.message
            : err instanceof ApiError && err.status === 503
              ? "Photo uploads aren't available right now. Remove the photo to publish without one."
              : "Couldn't upload the photo. Try again, or remove it to publish without one.",
      }));
      return null;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phase !== "idle") return;
    setFormError(null);

    const clientErrors = validate();
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length > 0) {
      revealProblem();
      return;
    }

    setPhase("uploading");
    const coverKey = await uploadCover();
    if (coverKey === null) {
      setPhase("idle");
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
      cover_image_key: coverKey ?? null,
      itinerary: sentRows.map((r) => ({ title: r.title.trim(), description: r.description.trim() })),
    };

    setPhase("publishing");
    try {
      const trip = editing
        ? await updateTrip(editing.id, { ...body, keep_cover_image: keepCover && cover.status !== "ready" })
        : await createTrip(body);
      // The homepage must show the change on the next visit, not cached data.
      await refreshHomeAfterPublish().catch(() => undefined);
      // Stay busy while the trip page loads, so the button can't be pressed twice.
      // Next.js keeps visited pages alive in the background (React Activity), so
      // the page swaps in a fresh form in the same transition: coming back starts
      // over instead of showing this one still busy.
      startTransition(() => {
        router.push(editing ? `/trips/${trip.id}` : `/trips/${trip.id}?published=1`);
        onPublished();
      });
      return;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setFormError("Your session has expired. Log in again to continue; your draft is kept.");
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
        setFormError("Some details need fixing before this route can be saved.");
      } else if (err instanceof ApiError && err.status === 409) {
        setFormError(err.message);
      } else if (err instanceof ApiError && err.status === 0) {
        setFormError("Couldn't reach Viaco. Check your connection and try again.");
      } else {
        setFormError("Something went wrong saving your route. Please try again.");
      }
      revealProblem();
    }
    setPhase("idle");
  };

  const cancel = () => {
    // Back to where the host came from; home when the page was opened directly.
    if (window.history.length > 1) router.back();
    else router.push("/");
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
  const busy = phase !== "idle";
  // Itinerary inputs sit on a raised row inside the panel, so they take the page's field colour again.
  const rowInputClass = "field w-full rounded-lg px-2.5 text-base !bg-[var(--field)] sm:text-xs";

  const submitDisabled = busy || cover.status === "loading";
  const submitLabel =
    phase === "uploading" && cover.status === "ready"
      ? "Uploading photo…"
      : busy
        ? editing
          ? "Saving…"
          : "Publishing…"
        : editing
          ? "Save changes"
          : "Publish Live on Radar";
  const cancelLabel = editing ? "Discard changes" : "Cancel";
  const spinner = busy ? (
    <span className="h-4 w-4 animate-spin rounded-full border-2 border-current/30 border-t-current" aria-hidden />
  ) : null;

  // What the preview and the checklist show, from the form as it stands.
  const finalStop = destRows[destRows.length - 1];
  const stopsOnTheWay = destRows.filter((r) => r.city).length - (finalStop.city ? 1 : 0);
  const unitMinor = 10 ** minorUnitDigits(form.currency);
  const checklist = [
    { label: "Starting city", done: Boolean(form.origin) },
    { label: "Departure date", done: Boolean(form.date) },
    { label: "Destinations and arrival dates", done: destRows.every((r) => r.city && r.arrival) },
    { label: "Seats and cost per seat", done: seatsValid && costMinor !== null && costMinor >= unitMinor },
    { label: "Trip summary", done: Boolean(form.summary.trim()) },
  ];
  const doneCount = checklist.filter((c) => c.done).length;

  return (
    <form
      id={id("form")}
      onSubmit={handleSubmit}
      noValidate
      aria-busy={busy}
      className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8 xl:grid-cols-[minmax(0,1fr)_22rem]"
    >
      <div className="min-w-0 space-y-5">
        {departed ? (
          <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-warning">
            This trip is under way. You can change the summary, itinerary, photo, stops not yet reached and the end date.
          </p>
        ) : null}
        <FormSection step={1} title="Route" description="Where you start, when you leave, and every stop on the way.">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="From City" htmlFor={id("origin")} error={errors.origin_city_id}>
              <CityPicker
                id={id("origin")}
                value={form.origin}
                disabled={departed}
                onChange={(city) => {
                  set("origin", city);
                  clearError("origin_city_id");
                }}
                placeholder="Search a city, e.g. Bengaluru"
                className="px-3 py-2.5 sm:text-sm"
                {...errorProps("origin_city_id", id("origin"))}
              />
            </Field>

            <Field label="Departure Date" htmlFor={id("date")} error={errors.departure_date}>
              <input
                id={id("date")}
                type="date"
                value={form.date}
                disabled={departed}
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
        </FormSection>

        <FormSection step={2} title="Seats & cost" description="How long the trip runs, how many seats you offer, and the split per seat.">
          <div className="grid grid-cols-2 gap-3">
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
                min={minSeats}
                max={MAX_SEATS}
                step={1}
                value={form.seats}
                disabled={departed}
                onChange={(e) => {
                  set("seats", e.target.value);
                  clearError("open_seats");
                }}
                className={inputClass}
                {...errorProps("open_seats", id("seats"))}
              />
            </Field>
          </div>

          <div className={`${panelClass} space-y-2.5`}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <Field label="Currency" htmlFor={id("currency")} error={errors.currency}>
                  <div className="relative">
                    <select
                      id={id("currency")}
                      value={form.currency}
                      disabled={departed}
                      onChange={(e) => {
                        set("currency", e.target.value as CurrencyCode);
                        clearError("currency", "cost_per_seat_minor");
                      }}
                      className={`${inputClass} cursor-pointer appearance-none pr-9 font-medium`}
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
              </div>

              <div className="sm:col-span-7">
                <Field
                  label={
                    <>
                      Est. Cost Split (<span className="font-semibold text-accent-soft">{form.currency}</span>) / seat
                    </>
                  }
                  htmlFor={id("cost")}
                  error={errors.cost_per_seat_minor}
                >
                  <div className="relative">
                    <span
                      className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-xs font-bold text-accent select-none"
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
                      disabled={departed}
                      onChange={(e) => {
                        set("cost", e.target.value);
                        clearError("cost_per_seat_minor");
                      }}
                      className={`${inputClass} pl-12`}
                      {...errorProps("cost_per_seat_minor", id("cost"))}
                    />
                  </div>
                </Field>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-tint/[0.06] pt-2 text-[11px]">
              <span className="text-fg-muted">Total Trip Estimate ({seatsValid ? seats + 1 : "–"} seats incl. host)</span>
              <span className="font-display font-bold text-accent-soft" aria-live="polite">
                {totalMinor !== null ? formatMinorUnits(totalMinor, form.currency) : "—"}
              </span>
            </div>
          </div>
        </FormSection>

        <FormSection step={3} title="Trip details" description="Help travelers decide: a photo, a short summary and your plan.">
          {editing?.cover_image_url && keepCover && cover.status === "empty" ? (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-fg">Trip photo</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={editing.cover_image_url} alt="Current trip cover" className="aspect-[5/2] w-full rounded-xl object-cover" />
              <button type="button" onClick={() => setKeepCover(false)} className="btn btn-secondary mt-2 px-3 py-1.5 text-xs">
                Replace or remove photo
              </button>
            </div>
          ) : (
            <div>
              <CoverImageField
                id={id("cover")}
                cover={cover}
                error={errors.cover_image_key}
                onPick={(file) => void handleCoverPicked(file)}
                onAdjust={adjustCover}
                onRemove={removeCover}
              />
              {editing?.cover_image_url && cover.status === "empty" ? (
                <button
                  type="button"
                  onClick={() => setKeepCover(true)}
                  className="mt-2 cursor-pointer text-xs font-semibold text-accent hover:underline"
                >
                  Keep the current photo
                </button>
              ) : null}
            </div>
          )}
          <Field label="Trip Summary" htmlFor={id("summary")} error={errors.summary}>
            <AutoGrowTextarea
              id={id("summary")}
              maxLength={MAX_SUMMARY}
              placeholder="Brief overview of your trip vibe, timing, and cost split..."
              value={form.summary}
              onChange={(e) => {
                set("summary", e.target.value);
                clearError("summary");
              }}
              className={`${inputClass} max-h-56 min-h-[4.25rem] py-2`}
              {...errorProps("summary", id("summary"))}
            />
          </Field>

          <div className={`${panelClass} space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className={panelTitleClass}>
                  Trip Itinerary &amp; Item Descriptions <span className="font-normal text-fg-subtle">(Optional)</span>
                </p>
                <p className={panelHelpClass}>Add each day or stop as its own row, with its details underneath.</p>
              </div>
              <button
                type="button"
                onClick={addRow}
                disabled={rows.length >= MAX_ROWS}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-accent-soft transition-all hover:bg-emerald-500/25 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
                Add Row
              </button>
            </div>

            <ol className="space-y-2.5">
              {rows.map((row, index) => {
                const titleId = id(`row-${row.id}-title`);
                const descId = id(`row-${row.id}-desc`);
                const titleKey = `row:${row.id}.title`;
                const descKey = `row:${row.id}.description`;
                const step = String(index + 1).padStart(2, "0");
                const canRemove = rows.length > 1 || Boolean(row.title || row.description);
                const removeButton = (
                  <button
                    type="button"
                    onClick={() => removeRow(row.id)}
                    disabled={!canRemove}
                    aria-label={`Remove itinerary row ${index + 1}`}
                    className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-tint/[0.08] bg-tint/[0.03] text-fg-muted transition-colors hover:border-rose-500/35 hover:bg-rose-500/15 hover:text-danger disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-tint/[0.08] disabled:hover:bg-tint/[0.03] disabled:hover:text-fg-muted"
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                );
                return (
                  <li key={row.id} className="space-y-2 rounded-xl border border-tint/[0.08] bg-raised/90 p-2.5 sm:p-3">
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-emerald-500/30 bg-emerald-500/15 text-[10px] font-extrabold text-accent-soft"
                      >
                        {step}
                      </span>
                      <label htmlFor={titleId} className="sr-only">
                        Itinerary item {index + 1}
                      </label>
                      <input
                        id={titleId}
                        maxLength={MAX_ROW_TITLE}
                        placeholder={`e.g. Day ${index + 1}: Agra Fort`}
                        value={row.title}
                        onChange={(e) => {
                          updateRow(row.id, { title: e.target.value });
                          clearError(titleKey);
                        }}
                        className={`${rowInputClass} min-w-0 flex-1 py-2 font-semibold`}
                        {...errorProps(titleKey, titleId)}
                      />
                      {removeButton}
                    </div>
                    <FieldError id={`${titleId}-error`} message={errors[titleKey]} />
                    <div className="space-y-1">
                      <label htmlFor={descId} className="sr-only">
                        Description for itinerary item {index + 1}
                      </label>
                      <AutoGrowTextarea
                        id={descId}
                        maxLength={MAX_ROW_DESC}
                        placeholder="Details for this itinerary item (timings, pickup, stays)..."
                        value={row.description}
                        onChange={(e) => {
                          updateRow(row.id, { description: e.target.value });
                          clearError(descKey);
                        }}
                        className={`${rowInputClass} max-h-48 min-h-[4.5rem] py-2`}
                        {...errorProps(descKey, descId)}
                      />
                      <FieldError id={`${descId}-error`} message={errors[descKey]} />
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </FormSection>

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
      </div>

      <aside aria-label="Preview and publish" className="hidden lg:block">
        <div className="sticky top-24 space-y-4">
          <div className="overflow-hidden rounded-2xl border border-line bg-raised shadow-xl shadow-black/10">
            <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
              <p className="text-[10px] font-semibold tracking-wider text-fg-subtle uppercase">Live preview</p>
              <p className="text-[10px] text-fg-subtle">How travelers see it</p>
            </div>
            <div className="relative aspect-[5/2] overflow-hidden bg-sunken">
              {cover.status === "ready" ? (
                <FramedCover source={cover.source} adjust={cover.adjust} alt="" />
              ) : keepCover && editing?.cover_image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={editing.cover_image_url} alt="" className="absolute inset-0 h-full w-full object-cover" />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center bg-sunken text-fg-subtle">
                  <svg className="h-8 w-8 opacity-70" fill="none" stroke="currentColor" strokeWidth={1.6} viewBox="0 0 24 24" aria-hidden>
                    <circle cx="6" cy="18" r="2.2" />
                    <circle cx="18" cy="6" r="2.2" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 17.5c4-.5 3-5.5 5-8s3-1.5 3-1.5" />
                  </svg>
                </div>
              )}
            </div>
            <div className="space-y-3 p-4">
              <div>
                <p className={`font-display text-base leading-snug font-bold break-words ${form.origin || finalStop.city ? "text-fg" : "text-fg-subtle"}`}>
                  {form.origin?.name ?? "From"} → {finalStop.city?.name ?? "To"}
                </p>
                <p className="mt-0.5 text-xs text-fg-muted">
                  {form.date ? formatShortDate(form.date) : "Pick a date"}
                  {finalStop.arrival && finalStop.arrival !== form.date ? ` – ${formatShortDate(finalStop.arrival)}` : ""}
                  {Number.isInteger(duration) && duration > 0 ? ` · ${duration} ${duration === 1 ? "day" : "days"}` : ""}
                  {stopsOnTheWay > 0 ? ` · ${stopsOnTheWay} ${stopsOnTheWay === 1 ? "stop" : "stops"} on the way` : ""}
                </p>
              </div>
              <div className="flex items-end justify-between gap-3 rounded-xl border border-line px-3 py-2.5">
                <div>
                  <p className="text-[10px] font-semibold tracking-wider text-accent-soft uppercase">Per seat</p>
                  <p className="font-display text-lg leading-tight font-extrabold text-fg">
                    {costMinor !== null && costMinor > 0 ? formatMinorUnits(costMinor, form.currency) : "—"}
                  </p>
                </div>
                <p className="text-right text-[11px] text-fg-muted">
                  {seatsValid ? `${seats} ${seats === 1 ? "seat" : "seats"} open` : "Seats —"}
                  <br />
                  Total {totalMinor !== null ? formatMinorUnits(totalMinor, form.currency) : "—"}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-line bg-raised p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <p className="text-xs font-semibold text-fg">{editing ? "Ready to save" : "Ready to publish"}</p>
              <p className="text-[11px] font-semibold text-accent" aria-live="polite">
                {doneCount} / {checklist.length}
              </p>
            </div>
            <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-tint/[0.08]" aria-hidden>
              <div className="h-full rounded-full bg-emerald-500 transition-all duration-300" style={{ width: `${(doneCount / checklist.length) * 100}%` }} />
            </div>
            <ul className="space-y-1.5">
              {checklist.map((item) => (
                <li key={item.label} className={`flex items-center gap-2 text-xs ${item.done ? "text-fg-secondary" : "text-fg-muted"}`}>
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                      item.done ? "border-emerald-500 bg-emerald-500 text-slate-950" : "border-tint/[0.2]"
                    }`}
                    aria-hidden
                  >
                    {item.done ? (
                      <svg className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth={3.5} viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                      </svg>
                    ) : null}
                  </span>
                  {item.label}
                  <span className="sr-only">{item.done ? "(done)" : "(to do)"}</span>
                </li>
              ))}
            </ul>
            <button type="submit" disabled={submitDisabled} aria-busy={busy} className="btn btn-primary mt-4 w-full px-5 py-2.5 text-sm font-bold">
              {spinner}
              {submitLabel}
            </button>
            <button type="button" onClick={cancel} className="mt-2 w-full cursor-pointer rounded-xl px-4 py-2 text-sm font-medium text-fg-secondary transition-colors hover:bg-tint/[0.06] hover:text-fg">
              {cancelLabel}
            </button>
            <p className="mt-1 text-center text-[11px] text-fg-subtle">
              {editing ? "Your crew is told what changed." : "Shown on the map and in search right away."}
            </p>
          </div>
        </div>
      </aside>

      {/* Phones and tablets: the actions stay in reach at the bottom of the screen. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-tint/[0.08] bg-canvas/90 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-xl lg:hidden">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-fg">
              {form.origin?.name ?? "From"} → {finalStop.city?.name ?? "To"}
            </p>
            <p className="text-[11px] text-fg-muted">
              {doneCount} of {checklist.length} required parts done
            </p>
          </div>
          <button type="button" onClick={cancel} className="hidden cursor-pointer rounded-xl px-3 py-2.5 text-sm font-medium text-fg-secondary transition-colors hover:bg-tint/[0.06] hover:text-fg sm:block">
            {cancelLabel}
          </button>
          <button type="submit" disabled={submitDisabled} aria-busy={busy} className="btn btn-primary shrink-0 px-4 py-2.5 text-sm font-bold">
            {spinner}
            <span className="sm:hidden">{busy ? submitLabel : editing ? "Save" : "Publish"}</span>
            <span className="hidden sm:inline">{submitLabel}</span>
          </button>
        </div>
      </div>
    </form>
  );
}

/** One numbered part of the host form, on its own card. */
function FormSection({ step, title, description, children }: { step: number; title: string; description: string; children: React.ReactNode }) {
  const headingId = `host-section-${step}`;
  return (
    <section aria-labelledby={headingId} className="rounded-2xl border border-line bg-raised p-4 shadow-sm shadow-black/5 sm:p-6">
      <header className="mb-4 flex items-start gap-3">
        <span
          aria-hidden
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-emerald-500/35 bg-emerald-500/15 text-xs font-bold text-accent-soft"
        >
          {step}
        </span>
        <div>
          <h2 id={headingId} className="font-display text-base font-bold text-fg">
            {title}
          </h2>
          <p className="mt-0.5 text-xs text-fg-muted">{description}</p>
        </div>
      </header>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

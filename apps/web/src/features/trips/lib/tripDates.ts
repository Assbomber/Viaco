/**
 * Calendar-date helpers for the Host a Route form. Dates are "YYYY-MM-DD"
 * strings (the API's format); maths is done in UTC so time zones and
 * daylight-saving changes never shift a day.
 */

const DAY_MS = 86_400_000;

function toUTC(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUTC(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** "2026-12-31" + 1 -> "2027-01-01". */
export function addDays(iso: string, days: number): string {
  return fromUTC(toUTC(iso) + days * DAY_MS);
}

/** Days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUTC(to) - toUTC(from)) / DAY_MS);
}

/** Trip length counting the departure day: same day -> 1. */
export function durationDays(departure: string, end: string): number {
  return daysBetween(departure, end) + 1;
}

/** "Dec 19" in the visitor's language. */
export function formatShortDate(iso: string): string {
  return new Date(toUTC(iso)).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
}

/**
 * A destination's tentative dates, YYYY-MM-DD ("" until picked). The final
 * destination has no departure: the trip ends there.
 */
export interface StopDates {
  arrival: string;
  departure: string;
}

/** The latest date set on any of the stops (departure before arrival), or "". */
function latestDate(stops: StopDates[]): string {
  for (let i = stops.length - 1; i >= 0; i--) {
    const d = stops[i].departure || stops[i].arrival;
    if (d) return d;
  }
  return "";
}

/**
 * Default dates for a stop: arrive the day the trip leaves the stop before it
 * (or departs, for the first row), stay one night. The form drops the
 * departure again while the stop is the final destination.
 */
export function nextStopDates(tripDeparture: string, earlier: StopDates[]): StopDates {
  const arrival = latestDate(earlier) || tripDeparture;
  return arrival ? { arrival, departure: addDays(arrival, 1) } : { arrival: "", departure: "" };
}

/**
 * Keeps dates in travel order after one changes: no arrival before leaving
 * the previous stop (or the trip's departure), no departure before arriving.
 * Later dates are moved forward, never back.
 */
export function alignStopDates(tripDeparture: string, stops: StopDates[]): StopDates[] {
  let floor = tripDeparture;
  const bump = (d: string) => {
    if (!d) return d;
    const next = floor && d < floor ? floor : d;
    floor = next;
    return next;
  };
  return stops.map((s) => {
    const arrival = bump(s.arrival);
    const departure = bump(s.departure);
    return { arrival, departure };
  });
}

/** The shortest duration that covers arriving at the final destination, or null without dates. */
export function minDuration(tripDeparture: string, stops: StopDates[]): number | null {
  const last = latestDate(stops);
  if (!tripDeparture || !last || last < tripDeparture) return null;
  return durationDays(tripDeparture, last);
}

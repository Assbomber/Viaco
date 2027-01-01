import type { City, Trip } from "../types";
import type { StopDates } from "./tripDates";

/** Today as the API sees it (UTC), which decides what an edit may change. */
const utcToday = () => new Date().toISOString().slice(0, 10);

export interface EditableStop extends StopDates {
  city: City;
  locked: { stop: boolean; departure: boolean };
}

/** A trip has departed once its departure date has passed. Mirrors the API's rule. */
export const hasDeparted = (trip: Trip, today = utcToday()) => trip.departure_date < today;

/** The destinations of a trip as the edit form starts with them. */
export function editableStops(trip: Trip, today = utcToday()): EditableStop[] {
  const departed = hasDeparted(trip, today);
  return trip.stops.slice(1).map((stop) => {
    const arrival = stop.arrival_date ?? "";
    const departure = stop.departure_date ?? "";
    return {
      city: stop.city,
      arrival,
      departure,
      locked: {
        stop: departed && arrival <= today,
        departure: departed && departure !== "" && departure < today,
      },
    };
  });
}

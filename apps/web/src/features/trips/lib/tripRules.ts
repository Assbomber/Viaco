/**
 * Host a Route limits, mirrored from the API (apps/api/internal/trip/input.go,
 * documented in api-spec/openapi.yaml). The API is the source of truth and
 * re-checks everything; these give instant feedback in the form. Change a
 * rule in both places.
 */
export const TRIP_RULES = {
  minSeats: 1,
  maxSeats: 8,
  minDestinations: 1,
  maxDestinations: 10,
  minDurationDays: 1,
  maxDurationDays: 60,
  /** Departure from today up to this many days ahead. */
  maxDepartureDaysOut: 365,
  maxSummaryLength: 2000,
  maxItineraryItems: 30,
  maxItineraryTitleLength: 120,
  maxItineraryDescriptionLength: 1000,
} as const;

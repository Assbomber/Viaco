/** Shapes from api-spec/openapi.yaml (Cities and Trips). */

export interface City {
  id: string;
  name: string;
  region: string;
  country_code: string;
  latitude: number;
  longitude: number;
}

export type CurrencyCode =
  | "INR"
  | "USD"
  | "EUR"
  | "GBP"
  | "AED"
  | "SGD"
  | "THB"
  | "JPY"
  | "AUD"
  | "CAD"
  | "IDR"
  | "NPR";

export interface ItineraryItemInput {
  title: string;
  description: string;
}

export interface DestinationInput {
  city_id: string;
  /** Tentative arrival, YYYY-MM-DD. */
  arrival_date: string;
  /**
   * Tentative departure from this city, YYYY-MM-DD (on or after the arrival).
   * Required for every stop but the final destination, where the trip ends: null there.
   */
  departure_date: string | null;
}

export interface CreateTripRequest {
  origin_city_id: string;
  /** In travel order (1-10); the last one is the final destination. */
  destinations: DestinationInput[];
  /** YYYY-MM-DD */
  departure_date: string;
  /** Trip length counting the departure day (1-60). */
  duration_days: number;
  /** Seats offered to travelers, excluding the host. */
  open_seats: number;
  currency: CurrencyCode;
  cost_per_seat_minor: number;
  summary: string;
  /** Key from `POST /v1/uploads`, or null for no cover image. */
  cover_image_key: string | null;
  itinerary: ItineraryItemInput[];
}

/** `PUT /v1/trips/:id`: the whole trip, as on creation. */
export interface UpdateTripRequest extends CreateTripRequest {
  /** Keeps the current cover; `cover_image_key` is then ignored. */
  keep_cover_image: boolean;
}

/** `POST /v1/uploads` response: PUT the file to `upload_url` with `headers`. */
export interface PresignedUpload {
  key: string;
  upload_url: string;
  method: "PUT";
  headers: Record<string, string>;
  expires_at: string;
}

export type MatchType = "exact" | "overlap" | "convergence";

export type SearchMode = "origin_destination" | "origin_only" | "destination_only";

export interface SearchStop {
  city: City;
  /** YYYY-MM-DD */
  date: string;
}

export interface TripMatch extends Trip {
  match_type: MatchType;
  join_at: SearchStop | null;
  leave_at: SearchStop | null;
}

export interface SearchTripsParams {
  origin?: string;
  destination?: string;
  /** YYYY-MM-DD (omit for "Any date") */
  date?: string;
  limit?: number;
  cursor?: string;
}

export interface SearchTripsResponse {
  mode: SearchMode;
  /** Present when an exact date filter was supplied; omitted for any-date searches. */
  date?: string;
  total_matches: number;
  data: TripMatch[];
  next_cursor?: string;
}

export type CalendarScope = "all" | "from" | "to" | "both";

export interface CalendarTierCount {
  trips: number;
  travelers: number;
  seats: number;
}

export interface CalendarDay {
  /** YYYY-MM-DD */
  date: string;
  trips: number;
  travelers: number;
  seats: number;
  primary_tier: MatchType;
  tiers: {
    exact: CalendarTierCount;
    overlap: CalendarTierCount;
    convergence: CalendarTierCount;
  };
}

export interface SearchCalendarParams {
  origin?: string;
  destination?: string;
  /** YYYY-MM-DD */
  from: string;
  /** YYYY-MM-DD */
  to: string;
}

export interface SearchCalendarResponse {
  from: string;
  to: string;
  scope: CalendarScope;
  days: CalendarDay[];
}

export interface Trip {
  id: string;
  host: { id: string; name: string; avatar_url: string };
  origin: City;
  /** The final destination (last stop). */
  destination: City;
  /**
   * The route in travel order: the origin (no arrival) first, then every
   * destination. The final destination has no departure.
   */
  stops: Array<{ position: number; city: City; arrival_date: string | null; departure_date: string | null }>;
  departure_date: string;
  end_date: string;
  duration_days: number;
  open_seats: number;
  seats_filled: number;
  seats_available: number;
  currency: CurrencyCode;
  cost_per_seat_minor: number;
  estimated_total_minor: number;
  summary: string;
  cover_image_url: string | null;
  status: "draft" | "published" | "cancelled" | "completed";
  itinerary?: Array<{ position: number; title: string; description: string }>;
  published_at: string | null;
  /** When the trip becomes read-only and its chat unavailable. */
  closes_at: string;
  created_at: string;
  updated_at: string;
}

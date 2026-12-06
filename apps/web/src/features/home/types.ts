/**
 * Homepage data contract.
 *
 * These shapes are what the Go API is expected to return:
 *   GET /v1/home        → HomeSnapshot   (cached, refreshed every few minutes)
 *   GET /v1/stats/live  → LiveStats      (polled by the browser)
 *
 * Keep this file in sync with api-spec/ when the OpenAPI contract is written.
 * (The hero map's routes come from the map feature: features/map/data.)
 */

/** Headline counters shown in the "now moving" band. */
export interface LiveStats {
  /** Trips currently in progress or departing within 24h. */
  tripsLive: number;
  /** Travelers currently on an active route. */
  travelersMoving: number;
  /** Open seats on upcoming routes (next 30 days). */
  openSeats: number;
  /** Distinct cities with at least one active route. */
  citiesConnected: number;
  /** ISO-8601 timestamp of when the numbers were computed. */
  updatedAt: string;
}

export interface TripHost {
  name: string;
  initials: string;
  verified: boolean;
  vouches: number;
}

export interface TripSummary {
  id: string;
  from: string;
  to: string;
  /** Intermediate stops, excluding `from` and `to`. */
  via: string[];
  mode: string;
  /** ISO date (YYYY-MM-DD) of departure. */
  departsOn: string;
  /** Human-friendly range, e.g. "Dec 5–8". Server-formatted for locale. */
  dateLabel: string;
  seatsLeft: number;
  totalSeats: number;
  /** Display-ready per-seat split, formatted server-side (e.g. "₹1,650"). */
  costPerSeat: string;
  host: TripHost;
}

export interface DestinationTrend {
  id: string;
  place: string;
  region: string;
  tag: string;
  travelersGoing: number;
  activeRoutes: number;
  /** Percent change vs. previous 7 days. */
  weeklyChangePct: number;
}

export type ActivityKind = "joined" | "hosted" | "departed" | "arrived";

export interface ActivityEvent {
  id: string;
  kind: ActivityKind;
  /** First name or initials only: privacy-fuzzed. */
  actor: string;
  from: string;
  to: string;
  minutesAgo: number;
}

export interface HomeSnapshot {
  stats: LiveStats;
  trendingTrips: TripSummary[];
  destinations: DestinationTrend[];
  activity: ActivityEvent[];
}

import type { CurrencyCode } from "@/features/trips/types";

export type LngLat = [number, number];
export type RGB = [number, number, number];

/** Camera preset: the Indian subcontinent and neighbours, or the whole world. */
export type MapView = "regional" | "worldwide";
/** Lifecycle of the live route feed (GET /v1/map/routes). */
export type FeedStatus = "loading" | "ready" | "error";
export type VolumeTier = "heavy" | "medium" | "light";
export type TierFilter = "all" | VolumeTier;
export type BasemapKey = "clean" | "labels";
export type ZoomTier = "world" | "country" | "city";

export interface CityHub {
  id: string;
  name: string;
  coords: LngLat;
  region: string;
  countryCode: string;
  /** Travelers departing from or arriving at this city in the window. */
  throughput: number;
}

export interface RouteCorridor {
  id: string;
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
  source: LngLat;
  target: LngLat;
  /** Hosts plus joined travelers across the corridor's trips. */
  travelers: number;
  tier: VolumeTier;
  trips: number;
  seatsAvailable: number;
  /** Earliest departure in the window, YYYY-MM-DD. */
  nextDeparture: string;
  distKm: number;
}

export interface StrandPath extends RouteCorridor {
  strandId: string;
  userIndex: number;
  bundleFrac: number;
  path: LngLat[];
}

export interface MovingDot {
  id: string;
  routeId: string;
  strandId: string;
  tier: VolumeTier;
  bundleFrac: number;
  target: LngLat;
  path: LngLat[];
  t: number;
  baseSpeed: number;
}

export interface ArrivalRipple {
  coords: LngLat;
  tier: VolumeTier;
  age: number;
}

export interface MapPalette {
  heavyA: RGB;
  heavyB: RGB;
  mediumA: RGB;
  mediumB: RGB;
  lightA: RGB;
  lightB: RGB;
  target: RGB;
  node: RGB;
  halo: RGB;
  hexHeavy: string;
  hexMedium: string;
  hexLight: string;
}

/** A stop on a multi-stop trip's route. */
export interface RouteStop {
  cityId: string;
  name: string;
  coords: LngLat;
}

/**
 * A published trip with at least one stop between its start and end that
 * stops at the picked city (GET /v1/map/multi-stop-trips): drawn whole, in the
 * highlight colour, while a city is picked.
 */
export interface MultiStopTrip {
  tripId: string;
  departureDate: string;
  originName: string;
  destinationName: string;
  hostName: string;
  seatsAvailable: number;
  currency: CurrencyCode;
  costPerSeatMinor: number;
  stops: RouteStop[];
  /** The whole route as one polyline (curved legs joined). */
  path: LngLat[];
}

export type HoverInfo =
  | {
      kind: "trip";
      x: number;
      y: number;
      trip: MultiStopTrip;
    }
  | {
      kind: "route";
      x: number;
      y: number;
      route: RouteCorridor;
      userIndex?: number;
    }
  | {
      kind: "hub";
      x: number;
      y: number;
      hub: CityHub;
    };

export interface CameraTarget {
  center: LngLat;
  zoom: number;
  /** When set, frame this box (south-west, north-east) instead of center/zoom. */
  bounds?: [LngLat, LngLat];
  duration?: number;
  requestId: number;
}

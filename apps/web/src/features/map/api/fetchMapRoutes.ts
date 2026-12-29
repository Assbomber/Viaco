import { publishedRecently } from "@/features/trips/api";
import { apiFetch } from "@/lib/api/client";
import { getVolumeTier, haversineKm } from "../lib/geospatial";
import type { CityHub, LngLat, RouteCorridor } from "../types";
import type { MapRoutesResponse } from "./types";

export interface MapSnapshot {
  hubs: CityHub[];
  routes: RouteCorridor[];
  generatedAt: string;
}

/** Converts the API payload into the map's view model. */
export function toMapSnapshot(data: MapRoutesResponse): MapSnapshot {
  const hubs: CityHub[] = data.hubs.map((hub) => ({
    id: hub.id,
    name: hub.name,
    region: hub.region,
    countryCode: hub.country_code,
    coords: [hub.longitude, hub.latitude] as LngLat,
    throughput: hub.travelers,
  }));
  const hubById = new Map(hubs.map((hub) => [hub.id, hub]));

  const routes = data.routes.flatMap((route): RouteCorridor[] => {
    const from = hubById.get(route.origin_city_id);
    const to = hubById.get(route.destination_city_id);
    if (!from || !to) return [];
    return [
      {
        id: route.id,
        fromId: from.id,
        toId: to.id,
        fromName: from.name,
        toName: to.name,
        source: from.coords,
        target: to.coords,
        travelers: route.travelers,
        tier: getVolumeTier(route.travelers),
        trips: route.trips,
        seatsAvailable: route.seats_available,
        nextDeparture: route.next_departure,
        distKm: Math.round(haversineKm(from.coords, to.coords)),
      },
    ];
  });

  return { hubs, routes, generatedAt: data.generated_at };
}

/**
 * Live corridors for trips departing in the next `days` days. Just after a
 * publish it skips the browser's HTTP cache (and refreshes it), so the new
 * trip shows at once.
 */
export async function fetchMapRoutes(days: number, signal?: AbortSignal, fresh = false): Promise<MapSnapshot> {
  const data = await apiFetch<MapRoutesResponse>(`/v1/map/routes?days=${days}`, {
    signal,
    timeoutMs: 8000,
    // Skip the browser's HTTP cache after a publish, or when the map is known to be stale.
    cache: fresh || publishedRecently() ? "reload" : "default",
  });
  return toMapSnapshot(data);
}

/** One published trip that travels a map corridor (`GET /v1/map/legs`). */
export interface LegTrip {
  trip_id: string;
  /** YYYY-MM-DD: when the trip leaves the corridor's first city. */
  leg_date: string;
  origin_name: string;
  destination_name: string;
  host_name: string;
  seats_available: number;
  currency: string;
  cost_per_seat_minor: number;
}

/**
 * The trips behind one corridor, in the order the map draws them as lines
 * (line i is trip i).
 */
export async function fetchLegTrips(fromCityId: string, toCityId: string, days: number, signal?: AbortSignal): Promise<LegTrip[]> {
  const qs = new URLSearchParams({ from: fromCityId, to: toCityId, days: String(days) });
  const res = await apiFetch<{ data: LegTrip[] }>(`/v1/map/legs?${qs}`, { signal });
  return res.data;
}

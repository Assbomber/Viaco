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

/** Live corridors for trips departing in the next `days` days. */
export async function fetchMapRoutes(days: number, signal?: AbortSignal): Promise<MapSnapshot> {
  const data = await apiFetch<MapRoutesResponse>(`/v1/map/routes?days=${days}`, { signal, timeoutMs: 8000 });
  return toMapSnapshot(data);
}

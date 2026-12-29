"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { searchCities } from "@/features/trips/api";
import { buildMapUrl, parseMapUrl, type MapUrlState } from "../lib/mapUrl";
import { useMapStore, type FocusCity } from "../store/useMapStore";

/**
 * Keeps the /map page's shareable state (city, region, date window, tier) in
 * the URL, so a link or a reload shows the same map.
 *
 * - URL → map: on load, and whenever the query changes (a link to /map?…).
 * - Map → URL: after any change in the map, the URL is rewritten in place
 *   (history.replaceState): filters don't add Back-button entries, and no
 *   server request is made.
 */
export function useMapUrlSync(): void {
  const search = useSearchParams().toString();
  // While the URL is being applied, map changes come from the URL itself: don't write them back.
  const applying = useRef(0);

  // Map → URL.
  useEffect(
    () =>
      useMapStore.subscribe((state, prev) => {
        if (applying.current > 0) return;
        if (
          state.view !== prev.view ||
          state.dateWindowDays !== prev.dateWindowDays ||
          state.tierFilter !== prev.tierFilter ||
          state.focusCity !== prev.focusCity
        ) {
          writeUrl();
        }
      }),
    []
  );

  // URL → map.
  useEffect(() => {
    const url = parseMapUrl(new URLSearchParams(search));
    const map = useMapStore.getState();
    let cancelled = false;
    applying.current += 1;

    if (map.view !== url.view) map.setView(url.view);
    if (map.dateWindowDays !== url.days) map.setDateWindowDays(url.days);
    if (map.tierFilter !== url.tier) map.setTierFilter(url.tier);

    void resolveFocusCity(url)
      .then((focus) => {
        if (cancelled) return;
        const current = useMapStore.getState();
        if (focus?.id !== current.focusCity?.id) current.setFocusCity(focus);
        if (!focus && (url.cityId || url.place)) current.showToast("Couldn't find that city. Showing all routes.");
      })
      .finally(() => {
        applying.current -= 1;
        // Canonical form: a `?q=Goa` link becomes `?city=<id>&cityName=Goa`; bad values drop out.
        if (!cancelled) writeUrl();
      });

    return () => {
      cancelled = true;
    };
  }, [search]);
}

/** The URL's city as a map focus; null when there is none or it can't be found. */
async function resolveFocusCity(url: MapUrlState): Promise<FocusCity | null> {
  const { focusCity, allHubs } = useMapStore.getState();
  try {
    if (url.cityId) {
      if (focusCity?.id === url.cityId) return focusCity;
      const hub = allHubs.find((h) => h.id === url.cityId);
      if (hub) return { id: hub.id, name: hub.name, coords: hub.coords };
      if (!url.cityName) return null;
      const city = (await searchCities(url.cityName)).find((c) => c.id === url.cityId);
      return city ? { id: city.id, name: city.name, coords: [city.longitude, city.latitude] } : null;
    }
    if (url.place) {
      const name = url.place.toLowerCase();
      const hub = allHubs.find((h) => h.name.toLowerCase() === name);
      if (hub) return { id: hub.id, name: hub.name, coords: hub.coords };
      const [city] = await searchCities(url.place);
      return city ? { id: city.id, name: city.name, coords: [city.longitude, city.latitude] } : null;
    }
  } catch {
    // The city search failed: show every route rather than a broken page.
  }
  return null;
}

/** Writes the map's current state into the URL, without a navigation. */
function writeUrl(): void {
  const { view, dateWindowDays, tierFilter, focusCity } = useMapStore.getState();
  const next = buildMapUrl({
    view,
    days: dateWindowDays,
    tier: tierFilter,
    cityId: focusCity?.id ?? null,
    cityName: focusCity?.name ?? null,
  });
  if (next !== window.location.pathname + window.location.search) {
    // Next.js keeps useSearchParams in step with history.replaceState.
    window.history.replaceState(null, "", next);
  }
}

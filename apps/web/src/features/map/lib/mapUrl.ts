import {
  enumParam,
  numberEnumParam,
  readUrlState,
  textParam,
  toQueryString,
  type UrlState,
  type UrlStateInput,
} from "@/lib/urlState";
import type { MapView, TierFilter } from "../types";

export const MAP_VIEWS_LIST = ["regional", "worldwide"] as const satisfies readonly MapView[];
export const MAP_TIERS = ["all", "heavy", "medium", "light"] as const satisfies readonly TierFilter[];
/** How many days ahead the map shows routes for. */
export const MAP_DATE_WINDOWS = [30, 60, 90] as const;
export type MapDateWindow = (typeof MAP_DATE_WINDOWS)[number];

/**
 * Everything the /map page keeps in its URL. A new filter is one entry here,
 * plus a line in `useMapUrlSync` to apply it; defaults are never written.
 */
const mapUrlSchema = {
  /** City picked in the search: only routes to and from it are shown. */
  cityId: textParam("city"),
  /** Display name for `cityId`, also used to look the city up. */
  cityName: textParam("cityName"),
  /**
   * A place name from links that have no city id (e.g. trending destinations).
   * Read once, then replaced by `city` and `cityName`.
   */
  place: textParam("q"),
  view: enumParam("view", MAP_VIEWS_LIST, "regional"),
  days: numberEnumParam("days", MAP_DATE_WINDOWS, 90),
  tier: enumParam("tier", MAP_TIERS, "all"),
};

export type MapUrlState = UrlState<typeof mapUrlSchema>;
export type MapUrlInput = UrlStateInput<typeof mapUrlSchema>;

/** Reads the map state from the URL; missing or unknown values read as defaults. */
export function parseMapUrl(params: { get(key: string): string | null }): MapUrlState {
  return readUrlState(mapUrlSchema, params);
}

/** Builds a shareable `/map?...` URL; default values are left out. */
export function buildMapUrl(input: MapUrlInput = {}): string {
  return `/map${toQueryString(mapUrlSchema, {
    ...input,
    cityName: input.cityId ? input.cityName : undefined,
  })}`;
}

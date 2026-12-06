import type { BasemapKey } from "../types";

/** CARTO dark basemaps: `clean` keeps the focus on routes, `labels` adds place names. */
export const BASEMAPS: Record<BasemapKey, string> = {
  clean: "https://basemaps.cartocdn.com/gl/dark-matter-nolabels-gl-style/style.json",
  labels: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
};

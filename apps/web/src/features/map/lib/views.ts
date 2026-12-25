import type { LngLat, MapView } from "../types";

/** Camera presets behind the Regional / Worldwide toggle. */
export const MAP_VIEWS: Record<MapView, { center: LngLat; zoom: number }> = {
  regional: { center: [78, 20], zoom: 2.9 },
  worldwide: { center: [35, 26], zoom: 1.6 },
};

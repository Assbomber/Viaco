import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { CityHub } from "../types";

/**
 * City names for the route hubs, drawn by MapLibre as a symbol layer on top
 * of the style. Being map labels (not an overlay) they share MapLibre's
 * collision engine with the basemap's own names, so no two names ever
 * overlap; each name tries the right of its dot first, then the left, above
 * and below, and fades in and out as you zoom, the way Mapbox maps label
 * places. Busier hubs are placed first and drawn larger.
 */
const SOURCE_ID = "viaco-hubs";
export const HUB_LABEL_LAYER_ID = "viaco-hub-labels";

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

/** Add the hub source and label layer. Call on every style load (a new style drops them). */
export function addHubLabels(map: MapLibreMap, colors: { text: string; halo: string }): void {
  if (!map.getSource(SOURCE_ID)) map.addSource(SOURCE_ID, { type: "geojson", data: EMPTY });
  if (map.getLayer(HUB_LABEL_LAYER_ID)) return;
  map.addLayer({
    id: HUB_LABEL_LAYER_ID,
    type: "symbol",
    source: SOURCE_ID,
    layout: {
      "text-field": ["get", "name"],
      // Glyphs come from the basemap's font server.
      "text-font": ["Noto Sans Bold"],
      "text-size": ["step", ["get", "throughput"], 11.5, 10, 12.5, 50, 13.5],
      "text-variable-anchor": ["left", "right", "top", "bottom"],
      // In ems: clears the hub dot and its halo.
      "text-radial-offset": 0.85,
      "text-justify": "auto",
      "text-padding": 3,
      "text-max-width": 9,
      // Lower keys are placed first: the busiest hub wins a collision.
      "symbol-sort-key": ["-", 0, ["get", "throughput"]],
    },
    paint: {
      "text-color": colors.text,
      "text-halo-color": colors.halo,
      "text-halo-width": 1.4,
      "text-halo-blur": 0.4,
    },
  });
}

/** Recolour the hub names (theme change). */
export function setHubLabelColors(map: MapLibreMap, colors: { text: string; halo: string }): void {
  if (!map.getLayer(HUB_LABEL_LAYER_ID)) return;
  map.setPaintProperty(HUB_LABEL_LAYER_ID, "text-color", colors.text);
  map.setPaintProperty(HUB_LABEL_LAYER_ID, "text-halo-color", colors.halo);
}

/** Show these hubs' names, or none when `visible` is false. */
export function setHubLabels(map: MapLibreMap, hubs: CityHub[], visible: boolean): void {
  const source = map.getSource<GeoJSONSource>(SOURCE_ID);
  if (!source) return;
  source.setData({
    type: "FeatureCollection",
    features: hubs.map((hub) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: hub.coords },
      properties: { name: hub.name, throughput: hub.throughput },
    })),
  });
  if (map.getLayer(HUB_LABEL_LAYER_ID)) {
    map.setLayoutProperty(HUB_LABEL_LAYER_ID, "visibility", visible ? "visible" : "none");
  }
}

/**
 * Where routes go in the layer stack: under the style's top block of label
 * layers (place names, then our hub names), above roads and borders. So every
 * name stays readable over the routes, as on Mapbox maps with data on them.
 */
export function routesBeforeLayerId(map: MapLibreMap): string | undefined {
  const layers = map.getStyle()?.layers ?? [];
  let firstLabel: string | undefined;
  for (let i = layers.length - 1; i >= 0 && layers[i].type === "symbol"; i--) firstLabel = layers[i].id;
  return firstLabel;
}

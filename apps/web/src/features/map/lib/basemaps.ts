import type { FilterSpecification, Map as MapLibreMap } from "maplibre-gl";
import type { BasemapKey } from "../types";

/**
 * The basemap (tiles + style underneath the deck.gl routes). To change
 * provider, change this object; nothing else in the map depends on it.
 *
 * `labels` is the full style. `clean` is optional: without it the `labels`
 * style is loaded and its label layers are hidden in code.
 *
 * OpenFreeMap: free, no key, no request limits (community-run, no SLA).
 * CARTO alternative (free up to 1M tile requests/month):
 *   labels: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json"
 *   clean:  "https://basemaps.cartocdn.com/gl/dark-matter-nolabels-gl-style/style.json"
 */
export const BASEMAP: { labels: string; clean?: string } = {
  labels: "https://tiles.openfreemap.org/styles/dark",
};

/** Beyond the map's max zoom (8.85), i.e. never shown. */
const HIDDEN = 24;

/**
 * Zoom at which each of the style's label layers starts showing, so the world
 * view stays quiet and names appear as you zoom in. Ids are OpenFreeMap's:
 * when changing provider, update them to the new style's layer ids (or empty
 * the table).
 */
const LABEL_MIN_ZOOM: Record<string, number> = {
  place_country_major: 0, // biggest countries, from the world view
  place_country_minor: 3,
  place_country_other: 4,
  place_city_large: 3.5, // capitals and megacities
  place_city: 5,
  place_state: 5.5,
  place_town: 7,
  water_name: 7, // rivers
  place_village: HIDDEN,
  place_suburb: HIDDEN,
  place_other: HIDDEN,
  highway_name_motorway: HIDDEN,
  highway_name_other: HIDDEN,
};

/**
 * The map's look, applied over the provider's style: a neutral, low-contrast
 * dark theme in the spirit of Mapbox Dark. Charcoal land, near-black water,
 * thin grey borders and roads, quiet grey labels, so the coloured routes are
 * the brightest thing on the map. Values are our own; ids are OpenFreeMap's
 * (update them with LABEL_MIN_ZOOM when changing provider).
 */
const LAND = "#2a2a2b";
const WATER = "#131415";

/** Shown behind the map while tiles load: the water colour, so loading blends in. */
export const MAP_BACKDROP = WATER;
const LABEL_HALO = "rgba(14, 14, 15, 0.85)";

type LayerTheme = {
  paint?: Record<string, unknown>;
  layout?: Record<string, unknown>;
};

/**
 * A place's name in one line: English when the map has it, otherwise the
 * Latin-script name, otherwise the local name. (The provider's default stacks
 * the local script under the Latin name on a second line.)
 */
const PLACE_NAME = ["coalesce", ["get", "name:en"], ["get", "name_en"], ["get", "name:latin"], ["get", "name"]];

/** A place label: grey text with a thin dark halo, sentence case unless `layout` says otherwise. */
function label(color: string, size: unknown, layout: Record<string, unknown> = {}): LayerTheme {
  return {
    paint: { "text-color": color, "text-halo-color": LABEL_HALO, "text-halo-width": 1.2, "text-halo-blur": 0.5 },
    layout: { "text-field": PLACE_NAME, "text-size": size, "text-transform": "none", ...layout },
  };
}

/** Line width growing from `low` at zoom 3 to `high` at zoom 9. */
const width = (low: number, high: number) => ["interpolate", ["linear"], ["zoom"], 3, low, 9, high];

const THEME: Record<string, LayerTheme> = {
  background: { paint: { "background-color": LAND } },
  water: { paint: { "fill-color": WATER } },
  waterway: { paint: { "line-color": WATER } },
  landcover_ice_shelf: { paint: { "fill-color": "#303031", "fill-opacity": 0.6 } },
  landcover_glacier: { paint: { "fill-color": "#303031", "fill-opacity": 0.6 } },
  landuse_residential: { paint: { "fill-color": "#2f2f30", "fill-opacity": 0.6 } },
  landcover_wood: { paint: { "fill-color": "#2c2e2c" } },
  landuse_park: { paint: { "fill-color": "#2c2e2c" } },
  building: { paint: { "fill-color": "#252526", "fill-outline-color": "#202021" } },
  "aeroway-area": { paint: { "fill-color": "#303031" } },

  // Roads: a shade lighter than the land, no bright casings.
  highway_motorway_subtle: { paint: { "line-color": "#3a3a3b" } },
  highway_motorway_casing: { paint: { "line-color": LAND } },
  highway_motorway_inner: { paint: { "line-color": "#454546" } },
  highway_major_subtle: { paint: { "line-color": "#363637" } },
  highway_major_casing: { paint: { "line-color": LAND } },
  highway_major_inner: { paint: { "line-color": "#3c3c3d" } },
  highway_minor: { paint: { "line-color": "#333334" } },
  railway: { paint: { "line-color": "#38383a" } },
  railway_dashline: { paint: { "line-color": LAND } },

  // Borders: thin and grey; states dashed.
  "boundary_country_z0-4": { paint: { "line-color": "#5b5b5d", "line-width": width(0.6, 1.4) } },
  "boundary_country_z5-": { paint: { "line-color": "#5b5b5d", "line-width": width(0.6, 1.4) } },
  boundary_state: {
    paint: { "line-color": "#454547", "line-width": width(0.4, 1), "line-dasharray": [3, 2] },
  },

  // Labels: one name per place (English when the map has it), sentence case,
  // sized and shaded by importance; states and countries in quiet capitals.
  place_country_major: label("#a8a8aa", ["interpolate", ["linear"], ["zoom"], 2, 12, 5, 15], {
    "text-transform": "uppercase",
    "text-letter-spacing": 0.08,
  }),
  place_country_minor: label("#a8a8aa", ["interpolate", ["linear"], ["zoom"], 3, 11, 6, 13], {
    "text-transform": "uppercase",
    "text-letter-spacing": 0.08,
  }),
  place_country_other: label("#a8a8aa", 11, { "text-transform": "uppercase", "text-letter-spacing": 0.08 }),
  place_state: label("#6f6f72", ["interpolate", ["linear"], ["zoom"], 5, 10, 8, 12], {
    "text-transform": "uppercase",
    "text-letter-spacing": 0.15,
  }),
  place_city_large: label("#c4c4c6", ["interpolate", ["linear"], ["zoom"], 3, 12, 8, 15]),
  place_city: label("#a3a3a6", ["interpolate", ["linear"], ["zoom"], 5, 11, 8, 13]),
  place_town: label("#858588", ["interpolate", ["linear"], ["zoom"], 7, 10.5, 9, 12]),
  water_name: {
    paint: { "text-color": "#56595c", "text-halo-color": "rgba(0, 0, 0, 0)" },
    layout: { "text-field": PLACE_NAME, "text-font": ["Noto Sans Italic"], "text-letter-spacing": 0.05 },
  },
};

/** The basemap's city and town names: hidden for cities our route labels already name. */
const PLACE_LAYERS = ["place_city_large", "place_city", "place_town"];

/** Each place layer's filter as the style loaded it, before hidePlaceNames. */
const styleFilters = new WeakMap<MapLibreMap, Map<string, FilterSpecification | undefined>>();

/**
 * Apply THEME to a freshly loaded style (layers it does not list keep the
 * provider's look). Call it on every style load: it also records the place
 * layers' filters for hidePlaceNames.
 */
export function applyBasemapTheme(map: MapLibreMap): void {
  for (const [id, theme] of Object.entries(THEME)) {
    if (!map.getLayer(id)) continue;
    for (const [name, value] of Object.entries(theme.paint ?? {})) map.setPaintProperty(id, name, value);
    for (const [name, value] of Object.entries(theme.layout ?? {})) map.setLayoutProperty(id, name, value);
  }
  const filters = new Map<string, FilterSpecification | undefined>();
  for (const id of PLACE_LAYERS) if (map.getLayer(id)) filters.set(id, map.getFilter(id) ?? undefined);
  styleFilters.set(map, filters);
}

/**
 * Hide the basemap's own name for these places, so a city on a route is named
 * once (by the route label) instead of twice side by side. An empty list
 * shows every name again.
 */
export function hidePlaceNames(map: MapLibreMap, names: string[]): void {
  const filters = styleFilters.get(map);
  if (!filters) return;
  for (const [id, original] of filters) {
    if (!map.getLayer(id)) continue;
    const notNamed = ["!", ["in", PLACE_NAME, ["literal", names]]];
    const filter = names.length === 0 ? original : original ? ["all", original, notNamed] : notNamed;
    map.setFilter(id, (filter ?? null) as FilterSpecification | null);
  }
}

/**
 * Icons the provider's style names but its sprite lacks: OpenFreeMap's city
 * and town labels ask for "circle-11", the place dot. Drawn here as a small
 * grey dot with a dark ring, the way Mapbox Dark marks places.
 */
const PLACE_DOT_ID = "circle-11";

function placeDot(pixelRatio: number): { width: number; height: number; data: Uint8Array } {
  const size = Math.round(7 * pixelRatio);
  const data = new Uint8Array(size * size * 4);
  const centre = (size - 1) / 2;
  const fill = 2.2 * pixelRatio;
  const ring = 3.3 * pixelRatio;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - centre, y - centre);
      // Anti-aliased edges: alpha falls off over one device pixel.
      const inFill = Math.min(1, Math.max(0, fill + 0.5 - d));
      const inRing = Math.min(1, Math.max(0, ring + 0.5 - d));
      const i = (y * size + x) * 4;
      const grey = Math.round(0x8a * inFill + 0x12 * (1 - inFill));
      data[i] = grey;
      data[i + 1] = grey;
      data[i + 2] = Math.round(0x8d * inFill + 0x13 * (1 - inFill));
      data[i + 3] = Math.round(255 * Math.max(inFill, inRing * 0.85));
    }
  }
  return { width: size, height: size, data };
}

/** Supply the icons above when the style asks for them. Call once, after creating the map. */
export function provideMissingIcons(map: MapLibreMap): void {
  map.on("styleimagemissing", (e: { id: string }) => {
    if (e.id !== PLACE_DOT_ID || map.hasImage(PLACE_DOT_ID)) return;
    const pixelRatio = Math.max(1, Math.round(window.devicePixelRatio || 1));
    map.addImage(PLACE_DOT_ID, placeDot(pixelRatio), { pixelRatio });
  });
}

/** Apply LABEL_MIN_ZOOM to the loaded style; layers not listed are untouched. */
export function applyLabelZoomLadder(map: MapLibreMap): void {
  for (const [id, minZoom] of Object.entries(LABEL_MIN_ZOOM)) {
    const layer = map.getLayer(id);
    if (layer) map.setLayerZoomRange(id, minZoom, layer.maxzoom ?? 24);
  }
}

export function basemapStyleUrl(key: BasemapKey): string {
  return (key === "clean" && BASEMAP.clean) || BASEMAP.labels;
}

/** True when `clean` is drawn by hiding the label layers of the `labels` style. */
export function hidesLabelsInCode(key: BasemapKey): boolean {
  return key === "clean" && !BASEMAP.clean;
}

/** Ids of the symbol (label) layers the freshly loaded style shows. */
export function visibleLabelLayerIds(map: MapLibreMap): string[] {
  return (map.getStyle()?.layers ?? [])
    .filter((layer) => layer.type === "symbol" && layer.layout?.visibility !== "none")
    .map((layer) => layer.id);
}

/** Show or hide the style's own labels; layers the style hides stay hidden. */
export function setStyleLabelsVisible(map: MapLibreMap, visible: boolean, labelLayerIds: string[]): void {
  for (const id of labelLayerIds) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
  }
}

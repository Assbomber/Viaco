# Live route map

How the map on `/map` and the homepage is built, what each part comes from,
and what to change when swapping a provider. Facts about third-party pricing
and limits were checked in December 2026; recheck them before relying on them.

## The stack at a glance

```
 ┌───────────────────────────────────────────────┐
 │ 6. Data: trips grouped into city corridors   │  Go API: GET /v1/map/routes
 ├───────────────────────────────────────────────┤
 │ 5. Routes and moving dots (under the labels) │  deck.gl 9 (MapboxOverlay, interleaved)
 ├───────────────────────────────────────────────┤
 │ 4. Renderer: draws tiles in the browser      │  MapLibre GL JS 5
 ├───────────────────────────────────────────────┤
 │ 3. Style: colours, fonts, label rules        │  OpenFreeMap "Dark" + our theme
 ├───────────────────────────────────────────────┤
 │ 2. Tiles: map data cut into squares          │  OpenFreeMap (tiles.openfreemap.org)
 ├───────────────────────────────────────────────┤
 │ 1. Raw map data                              │  OpenStreetMap
 └───────────────────────────────────────────────┘
```

Only layers 2 and 3 (the **basemap**) come from an outside provider. Changing
provider means changing one file: [`basemaps.ts`](../../apps/web/src/features/map/lib/basemaps.ts).
MapLibre, deck.gl and the API stay as they are.

| Layer | What it is | Why we use it |
|---|---|---|
| OpenStreetMap | Volunteer-built world map data (coastlines, roads, places). Licence ODbL. | Free; every free basemap is built from it. Requires the credit "© OpenStreetMap contributors". |
| Tiles + style | OSM data processed into vector tiles, plus a style that colours them. | This is the part that costs money at scale, so it is the part we keep swappable. |
| MapLibre GL JS | Open-source WebGL map renderer: fetches tiles, handles pan/zoom, shows attribution. | Free fork of Mapbox GL JS (which became proprietary in 2020); same API style, no token. |
| deck.gl | GPU layers drawn inside the map (interleaved), under its labels. | Smooth animation of hundreds of route strands and dots. |
| Viaco API | Published trips aggregated into corridors, one per **leg** (consecutive stops), so a multi-destination trip Mumbai → Pune → Goa draws Mumbai→Pune and Pune→Goa. | Our own data; no third party. |

## Code map

All map code lives in `apps/web/src/features/map/`.

| File | Responsibility |
|---|---|
| `lib/basemaps.ts` | **Basemap provider and look.** Style URL(s), the theme (colours, label styles), the label zoom ladder, hiding basemap names of route cities, and the place-dot icon the style's sprite lacks. The only file to edit when changing provider. |
| `lib/hubLabels.ts` | Route-city names: a MapLibre symbol layer (`viaco-hub-labels`) on top of the style, and where the routes go in the layer stack (`routesBeforeLayerId`). |
| `components/RouteMapViewport.tsx` | Creates the MapLibre map and the interleaved deck.gl overlay, applies the theme and hub labels on style load, runs the animation loop, enforces the zoom cap; on the homepage, frames the routes in the space left by the hero copy until the visitor moves the map. |
| `lib/deckLayers.ts` | deck.gl layers, all drawn under the first label layer (`beforeId`): `viaco-static-strands` (PathLayer), `viaco-dot-glows`, `viaco-dot-cores`, `viaco-ripples`, `viaco-hub-halos`, `viaco-hub-cores` (ScatterplotLayer). |
| `lib/geospatial.ts` | Zoom limits, volume tiers, curved route geometry. |
| `lib/palettes.ts` | Route/dot colours per volume tier. |
| `lib/views.ts` | Camera presets for the Regional / Worldwide toggle. |
| `api/fetchMapRoutes.ts` | Calls `GET /v1/map/routes` and converts it to the map's view model. |
| `hooks/useLiveRoutes.ts` | Loads routes on mount, refreshes every 60 s while visible, and right after a trip is published from this tab (`viaco:trip-published` event). |
| `store/useMapStore.ts` | Map state: routes, filters, basemap view (`clean` / `labels`), date window (30/60/90 days, default 90). |
| `components/RouteTripOpener.tsx` | Opens a trip page from a map click: line *k* of a corridor (via `GET /v1/map/legs`), or a multi-stop highlight (its trip id is known). |
| `lib/mapUrl.ts`, `hooks/useMapUrlSync.ts` | The `/map` URL: city, region, date window and tier are read from it on load and written back on every change (see [url-state.md](url-state.md)). |

The API side is `apps/api/internal/mapfeed`: corridors are trip legs (consecutive stops), capped to the 500 busiest. It never adds up trips per request:

- Every trip write updates per-day totals per leg and per city (`map_leg_days`, `map_city_days`) in its own transaction (`internal/projection`).
- `cmd/worker` rebuilds a snapshot of the 30, 60 and 90-day views every minute (`map_snapshot_*`), and `GET /v1/map/routes` reads it.
- If the snapshot is missing, older than 5 minutes, or for another `days` value, the endpoint sums the per-day totals instead.

A city's traveler count includes trips that start, stop or end there, each trip counted once.

### Picking a city on `/map`

- Only the corridors that start or end at the city are drawn, and the city gets a pulsing ring (`viaco-focus-city`).
- `GET /v1/map/multi-stop-trips?city=&days=` lists the published multi-stop trips (3+ stops) that stop at the city in the window, each with all its stops in order (at most 100, never cached). The web draws each one whole, as one solid line in the theme's highlight colour (`multiStop` in `mapThemes.ts`: yellow in dark, deep amber in light), above the other strands (`viaco-multi-stop-trips`). Hovering shows the stops, date and price; clicking opens the trip page.
- The camera frames the city, its routes and every stop of those trips. The top-bar chip shows "N multi-stop trips" with a colour key.
- The multi-stop list reloads with the routes (date window change, 60 s refresh, publish).

## Current basemap: OpenFreeMap "Dark"

```ts
// apps/web/src/features/map/lib/basemaps.ts
export const BASEMAP: { labels: string; clean?: string } = {
  labels: "https://tiles.openfreemap.org/styles/dark",
};
```

- **Cost and limits:** free, no API key, no signup, no stated limit on map views or requests.
- **Data:** OpenStreetMap (OpenMapTiles schema). The tiles carry their own attribution, which MapLibre shows in the compact attribution control.
- **Delivery:** Cloudflare CDN; tiles are cached with a very long `max-age`.
- **Measured (Dec 2026, one fast connection):** about 60–80 ms per request. World-zoom tiles are large (about 740 KB at zoom 2 versus about 127 KB for CARTO), so the first world view loads noticeably more data on slow mobile connections.
- **Risks:** community-run on donations, no uptime guarantee (SLA). If it is down, routes still draw but over a blank background. Its Dark style is copied from upstream projects that are no longer maintained, so it will not get design updates.

### How the two basemap views work

The "Place names on map" toggle in the routes panel switches between
`labels` (place names shown, the default) and `clean` (no place names). OpenFreeMap has no separate no-labels style, so
`clean` loads the same style and hides its `symbol` (label) layers in code.
Toggling just shows or hides those layers; it does not reload the map. If a
provider has a dedicated no-labels style (CARTO does), set `clean` to its URL
and the map loads that instead.

### Label zoom ladder

So the world view is not crowded, each label layer of the style only appears
from a given zoom (`LABEL_MIN_ZOOM` in `basemaps.ts`):

| Zoom | Shows |
|---|---|
| from the start (1.2) | biggest countries (`place_country_major`) |
| 3 | more countries (`place_country_minor`) |
| 3.5 | capitals and megacities (`place_city_large`) |
| 4 | all countries (`place_country_other`) |
| 5 | other cities (`place_city`) |
| 5.5 | states (`place_state`) |
| 7 | towns (`place_town`), rivers (`water_name`) |
| never | villages, suburbs, hamlets, road names |

### Look and labels

The map follows the look of Mapbox Dark with our own values (Mapbox's style
itself needs a Mapbox token): charcoal land, near-black water, thin grey
borders and roads, quiet grey labels, so the routes are the brightest thing on
the map. `THEME` in `basemaps.ts` recolours the provider's layers by id after
the style loads.

- **One name per place:** English when the tiles have it, else the Latin-script
  name, else the local one, on one line. Cities and towns in sentence case,
  sized by importance; states and countries in spaced capitals.
- **Route cities are map labels, not an overlay.** They share MapLibre's
  collision engine with the basemap's names, so no two names overlap: each
  tries the right of its dot, then left, above and below; the busiest city wins
  a collision. The basemap does not repeat a route city's name (matched by
  name).
- **Routes under labels:** deck.gl runs interleaved and draws every layer
  under the style's top block of label layers, so names stay readable.

Lower a number to show that kind of label earlier. **The layer ids are
OpenFreeMap's.** Another provider's style uses different ids: update the
table to the new ids (open the style JSON and look at `layers[].id` where
`type` is `symbol`), or empty it.

Viaco's own city labels next to the dots (`viaco-hub-labels`) are separate,
drawn by deck.gl, and controlled by the "show labels" toggle. They currently
show every hub at every zoom.

### Theme tweaks applied to any style

`applyThemeToStyle` in `RouteMapViewport.tsx` repaints the `background` layer
and any `fill` layer whose id contains `water` or `ocean` to Viaco's ocean
colour (`#050a14`). Works with OpenFreeMap (`water`), CARTO and Mapbox styles.
If a new style names its water layer differently, extend that regex.

### Zoom limits and privacy cap

- Zoom range 1.2 (whole world) to 8.5 (city level) (`MIN_WORLD_ZOOM`, `MAX_CITY_ZOOM` in `geospatial.ts`).
- Zooming past city level bounces back and pulses the zoom ladder: the map never shows street level, so no one can read exact meeting points from it.
- Camera presets: Regional `[78, 20]` zoom 2.9 (Indian subcontinent), Worldwide `[35, 26]` zoom 1.6.
- Because we never go past zoom ~9, a self-hosted tile file only needs zoom 0–9, which keeps it small (see Protomaps below).

## Basemap alternatives

| Provider | Free allowance | Paid beyond | Key needed | Change needed | Notes |
|---|---|---|---|---|---|
| **OpenFreeMap** (current) | Unlimited | — | No | — | Community-run, no SLA. Styles: `dark`, `fiord`, `positron`, `liberty`, `bright`. |
| **CARTO Dark Matter** | Commercial: 1M tile requests/month. Non-commercial: 5M. | Basemaps Commercial $500/mo or $5,000/yr (≤10M requests/mo); Commercial Plus $1,500/mo or $15,000/yr | Officially yes (register at carto.com/basemaps/apikey) | `BASEMAP` only | Has a dedicated no-labels style. Smaller world tiles than OpenFreeMap. Requires "© CARTO, © OpenStreetMap contributors". |
| **Protomaps (self-hosted)** | Unlimited (you pay only your hosting) | — | No | `BASEMAP`, label ids, plus the `pmtiles` protocol in MapLibre | One `.pmtiles` file served from our own storage/CDN. Official `dark` and `black` themes (`@protomaps/basemaps`). Their *hosted* API and some community styles are non-commercial only. Best long-term option: no third party. |
| **Mapbox Dark** | 50,000 map loads/month (one load = one map start; tiles included) | $5 per 1,000 loads from 50,001 to 100,000 | Yes, plus a credit card for the full free tier | `BASEMAP`, label ids, plus a `transformRequest` hook in the viewport (Mapbox styles use `mapbox://` URLs and every request needs the token), and the Mapbox logo on the map | Without a card: 5,000 loads/month. Bills automatically past the free tier. |
| MapTiler, Stadia Maps | Free plans exist | Paid plans | Yes | `BASEMAP`, label ids | Free plans are, as far as we know, non-commercial only: check before using. |

### Switching provider: checklist

1. Put the new style URL(s) in `BASEMAP` in `basemaps.ts` (`clean` only if the provider has a no-labels style).
2. Update `LABEL_MIN_ZOOM` to the new style's label layer ids, or empty it.
3. Check the water layer is still recoloured (see Theme tweaks).
4. Check attribution is visible in the bottom-right corner and matches the provider's terms.
5. Provider needs a key? Add it as a `NEXT_PUBLIC_*` variable in `.env.example` and the README (map keys are public by nature: restrict them by domain in the provider's dashboard).
6. Mapbox only: add `transformRequest` to the `maplibregl.Map` options to rewrite `mapbox://` URLs to `https://api.mapbox.com/...` and append `access_token`; add the Mapbox logo.
7. Open `/map`, toggle labels on/off, zoom from world to city, and check the browser console for style or tile errors.

## Sources

- OpenFreeMap: https://openfreemap.org, https://github.com/hyperknot/openfreemap
- CARTO basemaps FAQ and terms: https://docs.carto.com/faqs/carto-basemaps, https://carto.com/legal/basemap-terms/
- Protomaps: https://protomaps.com, https://docs.protomaps.com/basemaps/downloads, https://protomaps.com/faq
- Mapbox pricing: https://www.mapbox.com/pricing/, https://docs.mapbox.com/accounts/guides/pricing/
- OpenStreetMap licence and attribution: https://www.openstreetmap.org/copyright

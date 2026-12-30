import type { Layer, PickingInfo } from "@deck.gl/core";
import { IconLayer, PathLayer, ScatterplotLayer } from "@deck.gl/layers";
import type {
  ArrivalRipple,
  CityHub,
  HoverInfo,
  LngLat,
  MapPalette,
  MultiStopTrip,
  RGB,
  RouteCorridor,
  StrandPath,
  VolumeTier,
} from "../types";
import { getTierColors } from "./palettes";
import { lerpRgb } from "./geospatial";

/**
 * Props for drawing inside the MapLibre map (MapboxOverlay, interleaved):
 * `beforeId` puts the layer under that map layer, so labels stay on top.
 */
type InMap = { beforeId?: string };

/** Sleek directional navigation chevron / paper-plane pointer pointing North (0 deg), tinted via deck.gl mask. */
export const TRAVELER_ARROW_ICON = {
  url:
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">` +
        `<path d="M32 6 L54 54 L32 43 L10 54 Z" fill="#ffffff" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"/>` +
        `</svg>`
    ),
  width: 64,
  height: 64,
  anchorX: 32,
  anchorY: 32,
  mask: true,
};

export interface DotRenderPoint {
  position: LngLat;
  angle: number;
  color: RGB;
  tier: VolumeTier;
  isHovered: boolean;
}

export interface BuildDeckLayersParams {
  palette: MapPalette;
  /** Strand and dot colour under the pointer. */
  hoverColor: RGB;
  /** Fill of the city hub dots. */
  hubFill: RGB;
  /** Map layer the routes are drawn under (the first label layer). */
  beforeId?: string;
  hoveredRouteId: string | null;
  hoveredStrandId: string | null;
  strandPaths: StrandPath[];
  /** Multi-stop trips through the picked city, drawn whole on top in the highlight colour. */
  multiStopTrips: MultiStopTrip[];
  multiStopColor: RGB;
  hoveredTripId: string | null;
  dotPositions: DotRenderPoint[];
  ripples: ArrivalRipple[];
  hubs: CityHub[];
  /** The picked city: marked with a pulsing ring so the search is visible at a glance. */
  focusCity: LngLat | null;
  pulseFactor: number;
  onHoverRoute: (info: HoverInfo | null, routeId: string | null, strandId: string | null) => void;
  onHoverHub: (info: HoverInfo | null) => void;
  onClickHub: (hub: CityHub) => void;
  /** A strand was clicked: `tripIndex` is its 0-based line number within the corridor. */
  onClickRoute: (route: RouteCorridor, tripIndex: number) => void;
  onHoverTrip: (info: HoverInfo | null) => void;
  onClickTrip: (trip: MultiStopTrip) => void;
}

/**
 * Builds the deck.gl layer stack, bottom to top: one strand per trip,
 * moving dots, arrival ripples and city hubs. City names are map labels
 * (hubLabels.ts), drawn above all of these.
 */
export function buildDeckLayers({
  palette,
  hoverColor,
  hubFill,
  beforeId,
  hoveredRouteId,
  hoveredStrandId,
  strandPaths,
  multiStopTrips,
  multiStopColor,
  hoveredTripId,
  dotPositions,
  ripples,
  hubs,
  focusCity,
  pulseFactor,
  onHoverRoute,
  onHoverHub,
  onClickHub,
  onClickRoute,
  onHoverTrip,
  onClickTrip,
}: BuildDeckLayersParams): Layer[] {
  const layers: Layer[] = [];

  const handleRoutePick = (info: PickingInfo<RouteCorridor & { strandId?: string; userIndex?: number }>) => {
    if (!info.object) {
      onHoverRoute(null, null, null);
      return;
    }
    const obj = info.object;
    onHoverRoute(
      {
        kind: "route",
        x: info.x,
        y: info.y,
        route: obj,
        userIndex: obj.userIndex,
      },
      obj.id,
      obj.strandId ?? null
    );
  };

  layers.push(
    new PathLayer<StrandPath, InMap>({
      beforeId,
      id: "viaco-static-strands",
      data: strandPaths,
      pickable: true,
      autoHighlight: true,
      highlightColor: [...hoverColor, 200],
      getPath: (d) => d.path,
      getColor: (d) => {
        if (d.strandId === hoveredStrandId) return [...hoverColor, 255];
        const [cA, cB] = getTierColors(d.tier, palette);
        const rgb = lerpRgb(cA, cB, d.bundleFrac);
        if (d.id === hoveredRouteId) return [...rgb, 215];

        // Busier corridors draw more lines, each a little fainter.
        const alpha = d.trips >= 40 ? 72 : d.trips >= 12 ? 110 : d.trips >= 4 ? 165 : 225;
        return [...rgb, alpha];
      },
      getWidth: (d) => {
        if (d.strandId === hoveredStrandId) return 3.2;
        if (d.trips === 1) return 2.2;
        if (d.trips <= 8) return 1.7;
        return 1.05;
      },
      widthUnits: "pixels",
      widthMinPixels: 1.0,
      capRounded: true,
      jointRounded: true,
      billboard: true,
      onHover: handleRoutePick,
      onClick: (info) => {
        if (info.object) onClickRoute(info.object, info.object.userIndex - 1);
      },
      updateTriggers: {
        getColor: [hoveredRouteId, hoveredStrandId, palette, hoverColor],
        getWidth: [hoveredStrandId],
      },
    })
  );

  if (multiStopTrips.length > 0) {
    layers.push(
      new PathLayer<MultiStopTrip, InMap>({
        beforeId,
        id: "viaco-multi-stop-trips",
        data: multiStopTrips,
        pickable: true,
        getPath: (d) => d.path,
        getColor: (d) => [...multiStopColor, d.tripId === hoveredTripId ? 255 : 215],
        // Same look as a single-trip strand, in the highlight colour.
        getWidth: (d) => (d.tripId === hoveredTripId ? 3.2 : 2.2),
        widthUnits: "pixels",
        capRounded: true,
        jointRounded: true,
        billboard: true,
        onHover: (info: PickingInfo<MultiStopTrip>) =>
          onHoverTrip(info.object ? { kind: "trip", x: info.x, y: info.y, trip: info.object } : null),
        onClick: (info: PickingInfo<MultiStopTrip>) => {
          if (info.object) onClickTrip(info.object);
        },
        updateTriggers: {
          getColor: [hoveredTripId, multiStopColor],
          getWidth: [hoveredTripId],
        },
      })
    );
  }

  layers.push(
    new IconLayer<DotRenderPoint, InMap>({
      beforeId,
      id: "viaco-traveler-arrows",
      data: dotPositions,
      sizeUnits: "pixels",
      getPosition: (d) => d.position,
      getIcon: () => TRAVELER_ARROW_ICON,
      getAngle: (d) => d.angle,
      getSize: (d) => (d.isHovered ? 20 : d.tier === "light" ? 15 : 13),
      getColor: (d) => (d.isHovered ? [...hoverColor, 255] : [...d.color, 240]),
    }),
    new ScatterplotLayer<ArrivalRipple, InMap>({
      beforeId,
      id: "viaco-ripples",
      data: ripples,
      getPosition: (d) => d.coords,
      getRadius: (d) => 55000 + d.age * 360000,
      radiusMinPixels: 4,
      radiusMaxPixels: 30,
      stroked: true,
      filled: false,
      lineWidthMinPixels: 1.6,
      getLineColor: (d) => {
        const [cA] = getTierColors(d.tier, palette);
        return [...cA, Math.round((1 - d.age) * 195)];
      },
    }),
    new ScatterplotLayer<CityHub, InMap>({
      beforeId,
      id: "viaco-hub-halos",
      data: hubs,
      getPosition: (d) => d.coords,
      getRadius: (d) => (38000 + Math.min(260, d.throughput) * 520) * pulseFactor,
      radiusMinPixels: 5.5 * pulseFactor,
      radiusMaxPixels: 17 * pulseFactor,
      getFillColor: [...palette.halo, 52],
    }),
    new ScatterplotLayer<CityHub, InMap>({
      beforeId,
      id: "viaco-hub-cores",
      data: hubs,
      pickable: true,
      getPosition: (d) => d.coords,
      getRadius: (d) => 24000 + Math.min(260, d.throughput) * 210,
      radiusMinPixels: 3.5,
      radiusMaxPixels: 7.5,
      stroked: true,
      lineWidthMinPixels: 1.5,
      getFillColor: [...hubFill, 245],
      getLineColor: [...palette.node, 255],
      onHover: (info: PickingInfo<CityHub>) => {
        if (!info.object) {
          onHoverHub(null);
          return;
        }
        onHoverHub({
          kind: "hub",
          x: info.x,
          y: info.y,
          hub: info.object,
        });
      },
      onClick: (info: PickingInfo<CityHub>) => {
        if (info.object) {
          onClickHub(info.object);
        }
      },
    })
  );

  if (focusCity) {
    layers.push(
      new ScatterplotLayer<LngLat, InMap>({
        beforeId,
        id: "viaco-focus-city",
        data: [focusCity],
        getPosition: (d) => d,
        radiusUnits: "pixels",
        getRadius: 13 * pulseFactor,
        stroked: true,
        filled: true,
        getFillColor: [...palette.halo, 45],
        getLineColor: [...palette.node, 235],
        lineWidthUnits: "pixels",
        getLineWidth: 2.5,
        updateTriggers: { getRadius: [pulseFactor] },
      })
    );
  }

  return layers;
}

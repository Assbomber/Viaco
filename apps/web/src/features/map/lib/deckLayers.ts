import type { Layer, PickingInfo } from "@deck.gl/core";
import { PathLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers";
import type {
  ArrivalRipple,
  CityHub,
  HoverInfo,
  LngLat,
  MapPalette,
  RGB,
  RouteCorridor,
  StrandPath,
  VolumeTier,
} from "../types";
import { getTierColors } from "./palettes";
import { lerpRgb } from "./geospatial";

export interface DotRenderPoint {
  position: LngLat;
  color: RGB;
  tier: VolumeTier;
  isHovered: boolean;
}

export interface BuildDeckLayersParams {
  palette: MapPalette;
  showLabels: boolean;
  hoveredRouteId: string | null;
  hoveredStrandId: string | null;
  strandPaths: StrandPath[];
  dotPositions: DotRenderPoint[];
  ripples: ArrivalRipple[];
  hubs: CityHub[];
  pulseFactor: number;
  onHoverRoute: (info: HoverInfo | null, routeId: string | null, strandId: string | null) => void;
  onHoverHub: (info: HoverInfo | null) => void;
  onClickHub: (hub: CityHub) => void;
}

/**
 * Builds the deck.gl layer stack, bottom to top: one strand per traveler,
 * moving dots, arrival ripples, city hubs and labels.
 */
export function buildDeckLayers({
  palette,
  showLabels,
  hoveredRouteId,
  hoveredStrandId,
  strandPaths,
  dotPositions,
  ripples,
  hubs,
  pulseFactor,
  onHoverRoute,
  onHoverHub,
  onClickHub,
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
    new PathLayer<StrandPath>({
      id: "viaco-static-strands",
      data: strandPaths,
      pickable: true,
      autoHighlight: true,
      highlightColor: [255, 255, 255, 200],
      getPath: (d) => d.path,
      getColor: (d) => {
        if (d.strandId === hoveredStrandId) return [255, 255, 255, 255];
        const [cA, cB] = getTierColors(d.tier, palette);
        const rgb = lerpRgb(cA, cB, d.bundleFrac);
        if (d.id === hoveredRouteId) return [...rgb, 215];

        const alpha = d.travelers >= 80 ? 64 : d.travelers >= 20 ? 96 : d.travelers >= 4 ? 155 : 225;
        return [...rgb, alpha];
      },
      getWidth: (d) => {
        if (d.strandId === hoveredStrandId) return 3.2;
        if (d.travelers === 1) return 2.1;
        if (d.travelers <= 15) return 1.5;
        return 1.05;
      },
      widthUnits: "pixels",
      widthMinPixels: 1.0,
      capRounded: true,
      jointRounded: true,
      billboard: true,
      onHover: handleRoutePick,
      updateTriggers: {
        getColor: [hoveredRouteId, hoveredStrandId],
        getWidth: [hoveredStrandId],
      },
    })
  );

  layers.push(
    new ScatterplotLayer<DotRenderPoint>({
      id: "viaco-dot-glows",
      data: dotPositions,
      getPosition: (d) => d.position,
      getRadius: (d) => (d.isHovered ? 110000 : d.tier === "light" ? 80000 : 62000),
      radiusMinPixels: 4.5,
      radiusMaxPixels: 9.5,
      getFillColor: (d) => (d.isHovered ? [255, 255, 255, 160] : [...d.color, 90]),
    }),
    new ScatterplotLayer<DotRenderPoint>({
      id: "viaco-dot-cores",
      data: dotPositions,
      getPosition: (d) => d.position,
      getRadius: (d) => (d.isHovered ? 50000 : d.tier === "light" ? 36000 : 26000),
      radiusMinPixels: 2.1,
      radiusMaxPixels: 4.4,
      stroked: true,
      lineWidthMinPixels: 1,
      getFillColor: [255, 255, 255, 255],
      getLineColor: (d) => [...d.color, 255],
    }),
    new ScatterplotLayer<ArrivalRipple>({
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
    new ScatterplotLayer<CityHub>({
      id: "viaco-hub-halos",
      data: hubs,
      getPosition: (d) => d.coords,
      getRadius: (d) => (38000 + Math.min(260, d.throughput) * 520) * pulseFactor,
      radiusMinPixels: 5.5 * pulseFactor,
      radiusMaxPixels: 17 * pulseFactor,
      getFillColor: [...palette.halo, 52],
    }),
    new ScatterplotLayer<CityHub>({
      id: "viaco-hub-cores",
      data: hubs,
      pickable: true,
      getPosition: (d) => d.coords,
      getRadius: (d) => 24000 + Math.min(260, d.throughput) * 210,
      radiusMinPixels: 3.5,
      radiusMaxPixels: 7.5,
      stroked: true,
      lineWidthMinPixels: 1.5,
      getFillColor: [240, 249, 255, 245],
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

  if (showLabels) {
    layers.push(
      new TextLayer<CityHub>({
        id: "viaco-hub-labels",
        data: hubs,
        getPosition: (d) => d.coords,
        getText: (d) => d.name,
        getColor: [230, 234, 245, 225],
        getSize: 11,
        sizeUnits: "pixels",
        getPixelOffset: [10, -8],
        getTextAnchor: "start",
        getAlignmentBaseline: "center",
        fontFamily: "Inter, -apple-system, sans-serif",
        fontWeight: 600,
        fontSettings: { sdf: true },
        // City names come from the API, so build the glyph atlas from them (e.g. "São Paulo").
        characterSet: "auto",
        outlineWidth: 3,
        outlineColor: [7, 11, 20, 225],
        billboard: true,
      })
    );
  }

  return layers;
}

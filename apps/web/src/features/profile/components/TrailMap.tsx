"use client";

import { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { IconLayer, PathLayer, ScatterplotLayer } from "@deck.gl/layers";
import {
  applyBasemapTheme,
  applyLabelZoomLadder,
  basemapStyleUrl,
  hidePlaceNames,
  provideMissingIcons,
  recordPlaceFilters,
  repaintIcons,
} from "@/features/map/lib/basemaps";
import { TRAVELER_ARROW_ICON } from "@/features/map/lib/deckLayers";
import {
  buildBundledCurve,
  MAX_CITY_ZOOM,
  MIN_WORLD_ZOOM,
  sampleHeadingOnPath,
  samplePointOnPath,
} from "@/features/map/lib/geospatial";
import { addHubLabels, routesBeforeLayerId, setHubLabelColors, setHubLabels } from "@/features/map/lib/hubLabels";
import { MAP_THEMES } from "@/features/map/lib/mapThemes";
import { MAP_VIEWS } from "@/features/map/lib/views";
import type { CityHub, LngLat, RGB } from "@/features/map/types";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { currentTheme, onThemeChange } from "@/lib/theme/themeStore";
import type { ProfileTrip } from "../types";

type InMap = { beforeId?: string };

const TRAIL: RGB = [16, 185, 129];
/** Fraction of a leg an arrow covers per second. */
const SPEED = 0.12;

/** Every route travelled, drawn as a glowing trail with arrows moving along it. */
export function TrailMap({ trips }: { trips: ProfileTrip[] }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const legs = new Map<string, LngLat[]>();
    const cities = new Map<string, CityHub>();
    for (const trip of trips) {
      trip.cities.forEach((city, i) => {
        const coords: LngLat = [city.longitude, city.latitude];
        const hub = cities.get(city.id);
        if (hub) hub.throughput += 1;
        else {
          cities.set(city.id, {
            id: city.id,
            name: city.name,
            region: city.region,
            countryCode: city.country_code,
            coords,
            throughput: 1,
          });
        }
        const prev = trip.cities[i - 1];
        if (prev) {
          const start: LngLat = [prev.longitude, prev.latitude];
          legs.set(`${prev.id}>${city.id}`, buildBundledCurve({ start, end: coords, u: 0.3, spread: 0.42 }));
        }
      });
    }
    const paths = Array.from(legs.values());
    const hubs = Array.from(cities.values());

    const map = new maplibregl.Map({
      container,
      style: basemapStyleUrl("labels"),
      center: MAP_VIEWS.regional.center,
      zoom: MAP_VIEWS.regional.zoom,
      minZoom: MIN_WORLD_ZOOM,
      maxZoom: MAX_CITY_ZOOM,
      pitchWithRotate: false,
      dragRotate: false,
      cooperativeGestures: true,
      attributionControl: { compact: true },
    });
    if (hubs.length > 0) {
      const bounds = new maplibregl.LngLatBounds(hubs[0].coords, hubs[0].coords);
      for (const h of hubs) bounds.extend(h.coords);
      map.fitBounds(bounds, { padding: 48, maxZoom: 6, duration: 0 });
    }

    const overlay = new MapboxOverlay({ interleaved: true, layers: [] });
    map.addControl(overlay as unknown as maplibregl.IControl);
    provideMissingIcons(map, () => MAP_THEMES[currentTheme()].basemap);

    let beforeId: string | undefined;
    let frame = 0;
    const draw = (now: number) => {
      const arrows = reducedMotion ? [] : paths.map((path, i) => ({ path, t: (now * 0.001 * SPEED + i * 0.37) % 1 }));
      overlay.setProps({
        layers: [
          new PathLayer<LngLat[], InMap>({
            id: "trail-glow",
            data: paths,
            beforeId,
            widthUnits: "pixels",
            capRounded: true,
            getPath: (d) => d,
            getWidth: 9,
            getColor: [...TRAIL, 55],
          }),
          new PathLayer<LngLat[], InMap>({
            id: "trail-line",
            data: paths,
            beforeId,
            widthUnits: "pixels",
            capRounded: true,
            getPath: (d) => d,
            getWidth: 2.2,
            getColor: [...TRAIL, 235],
          }),
          new IconLayer<{ path: LngLat[]; t: number }, InMap>({
            id: "trail-arrows",
            data: arrows,
            beforeId,
            sizeUnits: "pixels",
            getIcon: () => TRAVELER_ARROW_ICON,
            getPosition: (d) => samplePointOnPath(d.path, d.t),
            getAngle: (d) => sampleHeadingOnPath(d.path, d.t),
            getSize: 16,
            getColor: [...TRAIL, 255],
          }),
          new ScatterplotLayer<CityHub, InMap>({
            id: "trail-cities",
            data: hubs,
            beforeId,
            radiusUnits: "pixels",
            lineWidthUnits: "pixels",
            stroked: true,
            getPosition: (d) => d.coords,
            getRadius: 4.5,
            getLineWidth: 1.5,
            getFillColor: MAP_THEMES[currentTheme()].hubFill,
            getLineColor: [...TRAIL, 255],
          }),
        ],
      });
      if (!reducedMotion) frame = requestAnimationFrame(draw);
    };
    const redraw = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    };

    map.on("style.load", () => {
      const theme = MAP_THEMES[currentTheme()];
      recordPlaceFilters(map);
      applyBasemapTheme(map, theme.basemap);
      applyLabelZoomLadder(map);
      addHubLabels(map, theme.hubLabel);
      setHubLabels(map, hubs, true);
      hidePlaceNames(map, hubs.map((h) => h.name));
      beforeId = routesBeforeLayerId(map);
      redraw();
    });

    const unsubscribe = onThemeChange((next) => {
      if (!map.isStyleLoaded()) return;
      const theme = MAP_THEMES[next];
      applyBasemapTheme(map, theme.basemap);
      repaintIcons(map, theme.basemap);
      setHubLabelColors(map, theme.hubLabel);
      redraw();
    });

    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
      overlay.finalize();
      map.remove();
    };
  }, [trips, reducedMotion]);

  return <div ref={containerRef} className="h-full w-full" />;
}

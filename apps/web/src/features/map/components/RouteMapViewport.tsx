"use client";

import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import maplibregl, { type PaddingOptions } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { useMapStore } from "../store/useMapStore";
import { BASEMAPS } from "../lib/basemaps";
import { buildDeckLayers, type DotRenderPoint } from "../lib/deckLayers";
import {
  buildBundledCurve,
  lerpRgb,
  MAX_CITY_ZOOM,
  MIN_WORLD_ZOOM,
  samplePointOnPath,
} from "../lib/geospatial";
import { getTierColors, PALETTE } from "../lib/palettes";
import { MAP_VIEWS } from "../lib/views";
import type { ArrivalRipple, MovingDot, StrandPath } from "../types";

/** How far a route's strands fan apart mid-route (0 = single line). */
const BUNDLE_SPREAD = 0.42;
const MAX_RIPPLES = 12;
/** Strands (one per traveler) drawn per corridor; busier corridors just look as full. */
const MAX_STRANDS_PER_ROUTE = 120;
const OCEAN_COLOR = "#050a14";

export interface RouteMapViewportHandle {
  zoomIn: () => void;
  zoomOut: () => void;
}

interface RouteMapViewportProps {
  ref?: Ref<RouteMapViewportHandle>;
  reducedMotion: boolean;
  /**
   * `full`: the /map page, normal map gestures.
   * `embedded`: inside a scrolling page, uses cooperative gestures so the page
   * still scrolls (Ctrl/⌘ + scroll zooms; two fingers pan on touch).
   */
  variant?: "full" | "embedded";
  /** Screen-space padding so routes centre beside overlaid UI (e.g. hero copy). */
  padding?: Partial<PaddingOptions>;
  className?: string;
}

/** Recolour the basemap background and water to the Viaco obsidian tone. */
function applyThemeToStyle(map: maplibregl.Map): void {
  try {
    for (const layer of map.getStyle()?.layers ?? []) {
      if (layer.type === "background") {
        map.setPaintProperty(layer.id, "background-color", OCEAN_COLOR);
      } else if (layer.type === "fill" && /water|ocean/i.test(layer.id)) {
        map.setPaintProperty(layer.id, "fill-color", OCEAN_COLOR);
      }
    }
  } catch {
    // Style may still be loading during rapid basemap switches.
  }
}

/**
 * 2D live route map: MapLibre basemap + deck.gl overlay with one curved
 * strand per traveler and dots moving along them.
 *
 * Animation state (dot positions, ripples) lives in refs so frames never
 * trigger React re-renders. The loop pauses while the map is offscreen.
 */
export function RouteMapViewport({
  ref,
  reducedMotion,
  variant = "full",
  padding,
  className = "absolute inset-0",
}: RouteMapViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);

  const strandPathsRef = useRef<StrandPath[]>([]);
  const dotsRef = useRef<MovingDot[]>([]);
  const ripplesRef = useRef<ArrivalRipple[]>([]);
  const appliedCameraIdRef = useRef(0);
  const reducedMotionRef = useRef(reducedMotion);
  const paddingRef = useRef(padding);

  const routes = useMapStore((s) => s.routes);
  const tierFilter = useMapStore((s) => s.tierFilter);
  const cameraTarget = useMapStore((s) => s.cameraTarget);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useImperativeHandle(ref, () => ({
    zoomIn: () => {
      const map = mapRef.current;
      if (!map) return;
      map.easeTo({
        zoom: Math.min(MAX_CITY_ZOOM, map.getZoom() + 0.75),
        duration: reducedMotionRef.current ? 0 : 280,
      });
    },
    zoomOut: () => {
      const map = mapRef.current;
      if (!map) return;
      map.easeTo({
        zoom: Math.max(MIN_WORLD_ZOOM, map.getZoom() - 0.75),
        duration: reducedMotionRef.current ? 0 : 280,
      });
    },
  }));

  // Rebuild strand geometry and dot tracks when routes or the filter change.
  useEffect(() => {
    const activeRoutes = tierFilter === "all" ? routes : routes.filter((r) => r.tier === tierFilter);
    const strands: StrandPath[] = [];
    const dots: MovingDot[] = [];
    const prevPhases = new Map(dotsRef.current.map((d) => [d.id, d.t]));

    activeRoutes.forEach((route, rIdx) => {
      const count = Math.min(route.travelers, MAX_STRANDS_PER_ROUTE);
      const volumeSpread = count === 1 ? 0.35 : Math.min(1, 0.28 + Math.log10(count) * 0.36);
      const spread = BUNDLE_SPREAD * volumeSpread;

      for (let k = 0; k < count; k++) {
        const frac = count > 1 ? k / (count - 1) : 0.5;
        // Solo routes bow alternately left/right so they don't overlap trunks.
        const u = count > 1 ? frac * 2 - 1 : rIdx % 2 === 0 ? 0.35 : -0.35;
        const path = buildBundledCurve({
          start: route.source,
          end: route.target,
          u,
          spread,
          segments: count >= 50 ? 32 : 38,
        });

        const strandId = `${route.id}-u${k}`;
        strands.push({ ...route, strandId, userIndex: k + 1, bundleFrac: frac, path });

        const dotId = `dot-${strandId}`;
        dots.push({
          id: dotId,
          routeId: route.id,
          strandId,
          tier: route.tier,
          bundleFrac: frac,
          target: route.target,
          path,
          t: prevPhases.get(dotId) ?? (k * 0.137 + rIdx * 0.193 + (k % 7) * 0.041) % 1,
          baseSpeed:
            route.tier === "heavy"
              ? 0.0022 + ((k * 13) % 11) * 0.00022
              : route.tier === "medium"
                ? 0.0025 + ((k * 11) % 9) * 0.00024
                : 0.003 + (k % 4) * 0.00035,
        });
      }
    });

    strandPathsRef.current = strands;
    dotsRef.current = dots;
  }, [routes, tierFilter]);

  // Create the map, overlay and animation loop once.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const initial = useMapStore.getState();
    const view = MAP_VIEWS[initial.view];
    let appliedBasemap = initial.basemap;

    const map = new maplibregl.Map({
      container,
      style: BASEMAPS[initial.basemap],
      center: view.center,
      zoom: view.zoom,
      minZoom: MIN_WORLD_ZOOM,
      maxZoom: MAX_CITY_ZOOM + 0.35,
      maxPitch: 0,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      cooperativeGestures: variant === "embedded",
      attributionControl: { compact: true },
    });
    map.touchZoomRotate.disableRotation();
    if (paddingRef.current) map.setPadding({ top: 0, right: 0, bottom: 0, left: 0, ...paddingRef.current });
    mapRef.current = map;

    map.on("style.load", () => applyThemeToStyle(map));

    // Basemap switches go through the store; keep track to avoid reloading.
    const unsubscribe = useMapStore.subscribe((state) => {
      if (state.basemap !== appliedBasemap) {
        appliedBasemap = state.basemap;
        map.setStyle(BASEMAPS[state.basemap]);
      }
    });

    // Privacy cap: never zoom below city level; bounce back and pulse the ladder.
    let bouncingBack = false;
    map.on("zoom", () => {
      const currentZoom = map.getZoom();
      useMapStore.getState().setZoomLevel(Math.min(currentZoom, MAX_CITY_ZOOM));
      if (currentZoom > MAX_CITY_ZOOM && !bouncingBack) {
        bouncingBack = true;
        useMapStore.getState().triggerZoomCapPulse();
        map.easeTo({ zoom: MAX_CITY_ZOOM, duration: reducedMotionRef.current ? 0 : 220 });
        setTimeout(() => {
          bouncingBack = false;
        }, 260);
      }
    });

    const overlay = new MapboxOverlay({ interleaved: false, layers: [] });
    map.addControl(overlay as unknown as maplibregl.IControl);

    const setCursor = (pointer: boolean) => {
      map.getCanvas().style.cursor = pointer ? "pointer" : "";
    };

    let rafId = 0;
    let running = false;
    let visible = true;
    const startMs = performance.now();

    const tick = (now: number) => {
      const store = useMapStore.getState();
      const elapsedSec = (now - startMs) * 0.001;
      const reduceMotion = reducedMotionRef.current;

      const dotPositions: DotRenderPoint[] = [];
      for (const dot of dotsRef.current) {
        if (!reduceMotion) {
          dot.t += dot.baseSpeed;
          if (dot.t >= 1) {
            dot.t -= 1;
            if (ripplesRef.current.length < MAX_RIPPLES) {
              ripplesRef.current.push({ coords: dot.target, tier: dot.tier, age: 0 });
            }
          }
        }
        const [cA, cB] = getTierColors(dot.tier, PALETTE);
        dotPositions.push({
          position: samplePointOnPath(dot.path, dot.t),
          color: lerpRgb(cA, cB, dot.bundleFrac),
          tier: dot.tier,
          isHovered: dot.routeId === store.hoveredRouteId || dot.strandId === store.hoveredStrandId,
        });
      }

      ripplesRef.current = reduceMotion
        ? []
        : ripplesRef.current
            .map((ripple) => ({ ...ripple, age: ripple.age + 0.022 }))
            .filter((ripple) => ripple.age < 1);

      overlay.setProps({
        layers: buildDeckLayers({
          palette: PALETTE,
          showLabels: store.showLabels,
          hoveredRouteId: store.hoveredRouteId,
          hoveredStrandId: store.hoveredStrandId,
          strandPaths: strandPathsRef.current,
          dotPositions,
          ripples: ripplesRef.current,
          hubs: store.hubs,
          pulseFactor: reduceMotion ? 1 : 1 + 0.32 * Math.sin(elapsedSec * 3.0),
          onHoverRoute: (info, routeId, strandId) =>
            useMapStore.getState().setRouteHover(info, routeId, strandId),
          onHoverHub: (info) => {
            setCursor(info !== null);
            useMapStore.getState().setHubHover(info);
          },
          onClickHub: (hub) => {
            useMapStore.getState().flyToHub(hub);
            ripplesRef.current.push({ coords: hub.coords, tier: "medium", age: 0 });
          },
        }),
      });

      rafId = running ? requestAnimationFrame(tick) : 0;
    };

    const syncLoop = () => {
      const shouldRun = visible && document.visibilityState === "visible";
      if (shouldRun && !running) {
        running = true;
        rafId = requestAnimationFrame(tick);
      } else if (!shouldRun && running) {
        running = false;
        cancelAnimationFrame(rafId);
      }
    };

    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      syncLoop();
    });
    intersection.observe(container);
    document.addEventListener("visibilitychange", syncLoop);
    syncLoop();

    return () => {
      running = false;
      cancelAnimationFrame(rafId);
      intersection.disconnect();
      document.removeEventListener("visibilitychange", syncLoop);
      unsubscribe();
      overlay.finalize();
      map.remove();
      mapRef.current = null;
    };
  }, [variant]);

  // Keep map padding in sync with the surrounding layout (compared by value,
  // so callers may pass a fresh object each render).
  const paddingKey = JSON.stringify(padding ?? null);
  useEffect(() => {
    const next = JSON.parse(paddingKey) as Partial<PaddingOptions> | null;
    paddingRef.current = next ?? undefined;
    const map = mapRef.current;
    if (!map || !next) return;
    map.easeTo({
      padding: { top: 0, right: 0, bottom: 0, left: 0, ...next },
      duration: reducedMotionRef.current ? 0 : 300,
    });
  }, [paddingKey]);

  // Programmatic camera flights requested through the store.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !cameraTarget || appliedCameraIdRef.current === cameraTarget.requestId) return;
    appliedCameraIdRef.current = cameraTarget.requestId;
    map.flyTo({
      center: cameraTarget.center,
      zoom: Math.min(MAX_CITY_ZOOM, Math.max(MIN_WORLD_ZOOM, cameraTarget.zoom)),
      duration: reducedMotion ? 0 : (cameraTarget.duration ?? 1050),
    });
  }, [cameraTarget, reducedMotion]);

  // MapLibre forces `position: relative` on its container, so positioning
  // lives on a wrapper and the map container simply fills it. `isolate` keeps
  // deck.gl's z-indexed canvas beneath sibling overlays (e.g. hero shading).
  return (
    <div className={`${className} isolate bg-[#050a14]`}>
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}

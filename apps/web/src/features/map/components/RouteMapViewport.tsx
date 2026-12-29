"use client";

import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import maplibregl, { type PaddingOptions } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { useMapStore } from "../store/useMapStore";
import {
  applyBasemapTheme,
  applyLabelZoomLadder,
  basemapStyleUrl,
  hidePlaceNames,
  provideMissingIcons,
  hidesLabelsInCode,
  recordPlaceFilters,
  repaintIcons,
  setStyleLabelsVisible,
  visibleLabelLayerIds,
} from "../lib/basemaps";
import { buildDeckLayers, type DotRenderPoint } from "../lib/deckLayers";
import { addHubLabels, routesBeforeLayerId, setHubLabelColors, setHubLabels } from "../lib/hubLabels";
import {
  buildBundledCurve,
  lerpRgb,
  MAX_CITY_ZOOM,
  MIN_WORLD_ZOOM,
  sampleHeadingOnPath,
  samplePointOnPath,
} from "../lib/geospatial";
import { useMapTheme } from "../hooks/useMapTheme";
import { MAP_THEMES } from "../lib/mapThemes";
import { getTierColors } from "../lib/palettes";
import { currentTheme, onThemeChange } from "@/lib/theme/themeStore";
import { MAP_VIEWS } from "../lib/views";
import type { ArrivalRipple, MovingDot, StrandPath } from "../types";

/** How far a route's strands fan apart mid-route (0 = single line). */
const BUNDLE_SPREAD = 0.42;
const MAX_RIPPLES = 12;
/** Strands (one per trip) drawn per corridor; busier corridors just look as full. */
const MAX_STRANDS_PER_ROUTE = 120;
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

/**
 * 2D live route map: MapLibre basemap + deck.gl overlay with one curved
 * strand per trip and a dot moving along each. Clicking a strand opens its
 * trip (see RouteTripOpener).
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
  /** Embedded map only: frames every route city in the visible area (see the map effect). */
  const fitRoutesRef = useRef<((duration: number) => void) | null>(null);
  /** Set once the visitor moves the map; from then on the camera is theirs. */
  const userMovedRef = useRef(false);

  const mapTheme = useMapTheme();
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
      userMovedRef.current = true;
      map.easeTo({
        zoom: Math.min(MAX_CITY_ZOOM, map.getZoom() + 0.75),
        duration: reducedMotionRef.current ? 0 : 280,
      });
    },
    zoomOut: () => {
      const map = mapRef.current;
      if (!map) return;
      userMovedRef.current = true;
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
      // One line per trip, in the order GET /v1/map/legs lists them: line k opens trip k.
      const count = Math.max(1, Math.min(route.trips, MAX_STRANDS_PER_ROUTE));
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

    let styleReady = false;
    let labelLayerIds: string[] = [];

    const map = new maplibregl.Map({
      container,
      style: basemapStyleUrl(initial.basemap),
      center: view.center,
      zoom: view.zoom,
      minZoom: MIN_WORLD_ZOOM,
      maxZoom: MAX_CITY_ZOOM + 0.35,
      maxPitch: 0,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      cooperativeGestures: variant === "embedded",
      attributionControl: false,
    });
    // Credits start open and collapse to an "i" once the map is moved. On phones
    // the full map's zoom controls fill the bottom-right corner, so the credits
    // go bottom-left there.
    const phone = window.matchMedia("(max-width: 639px)").matches;
    map.addControl(
      new maplibregl.AttributionControl({ compact: true }),
      variant === "full" && phone ? "bottom-left" : "bottom-right"
    );
    map.touchZoomRotate.disableRotation();
    // Theme colours, read by the frame loop; a theme change repaints the style in place.
    let theme = MAP_THEMES[currentTheme()];
    provideMissingIcons(map, () => theme.basemap);
    if (paddingRef.current) map.setPadding({ top: 0, right: 0, bottom: 0, left: 0, ...paddingRef.current });
    mapRef.current = map;

    // Embedded (homepage hero): the default view's zoom can be too close for
    // the space left beside or below the hero copy, so frame every route city
    // in it, only ever zooming out from the default. Stops for good once the
    // visitor drags, zooms or flies somewhere (their camera wins).
    const markUserMove = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) userMovedRef.current = true;
    };
    map.on("dragstart", markUserMove);
    map.on("zoomstart", markUserMove);
    const fitRoutes = (duration: number) => {
      if (variant !== "embedded" || userMovedRef.current) return;
      const { hubs } = useMapStore.getState();
      if (hubs.length === 0) return;
      const bounds = new maplibregl.LngLatBounds();
      for (const hub of hubs) bounds.extend(hub.coords);
      // Padding here is added to the map's own (the hero copy area).
      map.fitBounds(bounds, { padding: 32, maxZoom: view.zoom, duration });
    };
    fitRoutesRef.current = fitRoutes;
    fitRoutes(0);
    let fittedOnce = useMapStore.getState().hubs.length > 0;
    const unsubscribeFit = useMapStore.subscribe((state, prev) => {
      if (state.hubs === prev.hubs) return;
      // First routes: place them instantly (no slide on load); later: glide.
      fitRoutes(!fittedOnce || reducedMotionRef.current ? 0 : 600);
      fittedOnce = true;
    });

    // Route cities are named by our hub labels; the basemap skips those names.
    let routesBeforeId: string | undefined;
    const syncPlaceNames = () => {
      if (!styleReady) return;
      const { showLabels, hubs } = useMapStore.getState();
      setHubLabels(map, hubs, showLabels);
      hidePlaceNames(map, showLabels ? hubs.map((h) => h.name) : []);
    };

    map.on("style.load", () => {
      styleReady = true;
      applyBasemapTheme(map, theme.basemap);
      recordPlaceFilters(map);
      applyLabelZoomLadder(map);
      labelLayerIds = visibleLabelLayerIds(map);
      if (hidesLabelsInCode(appliedBasemap)) setStyleLabelsVisible(map, false, labelLayerIds);
      addHubLabels(map, theme.hubLabel);
      routesBeforeId = routesBeforeLayerId(map);
      syncPlaceNames();
    });
    const unsubscribePlaceNames = useMapStore.subscribe((state, prev) => {
      if (state.hubs !== prev.hubs || state.showLabels !== prev.showLabels) syncPlaceNames();
    });

    const unsubscribeTheme = onThemeChange((name) => {
      if (MAP_THEMES[name] === theme) return;
      theme = MAP_THEMES[name];
      if (!styleReady) return; // style.load paints the new theme
      applyBasemapTheme(map, theme.basemap);
      repaintIcons(map, theme.basemap);
      setHubLabelColors(map, theme.hubLabel);
    });

    // Basemap switches go through the store; keep track to avoid reloading.
    const unsubscribe = useMapStore.subscribe((state) => {
      if (state.basemap === appliedBasemap) return;
      const previousUrl = basemapStyleUrl(appliedBasemap);
      appliedBasemap = state.basemap;
      if (basemapStyleUrl(appliedBasemap) !== previousUrl) {
        styleReady = false;
        map.setStyle(basemapStyleUrl(appliedBasemap), { diff: false });
      } else if (styleReady) {
        // Same style for both views: just toggle its label layers.
        setStyleLabelsVisible(map, !hidesLabelsInCode(appliedBasemap), labelLayerIds);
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

    // Interleaved: deck.gl draws inside the map's own WebGL context, so routes
    // sit under the map's labels (beforeId) instead of on a canvas above them.
    // pickingRadius: thin lines stay easy to hover and tap (each opens a trip).
    const overlay = new MapboxOverlay({ interleaved: true, layers: [], pickingRadius: 6 });
    map.addControl(overlay as unknown as maplibregl.IControl);

    const setCursor = (pointer: boolean) => {
      map.getCanvas().style.cursor = pointer ? "pointer" : "";
    };

    let rafId = 0;
    let running = false;
    let visible = true;
    const startMs = performance.now();

    // Inputs of the last frame drawn with reduced motion (see below).
    let lastStillInputs: unknown[] | null = null;

    const tick = (now: number) => {
      const store = useMapStore.getState();
      const elapsedSec = (now - startMs) * 0.001;
      const reduceMotion = reducedMotionRef.current;

      // With reduced motion nothing animates, so redraw only when an input
      // changes: in interleaved mode every setProps repaints the whole map.
      if (reduceMotion) {
        const inputs = [
          store.hoveredRouteId,
          store.hoveredStrandId,
          strandPathsRef.current,
          store.hubs,
          store.multiStopTrips,
          store.hoverInfo,
          routesBeforeId,
          theme,
        ];
        if (lastStillInputs?.every((value, i) => value === inputs[i])) {
          rafId = running ? requestAnimationFrame(tick) : 0;
          return;
        }
        lastStillInputs = inputs;
      } else {
        lastStillInputs = null;
      }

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
        const [cA, cB] = getTierColors(dot.tier, theme.routes);
        dotPositions.push({
          position: samplePointOnPath(dot.path, dot.t),
          angle: sampleHeadingOnPath(dot.path, dot.t),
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
          palette: theme.routes,
          hoverColor: theme.hover,
          hubFill: theme.hubFill,
          beforeId: routesBeforeId,
          hoveredRouteId: store.hoveredRouteId,
          hoveredStrandId: store.hoveredStrandId,
          strandPaths: strandPathsRef.current,
          multiStopTrips: store.multiStopTrips,
          multiStopColor: theme.multiStop,
          hoveredTripId: store.hoverInfo?.kind === "trip" ? store.hoverInfo.trip.tripId : null,
          dotPositions,
          ripples: ripplesRef.current,
          hubs: store.hubs,
          focusCity: store.focusCity?.coords ?? null,
          pulseFactor: reduceMotion ? 1 : 1 + 0.32 * Math.sin(elapsedSec * 3.0),
          onHoverRoute: (info, routeId, strandId) => {
            setCursor(info !== null);
            useMapStore.getState().setRouteHover(info, routeId, strandId);
          },
          onClickRoute: (route, tripIndex) => useMapStore.getState().clickRoute(route, tripIndex),
          onHoverTrip: (info) => {
            setCursor(info !== null);
            useMapStore.getState().setTripHover(info);
          },
          onClickTrip: (trip) => useMapStore.getState().openTrip(trip.tripId),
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
      unsubscribeTheme();
      unsubscribePlaceNames();
      unsubscribeFit();
      fitRoutesRef.current = null;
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
    const full = { top: 0, right: 0, bottom: 0, left: 0, ...next };
    if (fitRoutesRef.current && !userMovedRef.current && variant === "embedded") {
      // Re-frame the routes in the new free area.
      map.setPadding(full);
      fitRoutesRef.current(reducedMotionRef.current ? 0 : 300);
      return;
    }
    map.easeTo({ padding: full, duration: reducedMotionRef.current ? 0 : 300 });
  }, [paddingKey, variant]);

  // Programmatic camera flights requested through the store.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !cameraTarget || appliedCameraIdRef.current === cameraTarget.requestId) return;
    appliedCameraIdRef.current = cameraTarget.requestId;
    userMovedRef.current = true;
    if (cameraTarget.bounds) {
      // Room for the top bar (two rows plus the city chip on phones), the zoom
      // ladder and city names (drawn right of their dot); never closer than a city view.
      const narrow = map.getContainer().clientWidth < 640;
      map.fitBounds(cameraTarget.bounds, {
        padding: narrow
          ? { top: 190, bottom: 70, left: 30, right: 150 }
          : { top: 110, bottom: 90, left: 60, right: 110 },
        maxZoom: 6,
        duration: reducedMotion ? 0 : (cameraTarget.duration ?? 1050),
      });
      return;
    }
    map.flyTo({
      center: cameraTarget.center,
      zoom: Math.min(MAX_CITY_ZOOM, Math.max(MIN_WORLD_ZOOM, cameraTarget.zoom)),
      duration: reducedMotion ? 0 : (cameraTarget.duration ?? 1050),
    });
  }, [cameraTarget, reducedMotion]);

  // MapLibre forces `position: relative` on its container, so positioning
  // lives on a wrapper and the map container simply fills it. `isolate` keeps
  // the map's stacking context beneath sibling overlays (e.g. hero shading).
  return (
    <div className={`${className} isolate`} style={{ backgroundColor: mapTheme.basemap.water }}>
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}

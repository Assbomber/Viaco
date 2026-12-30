"use client";

import { memo, useEffect, useMemo, useRef, useState, type RefObject } from "react";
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
import {
  addHubLabels,
  routesBeforeLayerId,
  setHubLabelColors,
  setHubLabels,
} from "@/features/map/lib/hubLabels";
import { useMapTheme } from "@/features/map/hooks/useMapTheme";
import { MAP_THEMES } from "@/features/map/lib/mapThemes";
import { MAP_VIEWS } from "@/features/map/lib/views";
import type { CityHub, LngLat, RGB } from "@/features/map/types";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { currentTheme, onThemeChange } from "@/lib/theme/themeStore";
import { formatMinorUnits } from "../lib/money";
import { formatShortDate } from "../lib/tripDates";
import type { MatchType, TripMatch } from "../types";

type InMap = { beforeId?: string };

const MAX_RIPPLES = 16;
const MAX_STRANDS_PER_TRIP = 6;

const TIER_RGB: Record<MatchType, RGB> = {
  exact: [16, 185, 129],
  overlap: [245, 158, 11],
  convergence: [139, 92, 246],
};

interface TripLegPath {
  id: string;
  tripId: string;
  match: TripMatch;
  tier: MatchType;
  path: LngLat[];
}

interface SearchMovingTraveler {
  id: string;
  tripId: string;
  tier: MatchType;
  path: LngLat[];
  target: LngLat;
  t: number;
  baseSpeed: number;
}

interface TravelerIconPoint {
  position: LngLat;
  angle: number;
  tripId: string;
  tier: MatchType;
  color: RGB;
  isFocused: boolean;
  isDimmed: boolean;
}

interface SearchRipple {
  coords: LngLat;
  tier: MatchType;
  age: number;
}

interface HoverState {
  tripId: string;
  x: number;
  y: number;
}

interface SearchResultsMapProps {
  matches: TripMatch[];
  highlightedTripId?: string | null;
  /** Optional ref for hover highlighting so card hover doesn't re-render the map. */
  highlightedTripIdRef?: RefObject<string | null>;
  selectedTripId: string | null;
  onHoverTrip: (tripId: string | null) => void;
  onClickTrip: (tripId: string) => void;
  /** Optional button rendered in top-right (e.g. Expand map / Show list). */
  topRightAction?: React.ReactNode;
}

export const SearchResultsMap = memo(function SearchResultsMap({
  matches,
  highlightedTripId = null,
  highlightedTripIdRef,
  selectedTripId,
  onHoverTrip,
  onClickTrip,
  topRightAction,
}: SearchResultsMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const beforeIdRef = useRef<string | undefined>(undefined);
  const mapLoadedRef = useRef(false);

  const mapTheme = useMapTheme();
  const reducedMotion = useReducedMotion();

  const [hoverInfo, setHoverInfo] = useState<HoverState | null>(null);

  // Refs for the 60fps animation loop (avoids React re-renders per frame).
  const legsRef = useRef<TripLegPath[]>([]);
  const travelersRef = useRef<SearchMovingTraveler[]>([]);
  const ripplesRef = useRef<SearchRipple[]>([]);
  const hubsRef = useRef<CityHub[]>([]);
  const tripStopIdsRef = useRef<Map<string, Set<string>>>(new Map());
  const focusIdRef = useRef<string | null>(null);
  const externalHighlightRef = useRef<RefObject<string | null> | undefined>(highlightedTripIdRef);
  const mapHoverTripIdRef = useRef<string | null>(null);
  const selectedTripIdRef = useRef<string | null>(selectedTripId);
  const mapThemeRef = useRef(mapTheme);
  const reducedMotionRef = useRef(reducedMotion);
  const onHoverTripRef = useRef(onHoverTrip);
  const onClickTripRef = useRef(onClickTrip);
  const matchSignature = useMemo(() => matches.map((m) => m.id).join(","), [matches]);
  const matchSignatureRef = useRef(matchSignature);
  const appliedMatchSigRef = useRef<string | null>(null);

  useEffect(() => {
    focusIdRef.current = highlightedTripId;
  }, [highlightedTripId]);

  useEffect(() => {
    externalHighlightRef.current = highlightedTripIdRef;
  }, [highlightedTripIdRef]);

  useEffect(() => {
    selectedTripIdRef.current = selectedTripId;
  }, [selectedTripId]);

  useEffect(() => {
    matchSignatureRef.current = matchSignature;
  }, [matchSignature]);

  useEffect(() => {
    mapThemeRef.current = mapTheme;
  }, [mapTheme]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    onHoverTripRef.current = onHoverTrip;
    onClickTripRef.current = onClickTrip;
  }, [onHoverTrip, onClickTrip]);

  // Build curved legs, moving travelers, and hub points from the visible matches.
  const { legs, hubs, matchById, tripStopIds } = useMemo(() => {
    const legList: TripLegPath[] = [];
    const hubMap = new Map<string, CityHub>();
    const byId = new Map<string, TripMatch>();
    const stopIdsByTrip = new Map<string, Set<string>>();
    const pairCounts = new Map<string, number>();

    for (const m of matches) {
      byId.set(m.id, m);
      const travelers = Math.max(1, 1 + m.seats_filled);
      const stopIds = new Set<string>();
      stopIdsByTrip.set(m.id, stopIds);

      for (const stop of m.stops) {
        stopIds.add(stop.city.id);
        const existing = hubMap.get(stop.city.id);
        if (existing) {
          existing.throughput += travelers;
        } else {
          hubMap.set(stop.city.id, {
            id: stop.city.id,
            name: stop.city.name,
            region: stop.city.region,
            countryCode: stop.city.country_code,
            coords: [stop.city.longitude, stop.city.latitude],
            throughput: travelers,
          });
        }
      }

      const strandCount = Math.min(MAX_STRANDS_PER_TRIP, travelers);

      for (let i = 0; i < m.stops.length - 1; i++) {
        const a = m.stops[i].city;
        const b = m.stops[i + 1].city;
        const key = `${a.id}->${b.id}`;
        const baseIdx = pairCounts.get(key) ?? 0;
        pairCounts.set(key, baseIdx + strandCount);

        for (let k = 0; k < strandCount; k++) {
          const idx = baseIdx + k;
          const sign = idx % 2 === 0 ? 1 : -1;
          const magnitude =
            idx === 0 ? 0.22 : Math.min(0.95, 0.24 + Math.ceil(idx / 2) * 0.16);
          const u = sign * magnitude;

          const path = buildBundledCurve({
            start: [a.longitude, a.latitude],
            end: [b.longitude, b.latitude],
            u,
            spread: 0.42,
            segments: 36,
          });

          legList.push({
            id: `${m.id}-leg-${i}-s${k}`,
            tripId: m.id,
            match: m,
            tier: m.match_type,
            path,
          });
        }
      }
    }

    return {
      legs: legList,
      hubs: Array.from(hubMap.values()),
      matchById: byId,
      tripStopIds: stopIdsByTrip,
    };
  }, [matches]);

  // Keep refs in sync and preserve traveler phases across updates so icons don't jump.
  useEffect(() => {
    const prevPhases = new Map(travelersRef.current.map((d) => [d.id, d.t]));
    const nextTravelers: SearchMovingTraveler[] = [];

    legs.forEach((leg, idx) => {
      const target = leg.path[leg.path.length - 1];
      const travelerId = `traveler-${leg.id}`;
      nextTravelers.push({
        id: travelerId,
        tripId: leg.tripId,
        tier: leg.tier,
        path: leg.path,
        target,
        t: prevPhases.get(travelerId) ?? (idx * 0.193 + (idx % 5) * 0.071) % 1,
        baseSpeed:
          leg.tier === "exact"
            ? 0.0026 + (idx % 5) * 0.00025
            : leg.tier === "overlap"
              ? 0.0023 + (idx % 5) * 0.00022
              : 0.002 + (idx % 5) * 0.0002,
      });
    });

    legsRef.current = legs;
    travelersRef.current = nextTravelers;
    hubsRef.current = hubs;
    tripStopIdsRef.current = tripStopIds;
  }, [legs, hubs, tripStopIds]);

  // Fit bounds helper for the current hubs.
  const fitToHubs = (duration = 500) => {
    const map = mapRef.current;
    const pts = hubsRef.current;
    if (!map || pts.length === 0) return;

    if (pts.length === 1) {
      map.easeTo({ center: pts[0].coords, zoom: 5.5, duration });
      return;
    }

    const bounds = new maplibregl.LngLatBounds(pts[0].coords, pts[0].coords);
    for (const h of pts) bounds.extend(h.coords);
    map.fitBounds(bounds, {
      padding: { top: 64, right: 56, bottom: 72, left: 56 },
      maxZoom: 6.4,
      duration,
    });
  };

  // Initialize MapLibre + deck.gl overlay + lively animation loop once.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const initialView = MAP_VIEWS.regional;
    const map = new maplibregl.Map({
      container,
      style: basemapStyleUrl("labels"),
      center: initialView.center,
      zoom: initialView.zoom,
      minZoom: MIN_WORLD_ZOOM,
      maxZoom: MAX_CITY_ZOOM,
      pitchWithRotate: false,
      dragRotate: false,
      attributionControl: { compact: true },
    });

    map.touchZoomRotate.disableRotation();
    mapRef.current = map;

    const overlay = new MapboxOverlay({ interleaved: true, layers: [] });
    overlayRef.current = overlay;
    map.addControl(overlay as unknown as maplibregl.IControl);

    provideMissingIcons(map, () => MAP_THEMES[currentTheme()].basemap);

    const onStyleLoad = () => {
      const theme = MAP_THEMES[currentTheme()];
      recordPlaceFilters(map);
      applyBasemapTheme(map, theme.basemap);
      applyLabelZoomLadder(map);
      addHubLabels(map, theme.hubLabel);
      beforeIdRef.current = routesBeforeLayerId(map);
      mapLoadedRef.current = true;
      appliedMatchSigRef.current = matchSignatureRef.current;

      setHubLabels(map, hubsRef.current, true);
      hidePlaceNames(
        map,
        hubsRef.current.map((h) => h.name)
      );
      fitToHubs(0);
    };

    map.on("style.load", onStyleLoad);

    const unsubTheme = onThemeChange((next) => {
      if (!map.isStyleLoaded()) return;
      const theme = MAP_THEMES[next];
      applyBasemapTheme(map, theme.basemap);
      repaintIcons(map, theme.basemap);
      setHubLabelColors(map, theme.hubLabel);
    });

    // Animation loop: moving dots, glowing halos, arrival ripples, pulsing hubs.
    let rafId = 0;
    let running = false;
    let visible = true;
    const startMs = performance.now();
    let lastStillInputs: unknown[] | null = null;

    const tick = (now: number) => {
      const elapsedSec = (now - startMs) * 0.001;
      const reduceMotion = reducedMotionRef.current;
      const focusId =
        externalHighlightRef.current?.current ??
        focusIdRef.current ??
        mapHoverTripIdRef.current ??
        selectedTripIdRef.current;
      const beforeId = beforeIdRef.current;
      const theme = mapThemeRef.current;
      const currentLegs = legsRef.current;
      const currentHubs = hubsRef.current;

      if (reduceMotion) {
        const inputs = [focusId, currentLegs, currentHubs, beforeId, theme];
        if (lastStillInputs?.every((value, i) => value === inputs[i])) {
          rafId = running ? requestAnimationFrame(tick) : 0;
          return;
        }
        lastStillInputs = inputs;
      } else {
        lastStillInputs = null;
      }

      const iconPoints: TravelerIconPoint[] = [];
      for (const tr of travelersRef.current) {
        if (!reduceMotion) {
          tr.t += tr.baseSpeed;
          if (tr.t >= 1) {
            tr.t -= 1;
            if (ripplesRef.current.length < MAX_RIPPLES) {
              ripplesRef.current.push({ coords: tr.target, tier: tr.tier, age: 0 });
            }
          }
        }
        const position = samplePointOnPath(tr.path, tr.t);
        const isFocused = focusId !== null && tr.tripId === focusId;
        const isDimmed = focusId !== null && tr.tripId !== focusId;
        iconPoints.push({
          position,
          angle: sampleHeadingOnPath(tr.path, tr.t),
          tripId: tr.tripId,
          tier: tr.tier,
          color: TIER_RGB[tr.tier],
          isFocused,
          isDimmed,
        });
      }

      ripplesRef.current = reduceMotion
        ? []
        : ripplesRef.current
            .map((r) => ({ ...r, age: r.age + 0.022 }))
            .filter((r) => r.age < 1);

      const pulseFactor = reduceMotion ? 1 : 1 + 0.3 * Math.sin(elapsedSec * 3.0);
      const focusedLegs = focusId ? currentLegs.filter((l) => l.tripId === focusId) : [];
      const focusedStopIds = focusId ? tripStopIdsRef.current.get(focusId) ?? null : null;
      const focusedHubs = focusedStopIds
        ? currentHubs.filter((h) => focusedStopIds.has(h.id))
        : [];

      overlay.setProps({
        layers: [
          // Base route strands (dimmed when another trip is hovered/selected)
          new PathLayer<TripLegPath, InMap>({
            id: "search-trip-legs",
            data: currentLegs,
            beforeId,
            pickable: true,
            capRounded: true,
            jointRounded: true,
            billboard: true,
            widthUnits: "pixels",
            widthMinPixels: 1.4,
            widthMaxPixels: 5,
            getPath: (d) => d.path,
            getWidth: (d) => {
              if (focusId) return d.tripId === focusId ? 3.5 : 1.3;
              return d.tier === "exact" ? 2.4 : 1.9;
            },
            getColor: (d) => {
              const base = TIER_RGB[d.tier];
              if (focusId) {
                return d.tripId === focusId
                  ? [base[0], base[1], base[2], 255]
                  : [base[0], base[1], base[2], 32];
              }
              return [base[0], base[1], base[2], d.tier === "exact" ? 195 : 155];
            },
            updateTriggers: {
              getWidth: [focusId],
              getColor: [focusId],
            },
            onHover: (info) => {
              const leg = info.object as TripLegPath | undefined;
              map.getCanvas().style.cursor = leg ? "pointer" : "";
              if (leg) {
                mapHoverTripIdRef.current = leg.tripId;
                onHoverTripRef.current(leg.tripId);
                setHoverInfo({ tripId: leg.tripId, x: info.x, y: info.y });
              } else {
                mapHoverTripIdRef.current = null;
                onHoverTripRef.current(null);
                setHoverInfo(null);
              }
            },
            onClick: (info) => {
              const leg = info.object as TripLegPath | undefined;
              if (leg) onClickTripRef.current(leg.tripId);
            },
          }),
          // Dedicated top highlight casing + bright core for the hovered/selected trip
          new PathLayer<TripLegPath, InMap>({
            id: "search-trip-focus-glow",
            data: focusedLegs,
            beforeId,
            capRounded: true,
            jointRounded: true,
            billboard: true,
            widthUnits: "pixels",
            getPath: (d) => d.path,
            getWidth: 10,
            getColor: (d) => {
              const base = TIER_RGB[d.tier];
              return [base[0], base[1], base[2], 115];
            },
          }),
          new PathLayer<TripLegPath, InMap>({
            id: "search-trip-focus-core",
            data: focusedLegs,
            beforeId,
            capRounded: true,
            jointRounded: true,
            billboard: true,
            widthUnits: "pixels",
            getPath: (d) => d.path,
            getWidth: 3.6,
            getColor: [255, 255, 255, 240],
          }),
          // Arrival ripples when a traveler reaches a stop
          new ScatterplotLayer<SearchRipple, InMap>({
            id: "search-arrival-ripples",
            data: ripplesRef.current,
            beforeId,
            getPosition: (d) => d.coords,
            getRadius: (d) => 55000 + d.age * 300000,
            radiusMinPixels: 4,
            radiusMaxPixels: 26,
            stroked: true,
            filled: false,
            lineWidthMinPixels: 1.5,
            getLineColor: (d) => {
              const c = TIER_RGB[d.tier];
              return [c[0], c[1], c[2], Math.round((1 - d.age) * 185)];
            },
          }),
          // Directional navigation arrows moving along every route
          new IconLayer<TravelerIconPoint, InMap>({
            id: "search-traveler-arrows",
            data: iconPoints,
            beforeId,
            sizeUnits: "pixels",
            getPosition: (d) => d.position,
            getIcon: () => TRAVELER_ARROW_ICON,
            getAngle: (d) => d.angle,
            getSize: (d) => (d.isFocused ? 22 : d.isDimmed ? 12 : 16),
            getColor: (d) => {
              if (d.isFocused) return [255, 255, 255, 255];
              if (d.isDimmed) return [d.color[0], d.color[1], d.color[2], 45];
              return [d.color[0], d.color[1], d.color[2], 245];
            },
          }),
          // Pulsing city hubs
          new ScatterplotLayer<CityHub, InMap>({
            id: "search-hub-halos",
            data: currentHubs,
            beforeId,
            getPosition: (d) => d.coords,
            getRadius: (d) => (36000 + Math.min(200, d.throughput * 12) * 450) * pulseFactor,
            radiusMinPixels: 5.5 * pulseFactor,
            radiusMaxPixels: 16 * pulseFactor,
            getFillColor: [16, 185, 129, 52],
          }),
          new ScatterplotLayer<CityHub, InMap>({
            id: "search-hub-cores",
            data: currentHubs,
            beforeId,
            getPosition: (d) => d.coords,
            getRadius: (d) => 22000 + Math.min(180, d.throughput * 10) * 180,
            radiusMinPixels: 3.5,
            radiusMaxPixels: 7,
            stroked: true,
            lineWidthMinPixels: 1.5,
            getFillColor: [...theme.hubFill, 245],
            getLineColor: [16, 185, 129, 255],
          }),
          // Highlighted stop rings for the hovered/selected trip
          new ScatterplotLayer<CityHub, InMap>({
            id: "search-hub-focus-rings",
            data: focusedHubs,
            beforeId,
            radiusUnits: "pixels",
            getPosition: (d) => d.coords,
            getRadius: 10,
            stroked: true,
            filled: false,
            lineWidthUnits: "pixels",
            getLineWidth: 2.2,
            getLineColor: [255, 255, 255, 235],
          }),
        ],
      });

      rafId = running ? requestAnimationFrame(tick) : 0;
    };

    const syncLoop = () => {
      const shouldRun = visible && !document.hidden;
      if (shouldRun === running) return;
      running = shouldRun;
      if (running) {
        rafId = requestAnimationFrame(tick);
      } else {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
        syncLoop();
      },
      { threshold: 0.01 }
    );
    io.observe(container);
    document.addEventListener("visibilitychange", syncLoop);
    syncLoop();

    const ro = new ResizeObserver(() => {
      map.resize();
    });
    ro.observe(container);

    return () => {
      running = false;
      cancelAnimationFrame(rafId);
      io.disconnect();
      document.removeEventListener("visibilitychange", syncLoop);
      ro.disconnect();
      unsubTheme();
      mapLoadedRef.current = false;
      overlay.finalize();
      overlayRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Update hub labels and re-fit bounds only when the set of match IDs actually changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current) return;
    if (appliedMatchSigRef.current === matchSignature) return;
    appliedMatchSigRef.current = matchSignature;
    setHubLabels(map, hubs, true);
    hidePlaceNames(
      map,
      hubs.map((h) => h.name)
    );
    if (hubs.length > 0) {
      fitToHubs(480);
    }
  }, [matchSignature, hubs]);

  const hoveredMatch = hoverInfo ? matchById.get(hoverInfo.tripId) ?? null : null;

  return (
    <div className="relative h-full w-full overflow-hidden bg-sunken">
      <div ref={containerRef} className="h-full w-full" />

      {/* Top-right action + zoom controls */}
      <div className="pointer-events-none absolute top-3 right-3 z-10 flex flex-col items-end gap-2">
        {topRightAction ? <div className="pointer-events-auto">{topRightAction}</div> : null}

        <div className="pointer-events-auto flex flex-col overflow-hidden rounded-xl border border-tint/[0.1] bg-canvas/85 shadow-lg backdrop-blur-md">
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() =>
              mapRef.current?.easeTo({
                zoom: Math.min(MAX_CITY_ZOOM, mapRef.current.getZoom() + 0.8),
                duration: 240,
              })
            }
            className="flex h-8 w-8 cursor-pointer items-center justify-center text-fg-secondary transition-colors hover:bg-tint/[0.08] hover:text-fg"
          >
            +
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() =>
              mapRef.current?.easeTo({
                zoom: Math.max(MIN_WORLD_ZOOM, mapRef.current.getZoom() - 0.8),
                duration: 240,
              })
            }
            className="flex h-8 w-8 cursor-pointer items-center justify-center border-t border-tint/[0.08] text-fg-secondary transition-colors hover:bg-tint/[0.08] hover:text-fg"
          >
            −
          </button>
          <button
            type="button"
            title="Fit matching routes"
            aria-label="Fit matching routes"
            onClick={() => fitToHubs(360)}
            className="flex h-8 w-8 cursor-pointer items-center justify-center border-t border-tint/[0.08] text-fg-secondary transition-colors hover:bg-tint/[0.08] hover:text-fg"
          >
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 3.75v4.5m0-4.5h4.5m-4.5 0L9 9M3.75 20.25v-4.5m0 4.5h4.5m-4.5 0L9 15M20.25 3.75h-4.5m4.5 0v4.5m0-4.5L15 9m5.25 11.25h-4.5m4.5 0v-4.5m0 4.5L15 15" />
            </svg>
          </button>
        </div>
      </div>

      {/* Bottom-left tier legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-tint/[0.1] bg-canvas/85 px-3 py-1.5 text-[11px] text-fg-secondary backdrop-blur-md">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-emerald-400" /> Exact
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber-400" /> Overlap
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-violet-400" /> Convergence
        </span>
      </div>

      {/* Empty state overlay when no routes are shown */}
      {matches.length === 0 ? (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
          <div className="rounded-xl border border-tint/[0.1] bg-canvas/85 px-4 py-2.5 text-xs text-fg-muted backdrop-blur-md">
            Matching routes will appear on the map here.
          </div>
        </div>
      ) : null}

      {/* Hover tooltip */}
      {hoverInfo && hoveredMatch ? (
        <div
          className="pointer-events-none absolute z-20 max-w-[230px] -translate-x-1/2 -translate-y-full rounded-xl border border-tint/[0.12] bg-canvas/95 px-3 py-2 text-xs shadow-xl backdrop-blur-md"
          style={{ left: hoverInfo.x, top: Math.max(12, hoverInfo.y - 12) }}
        >
          <p className="truncate font-display font-bold text-fg">
            {hoveredMatch.origin.name} → {hoveredMatch.destination.name}
          </p>
          <p className="mt-0.5 text-[11px] text-fg-muted">
            {hoveredMatch.host.name} · {formatShortDate(hoveredMatch.departure_date)}
          </p>
          <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
            <span className="font-mono-num font-semibold text-accent-soft">
              {formatMinorUnits(hoveredMatch.cost_per_seat_minor, hoveredMatch.currency)}
            </span>
            <span className="text-fg-secondary">
              {hoveredMatch.seats_available}/{hoveredMatch.open_seats} seats
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
});

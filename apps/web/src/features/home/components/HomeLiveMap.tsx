"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { MapFeedStatus } from "@/features/map/components/MapFeedStatus";
import { MapTooltip } from "@/features/map/components/MapTooltip";
import type { RouteMapViewportHandle } from "@/features/map/components/RouteMapViewport";
import { useLiveRoutes } from "@/features/map/hooks/useLiveRoutes";
import { useMapTheme } from "@/features/map/hooks/useMapTheme";
import { tierLegend } from "@/features/map/lib/palettes";
import { useMapStore } from "@/features/map/store/useMapStore";
import { useElementSize } from "@/hooks/useElementSize";
import { useReducedMotion } from "@/hooks/useReducedMotion";

/** Static backdrop shown while the map loads, or if WebGL is unavailable. */
function MapBackdrop({ loading = false }: { loading?: boolean }) {
  const { basemap } = useMapTheme();
  return (
    <div className="absolute inset-0" style={{ backgroundColor: basemap.water }}>
      <div
        aria-hidden
        className="absolute inset-0 bg-[linear-gradient(var(--grid-line)_1px,transparent_1px),linear-gradient(90deg,var(--grid-line)_1px,transparent_1px)] bg-[size:64px_64px]"
      />
      {loading ? (
        <div className="absolute inset-x-0 bottom-1/3 flex items-center justify-center gap-2 text-xs text-fg-subtle lg:left-[44%]">
          <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
          Loading live routes…
        </div>
      ) : null}
    </div>
  );
}

// WebGL map: browser only, loaded after the hero copy is interactive.
const RouteMapViewport = dynamic(
  () => import("@/features/map/components/RouteMapViewport").then((m) => m.RouteMapViewport),
  { ssr: false, loading: () => <MapBackdrop loading /> }
);

/**
 * The live 2D route map embedded behind the homepage hero: same map as
 * /map, with page-friendly gestures and room left for the hero copy
 * (`copyBottom`: where the copy ends, used below lg where it overlays the map).
 */
export function HomeLiveMap({ copyBottom = 0 }: { copyBottom?: number }) {
  const viewportRef = useRef<RouteMapViewportHandle | null>(null);
  const [containerRef, size] = useElementSize<HTMLDivElement>();
  const reducedMotion = useReducedMotion();
  useLiveRoutes();
  const hoverInfo = useMapStore((s) => s.hoverInfo);
  const routes = useMapStore((s) => s.routes);
  const { routes: palette } = useMapTheme();
  const travelerCount = routes.reduce((sum, r) => sum + r.travelers, 0);

  // The hero is a showcase: always show every route, even if /map had a filter.
  useEffect(() => {
    const { tierFilter, setTierFilter } = useMapStore.getState();
    if (tierFilter !== "all") setTierFilter("all");
  }, []);

  // Centre routes in the space not covered by the hero copy (once measured,
  // so the map doesn't visibly slide on load).
  const padding =
    size.width === 0
      ? undefined
      : size.width >= 1024
        ? { left: Math.round(size.width * 0.44), top: 40, bottom: 90, right: 40 }
        : {
            // Below the hero copy (measured by HomeHero, which keeps 320px of map under it).
            top: Math.min(copyBottom ? copyBottom + 28 : Math.round(size.height * 0.56), size.height - 240),
            bottom: 56,
          };

  return (
    <div ref={containerRef} className="absolute inset-0">
      <ErrorBoundary fallback={<MapBackdrop />}>
        {size.width > 0 ? (
          <RouteMapViewport ref={viewportRef} reducedMotion={reducedMotion} variant="embedded" padding={padding} />
        ) : (
          <MapBackdrop loading />
        )}
      </ErrorBoundary>

      <MapTooltip hoverInfo={hoverInfo} width={size.width} height={size.height} />

      {/* Map chrome: legend, zoom, open full map */}
      <div className="pointer-events-none absolute right-4 bottom-4 z-10 flex flex-col items-end gap-2 sm:right-6 sm:bottom-6">
        <MapFeedStatus />
        <div className="pointer-events-auto flex items-center gap-2">
          <div className="glass-card flex overflow-hidden rounded-xl">
            <button
              type="button"
              onClick={() => viewportRef.current?.zoomIn()}
              aria-label="Zoom in"
              className="flex h-9 w-9 cursor-pointer items-center justify-center text-fg-soft transition-colors hover:bg-tint/[0.08] hover:text-accent-soft"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => viewportRef.current?.zoomOut()}
              aria-label="Zoom out"
              className="flex h-9 w-9 cursor-pointer items-center justify-center border-l border-tint/[0.08] text-fg-soft transition-colors hover:bg-tint/[0.08] hover:text-accent-soft"
            >
              &minus;
            </button>
          </div>
          <Link
            href="/map"
            className="glass-card inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold text-fg transition-colors hover:border-emerald-500/50 hover:text-accent-soft"
          >
            Open full map
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
            </svg>
          </Link>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 rounded-full border border-tint/[0.08] bg-canvas/80 px-3 py-1.5 text-[11px] text-fg-secondary shadow-lg backdrop-blur-md">
          <span className="font-mono-num text-fg-muted">
            {routes.length} routes · {travelerCount.toLocaleString()} travelers
          </span>
          <span className="hidden h-3 w-px bg-tint/10 sm:block" />
          {tierLegend(palette).map((item) => (
            <span key={item.tier} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: item.color }} />
              {item.label}
            </span>
          ))}
        </div>
        <span className="hidden text-[10px] text-fg-subtle lg:block">
          Drag to explore · hover a route for details · click a city to zoom in
        </span>
      </div>
    </div>
  );
}

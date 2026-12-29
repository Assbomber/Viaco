"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { MapFeedStatus } from "@/features/map/components/MapFeedStatus";
import { MapTooltip } from "@/features/map/components/MapTooltip";
import { RouteTripOpener } from "@/features/map/components/RouteTripOpener";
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
 * /map, with page-friendly gestures and room left for the bottom-centered
 * hero dock (`dockHeight`).
 */
export function HomeLiveMap({ dockHeight = 0 }: { dockHeight?: number }) {
  const viewportRef = useRef<RouteMapViewportHandle | null>(null);
  const [containerRef, size] = useElementSize<HTMLDivElement>();
  const reducedMotion = useReducedMotion();
  useLiveRoutes();
  const hoverInfo = useMapStore((s) => s.hoverInfo);
  const routes = useMapStore((s) => s.routes);
  const { routes: palette } = useMapTheme();
  const travelerCount = routes.reduce((sum, r) => sum + r.travelers, 0);

  // The hero is a showcase: always show every route, even if /map had a filter or a city picked.
  useEffect(() => {
    const { tierFilter, setTierFilter, focusCity, setFocusCity } = useMapStore.getState();
    if (tierFilter !== "all") setTierFilter("all");
    if (focusCity) setFocusCity(null);
  }, []);

  // Frame live routes in the open upper viewport above the bottom-centered hero dock.
  const bottomReserve = dockHeight
    ? Math.min(dockHeight + 28, Math.round(size.height * 0.58))
    : Math.round(size.height * 0.42);
  const padding =
    size.width === 0
      ? undefined
      : {
          top: 68,
          bottom: bottomReserve,
          left: 40,
          right: 40,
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
      <RouteTripOpener />

      {/* Map chrome: top-right aligned with SiteHeader right edge */}
      <div className="pointer-events-none absolute top-3.5 right-4 z-20 flex flex-col items-end gap-2 sm:top-5 sm:right-6 lg:right-8">
        <div className="pointer-events-auto flex items-center gap-2">
          <div className="glass-card hidden overflow-hidden rounded-xl sm:flex">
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
            className="glass-card inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-fg transition-colors hover:border-emerald-500/50 hover:text-accent-soft sm:h-9 sm:px-3.5"
          >
            <span className="sm:hidden">Map</span>
            <span className="hidden sm:inline">Open full map</span>
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
            </svg>
          </Link>
        </div>

        <div className="hidden flex-wrap items-center justify-end gap-x-3 gap-y-1 rounded-full border border-tint/[0.08] bg-canvas/80 px-3 py-1.5 text-[11px] text-fg-secondary shadow-lg backdrop-blur-md sm:flex">
          <span className="font-mono-num text-fg-muted">
            {routes.length} routes · {travelerCount.toLocaleString()} travelers
          </span>
          <span className="hidden h-3 w-px bg-tint/10 md:block" />
          {tierLegend(palette).map((item) => (
            <span key={item.tier} className="hidden items-center gap-1.5 md:flex">
              <span className="h-2 w-2 rounded-full" style={{ background: item.color }} />
              {item.label}
            </span>
          ))}
        </div>
        <MapFeedStatus />
      </div>
    </div>
  );
}

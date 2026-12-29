"use client";

import { useEffect, useRef } from "react";
import { ToastBanner } from "@/components/ui/ToastBanner";
import { useElementSize } from "@/hooks/useElementSize";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useLiveRoutes } from "../hooks/useLiveRoutes";
import { useMapUrlSync } from "../hooks/useMapUrlSync";
import { useMapStore } from "../store/useMapStore";
import { LiveActivityFooter } from "./LiveActivityFooter";
import { MapControlsCapsule } from "./MapControlsCapsule";
import { MapFeedStatus } from "./MapFeedStatus";
import { MapSidebarDrawer } from "./MapSidebarDrawer";
import { MapTooltip } from "./MapTooltip";
import { RouteTripOpener } from "./RouteTripOpener";
import { MapTopBar } from "./MapTopBar";
import { RouteMapViewport, type RouteMapViewportHandle } from "./RouteMapViewport";

/** Full-screen /map page: 2D live route map with toolbar, routes panel and controls. */
export function WorldMapDashboard() {
  const viewportRef = useRef<RouteMapViewportHandle | null>(null);
  const [mainRef, size] = useElementSize<HTMLElement>();
  const reducedMotion = useReducedMotion();
  useLiveRoutes();
  // City, region, date window and tier live in the URL (shareable, survive a reload).
  useMapUrlSync();

  const hoverInfo = useMapStore((s) => s.hoverInfo);
  const toastMessage = useMapStore((s) => s.toastMessage);
  const setDrawerOpen = useMapStore((s) => s.setDrawerOpen);

  // Open the routes panel by default on wide screens; keep the map clear on mobile.
  useEffect(() => {
    setDrawerOpen(window.innerWidth >= 1024);
  }, [setDrawerOpen]);

  return (
    <main ref={mainRef} className="fixed inset-0 overflow-hidden bg-sunken text-fg">
      <RouteMapViewport ref={viewportRef} reducedMotion={reducedMotion} />

      <MapTooltip hoverInfo={hoverInfo} width={size.width} height={size.height} />
      <RouteTripOpener />
      <ToastBanner message={toastMessage} />
      <div className="pointer-events-none fixed inset-x-0 top-20 z-20 flex justify-center px-4">
        <MapFeedStatus />
      </div>

      <MapTopBar />
      <MapSidebarDrawer />
      <LiveActivityFooter />

      <MapControlsCapsule
        onZoomIn={() => viewportRef.current?.zoomIn()}
        onZoomOut={() => viewportRef.current?.zoomOut()}
      />
    </main>
  );
}

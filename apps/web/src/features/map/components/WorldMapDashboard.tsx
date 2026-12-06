"use client";

import { useEffect, useRef } from "react";
import { ToastBanner } from "@/components/ui/ToastBanner";
import { useElementSize } from "@/hooks/useElementSize";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useLiveRoutes } from "../hooks/useLiveRoutes";
import { useMapStore } from "../store/useMapStore";
import { LiveActivityFooter } from "./LiveActivityFooter";
import { MapControlsCapsule } from "./MapControlsCapsule";
import { MapFeedStatus } from "./MapFeedStatus";
import { MapSidebarDrawer } from "./MapSidebarDrawer";
import { MapTooltip } from "./MapTooltip";
import { MapTopBar } from "./MapTopBar";
import { RouteMapViewport, type RouteMapViewportHandle } from "./RouteMapViewport";

/** Full-screen /map page: 2D live route map with toolbar, routes panel and controls. */
export function WorldMapDashboard() {
  const viewportRef = useRef<RouteMapViewportHandle | null>(null);
  const [mainRef, size] = useElementSize<HTMLElement>();
  const reducedMotion = useReducedMotion();
  useLiveRoutes();

  const hoverInfo = useMapStore((s) => s.hoverInfo);
  const toastMessage = useMapStore((s) => s.toastMessage);
  const setDrawerOpen = useMapStore((s) => s.setDrawerOpen);
  const flyToHub = useMapStore((s) => s.flyToHub);
  const showToast = useMapStore((s) => s.showToast);
  const feedStatus = useMapStore((s) => s.feedStatus);
  const deepLinkHandled = useRef(false);

  // Open the routes panel by default on wide screens; keep the map clear on mobile.
  useEffect(() => {
    setDrawerOpen(window.innerWidth >= 1024);
  }, [setDrawerOpen]);

  // Deep link from the homepage: /map?q=Goa flies to that city once routes have loaded.
  useEffect(() => {
    if (deepLinkHandled.current || feedStatus === "loading") return;
    deepLinkHandled.current = true;
    const query = new URLSearchParams(window.location.search).get("q")?.trim().toLowerCase();
    if (!query) return;
    const hub = useMapStore
      .getState()
      .hubs.find((h) => h.name.toLowerCase() === query || h.region.toLowerCase() === query);
    const timer = window.setTimeout(() => {
      if (hub) {
        flyToHub(hub);
        showToast(`Showing live routes around ${hub.name}`);
      } else {
        showToast("No live routes for that place yet. Showing all routes.");
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [feedStatus, flyToHub, showToast]);

  return (
    <main ref={mainRef} className="relative h-dvh w-screen overflow-hidden bg-obsidian-950 text-slate-50">
      <RouteMapViewport ref={viewportRef} reducedMotion={reducedMotion} />

      <MapTooltip hoverInfo={hoverInfo} width={size.width} height={size.height} />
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

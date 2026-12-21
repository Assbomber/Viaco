import { create } from "zustand";
import type {
  BasemapKey,
  CameraTarget,
  CityHub,
  FeedStatus,
  HoverInfo,
  LngLat,
  MapView,
  RouteCorridor,
  TierFilter,
  ZoomTier,
} from "../types";
import { fetchMapRoutes } from "../api/fetchMapRoutes";
import { BASE_REFERENCE_ZOOM, getZoomTier } from "../lib/geospatial";
import { MAP_VIEWS } from "../lib/views";

/**
 * Shared state for the 2D live route map, used by both the homepage hero and
 * the full /map page. Per-frame animation state lives in refs inside
 * `RouteMapViewport`, never here, so the store only changes on user input or
 * when the live route feed (GET /v1/map/routes) refreshes.
 */
interface MapStoreState {
  view: MapView;
  tierFilter: TierFilter;
  showLabels: boolean;
  basemap: BasemapKey;
  drawerOpen: boolean;
  dateWindowDays: 30 | 60 | 90;

  hubs: CityHub[];
  routes: RouteCorridor[];
  feedStatus: FeedStatus;
  /** When the server built the current routes (ISO time), null before the first load. */
  feedUpdatedAt: string | null;

  zoomLevel: number;
  zoomTier: ZoomTier;
  zoomCapPulsing: boolean;
  cameraTarget: CameraTarget | null;

  hoverInfo: HoverInfo | null;
  hoveredRouteId: string | null;
  hoveredStrandId: string | null;
  toastMessage: string | null;

  setView: (view: MapView) => void;
  /** (Re)loads live routes for the current date window; safe to call repeatedly. */
  loadRoutes: () => Promise<void>;
  setTierFilter: (tierFilter: TierFilter) => void;
  toggleLabels: () => void;
  setBasemap: (basemap: BasemapKey) => void;
  setDrawerOpen: (open: boolean) => void;
  toggleDrawer: () => void;
  setDateWindowDays: (days: 30 | 60 | 90) => void;

  setZoomLevel: (zoom: number) => void;
  triggerZoomCapPulse: () => void;
  flyTo: (center: LngLat, zoom: number) => void;
  flyToHub: (hub: CityHub) => void;
  flyToRoute: (route: RouteCorridor) => void;
  resetCamera: () => void;

  setRouteHover: (info: HoverInfo | null, routeId: string | null, strandId: string | null) => void;
  setHubHover: (info: HoverInfo | null) => void;
  showToast: (message: string) => void;
}

let toastTimeout: ReturnType<typeof setTimeout> | null = null;
let capPulseTimeout: ReturnType<typeof setTimeout> | null = null;
let cameraRequestCounter = 0;
let feedAbort: AbortController | null = null;

export const useMapStore = create<MapStoreState>((set, get) => ({
  view: "regional",
  tierFilter: "all",
  showLabels: true,
  basemap: "labels",
  drawerOpen: false,
  dateWindowDays: 90,

  hubs: [],
  routes: [],
  feedStatus: "loading",
  feedUpdatedAt: null,

  zoomLevel: BASE_REFERENCE_ZOOM,
  zoomTier: getZoomTier(BASE_REFERENCE_ZOOM),
  zoomCapPulsing: false,
  cameraTarget: null,

  hoverInfo: null,
  hoveredRouteId: null,
  hoveredStrandId: null,
  toastMessage: null,

  setView: (view) => {
    set({ view });
    get().flyTo(MAP_VIEWS[view].center, MAP_VIEWS[view].zoom);
  },

  loadRoutes: async () => {
    // Only the latest request may write: a newer window or refresh supersedes it.
    feedAbort?.abort();
    const controller = new AbortController();
    feedAbort = controller;
    if (get().feedUpdatedAt === null) set({ feedStatus: "loading" });

    try {
      const snapshot = await fetchMapRoutes(get().dateWindowDays, controller.signal);
      if (controller.signal.aborted) return;
      set({
        hubs: snapshot.hubs,
        routes: snapshot.routes,
        feedStatus: "ready",
        feedUpdatedAt: snapshot.generatedAt,
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      // Keep the last good routes on screen; the status tells the UI to say so.
      console.warn("[map] failed to load live routes", err);
      set({ feedStatus: "error" });
    } finally {
      if (feedAbort === controller) feedAbort = null;
    }
  },

  setTierFilter: (tierFilter) => set({ tierFilter }),
  toggleLabels: () => set((state) => ({ showLabels: !state.showLabels })),
  setBasemap: (basemap) => set({ basemap }),
  setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
  toggleDrawer: () => set((state) => ({ drawerOpen: !state.drawerOpen })),
  setDateWindowDays: (dateWindowDays) => {
    if (dateWindowDays === get().dateWindowDays) return;
    set({ dateWindowDays });
    void get().loadRoutes();
  },

  setZoomLevel: (zoomLevel) => set({ zoomLevel, zoomTier: getZoomTier(zoomLevel) }),

  triggerZoomCapPulse: () => {
    if (capPulseTimeout) clearTimeout(capPulseTimeout);
    set({ zoomCapPulsing: true });
    capPulseTimeout = setTimeout(() => set({ zoomCapPulsing: false }), 650);
  },

  flyTo: (center, zoom) => {
    cameraRequestCounter += 1;
    set({ cameraTarget: { center, zoom, duration: 1050, requestId: cameraRequestCounter } });
  },

  flyToHub: (hub) => {
    get().flyTo(hub.coords, Math.max(get().zoomLevel, 3.8));
  },

  flyToRoute: (route) => {
    const midLng = (route.source[0] + route.target[0]) / 2;
    const midLat = (route.source[1] + route.target[1]) / 2;
    const zoom = route.distKm > 4500 ? 2.4 : route.distKm > 1500 ? 3.5 : 4.8;
    get().flyTo([midLng, midLat], zoom);
  },

  resetCamera: () => {
    const { center, zoom } = MAP_VIEWS[get().view];
    get().flyTo(center, zoom);
  },

  setRouteHover: (hoverInfo, hoveredRouteId, hoveredStrandId) =>
    set({ hoverInfo, hoveredRouteId, hoveredStrandId }),

  setHubHover: (hoverInfo) => set({ hoverInfo, hoveredRouteId: null, hoveredStrandId: null }),

  showToast: (message) => {
    if (toastTimeout) clearTimeout(toastTimeout);
    set({ toastMessage: message });
    toastTimeout = setTimeout(() => set({ toastMessage: null }), 2800);
  },
}));

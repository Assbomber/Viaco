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
import type { MapDateWindow } from "../lib/mapUrl";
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
  dateWindowDays: MapDateWindow;

  /** Cities and corridors on screen: the live feed, narrowed to `focusCity` when one is set. */
  hubs: CityHub[];
  routes: RouteCorridor[];
  /** The whole live feed, before the city focus. */
  allHubs: CityHub[];
  allRoutes: RouteCorridor[];
  /** City picked in the map search: only routes starting or ending there are shown. */
  focusCity: FocusCity | null;
  /** A click on one line (one trip) of a corridor, waiting to open that trip. */
  routeClick: RouteClick | null;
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
  /** fresh: bypass the browser's HTTP cache (the map is known to be out of date). */
  loadRoutes: (options?: { fresh?: boolean }) => Promise<void>;
  setTierFilter: (tierFilter: TierFilter) => void;
  toggleLabels: () => void;
  setBasemap: (basemap: BasemapKey) => void;
  setDrawerOpen: (open: boolean) => void;
  toggleDrawer: () => void;
  setDateWindowDays: (days: MapDateWindow) => void;

  setZoomLevel: (zoom: number) => void;
  triggerZoomCapPulse: () => void;
  flyTo: (center: LngLat, zoom: number) => void;
  flyToHub: (hub: CityHub) => void;
  flyToRoute: (route: RouteCorridor) => void;
  resetCamera: () => void;

  setRouteHover: (info: HoverInfo | null, routeId: string | null, strandId: string | null) => void;
  setHubHover: (info: HoverInfo | null) => void;
  showToast: (message: string) => void;
  /** Shows only routes to and from this city (null shows every route). */
  setFocusCity: (city: FocusCity | null) => void;
  /** Line `tripIndex` (0-based, in the map's line order) of `route` was clicked. */
  clickRoute: (route: RouteCorridor, tripIndex: number) => void;
  clearRouteClick: () => void;
}

export interface FocusCity {
  id: string;
  name: string;
  coords: LngLat;
}

export interface RouteClick {
  route: RouteCorridor;
  tripIndex: number;
  /** Changes on every click, so clicking the same line twice still acts. */
  requestId: number;
}

/** The feed narrowed to one city: corridors that start or end there, and the cities they touch. */
function focusFeed(allRoutes: RouteCorridor[], allHubs: CityHub[], focus: FocusCity | null) {
  if (!focus) return { routes: allRoutes, hubs: allHubs };
  const routes = allRoutes.filter((r) => r.fromId === focus.id || r.toId === focus.id);
  const ids = new Set(routes.flatMap((r) => [r.fromId, r.toId]));
  return { routes, hubs: allHubs.filter((h) => ids.has(h.id)) };
}

let toastTimeout: ReturnType<typeof setTimeout> | null = null;
let capPulseTimeout: ReturnType<typeof setTimeout> | null = null;
let cameraRequestCounter = 0;
let routeClickCounter = 0;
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
  allHubs: [],
  allRoutes: [],
  focusCity: null,
  routeClick: null,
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

  loadRoutes: async (options) => {
    // Only the latest request may write: a newer window or refresh supersedes it.
    feedAbort?.abort();
    const controller = new AbortController();
    feedAbort = controller;
    if (get().feedUpdatedAt === null) set({ feedStatus: "loading" });

    try {
      const snapshot = await fetchMapRoutes(get().dateWindowDays, controller.signal, options?.fresh);
      if (controller.signal.aborted) return;
      set({
        allHubs: snapshot.hubs,
        allRoutes: snapshot.routes,
        ...focusFeed(snapshot.routes, snapshot.hubs, get().focusCity),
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

  setFocusCity: (focusCity) => {
    const { allRoutes, allHubs } = get();
    set({ focusCity, ...focusFeed(allRoutes, allHubs, focusCity), hoverInfo: null, hoveredRouteId: null, hoveredStrandId: null });
    if (focusCity) get().flyTo(focusCity.coords, Math.max(get().zoomLevel, 4.2));
  },

  clickRoute: (route, tripIndex) => {
    routeClickCounter += 1;
    set({ routeClick: { route, tripIndex, requestId: routeClickCounter } });
  },
  clearRouteClick: () => set({ routeClick: null }),
}));

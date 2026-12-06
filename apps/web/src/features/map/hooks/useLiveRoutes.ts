"use client";

import { useEffect } from "react";
import { useMapStore } from "../store/useMapStore";

/** How often an open map refreshes its routes. */
const REFRESH_INTERVAL_MS = 60_000;

/**
 * Keeps the map store's routes in sync with the API while a map is mounted:
 * loads on mount, refreshes every minute while the tab is visible, and
 * catches up when a backgrounded tab becomes visible again. Changing the date
 * window reloads through the store.
 */
export function useLiveRoutes(): void {
  useEffect(() => {
    const { loadRoutes } = useMapStore.getState();
    let lastLoad = Date.now();
    const refresh = () => {
      lastLoad = Date.now();
      void loadRoutes();
    };

    refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, REFRESH_INTERVAL_MS);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && Date.now() - lastLoad >= REFRESH_INTERVAL_MS) refresh();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);
}

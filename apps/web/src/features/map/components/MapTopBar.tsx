"use client";

import { useState } from "react";
import { BrandMark } from "@/components/layout/BrandMark";
import { AccountMenu } from "@/features/auth/components/AccountMenu";
import { HostRouteButton } from "@/features/trips/components/HostRouteButton";
import { SearchCityInput } from "@/features/trips/components/SearchCityInput";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useMapTheme } from "../hooks/useMapTheme";
import { useMapStore } from "../store/useMapStore";
import type { MapView } from "../types";

const VIEW_OPTIONS: Array<{ value: MapView; label: string }> = [
  { value: "regional", label: "Regional" },
  { value: "worldwide", label: "Worldwide" },
];

/** Top-left toolbar on /map: panel toggle, brand, city search, region switch, account. */
export function MapTopBar() {
  const [searchText, setSearchText] = useState("");

  const drawerOpen = useMapStore((s) => s.drawerOpen);
  const toggleDrawer = useMapStore((s) => s.toggleDrawer);
  const view = useMapStore((s) => s.view);
  const setView = useMapStore((s) => s.setView);
  const focusCity = useMapStore((s) => s.focusCity);
  const setFocusCity = useMapStore((s) => s.setFocusCity);
  const focusedRoutes = useMapStore((s) => s.routes.length);
  const feedStatus = useMapStore((s) => s.feedStatus);
  const windowDays = useMapStore((s) => s.dateWindowDays);
  const multiStopCount = useMapStore((s) => s.multiStopTrips.length);
  const { hexMultiStop } = useMapTheme();

  // The box shows the focused city, also when it was set from the URL or a hub click.
  const focusId = focusCity?.id ?? null;
  const [shownFocusId, setShownFocusId] = useState(focusId);
  if (focusId !== shownFocusId) {
    setShownFocusId(focusId);
    setSearchText(focusCity?.name ?? "");
  }

  const clearFocus = () => {
    setFocusCity(null);
    setSearchText("");
  };

  return (
    <header className="fixed top-4 left-4 z-30 flex focus-within:z-50 max-w-[calc(100vw-2rem)] flex-wrap items-center gap-2">
      <GlassPanel className="flex flex-wrap items-center gap-2.5 rounded-2xl px-3 py-2">
        <button
          type="button"
          onClick={toggleDrawer}
          aria-expanded={drawerOpen}
          aria-label="Toggle routes panel"
          title="Routes & filters"
          className="rounded-xl border border-line bg-raised/90 p-1.5 text-fg transition-all hover:border-emerald-400/45 hover:text-accent cursor-pointer"
        >
          <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h10" />
          </svg>
        </button>

        <div className="pr-1">
          <BrandMark tagline={false} size="sm" />
        </div>

        {/* City search: picking a city shows only the routes to and from it. */}
        <SearchCityInput
          id="map-city-search"
          label="Show routes to and from a city"
          hideLabel
          placeholder="Search a city…"
          text={searchText}
          onTextChange={(next) => {
            setSearchText(next);
            if (!next.trim() && focusCity) setFocusCity(null);
          }}
          onSelectCity={(city) => {
            setSearchText(city.name);
            setFocusCity({ id: city.id, name: city.name, coords: [city.longitude, city.latitude] });
          }}
          onClearCity={() => {}}
          inputClassName="w-40 py-1.5 text-base sm:w-48 sm:text-xs"
        />

        <div className="hidden h-4 w-px bg-line sm:block" />

        <SegmentedControl options={VIEW_OPTIONS} value={view} onChange={setView} />

        <div className="hidden items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1 md:flex">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
          </span>
          <span className="font-mono-num text-[10px] font-semibold tracking-wider text-accent">
            LIVE
          </span>
        </div>

        <HostRouteButton compact />
        <AccountMenu compact />
      </GlassPanel>

      {focusCity ? (
        <div className="glass-panel flex items-center gap-2 rounded-full py-1 pr-1 pl-3 text-xs" role="status">
          <span className="text-fg-secondary">
            {feedStatus === "ready" && focusedRoutes === 0 ? (
              <>
                No routes to or from <span className="font-semibold text-fg">{focusCity.name}</span> in the next{" "}
                {windowDays} days
              </>
            ) : (
              <>
                Routes to &amp; from <span className="font-semibold text-fg">{focusCity.name}</span>
              </>
            )}
          </span>
          {multiStopCount > 0 ? (
            // Key for the highlight colour on the map.
            <span className="flex items-center gap-1.5 border-l border-line pl-2 text-fg-secondary">
              <span className="h-0.5 w-4 rounded-full" style={{ background: hexMultiStop }} aria-hidden />
              {multiStopCount} multi-stop {multiStopCount === 1 ? "trip" : "trips"}
            </span>
          ) : null}
          <button
            type="button"
            onClick={clearFocus}
            aria-label={`Show all routes, not only ${focusCity.name}`}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-tint/[0.08] hover:text-fg"
          >
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      ) : null}
    </header>
  );
}

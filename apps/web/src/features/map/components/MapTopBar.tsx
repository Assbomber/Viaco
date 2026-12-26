"use client";

import { useMemo, useState } from "react";
import { BrandMark } from "@/components/layout/BrandMark";
import { AccountMenu } from "@/features/auth/components/AccountMenu";
import { HostRouteButton } from "@/features/trips/components/HostRouteButton";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useMapStore } from "../store/useMapStore";
import type { MapView } from "../types";

const VIEW_OPTIONS: Array<{ value: MapView; label: string }> = [
  { value: "regional", label: "Regional" },
  { value: "worldwide", label: "Worldwide" },
];

/** Top-left toolbar on /map: panel toggle, brand, city search, region switch, account. */
export function MapTopBar() {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);

  const drawerOpen = useMapStore((s) => s.drawerOpen);
  const toggleDrawer = useMapStore((s) => s.toggleDrawer);
  const view = useMapStore((s) => s.view);
  const setView = useMapStore((s) => s.setView);
  const hubs = useMapStore((s) => s.hubs);
  const flyToHub = useMapStore((s) => s.flyToHub);

  const matchingHubs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return hubs.slice(0, 6);
    return hubs
      .filter(
        (hub) =>
          hub.name.toLowerCase().includes(q) || hub.region.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [hubs, searchQuery]);

  return (
    <header className="fixed top-4 left-4 z-30 flex max-w-[calc(100vw-2rem)] flex-wrap items-center gap-2">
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

        {/* Gazetteer city & country search (city-level only per MAP-4) */}
        <div className="relative hidden sm:block">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
            placeholder="Search a city or region..."
            aria-label="Search cities or regions"
            className="w-44 rounded-xl border border-line bg-canvas/85 px-3 py-1 text-[11px] text-fg placeholder-fg-muted outline-none transition-colors focus:border-emerald-400/55"
          />
          {searchFocused && matchingHubs.length > 0 ? (
            <div className="glass-panel absolute top-full left-0 mt-1.5 w-56 overflow-hidden rounded-xl border border-line py-1">
              {matchingHubs.map((hub) => (
                <button
                  key={hub.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    flyToHub(hub);
                    setSearchQuery(hub.name);
                    setSearchFocused(false);
                  }}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-fg transition-colors hover:bg-emerald-400/10 cursor-pointer"
                >
                  <span className="font-medium">{hub.name}</span>
                  <span className="font-mono-num text-[10px] text-fg-muted">
                    {hub.region}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </div>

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
    </header>
  );
}

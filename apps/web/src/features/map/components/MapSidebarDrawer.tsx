"use client";

import { GlassPanel } from "@/components/ui/GlassPanel";
import { useMapStore } from "../store/useMapStore";
import { RouteCorridorsFeed } from "./RouteCorridorsFeed";
import { RouteFilters } from "./RouteFilters";
import { RouteVolumeChart } from "./RouteVolumeChart";

/** Collapsible left drawer: filters, active routes and route volume chart. */
export function MapSidebarDrawer() {
  const drawerOpen = useMapStore((s) => s.drawerOpen);
  const setDrawerOpen = useMapStore((s) => s.setDrawerOpen);

  return (
    <aside
      aria-label="Route filters and list"
      aria-hidden={!drawerOpen}
      inert={!drawerOpen}
      // Phones: a near full-screen sheet above the top bar (which wraps to two
      // rows there). From sm: a panel under the top bar, beside the map.
      className={`fixed inset-2 z-40 flex flex-col overflow-hidden rounded-2xl transition-transform duration-300 ease-out sm:inset-auto sm:top-[72px] sm:bottom-4 sm:left-4 sm:z-30 sm:w-[312px] sm:max-w-[calc(100vw-2rem)] ${
        drawerOpen ? "translate-x-0" : "-translate-x-[120%]"
      }`}
    >
      {/* Solid on phones, where it covers the map; glass beside the map from sm. */}
      <GlassPanel className="flex h-full flex-col overflow-hidden rounded-2xl max-sm:bg-obsidian-900!">
        <div className="flex items-center justify-between border-b border-[#1E293B]/80 px-4 py-3">
          <div>
            <h2 className="font-display text-sm font-bold text-white">Live routes</h2>
            <p className="mt-0.5 text-[11px] text-[#94A3B8]">Who&rsquo;s moving where, right now</p>
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close panel"
            className="-m-1 cursor-pointer rounded-lg p-2.5 text-[#94A3B8] transition-colors hover:bg-[#182235] hover:text-[#F8FAFC]"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="custom-scroll flex-1 space-y-5 overflow-y-auto p-4">
          <RouteFilters />
          <RouteCorridorsFeed />
          <RouteVolumeChart />
        </div>

        <div className="flex items-center gap-2 border-t border-[#1E293B]/80 px-4 py-2.5 text-[11px] text-[#94A3B8]">
          <svg className="h-3.5 w-3.5 text-emerald-400" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
          </svg>
          Locations shown at city level only
        </div>
      </GlassPanel>
    </aside>
  );
}

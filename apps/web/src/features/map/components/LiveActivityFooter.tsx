"use client";

import { useMemo } from "react";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useMapStore } from "../store/useMapStore";

const WINDOW_OPTIONS: Array<{ value: "30" | "60" | "90"; label: string }> = [
  { value: "30", label: "30d" },
  { value: "60", label: "60d" },
  { value: "90", label: "90d" },
];

/** Compact bottom live ticker & date-window pill preserving >=85% pure map viewport. */
export function LiveActivityFooter() {
  const routes = useMapStore((s) => s.routes);
  const drawerOpen = useMapStore((s) => s.drawerOpen);
  const dateWindowDays = useMapStore((s) => s.dateWindowDays);
  const setDateWindowDays = useMapStore((s) => s.setDateWindowDays);

  const totalTravelers = useMemo(
    () => routes.reduce((sum, route) => sum + route.travelers, 0),
    [routes]
  );

  return (
    <div
      className={`fixed bottom-5 z-20 hidden transition-all duration-300 md:block ${
        drawerOpen ? "left-[344px]" : "left-4"
      }`}
    >
      <GlassPanel className="flex items-center gap-3 rounded-2xl px-3.5 py-2">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-[#34D399] shadow-[0_0_8px_#34D399]" />
          <div className="leading-tight">
            <div className="font-mono-num text-[11px] font-semibold text-[#F8FAFC]">
              LIVE{" "}
              <span className="text-[#34D399]">
                {routes.length} active corridors
              </span>
            </div>
            <div className="font-mono-num text-[10px] text-[#94A3B8]">
              {totalTravelers.toLocaleString()} travelers on the move &middot; next{" "}
              {dateWindowDays} days
            </div>
          </div>
        </div>

        <div className="h-5 w-px bg-[#1E293B]" />

        <SegmentedControl
          options={WINDOW_OPTIONS}
          value={String(dateWindowDays) as "30" | "60" | "90"}
          onChange={(val) => setDateWindowDays(Number(val) as 30 | 60 | 90)}
          size="xs"
        />
      </GlassPanel>
    </div>
  );
}

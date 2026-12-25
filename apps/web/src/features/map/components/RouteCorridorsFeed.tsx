"use client";

import { useMemo } from "react";
import { formatShortDate } from "@/lib/format";
import { useMapStore } from "../store/useMapStore";

/** Scrollable list of active corridors; clicking one flies the map to it. */
export function RouteCorridorsFeed() {
  const routes = useMapStore((s) => s.routes);
  const tierFilter = useMapStore((s) => s.tierFilter);
  const flyToRoute = useMapStore((s) => s.flyToRoute);

  const visibleRoutes = useMemo(
    () => (tierFilter === "all" ? routes : routes.filter((r) => r.tier === tierFilter)),
    [routes, tierFilter]
  );

  const travelerCount = useMemo(
    () => visibleRoutes.reduce((sum, r) => sum + r.travelers, 0),
    [visibleRoutes]
  );

  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
          Active routes
        </span>
        <span className="font-mono-num text-[10px] text-[#34D399]">
          {visibleRoutes.length} routes · {travelerCount.toLocaleString()} people
        </span>
      </div>

      <div className="custom-scroll max-h-44 space-y-1.5 overflow-y-auto pr-0.5">
        {visibleRoutes.map((route) => {
          const pillStyle =
            route.tier === "heavy"
              ? "border-[#F59E0B]/35 bg-[#F59E0B]/15 text-[#F59E0B]"
              : route.tier === "medium"
                ? "border-[#10B981]/35 bg-[#10B981]/15 text-[#34D399]"
                : "border-[#2DD4BF]/35 bg-[#2DD4BF]/15 text-[#2DD4BF]";

          return (
            <button
              key={route.id}
              type="button"
              onClick={() => flyToRoute(route)}
              className="feed-item-enter w-full rounded-xl border border-[#1E293B]/80 bg-[#070B14]/70 px-3 py-2 text-left transition-all hover:border-[#34D399]/45 hover:bg-[#182235]/85 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[11px] font-semibold text-[#F8FAFC]">
                  {route.fromName} &rarr; {route.toName}
                </span>
                <span
                  className={`font-mono-num shrink-0 rounded border px-1.5 py-0.5 text-[10px] ${pillStyle}`}
                >
                  {route.travelers} {route.travelers === 1 ? "traveler" : "travelers"}
                </span>
              </div>
              <div className="mt-0.5 flex items-center justify-between text-[10px] text-[#94A3B8]">
                <span className="truncate pr-2">
                  {route.trips} {route.trips === 1 ? "trip" : "trips"} · next {formatShortDate(route.nextDeparture)}
                </span>
                <span className="font-mono-num shrink-0 text-[#94A3B8]/80">
                  {route.distKm.toLocaleString()} km
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

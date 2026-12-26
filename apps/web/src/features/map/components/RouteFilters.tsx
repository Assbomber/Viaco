"use client";

import { useMemo } from "react";
import { useMapStore } from "../store/useMapStore";
import { useMapTheme } from "../hooks/useMapTheme";
import { tierLegend } from "../lib/palettes";
import type { TierFilter } from "../types";

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      className="flex w-full cursor-pointer items-center justify-between rounded-lg px-1 py-1.5 text-left text-xs text-fg-secondary transition-colors hover:text-fg"
    >
      {label}
      <span
        aria-hidden
        className={`relative h-4.5 w-8 rounded-full border transition-colors ${
          checked ? "border-emerald-400/60 bg-emerald-500/40" : "border-line bg-elevated"
        }`}
      >
        <span
          className={`absolute top-0.5 h-3 w-3 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-4" : "translate-x-0.5"
          }`}
        />
      </span>
    </button>
  );
}

/** Volume filter (doubles as the colour legend) and map display switches. */
export function RouteFilters() {
  const { routes: palette } = useMapTheme();
  const tierFilter = useMapStore((s) => s.tierFilter);
  const setTierFilter = useMapStore((s) => s.setTierFilter);
  const showLabels = useMapStore((s) => s.showLabels);
  const toggleLabels = useMapStore((s) => s.toggleLabels);
  const basemap = useMapStore((s) => s.basemap);
  const setBasemap = useMapStore((s) => s.setBasemap);
  const routes = useMapStore((s) => s.routes);

  const countsByTier = useMemo(() => {
    const counts: Record<TierFilter, number> = { all: 0, heavy: 0, medium: 0, light: 0 };
    for (const r of routes) {
      counts.all += r.travelers;
      counts[r.tier] += r.travelers;
    }
    return counts;
  }, [routes]);

  const options: Array<{ value: TierFilter; label: string; color?: string }> = [
    { value: "all", label: "All routes" },
    ...tierLegend(palette).map((t) => ({ value: t.tier as TierFilter, label: t.label, color: t.color })),
  ];

  return (
    <section className="space-y-3">
      <div>
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
          Group size
        </h3>
        <div role="radiogroup" aria-label="Filter routes by group size" className="grid grid-cols-2 gap-1.5">
          {options.map((opt) => {
            const active = tierFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setTierFilter(opt.value)}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left text-[11px] font-medium transition-all ${
                  active
                    ? "border-emerald-400/50 bg-emerald-500/15 text-fg"
                    : "border-line bg-canvas/65 text-fg-muted hover:text-fg"
                }`}
              >
                <span className="flex items-center gap-1.5">
                  {opt.color ? <span className="h-2 w-2 rounded-full" style={{ background: opt.color }} /> : null}
                  {opt.label}
                </span>
                <span className="font-mono-num text-[10px] text-fg-subtle">
                  {countsByTier[opt.value].toLocaleString()}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="border-t border-line/80 pt-2">
        <Switch label="City labels" checked={showLabels} onChange={toggleLabels} />
        <Switch
          label="Place names on map"
          checked={basemap === "labels"}
          onChange={() => setBasemap(basemap === "labels" ? "clean" : "labels")}
        />
      </div>
    </section>
  );
}

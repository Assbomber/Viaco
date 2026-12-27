"use client";

import type { ZoomTier } from "../types";

interface ZoomLadderProps {
  activeTier: ZoomTier;
  capPulsing: boolean;
}

const LEVELS: Array<{ tier: ZoomTier; label: string }> = [
  { tier: "world", label: "WORLD" },
  { tier: "country", label: "COUNTRY" },
  { tier: "city", label: "CITY" },
];

/**
 * Viaco city-level zoom guardrail indicator:
 * displays active zoom tier and clearly communicates the privacy cap below city level.
 */
export function ZoomLadder({ activeTier, capPulsing }: ZoomLadderProps) {
  return (
    <div className="flex flex-col items-center gap-1 border-b border-line/80 pb-1.5 mb-1">
      {LEVELS.map(({ tier, label }) => {
        const isActive = tier === activeTier;
        return (
          <div
            key={tier}
            className={`w-full rounded-md px-1 py-0.5 text-center font-mono-num text-[8px] font-semibold tracking-wider transition-colors ${
              isActive
                ? "bg-emerald-400/15 text-accent border border-emerald-400/35"
                : "text-fg-muted/70 border border-transparent"
            }`}
          >
            {label}
          </div>
        );
      })}
      <div
        title="Privacy cap: zoom never goes below city level"
        className={`mt-0.5 w-full rounded-md border px-1 py-0.5 text-center font-mono-num text-[7.5px] leading-tight transition-all ${
          capPulsing
            ? "border-amber-500 bg-amber-500/20 text-amber-500 scale-105"
            : "border-dashed border-line text-fg-muted/65"
        }`}
      >
        LOCKED
        <br />
        &lt; city
      </div>
    </div>
  );
}

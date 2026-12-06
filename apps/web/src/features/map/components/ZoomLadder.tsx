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
    <div className="flex flex-col items-center gap-1 border-b border-[#1E293B]/80 pb-1.5 mb-1">
      {LEVELS.map(({ tier, label }) => {
        const isActive = tier === activeTier;
        return (
          <div
            key={tier}
            className={`w-full rounded-md px-1 py-0.5 text-center font-mono-num text-[8px] font-semibold tracking-wider transition-colors ${
              isActive
                ? "bg-[#34D399]/15 text-[#34D399] border border-[#34D399]/35"
                : "text-[#94A3B8]/70 border border-transparent"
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
            ? "border-[#F59E0B] bg-[#F59E0B]/20 text-[#F59E0B] scale-105"
            : "border-dashed border-[#1E293B] text-[#94A3B8]/65"
        }`}
      >
        LOCKED
        <br />
        &lt; city
      </div>
    </div>
  );
}

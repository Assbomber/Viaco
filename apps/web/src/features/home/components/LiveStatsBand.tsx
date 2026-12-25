"use client";

import type { ReactNode } from "react";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import type { LiveStats } from "../types";
import { useLiveStatsContext } from "./LiveStatsProvider";

interface StatDef {
  key: Exclude<keyof LiveStats, "updatedAt">;
  label: string;
  caption: string;
  accent: string;
  icon: ReactNode;
}

const iconProps = {
  className: "h-5 w-5",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  viewBox: "0 0 24 24",
  "aria-hidden": true,
} as const;

const STATS: StatDef[] = [
  {
    key: "tripsLive",
    label: "Trips live now",
    caption: "On the road or departing within 24h",
    accent: "text-emerald-400 bg-emerald-500/10 border-emerald-500/25",
    icon: (
      <svg {...iconProps}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 6.75V15m6-6v8.25m.503 3.498l4.875-2.437c.381-.19.622-.58.622-1.006V4.82c0-.836-.88-1.38-1.628-1.006l-3.869 1.934c-.317.159-.69.159-1.006 0L9.503 3.252a1.125 1.125 0 00-1.006 0L3.622 5.689C3.24 5.88 3 6.27 3 6.695V19.18c0 .836.88 1.38 1.628 1.006l3.869-1.934c.317-.159.69-.159 1.006 0l4.994 2.497c.317.158.69.158 1.006 0z" />
      </svg>
    ),
  },
  {
    key: "travelersMoving",
    label: "Travelers on the move",
    caption: "Verified people on an active route",
    accent: "text-cyan-400 bg-cyan-500/10 border-cyan-500/25",
    icon: (
      <svg {...iconProps}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
      </svg>
    ),
  },
  {
    key: "openSeats",
    label: "Open seats",
    caption: "Ready to split in the next 30 days",
    accent: "text-amber-400 bg-amber-500/10 border-amber-500/25",
    icon: (
      <svg {...iconProps}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 6v.75m0 3v.75m0 3v.75m0 3V18m-9-5.25h5.25M7.5 15h3M3.375 5.25c-.621 0-1.125.504-1.125 1.125v3.026a2.999 2.999 0 010 5.198v3.026c0 .621.504 1.125 1.125 1.125h17.25c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 010-5.198V6.375c0-.621-.504-1.125-1.125-1.125H3.375z" />
      </svg>
    ),
  },
  {
    key: "citiesConnected",
    label: "Cities connected",
    caption: "With at least one active corridor",
    accent: "text-violet-400 bg-violet-500/10 border-violet-500/25",
    icon: (
      <svg {...iconProps}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 21a9.004 9.004 0 008.716-6.747M12 21a9.004 9.004 0 01-8.716-6.747M12 21c2.485 0 4.5-4.03 4.5-9S14.485 3 12 3m0 18c-2.485 0-4.5-4.03-4.5-9S9.515 3 12 3m0 0a8.997 8.997 0 017.843 4.582M12 3a8.997 8.997 0 00-7.843 4.582m15.686 0A11.953 11.953 0 0112 10.5c-2.998 0-5.74-1.1-7.843-2.918m15.686 0A8.959 8.959 0 0121 12c0 .778-.099 1.533-.284 2.253m0 0A17.919 17.919 0 0112 16.5c-3.162 0-6.133-.815-8.716-2.247m0 0A9.015 9.015 0 013 12c0-1.605.42-3.113 1.157-4.418" />
      </svg>
    ),
  },
];

/** "Right now on Viaco" counters: count up on view, then tick with live data. */
export function LiveStatsBand() {
  const { stats, baseline, source } = useLiveStatsContext();

  return (
    <section id="live-stats" aria-labelledby="live-stats-title" className="relative scroll-mt-16 border-b border-white/[0.06] bg-obsidian-900">
      <div className="pointer-events-none absolute inset-x-0 top-0 mx-auto h-40 max-w-3xl rounded-full bg-emerald-500/[0.06] blur-3xl" />
      <div className="relative mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
        <div className="mb-8 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-radar-pulse rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
              Live pulse
            </p>
            <h2 id="live-stats-title" className="mt-2 font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Right now on Viaco
            </h2>
          </div>
          <p className="text-xs text-slate-500" aria-live="off">
            {source === "api" ? "Updates every 15 seconds" : "Preview data · updates live"}
          </p>
        </div>

        <ul className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
          {STATS.map((stat) => {
            const delta = stats[stat.key] - baseline[stat.key];
            return (
              <li
                key={stat.key}
                className="reveal group relative overflow-hidden rounded-2xl border border-white/[0.07] bg-obsidian-800/70 p-4 transition-colors hover:border-emerald-500/30 sm:p-6"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className={`flex h-10 w-10 items-center justify-center rounded-xl border ${stat.accent}`}>
                    {stat.icon}
                  </span>
                  {delta !== 0 ? (
                    <span
                      className={`font-mono-num rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        delta > 0 ? "bg-emerald-500/10 text-emerald-300" : "bg-slate-500/10 text-slate-400"
                      }`}
                      title="Change since you opened this page"
                    >
                      {delta > 0 ? "+" : "−"}
                      {Math.abs(delta)}
                    </span>
                  ) : null}
                </div>
                <AnimatedNumber
                  value={stats[stat.key]}
                  className="mt-4 block font-display text-3xl font-extrabold tracking-tight text-white sm:text-4xl"
                />
                <p className="mt-1 text-sm font-semibold text-slate-200">{stat.label}</p>
                <p className="mt-0.5 hidden text-xs text-slate-500 sm:block">{stat.caption}</p>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

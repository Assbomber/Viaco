"use client";

import dynamic from "next/dynamic";

const WorldMapDashboard = dynamic(
  () => import("./WorldMapDashboard").then((mod) => mod.WorldMapDashboard),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-dvh w-screen items-center justify-center bg-obsidian-950" role="status">
        <div className="glass-panel flex items-center gap-3 rounded-2xl px-5 py-3">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-radar-pulse rounded-full bg-emerald-400" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
          </span>
          <span className="text-xs font-medium tracking-wide text-slate-400">Loading live map…</span>
        </div>
      </div>
    ),
  }
);

/** Client boundary isolating WebGL2/MapLibre/deck.gl rendering from Next.js SSR. */
export function MapClientShell() {
  return <WorldMapDashboard />;
}

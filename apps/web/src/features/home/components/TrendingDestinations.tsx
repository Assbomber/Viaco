import Link from "next/link";
import type { DestinationTrend } from "../types";
import { SectionHeading } from "./SectionHeading";

const numberFormat = new Intl.NumberFormat("en-US");

export function TrendingDestinations({ destinations }: { destinations: DestinationTrend[] }) {
  const max = Math.max(1, ...destinations.map((d) => d.travelersGoing));

  return (
    <section aria-labelledby="destinations-title" className="border-t border-white/[0.06] bg-obsidian-900 py-16 sm:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-8">
          <SectionHeading
            id="destinations-title"
            eyebrow="Happening now"
            title="Where everyone's heading"
            description="Top destinations by travelers going in the next 30 days."
          />
        </div>

        <ol className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {destinations.map((d, i) => (
            <li key={d.id} className="reveal">
              <Link
                href={`/map?q=${encodeURIComponent(d.place)}`}
                className="trip-card group flex h-full flex-col gap-4 rounded-2xl border border-white/[0.08] bg-obsidian-800/80 p-5 hover:border-emerald-500/40"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="font-mono-num flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-sm font-bold text-slate-300">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <div>
                      <h3 className="font-display text-xl font-extrabold tracking-tight text-white">{d.place}</h3>
                      <p className="text-xs text-slate-500">{d.region}</p>
                    </div>
                  </div>
                  <span
                    className={`font-mono-num rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      d.weeklyChangePct >= 0 ? "bg-emerald-500/10 text-emerald-300" : "bg-rose-500/10 text-rose-300"
                    }`}
                    title="Change vs. last week"
                  >
                    {d.weeklyChangePct >= 0 ? "▲" : "▼"} {Math.abs(d.weeklyChangePct)}%
                  </span>
                </div>

                <span className="w-fit rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-slate-300">
                  {d.tag}
                </span>

                <div className="mt-auto">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="text-slate-400">
                      <span className="font-mono-num text-base font-bold text-white">{numberFormat.format(d.travelersGoing)}</span>{" "}
                      going
                    </span>
                    <span className="text-slate-500">{d.activeRoutes} active routes</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.06]" aria-hidden>
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-emerald-300"
                      style={{ width: `${Math.round((d.travelersGoing / max) * 100)}%` }}
                    />
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

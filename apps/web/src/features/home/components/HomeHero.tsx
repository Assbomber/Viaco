"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import { useMapStore } from "@/features/map/store/useMapStore";
import type { DestinationTrend } from "../types";
import { HomeLiveMap } from "./HomeLiveMap";
import { useLiveStatsContext } from "./LiveStatsProvider";

interface HomeHeroProps {
  destinations: DestinationTrend[];
}

export function HomeHero({ destinations }: HomeHeroProps) {
  const router = useRouter();
  const { stats } = useLiveStatsContext();
  const [query, setQuery] = useState("");
  const inputId = useId();
  const listId = useId();

  // Where the hero copy ends (px from the top of the hero). Below lg the copy
  // sits over the map, so the map keeps its routes and names under this line.
  const copyRef = useRef<HTMLDivElement | null>(null);
  const [copyBottom, setCopyBottom] = useState(0);
  useEffect(() => {
    const el = copyRef.current;
    if (!el) return;
    // Fires once on observe, then whenever the copy reflows (fonts, rotation).
    const observer = new ResizeObserver(() => setCopyBottom(el.offsetTop + el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const hubs = useMapStore((s) => s.hubs);
  // Suggest cities that actually exist on the live map first.
  const suggestions = [...new Set([...hubs.map((h) => h.name), ...destinations.map((d) => d.place)])];

  const goToMap = (place: string) => {
    const q = place.trim();
    router.push(q ? `/map?q=${encodeURIComponent(q)}` : "/map");
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    goToMap(query);
  };

  return (
    <section
      aria-labelledby="hero-title"
      // Below lg the map sits under the copy: grow the hero so the map always
      // keeps 320px below it, however short the screen.
      className="relative isolate h-[calc(100svh-4rem)] min-h-[max(640px,calc(var(--copy-bottom,0px)+320px))] max-h-[960px] overflow-hidden border-b border-white/[0.07] bg-obsidian-950 lg:min-h-[640px]"
      style={{ "--copy-bottom": `${copyBottom}px` } as CSSProperties}
    >
      <HomeLiveMap copyBottom={copyBottom} />

      {/* Readability gradients behind the copy */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_68%_55%,transparent_35%,rgba(4,7,14,0.85)_100%)]" />
      <div className="pointer-events-none absolute inset-y-0 left-0 hidden w-[58%] bg-gradient-to-r from-obsidian-950 via-obsidian-950/85 to-transparent lg:block" />
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[58%] bg-gradient-to-b from-obsidian-950 via-obsidian-950/85 to-transparent lg:hidden"
        style={copyBottom ? { height: copyBottom + 40 } : undefined}
      />

      <div className="pointer-events-none relative z-10 mx-auto flex h-full max-w-7xl flex-col px-4 pt-10 sm:px-6 sm:pt-14 lg:justify-center lg:px-8 lg:pt-0">
        <div ref={copyRef} className="pointer-events-auto max-w-xl animate-fade-up">
          <Link
            href="/map"
            className="glass-card group inline-flex items-center gap-2.5 rounded-full px-3.5 py-1.5 text-xs text-slate-200 transition-colors hover:border-emerald-500/40"
          >
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-radar-pulse rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
            </span>
            <span>
              <AnimatedNumber value={stats.tripsLive} countFromZero={false} className="font-semibold text-white" /> trips
              moving right now
            </span>
            <span aria-hidden className="text-emerald-400 transition-transform group-hover:translate-x-0.5">
              →
            </span>
          </Link>

          <h1
            id="hero-title"
            className="mt-5 font-display text-4xl font-extrabold leading-[1.05] tracking-tight text-white sm:text-5xl lg:text-6xl"
          >
            See who&rsquo;s moving your way.{" "}
            <span className="bg-gradient-to-r from-emerald-300 to-emerald-500 bg-clip-text text-transparent">
              Split the journey.
            </span>
          </h1>
          <p className="mt-4 max-w-md text-base leading-relaxed text-slate-400 sm:text-lg">
            Viaco shows verified travelers heading your way in real time, so you can share the
            ride, the stay and the cost.
          </p>

          <form onSubmit={handleSubmit} role="search" className="glass-panel mt-7 flex flex-wrap items-center gap-2 rounded-2xl p-2 sm:flex-nowrap">
            <label htmlFor={inputId} className="sr-only">
              Where are you heading?
            </label>
            <svg aria-hidden className="ml-2 h-5 w-5 shrink-0 text-emerald-400" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
            </svg>
            <input
              id={inputId}
              list={listId}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Where are you heading?"
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent px-1 py-2 text-base text-white placeholder-slate-500 outline-none"
            />
            <datalist id={listId}>
              {suggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            <button
              type="submit"
              className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-semibold sm:w-auto sm:py-2.5 text-slate-950 shadow-lg shadow-emerald-500/25 transition-all hover:bg-emerald-400 active:scale-95"
            >
              Find co-travelers
            </button>
          </form>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500">Trending:</span>
            {destinations.slice(0, 4).map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => goToMap(d.place)}
                className="rounded-full border border-white/[0.08] bg-obsidian-900/85 px-2.5 py-1 font-medium text-slate-300 backdrop-blur-sm transition-colors hover:border-emerald-500/40 hover:text-emerald-300"
              >
                {d.place}
              </button>
            ))}
          </div>
        </div>
      </div>

      <a
        href="#live-stats"
        aria-label="Scroll to live stats"
        className="absolute bottom-6 left-1/2 z-10 hidden -translate-x-1/2 flex-col items-center gap-1 text-[10px] font-medium uppercase tracking-widest text-slate-500 transition-colors hover:text-emerald-300 lg:flex"
      >
        Scroll
        <svg className="h-4 w-4 animate-bounce" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
        </svg>
      </a>
    </section>
  );
}

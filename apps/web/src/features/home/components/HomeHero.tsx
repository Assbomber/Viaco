"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import { searchCities } from "@/features/trips/api";
import { TripCalendarPopover } from "@/features/trips/components/TripCalendarPopover";
import { buildSearchUrl } from "@/features/trips/lib/searchUrl";
import type { City } from "@/features/trips/types";
import type { DestinationTrend } from "../types";
import { HeroSearchBar, type FieldValue, type PocMode, type QuickPill } from "./HeroSearchBar";
import { HomeLiveMap } from "./HomeLiveMap";
import { useLiveStatsContext } from "./LiveStatsProvider";

interface HomeHeroProps {
  destinations: DestinationTrend[];
}

const DEFAULT_FROM: FieldValue = { text: "Bengaluru", cityId: "bengaluru" };
const DEFAULT_TO: FieldValue = { text: "Goa", cityId: "goa" };
const EMPTY_FIELD: FieldValue = { text: "", cityId: null };

export function HomeHero({ destinations: _destinations }: HomeHeroProps) {
  void _destinations;
  const router = useRouter();
  const { stats } = useLiveStatsContext();
  const fromId = useId();
  const toId = useId();

  // Segmented search mode tabs state
  const [mode, setMode] = useState<PocMode>("both");
  const stashRef = useRef<{ from: FieldValue; to: FieldValue }>({
    from: DEFAULT_FROM,
    to: DEFAULT_TO,
  });

  // Search form inputs
  const [from, setFrom] = useState<FieldValue>(DEFAULT_FROM);
  const [to, setTo] = useState<FieldValue>(DEFAULT_TO);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const calendarWrapRef = useRef<HTMLDivElement | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  // Measure bottom dock height so the live map frames routes cleanly above it.
  const dockRef = useRef<HTMLDivElement | null>(null);
  const [dockHeight, setDockHeight] = useState(0);
  useEffect(() => {
    const el = dockRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setDockHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Close calendar popover on outside click
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (target instanceof Element && target.closest("[data-calendar-popover]")) return;
      if (calendarWrapRef.current && !calendarWrapRef.current.contains(target)) setCalendarOpen(false);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  const changeMode = (nextMode: PocMode) => {
    if (mode !== "destination") stashRef.current.from = from;
    if (mode !== "origin") stashRef.current.to = to;
    setMode(nextMode);
    setFrom(nextMode === "destination" ? EMPTY_FIELD : stashRef.current.from);
    setTo(nextMode === "origin" ? EMPTY_FIELD : stashRef.current.to);
    setInlineError(null);
  };

  const swapCities = () => {
    setFrom(to);
    setTo(from);
    setInlineError(null);
  };

  const resolveFieldCity = async (
    field: FieldValue,
    label: string
  ): Promise<{ id: string; name: string } | null> => {
    const trimmed = field.text.trim();
    if (!trimmed) return null;
    if (field.cityId) return { id: field.cityId, name: trimmed };
    const found = await searchCities(trimmed);
    if (found.length === 0) {
      throw new Error(`No city found matching "${trimmed}" (${label}).`);
    }
    return { id: found[0].id, name: found[0].name };
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setCalendarOpen(false);
    setInlineError(null);

    try {
      const originResolved = mode === "destination" ? null : await resolveFieldCity(from, "From");
      const destResolved = mode === "origin" ? null : await resolveFieldCity(to, "To");

      if (!originResolved && !destResolved) {
        setInlineError("Enter an origin, a destination, or both.");
        return;
      }
      if (originResolved && destResolved && originResolved.id === destResolved.id) {
        setInlineError("Destination must be different from origin.");
        return;
      }

      router.push(
        buildSearchUrl({
          originId: originResolved?.id,
          originLabel: originResolved?.name,
          destId: destResolved?.id,
          destLabel: destResolved?.name,
          date: selectedDate,
        })
      );
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : "Could not resolve city name.");
    }
  };

  const handleQuickPill = (pill: QuickPill) => {
    setCalendarOpen(false);
    setInlineError(null);
    const origin = mode === "destination" ? null : pill.from ?? null;
    const dest = mode === "origin" ? null : pill.to ?? null;

    router.push(
      buildSearchUrl({
        originId: origin?.id,
        originLabel: origin?.name,
        destId: dest?.id,
        destLabel: dest?.name,
        date: null,
      })
    );
  };

  const showFrom = mode !== "destination";
  const showTo = mode !== "origin";

  const routeContext =
    showFrom && from.text.trim() && showTo && to.text.trim()
      ? `${from.text.trim()} → ${to.text.trim()}`
      : showTo && to.text.trim()
        ? `To ${to.text.trim()}`
        : showFrom && from.text.trim()
          ? `From ${from.text.trim()}`
          : "Any route";

  return (
    <>
      <section
        aria-labelledby="hero-title"
        // On mobile, let the hero grow naturally above the bottom dock; on desktop lock to viewport height.
        className="relative z-30 isolate flex min-h-[max(600px,calc(var(--dock-height,0px)+240px))] flex-col border-b border-tint/[0.07] bg-sunken lg:block lg:h-[calc(100svh-4rem)] lg:min-h-[640px] lg:max-h-[960px]"
        style={{ "--dock-height": `${dockHeight}px` } as CSSProperties}
      >
        <div className="absolute inset-0 overflow-hidden">
          <HomeLiveMap dockHeight={dockHeight} />

          {/* Bottom-up readability gradient so the full upper map stays crystal clear */}
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_32%,transparent_42%,color-mix(in_srgb,var(--sunken)_75%,transparent)_100%)]" />
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-sunken via-sunken/88 to-transparent"
            style={{ height: dockHeight ? dockHeight + 110 : "52%" }}
          />
        </div>

        {/* Top-left live status badge + match tier legend (aligned with SiteHeader left edge) */}
        <div className="pointer-events-none absolute top-3.5 left-4 z-20 flex max-w-[calc(100%-7.5rem)] flex-wrap items-center gap-2 sm:top-5 sm:left-6 sm:max-w-none lg:left-8">
          <Link
            href="/map"
            className="glass-card pointer-events-auto group inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs text-fg-soft transition-colors hover:border-emerald-500/40 sm:gap-2.5 sm:px-3.5"
          >
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-radar-pulse rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
            </span>
            <span className="truncate">
              <AnimatedNumber value={stats.tripsLive} countFromZero={false} className="font-semibold text-fg" />{" "}
              <span className="sm:hidden">moving</span>
              <span className="hidden sm:inline">trips moving right now</span>
            </span>
            <span aria-hidden className="text-accent transition-transform group-hover:translate-x-0.5">
              →
            </span>
          </Link>

          <div className="glass-card hidden items-center gap-3 rounded-full px-3 py-1.5 text-[11px] text-fg-secondary md:flex">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400" /> Exact
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-400" /> Overlap
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-violet-400" /> Destination
            </span>
          </div>
        </div>

        {/* Center-bottom hero dock: headline + symmetrical search bar */}
        <div className="pointer-events-none relative z-20 mx-auto flex w-full max-w-7xl flex-1 flex-col justify-end px-4 pt-16 pb-6 sm:px-6 sm:pt-20 sm:pb-8 lg:h-full lg:px-8 lg:pb-10">
          <div ref={dockRef} className="pointer-events-auto mx-auto w-full max-w-3xl text-center animate-fade-up">
            <h1
              id="hero-title"
              className="mx-auto max-w-2xl font-display text-2xl font-bold leading-[1.12] tracking-tight text-fg sm:text-4xl lg:text-[42px]"
            >
              See who&rsquo;s moving your way.{" "}
              <span className="bg-gradient-to-r from-headline-from to-headline-to bg-clip-text text-transparent">
                Split the journey.
              </span>
            </h1>

            <HeroSearchBar
              mode={mode}
              fromId={fromId}
              toId={toId}
              from={from}
              to={to}
              selectedDate={selectedDate}
              calendarOpen={calendarOpen}
              calendarWrapRef={calendarWrapRef}
              inlineError={inlineError}
              onModeChange={changeMode}
              onFromTextChange={(text) => {
                setFrom((prev) => ({ ...prev, text }));
                setInlineError(null);
              }}
              onFromSelectCity={(city: City) => {
                setFrom({ text: city.name, cityId: city.id });
                setInlineError(null);
              }}
              onFromClearCity={() => setFrom((prev) => ({ ...prev, cityId: null }))}
              onToTextChange={(text) => {
                setTo((prev) => ({ ...prev, text }));
                setInlineError(null);
              }}
              onToSelectCity={(city: City) => {
                setTo({ text: city.name, cityId: city.id });
                setInlineError(null);
              }}
              onToClearCity={() => setTo((prev) => ({ ...prev, cityId: null }))}
              onSwap={swapCities}
              onToggleCalendar={() => setCalendarOpen((v) => !v)}
              onSubmit={handleSubmit}
              onQuickPill={handleQuickPill}
            />
          </div>
        </div>
      </section>

      {/* Calendar Popover (rendered outside backdrop-blur form so position: fixed uses the viewport) */}
      {calendarOpen ? (
        <TripCalendarPopover
          open
          selectedDate={selectedDate}
          routeContext={routeContext}
          originId={mode === "destination" ? null : from.cityId}
          destinationId={mode === "origin" ? null : to.cityId}
          anchorRef={calendarWrapRef}
          onSelectDate={setSelectedDate}
          onClose={() => setCalendarOpen(false)}
        />
      ) : null}
    </>
  );
}

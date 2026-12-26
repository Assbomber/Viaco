"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import { ToastBanner } from "@/components/ui/ToastBanner";
import { LoginDialog } from "@/features/auth/components/LoginDialog";
import { useSession } from "@/features/auth/hooks/useSession";
import { TRIP_PUBLISHED_EVENT, searchCities, searchTrips } from "@/features/trips/api";
import { HostRouteDialog } from "@/features/trips/components/HostRouteDialog";
import { MatchDrawer } from "@/features/trips/components/MatchDrawer";
import { TripCalendarPopover } from "@/features/trips/components/TripCalendarPopover";
import { TripDetailModal } from "@/features/trips/components/TripDetailModal";
import { formatShortDate } from "@/features/trips/lib/tripDates";
import type { City, SearchMode, Trip, TripMatch } from "@/features/trips/types";
import { ApiError } from "@/lib/api/client";
import type { DestinationTrend } from "../types";
import { HeroSearchBar, type FieldValue, type PocMode, type QuickPill } from "./HeroSearchBar";
import { HomeLiveMap } from "./HomeLiveMap";
import { useLiveStatsContext } from "./LiveStatsProvider";

interface ActiveSearchState {
  originId: string;
  originLabel: string;
  destId: string;
  destLabel: string;
  date: string | null;
}

interface HomeHeroProps {
  destinations: DestinationTrend[];
}

const DEFAULT_FROM: FieldValue = { text: "Bengaluru", cityId: "bengaluru" };
const DEFAULT_TO: FieldValue = { text: "Goa", cityId: "goa" };
const EMPTY_FIELD: FieldValue = { text: "", cityId: null };

export function HomeHero({ destinations: _destinations }: HomeHeroProps) {
  void _destinations;
  const session = useSession();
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

  // Active search & drawer state
  const [activeSearch, setActiveSearch] = useState<ActiveSearchState | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchModeResp, setSearchModeResp] = useState<SearchMode | null>(null);
  const [matches, setMatches] = useState<TripMatch[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const abortRef = useRef<AbortController | null>(null);

  // Detail modal + Host route / Login dialogs
  const [detailTripId, setDetailTripId] = useState<string | null>(null);
  const [hostOpen, setHostOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Measure copy height so on smaller screens the map frames routes below the search block.
  const copyRef = useRef<HTMLDivElement | null>(null);
  const [copyBottom, setCopyBottom] = useState(0);
  useEffect(() => {
    const el = copyRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setCopyBottom(el.offsetTop + el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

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

  useEffect(() => () => abortRef.current?.abort(), []);

  const runSearch = async (req: ActiveSearchState, cursor?: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const appending = Boolean(cursor);
    setActiveSearch(req);
    setDrawerOpen(true);
    setSearchError(null);
    setInlineError(null);
    if (appending) {
      setLoadingMore(true);
    } else {
      setLoading(true);
      setMatches([]);
      setNextCursor(undefined);
    }

    try {
      const res = await searchTrips(
        {
          origin: req.originId || undefined,
          destination: req.destId || undefined,
          date: req.date || undefined,
          limit: 20,
          cursor,
        },
        controller.signal
      );
      setSearchModeResp(res.mode);
      setTotalMatches(res.total_matches);
      setNextCursor(res.next_cursor);
      setMatches((prev) => (appending ? [...prev, ...res.data] : res.data));
    } catch (err) {
      if (controller.signal.aborted) return;
      setSearchError(err instanceof ApiError ? err.message : "Could not search trips.");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  };

  // Keep latest search trigger in a ref so the window event listener doesn't re-subscribe.
  const onPublishedRef = useRef<() => void>(() => {});
  useEffect(() => {
    onPublishedRef.current = () => {
      if (activeSearch && drawerOpen) {
        void runSearch(activeSearch);
      }
    };
  });

  useEffect(() => {
    const onPublished = () => onPublishedRef.current();
    window.addEventListener(TRIP_PUBLISHED_EVENT, onPublished);
    return () => window.removeEventListener(TRIP_PUBLISHED_EVENT, onPublished);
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

      if (originResolved) setFrom({ text: originResolved.name, cityId: originResolved.id });
      if (destResolved) setTo({ text: destResolved.name, cityId: destResolved.id });

      await runSearch({
        originId: originResolved?.id ?? "",
        originLabel: originResolved?.name ?? "",
        destId: destResolved?.id ?? "",
        destLabel: destResolved?.name ?? "",
        date: selectedDate,
      });
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : "Could not resolve city name.");
    }
  };

  const handleQuickPill = (pill: QuickPill) => {
    setCalendarOpen(false);
    setInlineError(null);
    const origin = mode === "destination" ? null : pill.from ?? null;
    const dest = mode === "origin" ? null : pill.to ?? null;

    setFrom(origin ? { text: origin.name, cityId: origin.id } : EMPTY_FIELD);
    setTo(dest ? { text: dest.name, cityId: dest.id } : EMPTY_FIELD);
    setSelectedDate(null);

    void runSearch({
      originId: origin?.id ?? "",
      originLabel: origin?.name ?? "",
      destId: dest?.id ?? "",
      destLabel: dest?.name ?? "",
      date: null,
    });
  };

  const resetSearch = () => {
    abortRef.current?.abort();
    setActiveSearch(null);
    setSelectedDate(null);
    setDrawerOpen(false);
    setCalendarOpen(false);
    setMatches([]);
    setTotalMatches(0);
    setNextCursor(undefined);
    setSearchError(null);
    setInlineError(null);
  };

  const openHostFromDrawer = () => {
    setDrawerOpen(false);
    if (session.status === "authenticated") setHostOpen(true);
    else setLoginOpen(true);
  };

  const handleHostPublished = (trip: Trip) => {
    setHostOpen(false);
    setToast(`Live on the radar: ${trip.origin.name} → ${trip.destination.name}`);
    if (activeSearch) {
      void runSearch(activeSearch);
    }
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

  const drawerTitle = activeSearch
    ? activeSearch.originLabel && activeSearch.destLabel
      ? `${activeSearch.originLabel} → ${activeSearch.destLabel}`
      : activeSearch.destLabel
        ? `Arriving in ${activeSearch.destLabel}`
        : `Departing ${activeSearch.originLabel}`
    : "All Live Routes";

  const drawerDateLabel = activeSearch?.date ? formatShortDate(activeSearch.date) : "Any date";

  return (
    <>
      <section
        aria-labelledby="hero-title"
        // Below lg the map sits under the copy: grow the hero so the map always
        // keeps 320px below it, however short the screen.
        className="relative z-30 isolate h-[calc(100svh-4rem)] min-h-[max(640px,calc(var(--copy-bottom,0px)+320px))] max-h-[960px] border-b border-white/[0.07] bg-obsidian-950 lg:min-h-[640px]"
        style={{ "--copy-bottom": `${copyBottom}px` } as CSSProperties}
      >
        <div className="absolute inset-0 overflow-hidden">
          <HomeLiveMap copyBottom={copyBottom} />

          {/* Readability gradients behind the left-aligned copy (same as original hero) */}
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_68%_55%,transparent_35%,rgba(4,7,14,0.85)_100%)]" />
          <div className="pointer-events-none absolute inset-y-0 left-0 hidden w-[62%] bg-gradient-to-r from-obsidian-950 via-obsidian-950/88 to-transparent lg:block" />
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-[58%] bg-gradient-to-b from-obsidian-950 via-obsidian-950/85 to-transparent lg:hidden"
            style={copyBottom ? { height: copyBottom + 40 } : undefined}
          />
        </div>

        {/* Top-right Reset Search button (matches POC) */}
        {activeSearch ? (
          <div className="absolute top-4 right-4 z-30 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="glass-card cursor-pointer rounded-xl px-3 py-2 text-xs font-semibold text-emerald-300 transition-colors hover:border-emerald-500/40 hover:bg-slate-800/90"
            >
              Show {totalMatches} matches
            </button>
            <button
              type="button"
              onClick={resetSearch}
              className="glass-card cursor-pointer rounded-xl px-3 py-2 text-xs text-slate-300 transition-colors hover:bg-slate-800/90 hover:text-white"
            >
              Reset Search ✕
            </button>
          </div>
        ) : null}

        {/* Left-aligned hero: copy sits snug under header; search component stays anchored in place */}
        <div className="pointer-events-none relative z-20 mx-auto flex h-full max-w-7xl flex-col px-4 pt-5 sm:px-6 sm:pt-5 lg:justify-start lg:px-8 lg:pt-5">
          <div ref={copyRef} className="pointer-events-auto w-full max-w-2xl animate-fade-up">
            {/* Live badge + tier legend */}
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/map"
                className="glass-card group inline-flex items-center gap-2.5 rounded-full px-3.5 py-1.5 text-xs text-slate-200 transition-colors hover:border-emerald-500/40"
              >
                <span className="relative flex h-2.5 w-2.5">
                  <span className="absolute inline-flex h-full w-full animate-radar-pulse rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
                </span>
                <span>
                  <AnimatedNumber value={stats.tripsLive} countFromZero={false} className="font-semibold text-white" />{" "}
                  trips moving right now
                </span>
                <span aria-hidden className="text-emerald-400 transition-transform group-hover:translate-x-0.5">
                  →
                </span>
              </Link>

              <div className="glass-card hidden items-center gap-3 rounded-full px-3 py-1.5 text-[11px] text-slate-300 sm:flex">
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

            <h1
              id="hero-title"
              className="mt-7 max-w-2xl font-display text-3xl font-bold leading-[1.12] tracking-tight text-white sm:text-4xl lg:text-[44px]"
            >
              See who&rsquo;s moving your way.{" "}
              <span className="bg-gradient-to-r from-emerald-300 to-emerald-500 bg-clip-text text-transparent">
                Split the journey.
              </span>
            </h1>
            <p className="mt-5 max-w-xl text-sm leading-relaxed text-slate-400 sm:text-base">
              Viaco shows verified travelers heading your way in real time, so you can share the
              ride, the stay and the cost.
            </p>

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

      {/* Calendar Popover (rendered outside backdrop-blur form so position: fixed uses the viewport) */}
      {calendarOpen ? (
        <TripCalendarPopover
          open
          selectedDate={selectedDate}
          routeContext={routeContext}
          anchorRef={calendarWrapRef}
          onSelectDate={setSelectedDate}
          onClose={() => setCalendarOpen(false)}
        />
      ) : null}

      {/* Slide-over 3-Tier Match Drawer */}
      <MatchDrawer
        open={drawerOpen}
        title={drawerTitle}
        dateLabel={drawerDateLabel}
        mode={searchModeResp}
        loading={loading}
        loadingMore={loadingMore}
        error={searchError}
        matches={matches}
        totalMatches={totalMatches}
        hasMore={Boolean(nextCursor)}
        onLoadMore={() => {
          if (activeSearch && nextCursor) {
            void runSearch(activeSearch, nextCursor);
          }
        }}
        onClose={() => setDrawerOpen(false)}
        onSelectTrip={(id) => setDetailTripId(id)}
        onHostRoute={openHostFromDrawer}
        fromLabel={activeSearch?.originLabel ?? ""}
        toLabel={activeSearch?.destLabel ?? ""}
      />

      {/* Trip Detail Modal */}
      <TripDetailModal tripId={detailTripId} onClose={() => setDetailTripId(null)} />

      {/* Host Route & Auth dialogs for drawer CTA */}
      <HostRouteDialog
        open={hostOpen}
        onClose={() => setHostOpen(false)}
        onPublished={handleHostPublished}
        onUnauthorized={() => setLoginOpen(true)}
      />
      <LoginDialog open={loginOpen} onClose={() => setLoginOpen(false)} />
      <ToastBanner message={toast} />
    </>
  );
}

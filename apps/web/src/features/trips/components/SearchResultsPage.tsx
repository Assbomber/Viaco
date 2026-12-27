"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { ToastBanner } from "@/components/ui/ToastBanner";
import { LoginDialog } from "@/features/auth/components/LoginDialog";
import { useSession } from "@/features/auth/hooks/useSession";
import type { FieldValue, PocMode } from "@/features/home/components/HeroSearchBar";
import { ApiError } from "@/lib/api/client";
import { TRIP_PUBLISHED_EVENT, searchCities, searchTrips } from "../api";
import { formatMinorUnits } from "../lib/money";
import { buildSearchUrl, humanizeCitySlug, parseSearchView, type SearchViewMode } from "../lib/searchUrl";
import { formatShortDate } from "../lib/tripDates";
import type { City, MatchType, SearchMode, Trip, TripMatch } from "../types";
import { HostRouteDialog } from "./HostRouteDialog";
import { SearchCityInput } from "./SearchCityInput";
import { SearchResultCard } from "./SearchResultCard";
import { SearchResultsMap } from "./SearchResultsMap";
import { TripCalendarPopover } from "./TripCalendarPopover";
import { TripDetailModal } from "./TripDetailModal";

type TierFilter = "all" | MatchType;
type SortBy = "best" | "soonest" | "cheapest" | "seats";

const EMPTY_FIELD: FieldValue = { text: "", cityId: null };

const MODE_LABELS: Record<PocMode, string> = {
  both: "Origin & Destination",
  origin: "Origin only",
  destination: "Destination only",
};

const TIER_RANK: Record<MatchType, number> = {
  exact: 0,
  overlap: 1,
  convergence: 2,
};

function deriveMode(originId: string, destId: string): PocMode {
  if (originId && !destId) return "origin";
  if (!originId && destId) return "destination";
  return "both";
}

export function SearchResultsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const session = useSession();
  const fromId = useId();
  const toId = useId();

  // URL-derived query state
  const urlOrigin = searchParams.get("origin")?.trim() ?? "";
  const urlDest = searchParams.get("destination")?.trim() ?? "";
  const urlDate = searchParams.get("date")?.trim() || null;
  const urlOriginName = searchParams.get("originName")?.trim() ?? "";
  const urlDestName = searchParams.get("destName")?.trim() ?? "";
  const view: SearchViewMode = parseSearchView(searchParams.get("view"));

  const hasQuery = Boolean(urlOrigin || urlDest);
  const queryKey = `${urlOrigin}|${urlDest}|${urlOriginName}|${urlDestName}|${urlDate ?? ""}`;

  // Editable form state synced when URL changes (back/forward navigation)
  const [prevQueryKey, setPrevQueryKey] = useState(queryKey);
  const [mode, setMode] = useState<PocMode>(() => deriveMode(urlOrigin, urlDest));
  const [from, setFrom] = useState<FieldValue>(() =>
    urlOrigin
      ? { text: urlOriginName || humanizeCitySlug(urlOrigin), cityId: urlOrigin }
      : EMPTY_FIELD
  );
  const [to, setTo] = useState<FieldValue>(() =>
    urlDest ? { text: urlDestName || humanizeCitySlug(urlDest), cityId: urlDest } : EMPTY_FIELD
  );
  const [selectedDate, setSelectedDate] = useState<string | null>(urlDate);
  const [searchOpen, setSearchOpen] = useState(!hasQuery);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const calendarWrapRef = useRef<HTMLDivElement | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  // Filters, sorting & map sync state
  const [tierFilter, setTierFilter] = useState<TierFilter>("all");
  const [sortBy, setSortBy] = useState<SortBy>("best");
  const [hoveredTripId, setHoveredTripId] = useState<string | null>(null);
  const [mapSelectedTripId, setMapSelectedTripId] = useState<string | null>(null);

  if (prevQueryKey !== queryKey) {
    setPrevQueryKey(queryKey);
    setMode(deriveMode(urlOrigin, urlDest));
    setFrom(
      urlOrigin
        ? { text: urlOriginName || humanizeCitySlug(urlOrigin), cityId: urlOrigin }
        : EMPTY_FIELD
    );
    setTo(
      urlDest ? { text: urlDestName || humanizeCitySlug(urlDest), cityId: urlDest } : EMPTY_FIELD
    );
    setSelectedDate(urlDate);
    setMapSelectedTripId(null);
  }

  // Close calendar popover on outside click
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (target instanceof Element && target.closest("[data-calendar-popover]")) return;
      if (calendarWrapRef.current && !calendarWrapRef.current.contains(target)) {
        setCalendarOpen(false);
      }
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  // Close expanded header search panel on Escape
  useEffect(() => {
    if (!searchOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !calendarOpen) setSearchOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchOpen, calendarOpen]);

  // Results state keyed by queryKey + refreshNonce so loading is derived without synchronous setState in effects
  const [refreshNonce, setRefreshNonce] = useState(0);
  const fetchKey = `${queryKey}#${refreshNonce}`;
  const [result, setResult] = useState<{
    key: string;
    error: string | null;
    searchModeResp: SearchMode | null;
    matches: TripMatch[];
    totalMatches: number;
    nextCursor: string | undefined;
  }>({
    key: "",
    error: null,
    searchModeResp: null,
    matches: [],
    totalMatches: 0,
    nextCursor: undefined,
  });
  const [loadingMore, setLoadingMore] = useState(false);
  const loadMoreAbortRef = useRef<AbortController | null>(null);

  const loading = hasQuery && result.key !== fetchKey;
  const error = hasQuery && result.key === fetchKey ? result.error : null;
  const searchModeResp = hasQuery && result.key === fetchKey ? result.searchModeResp : null;
  const matches = useMemo(
    () => (hasQuery && result.key === fetchKey ? result.matches : []),
    [hasQuery, result.key, result.matches, fetchKey]
  );
  const totalMatches = hasQuery && result.key === fetchKey ? result.totalMatches : 0;
  const nextCursor = hasQuery && result.key === fetchKey ? result.nextCursor : undefined;

  // Modals & toast
  const [detailTripId, setDetailTripId] = useState<string | null>(null);
  const [hostOpen, setHostOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!hasQuery) return;
    const controller = new AbortController();
    searchTrips(
      {
        origin: urlOrigin || undefined,
        destination: urlDest || undefined,
        date: urlDate || undefined,
        limit: 20,
      },
      controller.signal
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        setResult({
          key: fetchKey,
          error: null,
          searchModeResp: res.mode,
          matches: res.data,
          totalMatches: res.total_matches,
          nextCursor: res.next_cursor,
        });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setResult({
          key: fetchKey,
          error: err instanceof ApiError ? err.message : "Could not search trips.",
          searchModeResp: null,
          matches: [],
          totalMatches: 0,
          nextCursor: undefined,
        });
      });
    return () => controller.abort();
  }, [hasQuery, urlOrigin, urlDest, urlDate, fetchKey]);

  useEffect(() => () => loadMoreAbortRef.current?.abort(), []);

  const handleLoadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    loadMoreAbortRef.current?.abort();
    const controller = new AbortController();
    loadMoreAbortRef.current = controller;
    setLoadingMore(true);
    try {
      const res = await searchTrips(
        {
          origin: urlOrigin || undefined,
          destination: urlDest || undefined,
          date: urlDate || undefined,
          limit: 20,
          cursor: nextCursor,
        },
        controller.signal
      );
      if (controller.signal.aborted) return;
      setResult((prev) =>
        prev.key === fetchKey
          ? {
              ...prev,
              searchModeResp: res.mode,
              totalMatches: res.total_matches,
              nextCursor: res.next_cursor,
              matches: [...prev.matches, ...res.data],
            }
          : prev
      );
    } catch (err) {
      if (controller.signal.aborted) return;
      setToast(err instanceof ApiError ? err.message : "Could not load more trips.");
    } finally {
      if (!controller.signal.aborted) setLoadingMore(false);
    }
  }, [nextCursor, loadingMore, urlOrigin, urlDest, urlDate, fetchKey]);

  // Refresh results if a trip is published while on this page
  useEffect(() => {
    const onPublished = () => setRefreshNonce((n) => n + 1);
    window.addEventListener(TRIP_PUBLISHED_EVENT, onPublished);
    return () => window.removeEventListener(TRIP_PUBLISHED_EVENT, onPublished);
  }, []);

  // View mode switcher (persisted in URL)
  const setViewMode = (nextView: SearchViewMode) => {
    const nextUrl = buildSearchUrl({
      originId: urlOrigin || undefined,
      originLabel: urlOriginName || undefined,
      destId: urlDest || undefined,
      destLabel: urlDestName || undefined,
      date: urlDate,
      view: nextView,
    });
    router.replace(nextUrl, { scroll: false });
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

      setSearchOpen(false);
      router.push(
        buildSearchUrl({
          originId: originResolved?.id,
          originLabel: originResolved?.name,
          destId: destResolved?.id,
          destLabel: destResolved?.name,
          date: selectedDate,
          view,
        })
      );
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : "Could not resolve city name.");
    }
  };

  const changeMode = (nextMode: PocMode) => {
    setMode(nextMode);
    if (nextMode === "destination") setFrom(EMPTY_FIELD);
    if (nextMode === "origin") setTo(EMPTY_FIELD);
    setInlineError(null);
  };

  const swapCities = () => {
    setFrom(to);
    setTo(from);
    setInlineError(null);
  };

  const openHostDialog = () => {
    if (session.status === "authenticated") setHostOpen(true);
    else setLoginOpen(true);
  };

  // Counts per tier + filtered/sorted matches
  const tierCounts = useMemo(() => {
    let exact = 0;
    let overlap = 0;
    let convergence = 0;
    for (const m of matches) {
      if (m.match_type === "exact") exact++;
      else if (m.match_type === "overlap") overlap++;
      else convergence++;
    }
    return { all: matches.length, exact, overlap, convergence };
  }, [matches]);

  const visibleMatches = useMemo(() => {
    const filtered =
      tierFilter === "all" ? matches : matches.filter((m) => m.match_type === tierFilter);
    if (sortBy === "best") {
      return [...filtered].sort((a, b) => TIER_RANK[a.match_type] - TIER_RANK[b.match_type]);
    }
    if (sortBy === "soonest") {
      return [...filtered].sort((a, b) => a.departure_date.localeCompare(b.departure_date));
    }
    if (sortBy === "cheapest") {
      return [...filtered].sort((a, b) => a.cost_per_seat_minor - b.cost_per_seat_minor);
    }
    return [...filtered].sort((a, b) => b.seats_available - a.seats_available);
  }, [matches, tierFilter, sortBy]);

  const exactMatches = useMemo(
    () => visibleMatches.filter((m) => m.match_type === "exact"),
    [visibleMatches]
  );
  const overlapMatches = useMemo(
    () => visibleMatches.filter((m) => m.match_type === "overlap"),
    [visibleMatches]
  );
  const convergenceMatches = useMemo(
    () => visibleMatches.filter((m) => m.match_type === "convergence"),
    [visibleMatches]
  );

  const mapSelectedMatch = useMemo(
    () => (mapSelectedTripId ? visibleMatches.find((m) => m.id === mapSelectedTripId) ?? null : null),
    [mapSelectedTripId, visibleMatches]
  );

  const originDisplay = urlOriginName || (urlOrigin ? humanizeCitySlug(urlOrigin) : "");
  const destDisplay = urlDestName || (urlDest ? humanizeCitySlug(urlDest) : "");
  const headingTitle =
    originDisplay && destDisplay
      ? `${originDisplay} → ${destDisplay}`
      : destDisplay
        ? `Arriving in ${destDisplay}`
        : originDisplay
          ? `Departing ${originDisplay}`
          : "Search live routes";

  const dateLabel = urlDate ? formatShortDate(urlDate) : "Any date";
  const routeContext =
    from.text.trim() && to.text.trim()
      ? `${from.text.trim()} → ${to.text.trim()}`
      : to.text.trim()
        ? `To ${to.text.trim()}`
        : from.text.trim()
          ? `From ${from.text.trim()}`
          : "Any route";

  const showGroupedTiers = tierFilter === "all" && sortBy === "best";
  const isViewportLocked = view === "split" || view === "map";

  const handleMapClickTrip = useCallback(
    (tripId: string) => {
      if (view === "map") {
        setMapSelectedTripId(tripId);
      } else {
        setDetailTripId(tripId);
      }
    },
    [view]
  );

  const renderResultsContent = (compact: boolean) => {
    if (!hasQuery) {
      return (
        <div className="rounded-2xl border border-dashed border-line bg-surface/60 p-8 text-center">
          <p className="font-display text-base font-bold text-fg">Where are you heading?</p>
          <p className="mt-1.5 text-xs text-fg-muted">
            Enter an origin, a destination, or both above to discover exact, overlapping, and
            converging routes.
          </p>
        </div>
      );
    }

    if (loading) {
      return (
        <div className="space-y-3" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-32 animate-pulse rounded-2xl border border-tint/[0.06] bg-tint/[0.03]"
            />
          ))}
        </div>
      );
    }

    if (error) {
      return (
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 text-sm text-danger"
        >
          {error}
        </div>
      );
    }

    if (matches.length === 0) {
      return (
        <div className="space-y-3 rounded-2xl border border-dashed border-line bg-surface/70 p-8 text-center">
          <p className="font-display text-base font-bold text-fg">
            No matching routes for {headingTitle}
            {urlDate ? ` on ${dateLabel}` : ""} yet
          </p>
          <p className="mx-auto max-w-md text-xs text-fg-muted">
            {urlDate
              ? "Try widening to Any date, or be the first to host this route on Viaco."
              : "Be the first to host this route and let co-travelers find you on the live map."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            {urlDate ? (
              <button
                type="button"
                onClick={() =>
                  router.push(
                    buildSearchUrl({
                      originId: urlOrigin || undefined,
                      originLabel: urlOriginName || undefined,
                      destId: urlDest || undefined,
                      destLabel: urlDestName || undefined,
                      date: null,
                      view,
                    })
                  )
                }
                className="cursor-pointer rounded-xl border border-tint/[0.12] bg-raised px-4 py-2 text-xs font-semibold text-fg transition-colors hover:border-emerald-500/40"
              >
                Try Any date
              </button>
            ) : null}
            <button
              type="button"
              onClick={openHostDialog}
              className="cursor-pointer rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-[#04120c] transition-colors hover:bg-emerald-400"
            >
              + Host This Route
            </button>
          </div>
        </div>
      );
    }

    if (!showGroupedTiers) {
      return visibleMatches.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface/60 p-6 text-center text-xs text-fg-muted">
          No routes in this tier. Try switching back to{" "}
          <button
            type="button"
            onClick={() => setTierFilter("all")}
            className="cursor-pointer font-semibold text-accent-soft underline"
          >
            All matches
          </button>
          .
        </div>
      ) : (
        <div className="space-y-3">
          {visibleMatches.map((m) => (
            <SearchResultCard
              key={m.id}
              match={m}
              compact={compact}
              highlighted={hoveredTripId === m.id}
              onSelect={setDetailTripId}
              onHover={setHoveredTripId}
            />
          ))}
        </div>
      );
    }

    return (
      <div className="space-y-7">
        {/* Tier 1: Exact */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#10B981]" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-accent">
                Tier 1 · Exact Route
              </h2>
            </div>
            <span className="text-xs font-semibold text-fg-secondary">
              {exactMatches.length} found
            </span>
          </div>
          {exactMatches.length === 0 ? (
            <div className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-dashed border-line bg-canvas/60 p-4 sm:flex-row sm:items-center">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-fg">
                  No exact {originDisplay || "origin"} → {destDisplay || "destination"} route
                  {urlDate ? ` on ${dateLabel}` : ""} yet
                </p>
                <p className="text-[11px] text-fg-muted">
                  Viaco pulled{" "}
                  <strong className="text-warning">{overlapMatches.length} overlapping</strong>{" "}
                  &amp;{" "}
                  <strong className="text-highlight">
                    {convergenceMatches.length} destination
                  </strong>{" "}
                  matches below.
                </p>
              </div>
              <button
                type="button"
                onClick={openHostDialog}
                className="shrink-0 cursor-pointer rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-accent-soft transition-colors hover:bg-emerald-500/25"
              >
                + Host this route
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {exactMatches.map((m) => (
                <SearchResultCard
                  key={m.id}
                  match={m}
                  compact={compact}
                  highlighted={hoveredTripId === m.id}
                  onSelect={setDetailTripId}
                  onHover={setHoveredTripId}
                />
              ))}
            </div>
          )}
        </section>

        {/* Tier 2: Overlapping */}
        <section className="space-y-3 border-t border-tint/[0.06] pt-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400 shadow-[0_0_8px_#F59E0B]" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-warning">
                Tier 2 · Overlapping Corridor
              </h2>
            </div>
            <span className="text-xs font-semibold text-fg-secondary">
              {overlapMatches.length} found
            </span>
          </div>
          {overlapMatches.length === 0 ? (
            <p className="text-xs italic text-fg-subtle">
              No multi-stop corridors overlapping this route right now.
            </p>
          ) : (
            <div className="space-y-3">
              {overlapMatches.map((m) => (
                <SearchResultCard
                  key={m.id}
                  match={m}
                  compact={compact}
                  highlighted={hoveredTripId === m.id}
                  onSelect={setDetailTripId}
                  onHover={setHoveredTripId}
                />
              ))}
            </div>
          )}
        </section>

        {/* Tier 3: Convergence */}
        <section className="space-y-3 border-t border-tint/[0.06] pt-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-violet-400 shadow-[0_0_8px_#8B5CF6]" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-highlight">
                Tier 3 · Destination Convergence
              </h2>
            </div>
            <span className="text-xs font-semibold text-fg-secondary">
              {convergenceMatches.length} found
            </span>
          </div>
          {convergenceMatches.length === 0 ? (
            <p className="text-xs italic text-fg-subtle">
              No other travelers converging on {destDisplay || "this destination"} yet.
            </p>
          ) : (
            <div className="space-y-3">
              {convergenceMatches.map((m) => (
                <SearchResultCard
                  key={m.id}
                  match={m}
                  compact={compact}
                  highlighted={hoveredTripId === m.id}
                  onSelect={setDetailTripId}
                  onHover={setHoveredTripId}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    );
  };

  const headerSearchPill = (
    <button
      type="button"
      onClick={() => setSearchOpen((v) => !v)}
      aria-expanded={searchOpen}
      aria-label="Edit route search"
      className={`group inline-flex max-w-full cursor-pointer items-center gap-2.5 rounded-full border bg-surface/90 py-1.5 pr-1.5 pl-4 text-xs shadow-sm transition-all hover:border-emerald-400/50 hover:bg-raised ${
        searchOpen ? "border-emerald-400/60 ring-2 ring-emerald-400/15" : "border-tint/[0.12]"
      }`}
    >
      <span className="max-w-[220px] truncate font-semibold text-fg lg:max-w-[280px]">
        {headingTitle}
      </span>
      <span className="h-3.5 w-px shrink-0 bg-tint/[0.14]" aria-hidden />
      <span className="shrink-0 font-medium text-fg-secondary">{dateLabel}</span>
      <span className="ml-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-[#05130d] transition-transform group-hover:scale-105">
        <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
        </svg>
      </span>
    </button>
  );

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <SiteHeader centerSlot={headerSearchPill} />

      {/* Mobile compact search pill (below header on < md) */}
      <div className="border-b border-tint/[0.08] bg-canvas/95 px-4 py-2.5 md:hidden">
        <button
          type="button"
          onClick={() => setSearchOpen((v) => !v)}
          aria-expanded={searchOpen}
          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-full border border-tint/[0.12] bg-surface/90 py-1.5 pr-1.5 pl-4 text-xs shadow-sm"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate font-semibold text-fg">{headingTitle}</span>
            <span className="text-fg-subtle">·</span>
            <span className="shrink-0 text-fg-secondary">{dateLabel}</span>
          </span>
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-[#05130d]">
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
            </svg>
          </span>
        </button>
      </div>

      {/* Expandable Airbnb-style Search Overlay Panel */}
      {searchOpen ? (
        <>
          <div
            onClick={() => {
              setCalendarOpen(false);
              setSearchOpen(false);
            }}
            className="fixed inset-x-0 top-16 bottom-0 z-30 bg-black/50 backdrop-blur-[2px]"
            aria-hidden
          />
          <div className="fixed inset-x-0 top-16 z-40 border-b border-tint/[0.1] bg-canvas/98 shadow-2xl backdrop-blur-xl">
            <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 lg:px-8">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label="Search mode"
                  className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-[10px] border border-tint/[0.08] bg-surface/85 p-1"
                >
                  {(["both", "origin", "destination"] as const).map((opt) => {
                    const active = mode === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => changeMode(opt)}
                        className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[7px] px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors sm:px-3 sm:text-xs ${
                          active
                            ? "bg-tint/[0.1] text-fg"
                            : "text-fg-muted hover:bg-tint/[0.04] hover:text-fg"
                        }`}
                      >
                        {active ? (
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
                        ) : null}
                        <span>{MODE_LABELS[opt]}</span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setCalendarOpen(false);
                    setSearchOpen(false);
                  }}
                  aria-label="Close search editor"
                  className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-tint/[0.08] text-fg-muted transition-colors hover:bg-tint/[0.07] hover:text-fg"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleSubmit} role="search">
                <div className="flex flex-col rounded-2xl border border-tint/[0.12] bg-surface/90 shadow-lg lg:flex-row lg:items-stretch">
                  {mode !== "destination" ? (
                    <div className="relative min-w-0 flex-1 px-4 py-3 focus-within:bg-tint/[0.03]">
                      <SearchCityInput
                        id={fromId}
                        label="From"
                        placeholder="Origin city"
                        text={from.text}
                        onTextChange={(text) => {
                          setFrom((p) => ({ ...p, text }));
                          setInlineError(null);
                        }}
                        onSelectCity={(city: City) => {
                          setFrom({ text: city.name, cityId: city.id });
                          setInlineError(null);
                        }}
                        onClearCity={() => setFrom((p) => ({ ...p, cityId: null }))}
                        variant="bar"
                      />
                    </div>
                  ) : null}

                  {mode !== "origin" ? (
                    <div
                      className={`relative min-w-0 flex-1 px-4 py-3 focus-within:bg-tint/[0.03] ${
                        mode === "both"
                          ? "border-t border-tint/[0.08] lg:border-t-0 lg:border-l lg:pl-6"
                          : ""
                      }`}
                    >
                      {mode === "both" ? (
                        <button
                          type="button"
                          onClick={swapCities}
                          title="Swap From and To"
                          aria-label="Swap From and To"
                          className="absolute -top-3.5 right-3 z-10 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-tint/[0.12] bg-raised text-fg-secondary shadow-md transition-all hover:border-emerald-500/50 hover:text-accent-soft lg:top-1/2 lg:right-auto lg:-left-3.5 lg:-translate-y-1/2"
                        >
                          <svg className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
                          </svg>
                        </button>
                      ) : null}
                      <SearchCityInput
                        id={toId}
                        label="To"
                        placeholder="Destination city"
                        text={to.text}
                        onTextChange={(text) => {
                          setTo((p) => ({ ...p, text }));
                          setInlineError(null);
                        }}
                        onSelectCity={(city: City) => {
                          setTo({ text: city.name, cityId: city.id });
                          setInlineError(null);
                        }}
                        onClearCity={() => setTo((p) => ({ ...p, cityId: null }))}
                        variant="bar"
                      />
                    </div>
                  ) : null}

                  {/* When */}
                  <div
                    ref={calendarWrapRef}
                    className="relative flex items-center justify-between gap-2 border-t border-tint/[0.08] px-4 py-3 lg:w-44 lg:shrink-0 lg:border-t-0 lg:border-l"
                  >
                    <button
                      type="button"
                      aria-expanded={calendarOpen}
                      aria-haspopup="dialog"
                      onClick={() => setCalendarOpen((v) => !v)}
                      className="flex min-w-0 flex-1 cursor-pointer flex-col text-left"
                    >
                      <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-muted/90">
                        When
                      </span>
                      <span className="mt-0.5 truncate text-sm font-medium text-fg">
                        {selectedDate ? formatShortDate(selectedDate) : "Any date"}
                      </span>
                    </button>
                    {selectedDate ? (
                      <button
                        type="button"
                        aria-label="Clear date"
                        onClick={() => setSelectedDate(null)}
                        className="cursor-pointer rounded-md p-1 text-xs text-fg-muted hover:bg-tint/[0.08] hover:text-fg"
                      >
                        ✕
                      </button>
                    ) : null}
                  </div>

                  {/* Search CTA */}
                  <div className="flex items-stretch border-t border-tint/[0.08] p-2 lg:shrink-0 lg:border-t-0 lg:pl-1">
                    <button
                      type="submit"
                      className="inline-flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-400 px-5 text-xs font-bold text-[#05130d] shadow-md shadow-emerald-500/20 transition-all hover:brightness-110 lg:h-full lg:w-auto"
                    >
                      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24" aria-hidden>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
                      </svg>
                      Search
                    </button>
                  </div>
                </div>
              </form>

              {inlineError ? (
                <p role="alert" className="mt-2 text-xs text-danger">
                  {inlineError}
                </p>
              ) : null}
            </div>
          </div>
        </>
      ) : null}

      <main
        id="main"
        className={`flex flex-1 flex-col overflow-x-clip bg-canvas ${
          isViewportLocked ? "lg:h-[calc(100dvh-4rem)] lg:overflow-hidden" : ""
        }`}
      >
        {/* Summary, Tier Filters, Sort & View Mode Bar */}
        <div className="border-b border-tint/[0.08] bg-surface/50">
          <div className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
            {/* Left: Heading + Match count */}
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-base font-bold text-fg sm:text-lg">
                {headingTitle}
              </h1>
              <span className="rounded-full border border-tint/[0.08] bg-tint/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-fg-secondary">
                {dateLabel}
              </span>
              {!loading && hasQuery && !error ? (
                <span className="text-xs text-fg-muted">
                  {totalMatches} {totalMatches === 1 ? "match" : "matches"}
                  {searchModeResp ? ` · ${searchModeResp.replace("_", " ")}` : ""}
                </span>
              ) : null}
            </div>

            {/* Right: Tier pills + Sort + View switcher */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Tier filter pills */}
              <div
                role="group"
                aria-label="Filter by match tier"
                className="flex flex-wrap items-center gap-1"
              >
                {(
                  [
                    { id: "all", label: "All", count: tierCounts.all, dot: "" },
                    { id: "exact", label: "Exact", count: tierCounts.exact, dot: "bg-emerald-400" },
                    { id: "overlap", label: "Overlap", count: tierCounts.overlap, dot: "bg-amber-400" },
                    {
                      id: "convergence",
                      label: "Convergence",
                      count: tierCounts.convergence,
                      dot: "bg-violet-400",
                    },
                  ] as const
                ).map((item) => {
                  const active = tierFilter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTierFilter(item.id)}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        active
                          ? "border-emerald-400/45 bg-emerald-500/15 text-fg"
                          : "border-tint/[0.08] bg-canvas/70 text-fg-muted hover:text-fg"
                      }`}
                    >
                      {item.dot ? <span className={`h-1.5 w-1.5 rounded-full ${item.dot}`} /> : null}
                      <span>{item.label}</span>
                      <span className="font-mono-num text-[10px] opacity-75">{item.count}</span>
                    </button>
                  );
                })}
              </div>

              {/* Sort selector */}
              <label className="sr-only" htmlFor="search-sort">
                Sort matches
              </label>
              <select
                id="search-sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortBy)}
                className="cursor-pointer rounded-xl border border-tint/[0.1] bg-canvas/85 px-2.5 py-1.5 text-xs font-medium text-fg focus:border-emerald-500/50 focus:outline-none"
              >
                <option value="best">Sort: Best match</option>
                <option value="soonest">Sort: Soonest</option>
                <option value="cheapest">Sort: Lowest cost</option>
                <option value="seats">Sort: Most seats</option>
              </select>

              {/* View switcher: Split | List | Map */}
              <div
                role="group"
                aria-label="Layout view"
                className="inline-flex items-center rounded-xl border border-tint/[0.1] bg-canvas/85 p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={view === "split"}
                  onClick={() => setViewMode("split")}
                  className={`hidden cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors lg:inline-flex ${
                    view === "split"
                      ? "bg-emerald-500/20 text-accent-soft"
                      : "text-fg-muted hover:text-fg"
                  }`}
                >
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m-4.5 0h15a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5h-15A1.5 1.5 0 003 6v12a1.5 1.5 0 001.5 1.5z" />
                  </svg>
                  Split
                </button>
                <button
                  type="button"
                  aria-pressed={view === "list"}
                  onClick={() => setViewMode("list")}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                    view === "list"
                      ? "bg-emerald-500/20 text-accent-soft"
                      : "text-fg-muted hover:text-fg"
                  }`}
                >
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
                  </svg>
                  List
                </button>
                <button
                  type="button"
                  aria-pressed={view === "map"}
                  onClick={() => setViewMode("map")}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                    view === "map"
                      ? "bg-emerald-500/20 text-accent-soft"
                      : "text-fg-muted hover:text-fg"
                  }`}
                >
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 6.75V15m6-6v8.25m.503 3.498l4.875-2.437c.381-.19.622-.58.622-1.006V4.82c0-.836-.88-1.38-1.628-1.006l-3.869 1.934c-.317.159-.69.159-1.006 0L9.503 3.252a1.125 1.125 0 00-1.006 0L3.622 5.689C3.24 5.88 3 6.27 3 6.695V19.18c0 .836.88 1.38 1.628 1.006l3.869-1.934c.317-.159.69-.159 1.006 0l4.994 2.497c.317.158.69.158 1.006 0z" />
                  </svg>
                  Map
                </button>
              </div>
            </div>
          </div>
        </div>

      {/* 3. Main Content Area (Split / List / Map) */}
      {view === "list" ? (
        <div className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {renderResultsContent(false)}

          {nextCursor ? (
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={() => void handleLoadMore()}
                disabled={loadingMore}
                className="cursor-pointer rounded-xl border border-tint/[0.1] bg-raised px-6 py-2.5 text-xs font-semibold text-fg transition-colors hover:border-emerald-500/40 disabled:opacity-60"
              >
                {loadingMore ? "Loading more…" : `Load more (${matches.length} of ${totalMatches})`}
              </button>
            </div>
          ) : null}

          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-tint/[0.08] bg-surface/80 p-4">
            <div>
              <p className="text-sm font-semibold text-fg">Don&apos;t see your exact timing?</p>
              <p className="text-xs text-fg-muted">
                Publish your route live on the radar and let co-travelers join along the way.
              </p>
            </div>
            <button
              type="button"
              onClick={openHostDialog}
              className="cursor-pointer rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-[#04120c] transition-colors hover:bg-emerald-400"
            >
              + Host This Route
            </button>
          </div>
        </div>
      ) : (
        /* Split View & Full Map View share one mounted SearchResultsMap so switching is instant */
        <div className="flex w-full flex-1 flex-col lg:min-h-0 lg:flex-row lg:overflow-hidden">
          {/* Left: Scrollable results pane (hidden in Full Map mode) */}
          {view === "split" ? (
            <div className="flex w-full flex-col lg:w-[48%] lg:min-w-[480px] lg:border-r lg:border-tint/[0.08] xl:w-[44%]">
              <div className="flex-1 space-y-5 px-4 py-5 sm:px-6 lg:overflow-y-auto lg:px-8">
                {renderResultsContent(true)}

                {nextCursor ? (
                  <button
                    type="button"
                    onClick={() => void handleLoadMore()}
                    disabled={loadingMore}
                    className="w-full cursor-pointer rounded-xl border border-tint/[0.1] bg-raised py-2.5 text-xs font-semibold text-fg transition-colors hover:border-emerald-500/40 disabled:opacity-60"
                  >
                    {loadingMore
                      ? "Loading more…"
                      : `Load more (${matches.length} of ${totalMatches})`}
                  </button>
                ) : null}
              </div>

              {/* Sticky bottom Host CTA inside left pane */}
              <div className="flex items-center justify-between gap-3 border-t border-tint/[0.07] bg-canvas/90 px-4 py-3 sm:px-6 lg:px-8">
                <span className="text-xs text-fg-muted">Don&apos;t see your exact timing?</span>
                <button
                  type="button"
                  onClick={openHostDialog}
                  className="cursor-pointer rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-[#04120c] transition-colors hover:bg-emerald-400"
                >
                  + Host This Route
                </button>
              </div>
            </div>
          ) : null}

          {/* Right / Full: Live route map pane with explicit absolute inset-0 sizing */}
          <div
            className={`relative flex-1 ${
              view === "map"
                ? "block min-h-[calc(100dvh-11rem)] w-full lg:min-h-0"
                : "hidden lg:block"
            }`}
          >
            <div className="absolute inset-0">
              <SearchResultsMap
                matches={visibleMatches}
                highlightedTripId={hoveredTripId}
                selectedTripId={mapSelectedTripId}
                onHoverTrip={setHoveredTripId}
                onClickTrip={handleMapClickTrip}
                topRightAction={
                  view === "map" ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setViewMode("split")}
                        className="hidden cursor-pointer items-center gap-1.5 rounded-xl border border-tint/[0.12] bg-canvas/90 px-3 py-1.5 text-xs font-semibold text-fg shadow-lg backdrop-blur-md transition-colors hover:border-emerald-500/45 lg:inline-flex"
                      >
                        Split view
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode("list")}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-tint/[0.12] bg-canvas/90 px-3 py-1.5 text-xs font-semibold text-fg shadow-lg backdrop-blur-md transition-colors hover:border-emerald-500/45"
                      >
                        Show list ({visibleMatches.length})
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setViewMode("map")}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-tint/[0.12] bg-canvas/90 px-3 py-1.5 text-xs font-semibold text-fg shadow-lg backdrop-blur-md transition-colors hover:border-emerald-500/45"
                    >
                      Expand map ↗
                    </button>
                  )
                }
              />
            </div>

            {/* Floating trip card when a route is clicked in Full Map mode */}
            {view === "map" && mapSelectedMatch ? (
              <div className="absolute right-4 bottom-4 left-4 z-20 mx-auto max-w-md rounded-2xl border border-tint/[0.12] bg-surface/95 p-4 shadow-2xl backdrop-blur-xl sm:right-4 sm:left-auto">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-display text-sm font-bold text-fg">
                      {mapSelectedMatch.origin.name} → {mapSelectedMatch.destination.name}
                    </p>
                    <p className="mt-0.5 text-xs text-fg-muted">
                      {mapSelectedMatch.host.name} ·{" "}
                      {formatShortDate(mapSelectedMatch.departure_date)} –{" "}
                      {formatShortDate(mapSelectedMatch.end_date)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close preview"
                    onClick={() => setMapSelectedTripId(null)}
                    className="cursor-pointer rounded-lg p-1 text-fg-muted hover:bg-tint/[0.08] hover:text-fg"
                  >
                    ✕
                  </button>
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <div className="text-xs">
                    <span className="font-mono-num font-bold text-accent-soft">
                      {formatMinorUnits(
                        mapSelectedMatch.cost_per_seat_minor,
                        mapSelectedMatch.currency
                      )}
                    </span>
                    <span className="ml-2 text-fg-secondary">
                      {mapSelectedMatch.seats_available}/{mapSelectedMatch.open_seats} seats left
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetailTripId(mapSelectedMatch.id)}
                    className="cursor-pointer rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-[#04120c] transition-colors hover:bg-emerald-400"
                  >
                    View trip →
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
      </main>

      {/* Calendar Popover */}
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

      {/* Trip Detail Modal */}
      <TripDetailModal tripId={detailTripId} onClose={() => setDetailTripId(null)} />

      {/* Host Route & Auth dialogs */}
      <HostRouteDialog
        open={hostOpen}
        onClose={() => setHostOpen(false)}
        onPublished={(trip: Trip) => {
          setHostOpen(false);
          setToast(`Live on the radar: ${trip.origin.name} → ${trip.destination.name}`);
          setRefreshNonce((n) => n + 1);
        }}
        onUnauthorized={() => setLoginOpen(true)}
      />
      <LoginDialog open={loginOpen} onClose={() => setLoginOpen(false)} />
      <ToastBanner message={toast} />
    </div>
  );
}

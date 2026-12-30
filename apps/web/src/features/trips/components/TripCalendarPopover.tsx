"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { TRIP_PUBLISHED_EVENT, getSearchCalendar } from "../api";
import { formatShortDate } from "../lib/tripDates";
import type { CalendarDay, MatchType } from "../types";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const POPOVER_MAX_WIDTH = 420;
const EDGE_GAP = 12;
const HEADER_CLEARANCE = 72; // sticky SiteHeader (64px) + 8px breathing room

const TIER_BADGE: Record<MatchType, { pill: string; dot: string; text: string }> = {
  exact: {
    pill: "border-emerald-500/35 bg-emerald-500/15 text-accent-soft",
    dot: "bg-emerald-400",
    text: "text-accent-soft",
  },
  overlap: {
    pill: "border-amber-500/35 bg-amber-500/15 text-warning",
    dot: "bg-amber-400",
    text: "text-warning",
  },
  convergence: {
    pill: "border-violet-500/35 bg-violet-500/15 text-highlight",
    dot: "bg-violet-400",
    text: "text-highlight",
  },
};

function toIsoDate(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

interface TodayInfo {
  year: number;
  month: number;
  iso: string;
}

interface Coords {
  top: number;
  left: number;
  maxHeight: number;
}

interface TripCalendarPopoverProps {
  open: boolean;
  selectedDate: string | null;
  routeContext: string;
  originId?: string | null;
  destinationId?: string | null;
  anchorRef?: RefObject<HTMLElement | null>;
  onSelectDate: (iso: string | null) => void;
  onClose: () => void;
}

/**
 * POC Google Flights-style "When" calendar popover backed by `search_day_counts`
 * (`GET /v1/trips/calendar`). Shows live traveler counts per day and highlights
 * the month's peak day. Uses fixed positioning clamped inside the viewport so it
 * is never clipped by hero bounds or painted over by sections below.
 */
export function TripCalendarPopover({
  open,
  selectedDate,
  routeContext,
  originId = null,
  destinationId = null,
  anchorRef,
  onSelectDate,
  onClose,
}: TripCalendarPopoverProps) {
  // Defer `new Date()` to an effect so Next.js Cache Components never reads
  // the current time during prerender.
  const [today, setToday] = useState<TodayInfo | null>(null);
  const [cursor, setCursor] = useState<{ year: number; month: number } | null>(null);
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);
  const [coords, setCoords] = useState<Coords | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [calendarData, setCalendarData] = useState<{
    key: string;
    daysByDate: Record<string, CalendarDay>;
  }>({ key: "", daysByDate: {} });
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      const now = new Date();
      const info = {
        year: now.getFullYear(),
        month: now.getMonth(),
        iso: toIsoDate(now.getFullYear(), now.getMonth(), now.getDate()),
      };
      setToday(info);
      setCursor((prev) => prev ?? { year: info.year, month: info.month });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  // Refresh counts immediately when a trip is published or the tab regains focus.
  useEffect(() => {
    const refresh = () => setRefreshNonce((n) => n + 1);
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener(TRIP_PUBLISHED_EVENT, refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener(TRIP_PUBLISHED_EVENT, refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const monthFrom = cursor ? toIsoDate(cursor.year, cursor.month, 1) : "";
  const monthDaysCount = cursor
    ? new Date(Date.UTC(cursor.year, cursor.month + 1, 0)).getUTCDate()
    : 0;
  const monthTo = cursor ? toIsoDate(cursor.year, cursor.month, monthDaysCount) : "";
  const fetchKey = cursor
    ? `${originId ?? ""}|${destinationId ?? ""}|${monthFrom}|${monthTo}#${refreshNonce}`
    : "";

  // Fetch live pre-aggregated counts for the visible month from `search_day_counts`.
  useEffect(() => {
    if (!open || !cursor || !fetchKey) return;

    const controller = new AbortController();
    getSearchCalendar(
      {
        origin: originId || undefined,
        destination: destinationId || undefined,
        from: monthFrom,
        to: monthTo,
      },
      controller.signal
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        const map: Record<string, CalendarDay> = {};
        for (const day of res.days) {
          map[day.date] = day;
        }
        setCalendarData({ key: fetchKey, daysByDate: map });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setCalendarData({ key: fetchKey, daysByDate: {} });
      });
    return () => controller.abort();
  }, [open, cursor, fetchKey, originId, destinationId, monthFrom, monthTo]);

  // Keep the popover cleanly inside the viewport on desktop and mobile.
  useEffect(() => {
    if (!open || !today || !cursor) return;

    const place = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(POPOVER_MAX_WIDTH, vw - EDGE_GAP * 2);
      const popHeight = popoverRef.current?.offsetHeight ?? 480;
      const maxHeight = Math.max(280, vh - HEADER_CLEARANCE - EDGE_GAP);

      if (vw < 640 || !anchorRef?.current) {
        const left = Math.max(EDGE_GAP, (vw - width) / 2);
        const top = Math.max(HEADER_CLEARANCE, vh - Math.min(popHeight, maxHeight) - EDGE_GAP);
        setCoords({ top, left, maxHeight });
        return;
      }

      const rect = anchorRef.current.getBoundingClientRect();
      const left = Math.max(EDGE_GAP, Math.min(rect.left, vw - width - EDGE_GAP));

      const spaceBelow = vh - rect.bottom - EDGE_GAP;
      const spaceAbove = rect.top - HEADER_CLEARANCE;
      const effHeight = Math.min(popHeight, maxHeight);

      let top: number;
      if (spaceBelow >= effHeight) {
        top = rect.bottom + 8;
      } else if (spaceAbove >= effHeight) {
        top = rect.top - effHeight - 8;
      } else {
        // Clamp into the visible viewport below the sticky header.
        top = Math.max(HEADER_CLEARANCE, vh - effHeight - EDGE_GAP);
      }
      setCoords({ top, left, maxHeight });
    };

    const raf = window.requestAnimationFrame(place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, today, cursor, anchorRef, calendarData.key]);

  // Close on Escape and return focus to the trigger button.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      onClose();
      anchorRef?.current?.querySelector("button")?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, anchorRef]);

  if (!open || !today || !cursor) return null;

  const todayIso = today.iso;
  const isCurrentMonth = cursor.year === today.year && cursor.month === today.month;
  const daysByDate = calendarData.key === fetchKey ? calendarData.daysByDate : {};

  const monthTitle = new Date(Date.UTC(cursor.year, cursor.month, 1)).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  const firstWeekday = new Date(Date.UTC(cursor.year, cursor.month, 1)).getUTCDay();
  const daysInMonth = monthDaysCount;

  // Find the upcoming day in this month with the highest live traveler count.
  let maxTravelers = 0;
  let peakIso: string | null = null;
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = toIsoDate(cursor.year, cursor.month, d);
    if (iso < todayIso) continue;
    const count = daysByDate[iso]?.travelers ?? 0;
    if (count > maxTravelers) {
      maxTravelers = count;
      peakIso = iso;
    }
  }

  const moveMonth = (delta: number) => {
    setCursor((prev) => {
      if (!prev) return prev;
      const next = new Date(Date.UTC(prev.year, prev.month + delta, 1));
      return { year: next.getUTCFullYear(), month: next.getUTCMonth() };
    });
  };

  const closeAndReturnFocus = () => {
    onClose();
    anchorRef?.current?.querySelector("button")?.focus();
  };

  const activeStripDate = hoveredDate ?? selectedDate;
  const activeDay = activeStripDate ? daysByDate[activeStripDate] : undefined;

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="Choose travel date"
      data-calendar-popover
      onClick={(e) => e.stopPropagation()}
      style={
        coords
          ? { top: coords.top, left: coords.left, maxHeight: coords.maxHeight }
          : { opacity: 0, pointerEvents: "none" }
      }
      className="fixed z-50 w-[calc(100vw-1.5rem)] max-w-[420px] overflow-y-auto rounded-2xl border border-tint/[0.12] bg-surface/95 p-4 text-fg-soft shadow-2xl shadow-black/75 backdrop-blur-2xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-tint/[0.08] pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-base font-bold text-fg">{monthTitle}</h3>
            <span className="truncate rounded-full border border-tint/[0.08] bg-tint/[0.06] px-2 py-0.5 text-[10px] font-semibold text-fg-secondary">
              {routeContext}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-fg-muted">
            Numbers show live travelers moving on each date
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={isCurrentMonth}
            onClick={() => moveMonth(-1)}
            aria-label="Previous month"
            className="cursor-pointer rounded-lg border border-tint/[0.08] bg-tint/[0.05] p-1.5 text-fg-secondary transition-colors hover:bg-tint/[0.12] hover:text-fg disabled:pointer-events-none disabled:opacity-30"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => moveMonth(1)}
            aria-label="Next month"
            className="cursor-pointer rounded-lg border border-tint/[0.08] bg-tint/[0.05] p-1.5 text-fg-secondary transition-colors hover:bg-tint/[0.12] hover:text-fg"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
            </svg>
          </button>
        </div>
      </div>

      {/* Tier legend */}
      <div className="flex items-center justify-between py-2.5 text-[10px] text-fg-muted">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-400" /> Exact
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-400" /> Overlap
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-violet-400" /> Destination
          </span>
        </div>
        <span className="font-semibold text-accent-soft">★ Peak day</span>
      </div>

      {/* Weekday header */}
      <div className="mb-1.5 grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
        {WEEKDAYS.map((d) => (
          <div key={d}>{d}</div>
        ))}
      </div>

      {/* Days grid */}
      <div className="grid grid-cols-7 gap-1.5">
        {Array.from({ length: firstWeekday }).map((_, i) => (
          <div key={`pad-${i}`} className="h-12" />
        ))}
        {Array.from({ length: daysInMonth }).map((_, idx) => {
          const day = idx + 1;
          const iso = toIsoDate(cursor.year, cursor.month, day);
          const isPast = iso < todayIso;
          const isToday = iso === todayIso;
          const isSelected = iso === selectedDate;
          const stats = !isPast ? daysByDate[iso] : undefined;
          const travelers = stats?.travelers ?? 0;
          const isPeak = iso === peakIso && maxTravelers > 0;
          const badge = stats ? TIER_BADGE[stats.primary_tier] : null;
          const fullLabel = new Date(Date.UTC(cursor.year, cursor.month, day)).toLocaleDateString(undefined, {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
            timeZone: "UTC",
          });
          const ariaLabel =
            travelers > 0
              ? `${fullLabel}, ${travelers} ${travelers === 1 ? "traveler" : "travelers"}`
              : fullLabel;

          return (
            <button
              key={iso}
              type="button"
              disabled={isPast}
              aria-label={ariaLabel}
              aria-pressed={isSelected}
              onMouseEnter={() => !isPast && setHoveredDate(iso)}
              onMouseLeave={() => setHoveredDate(null)}
              onClick={() => {
                onSelectDate(isSelected ? null : iso);
                closeAndReturnFocus();
              }}
              className={`relative flex h-12 cursor-pointer flex-col items-center justify-center rounded-xl border transition-all select-none disabled:cursor-not-allowed disabled:opacity-25 ${
                isSelected
                  ? "border-emerald-400 bg-emerald-500/25 text-fg shadow-[0_0_12px_rgba(16,185,129,0.35)]"
                  : isPeak
                    ? "border-emerald-500/40 bg-emerald-500/[0.08] text-fg hover:border-emerald-400"
                    : isToday
                      ? "border-emerald-500/50 bg-tint/[0.06] text-accent-soft hover:bg-emerald-500/15"
                      : travelers > 0
                        ? "border-tint/[0.08] bg-tint/[0.04] text-fg hover:border-tint/[0.2] hover:bg-tint/[0.09]"
                        : "border-transparent bg-transparent text-fg-muted hover:bg-tint/[0.06] hover:text-fg"
              }`}
            >
              {isPeak ? (
                <span className="absolute -top-1.5 right-1 rounded bg-emerald-500 px-1 text-[8px] font-extrabold uppercase leading-tight tracking-tight text-[#04120c]">
                  Peak
                </span>
              ) : null}
              <span className="text-xs font-semibold leading-none">{day}</span>
              {travelers > 0 && badge ? (
                <span
                  className={`mt-0.5 inline-flex items-center gap-1 rounded-full border px-1.5 py-[1px] text-[9px] font-bold leading-none ${badge.pill}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} aria-hidden />
                  {travelers}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Live hover strip */}
      <div className="mt-3 flex min-h-[42px] items-center justify-between gap-2 rounded-xl border border-tint/[0.07] bg-canvas px-3 py-2 text-xs">
        {activeStripDate ? (
          activeDay && activeDay.travelers > 0 ? (
            <>
              <span className="min-w-0 truncate text-fg-soft">
                <strong className={TIER_BADGE[activeDay.primary_tier].text}>
                  {activeDay.travelers} {activeDay.travelers === 1 ? "traveler" : "travelers"}
                </strong>{" "}
                on <strong className="text-fg">{formatShortDate(activeStripDate)}</strong>
              </span>
              <span className="shrink-0 font-mono-num text-[11px] text-fg-muted">
                {activeDay.seats} {activeDay.seats === 1 ? "seat" : "seats"} · {activeDay.trips}{" "}
                {activeDay.trips === 1 ? "trip" : "trips"}
              </span>
            </>
          ) : (
            <span className="text-fg-muted">
              No bookable trips on <strong className="text-fg-soft">{formatShortDate(activeStripDate)}</strong>
            </span>
          )
        ) : (
          <span className="text-fg-muted">Hover any date to preview live travelers and open seats.</span>
        )}
      </div>

      {/* Footer */}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-tint/[0.08] pt-3">
        <div className="inline-flex items-center rounded-xl border border-tint/[0.07] bg-canvas p-1 text-[11px] font-semibold">
          <button
            type="button"
            aria-pressed={!selectedDate}
            onClick={() => {
              onSelectDate(null);
            }}
            className={`cursor-pointer rounded-lg px-2.5 py-1 transition-all ${
              !selectedDate ? "bg-emerald-500/20 text-accent-soft" : "text-fg-muted hover:text-fg"
            }`}
          >
            Any date
          </button>
          <button
            type="button"
            aria-pressed={Boolean(selectedDate)}
            onClick={() => {
              if (!selectedDate) onSelectDate(todayIso);
            }}
            className={`cursor-pointer rounded-lg px-2.5 py-1 transition-all ${
              selectedDate ? "bg-emerald-500/20 text-accent-soft" : "text-fg-muted hover:text-fg"
            }`}
          >
            Exact date
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            onSelectDate(null);
            closeAndReturnFocus();
          }}
          className="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium text-fg-muted transition-colors hover:bg-tint/[0.06] hover:text-fg"
        >
          Clear / Any Date
        </button>
      </div>
    </div>
  );
}

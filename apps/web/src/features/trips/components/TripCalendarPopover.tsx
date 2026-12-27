"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { formatShortDate } from "../lib/tripDates";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const POPOVER_MAX_WIDTH = 390;
const EDGE_GAP = 12;
const HEADER_CLEARANCE = 72; // sticky SiteHeader (64px) + 8px breathing room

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
  anchorRef?: RefObject<HTMLElement | null>;
  onSelectDate: (iso: string | null) => void;
  onClose: () => void;
}

/**
 * POC Google Flights-style "When" calendar popover.
 * Selecting a date matches that exact date; clearing searches all upcoming dates ("Any date").
 * Uses fixed positioning clamped inside the viewport so it is never clipped by hero bounds
 * or painted over by sections below.
 */
export function TripCalendarPopover({
  open,
  selectedDate,
  routeContext,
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

  // Keep the popover cleanly inside the viewport on desktop and mobile.
  useEffect(() => {
    if (!open || !today || !cursor) return;

    const place = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(POPOVER_MAX_WIDTH, vw - EDGE_GAP * 2);
      const popHeight = popoverRef.current?.offsetHeight ?? 440;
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
  }, [open, today, cursor, anchorRef]);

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

  const monthTitle = new Date(Date.UTC(cursor.year, cursor.month, 1)).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  const firstWeekday = new Date(Date.UTC(cursor.year, cursor.month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(cursor.year, cursor.month + 1, 0)).getUTCDate();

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
      className="fixed z-50 w-[calc(100vw-1.5rem)] max-w-[390px] overflow-y-auto rounded-2xl border border-white/[0.12] bg-[#0a101d]/95 p-4 text-slate-200 shadow-2xl shadow-black/75 backdrop-blur-2xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-base font-bold text-white">{monthTitle}</h3>
            <span className="truncate rounded-full border border-white/[0.08] bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-slate-300">
              {routeContext}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Pick an exact date or leave empty for any upcoming date
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={isCurrentMonth}
            onClick={() => moveMonth(-1)}
            aria-label="Previous month"
            className="cursor-pointer rounded-lg border border-white/[0.08] bg-white/[0.05] p-1.5 text-slate-300 transition-colors hover:bg-white/[0.12] hover:text-white disabled:pointer-events-none disabled:opacity-30"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => moveMonth(1)}
            aria-label="Next month"
            className="cursor-pointer rounded-lg border border-white/[0.08] bg-white/[0.05] p-1.5 text-slate-300 transition-colors hover:bg-white/[0.12] hover:text-white"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
            </svg>
          </button>
        </div>
      </div>

      {/* Tier legend */}
      <div className="flex items-center justify-between py-2.5 text-[10px] text-slate-400">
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
        <span className="font-semibold text-emerald-300">Exact match</span>
      </div>

      {/* Weekday header */}
      <div className="mb-1.5 grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase tracking-wider text-slate-500">
        {WEEKDAYS.map((d) => (
          <div key={d}>{d}</div>
        ))}
      </div>

      {/* Days grid */}
      <div className="grid grid-cols-7 gap-1.5">
        {Array.from({ length: firstWeekday }).map((_, i) => (
          <div key={`pad-${i}`} />
        ))}
        {Array.from({ length: daysInMonth }).map((_, idx) => {
          const day = idx + 1;
          const iso = toIsoDate(cursor.year, cursor.month, day);
          const isPast = iso < todayIso;
          const isToday = iso === todayIso;
          const isSelected = iso === selectedDate;
          const fullLabel = new Date(Date.UTC(cursor.year, cursor.month, day)).toLocaleDateString(undefined, {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
            timeZone: "UTC",
          });
          return (
            <button
              key={iso}
              type="button"
              disabled={isPast}
              aria-label={fullLabel}
              aria-pressed={isSelected}
              onMouseEnter={() => !isPast && setHoveredDate(iso)}
              onMouseLeave={() => setHoveredDate(null)}
              onClick={() => {
                onSelectDate(isSelected ? null : iso);
                closeAndReturnFocus();
              }}
              className={`flex h-9 cursor-pointer items-center justify-center rounded-xl border text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-25 ${
                isSelected
                  ? "border-emerald-400 bg-emerald-500/25 text-white shadow-[0_0_12px_rgba(16,185,129,0.35)]"
                  : isToday
                    ? "border-emerald-500/50 bg-white/[0.06] text-emerald-300 hover:bg-emerald-500/15"
                    : "border-white/[0.06] bg-white/[0.03] text-slate-200 hover:border-emerald-500/40 hover:bg-white/[0.08]"
              }`}
            >
              {day}
            </button>
          );
        })}
      </div>

      {/* Live hover strip */}
      <div className="mt-3 flex min-h-[38px] items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#070B14] px-3 py-2 text-xs">
        {hoveredDate ? (
          <span className="text-slate-200">
            Match exact date <strong className="text-emerald-300">{formatShortDate(hoveredDate)}</strong>
          </span>
        ) : selectedDate ? (
          <span className="text-slate-200">
            Selected: <strong className="text-emerald-300">{formatShortDate(selectedDate)}</strong> (exact match)
          </span>
        ) : (
          <span className="text-slate-400">Any upcoming date will be matched.</span>
        )}
      </div>

      {/* Footer */}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.08] pt-3">
        <div className="inline-flex items-center rounded-xl border border-white/[0.07] bg-[#070B14] p-1 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => {
              onSelectDate(null);
              closeAndReturnFocus();
            }}
            className={`cursor-pointer rounded-lg px-2.5 py-1 transition-all ${
              !selectedDate ? "bg-emerald-500/20 text-emerald-300" : "text-slate-400 hover:text-white"
            }`}
          >
            Any date
          </button>
          <button
            type="button"
            onClick={() => {
              if (!selectedDate) onSelectDate(todayIso);
              closeAndReturnFocus();
            }}
            className={`cursor-pointer rounded-lg px-2.5 py-1 transition-all ${
              selectedDate ? "bg-emerald-500/20 text-emerald-300" : "text-slate-400 hover:text-white"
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
          className="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
        >
          Clear / Any Date
        </button>
      </div>
    </div>
  );
}

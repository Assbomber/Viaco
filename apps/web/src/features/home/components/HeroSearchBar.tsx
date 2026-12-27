"use client";

import type { FormEvent, RefObject } from "react";
import { SearchCityInput } from "@/features/trips/components/SearchCityInput";
import { formatShortDate } from "@/features/trips/lib/tripDates";
import type { City } from "@/features/trips/types";

export type PocMode = "both" | "origin" | "destination";

export interface FieldValue {
  text: string;
  cityId: string | null;
}

export interface QuickPill {
  from?: { id: string; name: string };
  to?: { id: string; name: string };
  amber?: boolean;
}

const MODE_LABELS: Record<PocMode, string> = {
  both: "Origin & Destination",
  origin: "Origin only",
  destination: "Destination only",
};

const QUICK_TESTS: Record<PocMode, QuickPill[]> = {
  both: [
    { from: { id: "bengaluru", name: "Bengaluru" }, to: { id: "goa", name: "Goa" } },
    { from: { id: "delhi", name: "Delhi" }, to: { id: "mumbai", name: "Mumbai" }, amber: true },
    { from: { id: "bengaluru", name: "Bengaluru" }, to: { id: "leh", name: "Leh" } },
  ],
  origin: [
    { from: { id: "delhi", name: "Delhi" } },
    { from: { id: "bengaluru", name: "Bengaluru" } },
    { from: { id: "mumbai", name: "Mumbai" }, amber: true },
  ],
  destination: [
    { to: { id: "goa", name: "Goa" } },
    { to: { id: "mumbai", name: "Mumbai" }, amber: true },
    { to: { id: "leh", name: "Leh" } },
  ],
};

interface HeroSearchBarProps {
  mode: PocMode;
  fromId: string;
  toId: string;
  from: FieldValue;
  to: FieldValue;
  selectedDate: string | null;
  calendarOpen: boolean;
  calendarWrapRef: RefObject<HTMLDivElement | null>;
  inlineError: string | null;
  onModeChange: (mode: PocMode) => void;
  onFromTextChange: (text: string) => void;
  onFromSelectCity: (city: City) => void;
  onFromClearCity: () => void;
  onToTextChange: (text: string) => void;
  onToSelectCity: (city: City) => void;
  onToClearCity: () => void;
  onSwap: () => void;
  onToggleCalendar: () => void;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onQuickPill: (pill: QuickPill) => void;
}

/**
 * Segmented mode tabs + single-row glassmorphic search bar + quick-test pills.
 */
export function HeroSearchBar({
  mode,
  fromId,
  toId,
  from,
  to,
  selectedDate,
  calendarOpen,
  calendarWrapRef,
  inlineError,
  onModeChange,
  onFromTextChange,
  onFromSelectCity,
  onFromClearCity,
  onToTextChange,
  onToSelectCity,
  onToClearCity,
  onSwap,
  onToggleCalendar,
  onSubmit,
  onQuickPill,
}: HeroSearchBarProps) {
  const showFrom = mode !== "destination";
  const showTo = mode !== "origin";
  const isBoth = mode === "both";

  return (
    <div className="mt-5 w-full">
      {/* 1. Segmented Search Mode Tabs (centered above bar, fits narrow mobile screens) */}
      <div className="mb-3 flex justify-center">
        <div
          role="tablist"
          aria-label="Search mode"
          className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-[10px] border border-tint/[0.08] bg-canvas/70 p-1 backdrop-blur-md"
        >
          {(["both", "origin", "destination"] as const).map((opt) => {
            const active = mode === opt;
            return (
              <button
                key={opt}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onModeChange(opt)}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[7px] px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors sm:px-3 sm:text-xs ${
                  active
                    ? "bg-tint/[0.09] text-fg"
                    : "text-fg/55 hover:bg-tint/[0.04] hover:text-fg/90"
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
      </div>

      {/* 2. Single-Row Symmetrical Glassmorphic Search Bar */}
      <form
        onSubmit={onSubmit}
        role="search"
        className="relative flex flex-col rounded-[18px] border border-tint/[0.11] bg-surface/80 text-left shadow-[var(--glass-shadow)] backdrop-blur-[18px] lg:flex-row lg:items-stretch"
      >
        {/* FROM segment */}
        {showFrom ? (
          <div
            className={`relative min-w-0 rounded-t-[17px] px-4 py-3 transition-colors focus-within:bg-tint/[0.035] lg:flex lg:flex-col lg:justify-center lg:rounded-l-[17px] lg:rounded-tr-none ${
              isBoth ? "lg:flex-1 lg:pr-5" : "lg:flex-[2]"
            }`}
          >
            <SearchCityInput
              id={fromId}
              label={mode === "origin" ? "Where from?" : "From"}
              placeholder={mode === "origin" ? "Enter origin city" : "Any origin"}
              text={from.text}
              onTextChange={onFromTextChange}
              onSelectCity={onFromSelectCity}
              onClearCity={onFromClearCity}
              variant="bar"
              dropdownDirection="up"
            />
          </div>
        ) : null}

        {/* TO segment (owns divider + overlapping circular Swap button) */}
        {showTo ? (
          <div
            className={`relative min-w-0 px-4 py-3 transition-colors focus-within:bg-tint/[0.035] lg:flex lg:flex-col lg:justify-center ${
              isBoth
                ? "border-t border-tint/[0.08] lg:flex-1 lg:border-t-0 lg:border-l lg:pl-6"
                : "rounded-t-[17px] lg:flex-[2] lg:rounded-l-[17px] lg:rounded-tr-none"
            }`}
          >
            {isBoth ? (
              <button
                type="button"
                onClick={onSwap}
                title="Swap From and To"
                aria-label="Swap From and To"
                className="absolute -top-4 right-4 z-10 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-tint/[0.12] bg-raised text-fg-secondary shadow-lg shadow-black/40 transition-all hover:border-emerald-500/50 hover:text-accent-soft active:rotate-180 lg:top-1/2 lg:right-auto lg:-left-4 lg:-translate-y-1/2"
              >
                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
                </svg>
              </button>
            ) : null}
            <SearchCityInput
              id={toId}
              label={mode === "destination" ? "Where to?" : "To"}
              placeholder={mode === "destination" ? "Enter destination city" : "Any destination"}
              text={to.text}
              onTextChange={onToTextChange}
              onSelectCity={onToSelectCity}
              onClearCity={onToClearCity}
              variant="bar"
              dropdownDirection="up"
            />
          </div>
        ) : null}

        {/* WHEN segment */}
        <div
          ref={calendarWrapRef}
          className="relative min-w-0 border-t border-tint/[0.08] px-4 py-3 transition-colors focus-within:bg-tint/[0.035] lg:flex lg:w-[172px] lg:shrink-0 lg:flex-col lg:justify-center lg:border-t-0 lg:border-l"
        >
          <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-muted/90">
            When
          </span>
          <button
            type="button"
            aria-expanded={calendarOpen}
            aria-haspopup="dialog"
            onClick={onToggleCalendar}
            className="flex w-full cursor-pointer items-center justify-between gap-2 text-left transition-colors focus-visible:outline-none"
          >
            <span className="flex min-w-0 items-center gap-2">
              <svg className="h-4 w-4 shrink-0 text-accent/80" fill="none" stroke="currentColor" strokeWidth={1.85} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
              </svg>
              <span className="truncate text-[15px] font-medium text-fg">
                {selectedDate ? formatShortDate(selectedDate) : "Any date"}
              </span>
            </span>
            {selectedDate ? (
              <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-accent-soft">
                Exact
              </span>
            ) : null}
          </button>
        </div>

        {/* Search CTA segment: concentric full-height button with even inset padding */}
        <div className="flex items-stretch border-t border-tint/[0.08] p-2 lg:shrink-0 lg:border-t-0 lg:pl-1">
          <button
            type="submit"
            className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] bg-gradient-to-r from-emerald-500 to-emerald-400 px-6 text-sm font-bold text-[#05130d] shadow-lg shadow-emerald-500/20 transition-all hover:brightness-110 active:scale-[0.98] lg:h-full lg:w-auto"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
            </svg>
            <span>Search</span>
          </button>
        </div>
      </form>

      {inlineError ? (
        <p role="alert" className="mt-2 text-center text-xs text-danger">
          {inlineError}
        </p>
      ) : null}

      {/* 3. Quick Test Row (centered lightweight ghost pills below the bar) */}
      <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2 text-xs">
        <span className="font-medium text-fg-subtle">
          {mode === "both"
            ? "Quick test:"
            : mode === "origin"
              ? "Quick test (origin):"
              : "Quick test (destination):"}
        </span>
        {QUICK_TESTS[mode].map((pill) => {
          const label =
            pill.from && pill.to
              ? `${pill.from.name} → ${pill.to.name}`
              : pill.from
                ? `From ${pill.from.name}`
                : `To ${pill.to?.name}`;
          return (
            <button
              key={label}
              type="button"
              onClick={() => onQuickPill(pill)}
              className={`cursor-pointer rounded-full border border-tint/[0.09] bg-canvas/55 px-3 py-1 text-xs font-medium text-fg-secondary backdrop-blur-sm transition-colors active:scale-95 ${
                pill.amber
                  ? "hover:border-amber-500/45 hover:bg-tint/[0.08] hover:text-warning"
                  : "hover:border-emerald-500/45 hover:bg-tint/[0.08] hover:text-accent-soft"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

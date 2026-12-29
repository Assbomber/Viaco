"use client";

import { useEffect, useId, useRef, useState } from "react";
import { searchCities } from "../api";
import type { City } from "../types";
import { cityPlace } from "./CityPicker";

const MIN_QUERY = 2;
const DEBOUNCE_MS = 200;

interface SearchCityInputProps {
  id: string;
  label: string;
  placeholder: string;
  text: string;
  onTextChange: (next: string) => void;
  onSelectCity: (city: City) => void;
  onClearCity: () => void;
  /** Visual variant: "bar" renders a borderless segment for the unified single-row search bar. */
  variant?: "default" | "bar";
  /** Optional extra padding (e.g. to leave room for the overlapping swap button). */
  segmentClassName?: string;
  /** Direction the autocomplete menu opens (use "up" when anchored near the bottom of the viewport). */
  dropdownDirection?: "down" | "up";
  /** Keep the label for screen readers only (compact toolbars). */
  hideLabel?: boolean;
  /** Extra classes for the input (default variant). */
  inputClassName?: string;
}

type Results =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; cities: City[] }
  | { status: "error" };

/**
 * Compact POC-styled glassmorphic city input backed by GET /v1/cities.
 * Keeps typed text and fires onSelectCity when the visitor chooses a match.
 */
export function SearchCityInput({
  id,
  label,
  placeholder,
  text,
  onTextChange,
  onSelectCity,
  onClearCity,
  variant = "default",
  segmentClassName = "",
  dropdownDirection = "down",
  hideLabel = false,
  inputClassName = "",
}: SearchCityInputProps) {
  const listId = useId();
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Results>({ status: "idle" });
  const [active, setActive] = useState(-1);
  const abortRef = useRef<AbortController | null>(null);

  const query = text.trim();
  const searching = editing && query.length >= MIN_QUERY;

  useEffect(() => {
    if (!searching) return;
    const timer = window.setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setResults({ status: "loading" });
      searchCities(query, controller.signal)
        .then((cities) => {
          setResults({ status: "done", cities });
          setActive(cities.length > 0 ? 0 : -1);
        })
        .catch(() => {
          if (!controller.signal.aborted) setResults({ status: "error" });
        });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query, searching]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const cities = searching && results.status === "done" ? results.cities : [];
  const expanded = open && searching;

  const choose = (city: City) => {
    onSelectCity(city);
    setEditing(false);
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case "ArrowDown":
      case "ArrowUp":
        if (cities.length === 0) return;
        e.preventDefault();
        setOpen(true);
        setActive((prev) => {
          const step = e.key === "ArrowDown" ? 1 : -1;
          return (prev + step + cities.length) % cities.length;
        });
        break;
      case "Enter":
        if (expanded && cities[active]) {
          e.preventDefault();
          choose(cities[active]);
        }
        break;
      case "Escape":
        if (expanded) {
          e.preventDefault();
          setOpen(false);
        }
        break;
    }
  };

  const isBar = variant === "bar";

  return (
    <div className={`relative ${isBar ? `flex flex-col justify-center ${segmentClassName}` : ""}`}>
      <label
        htmlFor={id}
        className={
          hideLabel
            ? "sr-only"
            : isBar
            ? "mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-muted/90"
            : "mb-0.5 ml-2 block text-[10px] font-semibold uppercase tracking-wider text-fg-muted"
        }
      >
        {label}
      </label>
      <div className={isBar ? "flex items-center gap-2" : ""}>
        {isBar ? (
          <svg
            aria-hidden
            className="h-4 w-4 shrink-0 text-accent/80"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.85}
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z"
            />
          </svg>
        ) : null}
        <input
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-activedescendant={expanded && cities[active] ? `${listId}-${active}` : undefined}
          value={text}
          placeholder={placeholder}
          onChange={(e) => {
            onTextChange(e.target.value);
            onClearCity();
            setEditing(true);
            setOpen(true);
            if (e.target.value.trim().length < MIN_QUERY) setResults({ status: "idle" });
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setEditing(false);
            setOpen(false);
          }}
          onKeyDown={onKeyDown}
          className={
            isBar
              ? "w-full min-w-0 bg-transparent p-0 text-[15px] font-medium text-fg placeholder-fg-subtle outline-none focus:outline-none focus-visible:outline-none"
              : `w-full rounded-xl border border-tint/[0.08] bg-tint/[0.04] px-3 py-2 text-sm text-fg placeholder-fg-subtle transition-colors outline-none hover:bg-tint/[0.07] focus:border-emerald-500/70 focus:bg-canvas/90 focus:outline-none focus-visible:outline-none ${inputClassName}`
          }
        />
      </div>

      {expanded ? (
        <div
          className={`absolute right-0 left-0 z-50 overflow-hidden rounded-xl border border-tint/[0.12] bg-surface/95 shadow-2xl shadow-black/60 backdrop-blur-xl ${
            dropdownDirection === "up"
              ? isBar
                ? "bottom-full mb-4 min-w-[230px]"
                : "bottom-full mb-2"
              : isBar
                ? "top-full mt-4 min-w-[230px]"
                : "top-full mt-2"
          }`}
        >
          <ul id={listId} role="listbox" aria-label="Matching cities" className="max-h-56 overflow-y-auto py-1">
            {cities.map((city, i) => (
              <li
                key={city.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(city);
                }}
                onMouseEnter={() => setActive(i)}
                className={`cursor-pointer px-3 py-2 text-xs transition-colors ${
                  i === active ? "bg-emerald-500/15 text-fg" : "text-fg-soft"
                }`}
              >
                <span className="font-semibold text-fg">{city.name}</span>
                <span className="text-fg-muted"> · {cityPlace(city)}</span>
              </li>
            ))}
          </ul>
          {results.status === "loading" && cities.length === 0 ? (
            <p className="px-3 py-2 text-xs text-fg-muted">Searching…</p>
          ) : results.status === "error" ? (
            <p role="alert" className="px-3 py-2 text-xs text-danger">
              Couldn&apos;t search cities.
            </p>
          ) : results.status === "done" && cities.length === 0 ? (
            <p className="px-3 py-2 text-xs text-fg-muted">No city matches &ldquo;{query}&rdquo;.</p>
          ) : null}
          <p className="border-t border-tint/[0.06] px-3 py-1 text-[10px] text-fg-subtle">
            City data © GeoNames (CC BY 4.0)
          </p>
        </div>
      ) : null}
    </div>
  );
}

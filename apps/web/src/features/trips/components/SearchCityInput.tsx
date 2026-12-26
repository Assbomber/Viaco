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
          isBar
            ? "mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400/90"
            : "mb-0.5 ml-2 block text-[10px] font-semibold uppercase tracking-wider text-slate-400"
        }
      >
        {label}
      </label>
      <div className={isBar ? "flex items-center gap-2" : ""}>
        {isBar ? (
          <svg
            aria-hidden
            className="h-4 w-4 shrink-0 text-emerald-400/80"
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
              ? "w-full min-w-0 bg-transparent p-0 text-[15px] font-medium text-white placeholder-white/35 outline-none focus:outline-none focus-visible:outline-none"
              : "w-full rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-sm text-white placeholder-slate-500 transition-colors outline-none hover:bg-white/[0.07] focus:border-emerald-500/70 focus:bg-slate-900/90 focus:outline-none focus-visible:outline-none"
          }
        />
      </div>

      {expanded ? (
        <div
          className={`absolute top-full right-0 left-0 z-50 overflow-hidden rounded-xl border border-white/[0.12] bg-[#0a101d]/95 shadow-2xl shadow-black/60 backdrop-blur-xl ${
            isBar ? "mt-4 min-w-[230px]" : "mt-2"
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
                  i === active ? "bg-emerald-500/15 text-white" : "text-slate-200"
                }`}
              >
                <span className="font-semibold text-white">{city.name}</span>
                <span className="text-slate-400"> · {cityPlace(city)}</span>
              </li>
            ))}
          </ul>
          {results.status === "loading" && cities.length === 0 ? (
            <p className="px-3 py-2 text-xs text-slate-400">Searching…</p>
          ) : results.status === "error" ? (
            <p role="alert" className="px-3 py-2 text-xs text-rose-300">
              Couldn&apos;t search cities.
            </p>
          ) : results.status === "done" && cities.length === 0 ? (
            <p className="px-3 py-2 text-xs text-slate-400">No city matches &ldquo;{query}&rdquo;.</p>
          ) : null}
          <p className="border-t border-white/[0.06] px-3 py-1 text-[10px] text-slate-500">
            City data © GeoNames (CC BY 4.0)
          </p>
        </div>
      ) : null}
    </div>
  );
}

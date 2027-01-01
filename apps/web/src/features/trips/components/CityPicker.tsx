"use client";

import { useEffect, useId, useRef, useState } from "react";
import { searchCities } from "../api";
import type { City } from "../types";
import { inputClass } from "./formParts";

/** Characters to type before searching: one letter matches too much to be useful. */
const MIN_QUERY = 2;
/** Pause after the last keystroke before searching. */
const DEBOUNCE_MS = 200;

type Results =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; cities: City[] }
  | { status: "error" };

interface CityPickerProps {
  id: string;
  value: City | null;
  onChange: (city: City | null) => void;
  placeholder: string;
  /** Cities that can't be picked here, with the reason shown next to them ("origin"). */
  unavailable?: ReadonlyMap<string, string>;
  /** Shows the city without letting it be changed. */
  disabled?: boolean;
  /** Extra classes for the input (sizes differ between fields). */
  className?: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}

let countryNames: Intl.DisplayNames | null = null;

/** "IN" -> "India" in the visitor's language. */
function countryName(code: string): string {
  try {
    countryNames ??= new Intl.DisplayNames(undefined, { type: "region" });
    return countryNames.of(code) ?? code;
  } catch {
    return code;
  }
}

/** "Telangana, India": tells same-named cities apart. */
export function cityPlace(city: City): string {
  return [city.region, countryName(city.country_code)].filter(Boolean).join(", ");
}

/**
 * Searchable city field (WAI-ARIA combobox): type part of a name, or a
 * misspelling, and pick from the matches. Typing clears the current choice, so
 * the field only ever holds a city picked from the list.
 */
export function CityPicker({
  id,
  value,
  onChange,
  placeholder,
  unavailable,
  disabled,
  className,
  ...aria
}: CityPickerProps) {
  const listId = useId();
  // What the visitor is typing; the chosen city's name shows when not typing.
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Results>({ status: "idle" });
  const [active, setActive] = useState(-1);
  const abortRef = useRef<AbortController | null>(null);

  const query = text.trim();
  const searching = editing && query.length >= MIN_QUERY;

  // Search after a pause in typing; a newer keystroke cancels the older request.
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
    if (unavailable?.has(city.id)) return;
    onChange(city);
    setText(city.name);
    setEditing(false);
    setOpen(false);
  };

  const move = (step: number) => {
    if (cities.length === 0) return;
    let next = active;
    for (let i = 0; i < cities.length; i++) {
      next = (next + step + cities.length) % cities.length;
      if (!unavailable?.has(cities[next].id)) break;
    }
    setActive(next);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case "ArrowDown":
      case "ArrowUp":
        e.preventDefault();
        setOpen(true);
        move(e.key === "ArrowDown" ? 1 : -1);
        break;
      case "Enter":
        if (expanded) {
          e.preventDefault(); // pick the city instead of submitting the form
          if (cities[active]) choose(cities[active]);
        }
        break;
      case "Escape":
        if (expanded) {
          e.preventDefault(); // close the list, not the dialog
          setOpen(false);
        }
        break;
    }
  };

  const activeId = expanded && cities[active] ? `${listId}-${active}` : undefined;

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        role="combobox"
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={activeId}
        placeholder={placeholder}
        value={editing ? text : (value?.name ?? "")}
        onChange={(e) => {
          setText(e.target.value);
          setEditing(true);
          setOpen(true);
          if (e.target.value.trim().length < MIN_QUERY) setResults({ status: "idle" });
          if (value) onChange(null);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setEditing(false);
          setOpen(false);
        }}
        onKeyDown={onKeyDown}
        className={`${inputClass} ${className ?? ""}`}
        {...aria}
      />

      {expanded ? (
        <div className="absolute top-full right-0 left-0 z-20 mt-1 overflow-hidden rounded-xl border border-tint/[0.1] bg-canvas shadow-xl shadow-black/40">
          <ul id={listId} role="listbox" aria-label="Matching cities" className="max-h-72 overflow-y-auto py-1">
            {cities.map((city, i) => {
              const reason = unavailable?.get(city.id);
              return (
                <li
                  key={city.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  aria-disabled={reason ? true : undefined}
                  // mousedown, not click: picking must happen before the input blurs.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(city);
                  }}
                  onMouseEnter={() => !reason && setActive(i)}
                  className={`px-4 py-3 text-[15px] sm:py-2 sm:text-sm ${
                    reason
                      ? "cursor-not-allowed opacity-40"
                      : `cursor-pointer ${i === active ? "bg-emerald-500/15" : ""}`
                  }`}
                >
                  <span className="font-medium text-fg">{city.name}</span>
                  <span className="text-fg-muted">
                    {" · "}
                    {cityPlace(city)}
                    {reason ? ` (${reason})` : ""}
                  </span>
                </li>
              );
            })}
          </ul>
          {results.status === "loading" && cities.length === 0 ? (
            <p className="px-4 py-2 text-sm text-fg-muted">Searching…</p>
          ) : results.status === "error" ? (
            <p role="alert" className="px-4 py-2 text-sm text-danger">
              Couldn&apos;t search cities. Keep typing to try again.
            </p>
          ) : results.status === "done" && cities.length === 0 ? (
            <p className="px-4 py-2 text-sm text-fg-muted">No city matches &ldquo;{query}&rdquo;.</p>
          ) : null}
          <p className="border-t border-tint/[0.06] px-4 py-1.5 text-[11px] text-fg-subtle">
            City data ©{" "}
            <a
              href="https://www.geonames.org/"
              target="_blank"
              rel="noreferrer"
              className="underline"
              onMouseDown={(e) => e.preventDefault()}
            >
              GeoNames
            </a>{" "}
            (CC BY 4.0)
          </p>
        </div>
      ) : null}
    </div>
  );
}

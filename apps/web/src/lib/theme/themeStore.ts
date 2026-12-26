"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  DEFAULT_THEME,
  isThemeName,
  SYSTEM_THEMES,
  THEME_STORAGE_KEY,
  THEMES,
  type ThemeName,
  type ThemePreference,
} from "./themes";

/**
 * The visitor's theme. The choice lives in localStorage (per browser; to move
 * to the profile later, swap readPreference/setThemePreference for the API).
 * The applied theme is <html data-theme>, which the CSS tokens key off; the
 * inline script in <head> sets it before paint and this store keeps it in step
 * with the choice, the device setting and other tabs.
 */

const listeners = new Set<() => void>();
const lightQuery = () => window.matchMedia("(prefers-color-scheme: light)");

function readPreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeName(saved) ? saved : "system";
  } catch {
    return "system";
  }
}

function resolve(preference: ThemePreference): ThemeName {
  if (preference !== "system") return preference;
  return SYSTEM_THEMES[lightQuery().matches ? "light" : "dark"];
}

function readApplied(): ThemeName {
  const applied = document.documentElement.dataset.theme;
  return isThemeName(applied) ? applied : DEFAULT_THEME;
}

/** Put the current choice on <html> and tell subscribers. */
function apply(): void {
  const preference = readPreference();
  const theme = resolve(preference);
  document.documentElement.dataset.theme = theme;
  // Browser chrome: the picked theme's colour, or per device setting for "system"
  // (each tag is for one "(prefers-color-scheme: …)" media query).
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    const scheme = meta.getAttribute("media")?.includes("light") ? "light" : "dark";
    const shown = preference === "system" ? SYSTEM_THEMES[scheme] : theme;
    meta.setAttribute("content", THEMES[shown].browserColor);
  });
  listeners.forEach((listener) => listener());
}

let preferenceSnapshot: ThemePreference | null = null;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    lightQuery().addEventListener("change", apply);
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      lightQuery().removeEventListener("change", apply);
      window.removeEventListener("storage", onStorage);
    }
  };
}

function onStorage(e: StorageEvent): void {
  if (e.key !== THEME_STORAGE_KEY && e.key !== null) return;
  preferenceSnapshot = null;
  apply();
}

export function setThemePreference(preference: ThemePreference): void {
  try {
    if (preference === "system") localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Storage blocked (private mode): the choice lasts for this page only.
  }
  preferenceSnapshot = preference;
  apply();
}

const getPreference = () => (preferenceSnapshot ??= readPreference());

/** The visitor's choice: a theme name or "system". */
export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, getPreference, () => "system");
}

/** The theme on screen now (the choice, or the device's for "system"). */
export function useResolvedTheme(): ThemeName {
  return useSyncExternalStore(subscribe, readApplied, () => DEFAULT_THEME);
}

/** Subscribe outside React (canvas code): called with the new theme on each change. */
export function onThemeChange(callback: (theme: ThemeName) => void): () => void {
  return subscribe(() => callback(readApplied()));
}

/** The theme on screen now, outside React. */
export function currentTheme(): ThemeName {
  return typeof document === "undefined" ? DEFAULT_THEME : readApplied();
}

/** Mounted once in the root layout: follows device and other-tab changes on every page. */
export function ThemeSync(): null {
  useEffect(() => {
    apply(); // also sets the browser colour, which the <head> script may run before
    return subscribe(() => {});
  }, []);
  return null;
}

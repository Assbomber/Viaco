"use client";

import { useResolvedTheme } from "@/lib/theme/themeStore";
import { MAP_THEMES, type MapTheme } from "../lib/mapThemes";

/** The map colours of the theme on screen; re-renders on theme change. */
export function useMapTheme(): MapTheme {
  return MAP_THEMES[useResolvedTheme()];
}

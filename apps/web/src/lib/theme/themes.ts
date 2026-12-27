/**
 * The site's themes. Each one is a block of CSS tokens in globals.css
 * ([data-theme="<name>"]) plus an entry here.
 *
 * To add a theme:
 *   1. copy a [data-theme] block in globals.css and change its values;
 *   2. add an entry below (its name must match the block);
 *   3. add its map colours in features/map/lib/mapThemes.ts (TypeScript
 *      flags the missing entry).
 * Components need no change: they use the semantic tokens only.
 */
export const THEMES = {
  light: {
    label: "Light",
    /** Light or dark, for the browser's own controls and the system match. */
    scheme: "light",
    /** Browser chrome colour (the page's --canvas). */
    browserColor: "#f6f7f9",
  },
  dark: {
    label: "Dark",
    scheme: "dark",
    browserColor: "#070b14",
  },
} as const satisfies Record<string, { label: string; scheme: "light" | "dark"; browserColor: string }>;

export type ThemeName = keyof typeof THEMES;

/** What the visitor picked: a theme, or follow the device. */
export type ThemePreference = ThemeName | "system";

export const THEME_NAMES = Object.keys(THEMES) as ThemeName[];

/** The theme used for "system" when the device asks for light or dark. */
export const SYSTEM_THEMES: Record<"light" | "dark", ThemeName> = { light: "light", dark: "dark" };

/** Rendered on the server and before the visitor's choice is known. */
export const DEFAULT_THEME: ThemeName = "dark";

export const THEME_STORAGE_KEY = "viaco-theme";

export function isThemeName(value: unknown): value is ThemeName {
  return typeof value === "string" && value in THEMES;
}

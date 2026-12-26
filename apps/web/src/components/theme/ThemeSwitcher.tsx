"use client";

import type { ReactNode } from "react";
import { setThemePreference, useThemePreference } from "@/lib/theme/themeStore";
import { THEME_NAMES, THEMES, type ThemePreference } from "@/lib/theme/themes";

const ICONS: Record<string, ReactNode> = {
  system: (
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 17.25v1.007a3 3 0 01-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0115 18.257V17.25m6-12V15a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 15V5.25m18 0A2.25 2.25 0 0018.75 3H5.25A2.25 2.25 0 003 5.25m18 0V12a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 12V5.25" />
  ),
  light: (
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v2.25m6.364.386l-1.591 1.591M21 12h-2.25m-.386 6.364l-1.591-1.591M12 18.75V21m-4.773-4.227l-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0z" />
  ),
  dark: (
    <path strokeLinecap="round" strokeLinejoin="round" d="M21.752 15.002A9.718 9.718 0 0118 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 003 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 009.002-5.998z" />
  ),
};

/** "System" first (the default), then every registered theme. */
const OPTIONS: Array<{ value: ThemePreference; label: string }> = [
  { value: "system", label: "System" },
  ...THEME_NAMES.map((name) => ({ value: name, label: THEMES[name].label })),
];

/**
 * Theme choice as a segmented control: System (follow the device), or a theme.
 * Lives in the account menu for now; it only needs the theme store, so it can
 * move to a profile page as is.
 */
export function ThemeSwitcher() {
  const preference = useThemePreference();

  return (
    <div role="group" aria-label="Theme" className="px-1.5">
      <p className="px-1.5 pb-1.5 text-[11px] font-semibold tracking-wider text-fg-subtle uppercase">Theme</p>
      <div className="grid grid-cols-3 gap-1 rounded-xl border border-tint/[0.08] bg-tint/[0.03] p-1">
        {OPTIONS.map((option) => {
          const active = preference === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              onClick={() => setThemePreference(option.value)}
              className={`flex cursor-pointer flex-col items-center gap-1 rounded-lg px-1 py-1.5 text-[11px] font-medium transition-colors ${
                active
                  ? "bg-raised text-fg shadow-sm ring-1 ring-tint/[0.1]"
                  : "text-fg-muted hover:bg-tint/[0.05] hover:text-fg"
              }`}
            >
              <svg
                className={`h-4 w-4 ${active ? "text-accent" : ""}`}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                viewBox="0 0 24 24"
                aria-hidden
              >
                {ICONS[option.value] ?? ICONS.system}
              </svg>
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

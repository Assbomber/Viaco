import type { ReactNode } from "react";

/** Shared building blocks of the Host a Route form. */

// Colours, borders and focus come from .field and .panel (globals.css), so every
// form shares them and a field inside a panel takes the inset colour by itself.
// 16px text on phones: iOS Safari zooms the page into any field smaller than that.
export const inputClass = "field w-full rounded-xl px-3 py-2.5 text-base sm:text-sm";

/** A grouped section of the form (prototype: rounded-xl, p-3.5). */
export const panelClass = "panel rounded-xl p-3.5";

/** Title and helper line of a panel. */
export const panelTitleClass = "block text-xs font-semibold text-fg";
export const panelHelpClass = "mt-0.5 text-[11px] text-fg-muted";

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1.5 text-xs text-danger">
      {message}
    </p>
  );
}

export function Field({
  label,
  htmlFor,
  error,
  children,
}: {
  label: ReactNode;
  htmlFor: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1 block text-xs font-medium text-fg-secondary">
        {label}
      </label>
      {children}
      <FieldError id={`${htmlFor}-error`} message={error} />
    </div>
  );
}

export function SelectChevron() {
  return (
    <svg
      className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-fg-secondary"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      viewBox="0 0 24 24"
      aria-hidden
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
    </svg>
  );
}

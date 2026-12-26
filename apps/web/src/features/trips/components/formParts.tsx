import type { ReactNode } from "react";

/** Shared building blocks of the Host a Route form. */

// Colours, borders and focus come from .field and .panel (globals.css), so every
// form shares them and a field inside a panel takes the inset colour by itself.
// 16px text on phones: iOS Safari zooms the page into any field smaller than that.
export const inputClass = "field w-full rounded-xl px-4 py-3 text-base sm:text-[15px]";

export const panelClass = "panel p-4 sm:p-5";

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
      <label htmlFor={htmlFor} className="mb-2 block text-sm font-medium text-fg-secondary">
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
      className="pointer-events-none absolute top-1/2 right-4 h-4 w-4 -translate-y-1/2 text-fg-secondary"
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

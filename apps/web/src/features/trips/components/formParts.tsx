import type { ReactNode } from "react";

/** Shared building blocks of the Host a Route form. */

// 16px text on phones: iOS Safari zooms the page into any field smaller than that.
export const inputClass =
  "w-full rounded-xl border border-white/[0.08] bg-obsidian-900 px-4 py-3 text-base text-slate-50 sm:text-[15px] placeholder-slate-500 outline-none transition-colors focus:border-emerald-400/60 aria-[invalid=true]:border-rose-400/60 disabled:opacity-60";

export const panelClass = "rounded-2xl border border-white/[0.07] bg-obsidian-900/50 p-5";

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1.5 text-xs text-rose-300">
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
      <label htmlFor={htmlFor} className="mb-2 block text-sm font-medium text-slate-300">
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
      className="pointer-events-none absolute top-1/2 right-4 h-4 w-4 -translate-y-1/2 text-slate-300"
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

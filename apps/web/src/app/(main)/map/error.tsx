"use client";

import Link from "next/link";
import { useEffect } from "react";

/** Most failures here are missing WebGL2 (old devices, disabled GPU). */
export default function MapError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error("[map] render failed:", error);
  }, [error]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-obsidian-950 px-4">
      <div className="glass-panel w-full max-w-md rounded-2xl p-8 text-center" role="alert">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
          <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
          </svg>
        </span>
        <h1 className="mt-5 font-display text-xl font-bold text-white">The live map couldn&rsquo;t start</h1>
        <p className="mt-2 text-sm text-slate-400">
          It needs WebGL2. Try enabling hardware acceleration in your browser settings, or open
          Viaco on another device.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => retry()}
            className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400"
          >
            Try again
          </button>
          <Link
            href="/"
            className="rounded-xl border border-white/[0.1] bg-white/[0.06] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/[0.12]"
          >
            Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}

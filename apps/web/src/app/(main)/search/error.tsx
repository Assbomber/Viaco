"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function SearchError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error("[search] render failed:", error);
  }, [error]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-sunken px-4">
      <div className="glass-panel w-full max-w-md rounded-2xl p-8 text-center" role="alert">
        <h1 className="font-display text-xl font-bold text-fg">Something went wrong</h1>
        <p className="mt-2 text-sm text-fg-muted">
          We couldn&rsquo;t render the search results page. Try again or return to the homepage.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => retry()}
            className="cursor-pointer rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400"
          >
            Try again
          </button>
          <Link
            href="/"
            className="rounded-xl border border-tint/[0.1] bg-tint/[0.06] px-5 py-2.5 text-sm font-semibold text-fg transition-colors hover:bg-tint/[0.12]"
          >
            Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}

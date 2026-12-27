import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { SearchResultsPage } from "@/features/trips/components/SearchResultsPage";

export const metadata: Metadata = {
  title: "Search routes",
  description: "Find exact, overlapping, and converging trips heading your way on Viaco.",
};

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh flex-col bg-canvas">
          <SiteHeader />
          <div className="mx-auto w-full max-w-5xl space-y-3 px-4 py-8">
            <div className="h-14 animate-pulse rounded-2xl bg-tint/[0.04]" />
            <div className="h-32 animate-pulse rounded-2xl bg-tint/[0.04]" />
            <div className="h-32 animate-pulse rounded-2xl bg-tint/[0.04]" />
          </div>
        </div>
      }
    >
      <SearchResultsPage />
    </Suspense>
  );
}

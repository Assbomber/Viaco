import type { Metadata } from "next";
import { Suspense } from "react";
import { TripDetailPage } from "@/features/trips/components/TripDetailPage";

export const metadata: Metadata = {
  title: "Trip details",
  description: "Route, dates, cost split and host of a trip on Viaco.",
};

export default function TripPage() {
  // The trip is loaded in the browser, as the visitor's session decides what they see.
  return (
    <Suspense fallback={<div className="mx-auto min-h-[60dvh] w-full max-w-2xl px-4 py-10" aria-busy="true" />}>
      <TripDetailPage />
    </Suspense>
  );
}

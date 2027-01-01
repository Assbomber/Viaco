import type { Metadata } from "next";
import { Suspense } from "react";
import { EditTripPage } from "@/features/trips/components/EditTripPage";

export const metadata: Metadata = {
  title: "Edit trip",
  description: "Change the route, dates and details of a trip you host.",
};

export default function EditTripRoute() {
  return (
    <Suspense fallback={<div className="mx-auto min-h-[60dvh] w-full max-w-6xl px-4 py-10" aria-busy="true" />}>
      <EditTripPage />
    </Suspense>
  );
}

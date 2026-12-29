import type { Metadata } from "next";
import { Suspense } from "react";
import { PublicProfile } from "@/features/profile/components/PublicProfile";

export const metadata: Metadata = {
  title: "Traveler profile",
  description: "Where this traveler has been and where they want to go.",
};

export default function TravelerPage() {
  return (
    <Suspense fallback={<div className="min-h-[60dvh]" aria-busy="true" />}>
      <PublicProfile />
    </Suspense>
  );
}

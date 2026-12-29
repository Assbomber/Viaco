import type { Metadata } from "next";
import { HostRoutePage } from "@/features/trips/components/HostRoutePage";

export const metadata: Metadata = {
  title: "Host a route",
  description: "Publish your route to the Viaco radar and traveler calendar, and find people to share it with.",
};

export default function HostPage() {
  return <HostRoutePage />;
}

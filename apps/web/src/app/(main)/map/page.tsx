import type { Metadata } from "next";
import { MapClientShell } from "@/features/map/components/MapClientShell";

export const metadata: Metadata = {
  title: "Live map",
  description: "Explore live travel corridors and find verified co-travelers heading your way.",
};

export default function MapPage() {
  return <MapClientShell />;
}

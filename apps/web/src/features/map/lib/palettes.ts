import type { MapPalette, RGB, VolumeTier } from "../types";

/**
 * Route colours by volume tier, matching the site theme:
 * amber = heavy (80+ travelers), emerald = medium (20–79), teal = light (<20).
 * Each tier blends A→B across a bundle of strands.
 */
export const PALETTE: MapPalette = {
  heavyA: [245, 158, 11], // amber-500
  heavyB: [251, 191, 36], // amber-400
  mediumA: [16, 185, 129], // emerald-500
  mediumB: [52, 211, 153], // emerald-400
  lightA: [45, 212, 191], // teal-400
  lightB: [103, 232, 249], // cyan-300
  target: [245, 158, 11],
  node: [52, 211, 153],
  halo: [16, 185, 129],
  hexHeavy: "#F59E0B",
  hexMedium: "#10B981",
  hexLight: "#2DD4BF",
};

export function getTierColors(tier: VolumeTier, palette: MapPalette = PALETTE): [RGB, RGB] {
  if (tier === "heavy") return [palette.heavyA, palette.heavyB];
  if (tier === "medium") return [palette.mediumA, palette.mediumB];
  return [palette.lightA, palette.lightB];
}

/** Legend entries shared by the map sidebar and the homepage hero. */
export const TIER_LEGEND: Array<{ tier: VolumeTier; label: string; color: string }> = [
  { tier: "heavy", label: "80+ travelers", color: PALETTE.hexHeavy },
  { tier: "medium", label: "20–79", color: PALETTE.hexMedium },
  { tier: "light", label: "Under 20", color: PALETTE.hexLight },
];

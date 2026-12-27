import type { MapPalette, RGB, VolumeTier } from "../types";

/*
 * Route colours by volume tier: amber = heavy (80+ travelers), emerald =
 * medium (20–79), teal = light (<20). Each tier blends A→B across a bundle of
 * strands. The colours themselves are per theme, in mapThemes.ts.
 */

export function getTierColors(tier: VolumeTier, palette: MapPalette): [RGB, RGB] {
  if (tier === "heavy") return [palette.heavyA, palette.heavyB];
  if (tier === "medium") return [palette.mediumA, palette.mediumB];
  return [palette.lightA, palette.lightB];
}

/** A tier's swatch colour (legends, tooltips, the volume chart). */
export function tierHex(tier: VolumeTier, palette: MapPalette): string {
  if (tier === "heavy") return palette.hexHeavy;
  if (tier === "medium") return palette.hexMedium;
  return palette.hexLight;
}

/** Legend entries shared by the map sidebar and the homepage hero. */
export function tierLegend(palette: MapPalette): Array<{ tier: VolumeTier; label: string; color: string }> {
  return [
    { tier: "heavy", label: "80+ travelers", color: palette.hexHeavy },
    { tier: "medium", label: "20–79", color: palette.hexMedium },
    { tier: "light", label: "Under 20", color: palette.hexLight },
  ];
}

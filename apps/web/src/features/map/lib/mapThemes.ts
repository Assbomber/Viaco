import type { ThemeName } from "@/lib/theme/themes";
import type { MapPalette, RGB } from "../types";

/**
 * The map's colours for each site theme. The basemap is one provider style
 * (see basemaps.ts) repainted with these colours, so switching theme is a
 * repaint, not a reload. Adding a site theme means adding an entry here.
 */

/** Colours of the provider style's layers, ours rather than the provider's. */
export interface BasemapColors {
  land: string;
  water: string;
  ice: string;
  residential: string;
  wood: string;
  building: string;
  buildingOutline: string;
  aeroway: string;
  runway: string;
  path: string;
  motorwaySubtle: string;
  motorwayCasing: string;
  motorwayInner: string;
  majorSubtle: string;
  majorCasing: string;
  majorInner: string;
  minor: string;
  railway: string;
  railwayDash: string;
  country: string;
  state: string;
  countryLabel: string;
  stateLabel: string;
  cityLargeLabel: string;
  cityLabel: string;
  townLabel: string;
  waterLabel: string;
  labelHalo: string;
  /** The small place dot beside city and town names. */
  placeDot: RGB;
  placeDotRing: RGB;
}

export interface MapTheme {
  basemap: BasemapColors;
  /** Route strands, moving dots, ripples and hubs (deck.gl). */
  routes: MapPalette;
  /** Strand and dot colour under the pointer. */
  hover: RGB;
  /** Highlight colour of multi-stop trips through the picked city. */
  multiStop: RGB;
  hexMultiStop: string;
  /** Fill of the city hub dots. */
  hubFill: RGB;
  /** Our route city names (hubLabels.ts). */
  hubLabel: { text: string; halo: string };
}

/** Neutral, low-contrast charcoal in the spirit of Mapbox Dark: routes are the brightest thing. */
const DARK: MapTheme = {
  basemap: {
    land: "#2a2a2b",
    water: "#131415",
    ice: "#303031",
    residential: "#2f2f30",
    wood: "#2c2e2c",
    building: "#252526",
    buildingOutline: "#202021",
    aeroway: "#303031",
    runway: "#363637",
    path: "#313132",
    motorwaySubtle: "#3a3a3b",
    motorwayCasing: "#2a2a2b",
    motorwayInner: "#454546",
    majorSubtle: "#363637",
    majorCasing: "#2a2a2b",
    majorInner: "#3c3c3d",
    minor: "#333334",
    railway: "#38383a",
    railwayDash: "#2a2a2b",
    country: "#5b5b5d",
    state: "#454547",
    countryLabel: "#a8a8aa",
    stateLabel: "#6f6f72",
    cityLargeLabel: "#c4c4c6",
    cityLabel: "#a3a3a6",
    townLabel: "#858588",
    waterLabel: "#56595c",
    labelHalo: "rgba(14, 14, 15, 0.85)",
    placeDot: [0x8a, 0x8a, 0x8d],
    placeDotRing: [0x12, 0x12, 0x13],
  },
  routes: {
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
  },
  hover: [255, 255, 255],
  multiStop: [253, 224, 71], // yellow-300
  hexMultiStop: "#FDE047",
  hubFill: [240, 249, 255],
  hubLabel: { text: "#ececef", halo: "rgba(14, 14, 15, 0.9)" },
};

/** Soft paper greys in the spirit of Mapbox Light: quiet land, cool water, deeper route colours. */
const LIGHT: MapTheme = {
  basemap: {
    land: "#f2f2ef",
    water: "#c9d5db",
    ice: "#f8f8f6",
    residential: "#ebebe7",
    wood: "#e3e8dd",
    building: "#e2e2de",
    buildingOutline: "#d8d8d4",
    aeroway: "#e8e8e4",
    runway: "#dcdcd8",
    path: "#e6e6e2",
    motorwaySubtle: "#dededa",
    motorwayCasing: "#f2f2ef",
    motorwayInner: "#ffffff",
    majorSubtle: "#e2e2de",
    majorCasing: "#f2f2ef",
    majorInner: "#fbfbfa",
    minor: "#fdfdfc",
    railway: "#d9d9d5",
    railwayDash: "#f2f2ef",
    country: "#a3a9ae",
    state: "#c3c8cc",
    countryLabel: "#626970",
    stateLabel: "#9aa0a6",
    cityLargeLabel: "#353b42",
    cityLabel: "#4f565d",
    townLabel: "#6b7279",
    waterLabel: "#7f939c",
    labelHalo: "rgba(250, 250, 248, 0.92)",
    placeDot: [0x6b, 0x72, 0x79],
    placeDotRing: [0xff, 0xff, 0xff],
  },
  routes: {
    heavyA: [217, 119, 6], // amber-600
    heavyB: [245, 158, 11], // amber-500
    mediumA: [5, 150, 105], // emerald-600
    mediumB: [16, 185, 129], // emerald-500
    lightA: [13, 148, 136], // teal-600
    lightB: [8, 145, 178], // cyan-600
    target: [217, 119, 6],
    node: [5, 150, 105],
    halo: [16, 185, 129],
    hexHeavy: "#D97706",
    hexMedium: "#059669",
    hexLight: "#0D9488",
  },
  hover: [15, 23, 42],
  multiStop: [202, 138, 4], // yellow-600: yellow-300 vanishes on the light map
  hexMultiStop: "#CA8A04",
  hubFill: [255, 255, 255],
  hubLabel: { text: "#1f2933", halo: "rgba(255, 255, 255, 0.92)" },
};

export const MAP_THEMES: Record<ThemeName, MapTheme> = { dark: DARK, light: LIGHT };

import type { LngLat, RGB, VolumeTier, ZoomTier } from "../types";

export const MIN_WORLD_ZOOM = 1.2;
export const MAX_CITY_ZOOM = 8.5;
export const BASE_REFERENCE_ZOOM = 2.6;

/** Compute great-circle distance in kilometers between two [lng, lat] points. */
export function haversineKm([lon1, lat1]: LngLat, [lon2, lat2]: LngLat): number {
  const earthRadiusKm = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function getVolumeTier(travelers: number): VolumeTier {
  if (travelers >= 80) return "heavy";
  if (travelers >= 20) return "medium";
  return "light";
}

export function getZoomTier(zoom: number): ZoomTier {
  if (zoom < 2.3) return "world";
  if (zoom < 4.6) return "country";
  return "city";
}

export interface BundledCurveOptions {
  start: LngLat;
  end: LngLat;
  /** Lateral position in the bundle, -1…1 (0 = centre line). */
  u: number;
  /** How far strands fan out from each other, 0…1. */
  spread: number;
  segments?: number;
}

/**
 * Great-circle polyline between start and end, bowed sideways by `u` so a
 * bundle of strands fans out mid-route and converges exactly on both cities
 * (the offset is tapered by sin(pi * t)).
 */
export function buildBundledCurve({
  start,
  end,
  u,
  spread,
  segments = 36,
}: BundledCurveOptions): LngLat[] {
  const toRad = Math.PI / 180;
  const toDeg = 180 / Math.PI;
  const lat1 = start[1] * toRad;
  const lon1 = start[0] * toRad;
  const lat2 = end[1] * toRad;
  const lon2 = end[0] * toRad;

  const x1 = Math.cos(lat1) * Math.cos(lon1);
  const y1 = Math.cos(lat1) * Math.sin(lon1);
  const z1 = Math.sin(lat1);
  const x2 = Math.cos(lat2) * Math.cos(lon2);
  const y2 = Math.cos(lat2) * Math.sin(lon2);
  const z2 = Math.sin(lat2);

  const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
  const omega = Math.acos(dot);

  // Unit normal of the great-circle plane: the direction strands fan out in.
  let nx = y1 * z2 - z1 * y2;
  let ny = z1 * x2 - x1 * z2;
  let nz = x1 * y2 - y1 * x2;
  const nLen = Math.hypot(nx, ny, nz) || 1;
  nx /= nLen;
  ny /= nLen;
  nz /= nLen;

  const maxLateralRad = Math.min(0.18, Math.max(0.012, omega * 0.22)) * spread;

  const path: LngLat[] = [];
  let prevLon: number | null = null;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    let px = x1;
    let py = y1;
    let pz = z1;

    if (omega >= 1e-5) {
      const sinO = Math.sin(omega);
      const w1 = Math.sin((1 - t) * omega) / sinO;
      const w2 = Math.sin(t * omega) / sinO;
      px = w1 * x1 + w2 * x2;
      py = w1 * y1 + w2 * y2;
      pz = w1 * z1 + w2 * z2;
    }

    const shiftRad = u * maxLateralRad * Math.sin(Math.PI * t);
    const cosS = Math.cos(shiftRad);
    const sinS = Math.sin(shiftRad);
    const qx = px * cosS + nx * sinS;
    const qy = py * cosS + ny * sinS;
    const qz = pz * cosS + nz * sinS;

    const lat = Math.asin(Math.max(-1, Math.min(1, qz))) * toDeg;
    let lon = Math.atan2(qy, qx) * toDeg;

    // Keep longitudes continuous across the antimeridian.
    if (prevLon !== null) {
      while (lon - prevLon > 180) lon -= 360;
      while (lon - prevLon < -180) lon += 360;
    }
    prevLon = lon;

    path.push([lon, lat]);
  }

  return path;
}

/** O(1) linear interpolation along a precomputed curve path. */
export function samplePointOnPath(path: LngLat[], t: number): LngLat {
  const lastIdx = path.length - 1;
  const scaled = Math.max(0, Math.min(1, t)) * lastIdx;
  const i0 = Math.floor(scaled);
  const i1 = Math.min(lastIdx, i0 + 1);
  const frac = scaled - i0;
  const p0 = path[i0];
  const p1 = path[i1];
  return [p0[0] + (p1[0] - p0[0]) * frac, p0[1] + (p1[1] - p0[1]) * frac];
}

/** Counter-clockwise degrees from North (0 = up, -90 = East) matching deck.gl IconLayer.getAngle. */
export function headingDegrees(from: LngLat, to: LngLat): number {
  const latRad = ((from[1] + to[1]) * 0.5 * Math.PI) / 180;
  const dx = (to[0] - from[0]) * Math.cos(latRad);
  const dy = to[1] - from[1];
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return 0;
  return (Math.atan2(-dx, dy) * 180) / Math.PI;
}

/** Travel heading along a precomputed path at normalized progress `t` (0..1). */
export function sampleHeadingOnPath(path: LngLat[], t: number): number {
  const prev = samplePointOnPath(path, Math.max(0, t - 0.015));
  const next = samplePointOnPath(path, Math.min(1, t + 0.015));
  return headingDegrees(prev, next);
}

export function lerpRgb(c1: RGB, c2: RGB, t: number): RGB {
  return [
    Math.round(c1[0] + (c2[0] - c1[0]) * t),
    Math.round(c1[1] + (c2[1] - c1[1]) * t),
    Math.round(c1[2] + (c2[2] - c1[2]) * t),
  ];
}

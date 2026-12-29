"use client";

/** The radar print on the traveler pass: the person's own routes on a scope. */
import type { City } from "@/features/trips/types";
import type { Profile } from "../types";

export function RadarPrint({ profile }: { profile: Profile }) {
  const trips = profile.trips.filter((t) => t.state === "completed");
  const cities = new Map<string, City>(trips.flatMap((t) => t.cities.map((c) => [c.id, c] as const)));
  if (cities.size === 0 && profile.home_city) cities.set(profile.home_city.id, profile.home_city);

  const list = Array.from(cities.values());
  const mean = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  const lon = list.length ? mean(list.map((c) => c.longitude)) : 0;
  const lat = list.length ? mean(list.map((c) => c.latitude)) : 0;
  const reach = Math.max(0.5, ...list.map((c) => Math.hypot(c.longitude - lon, c.latitude - lat)));
  const at = (c: City) => [100 + ((c.longitude - lon) / reach) * 68, 100 - ((c.latitude - lat) / reach) * 68];

  return (
    <svg viewBox="0 0 200 200" className="h-44 w-44 text-accent" role="img" aria-label={`Radar print of ${list.length} cities`}>
      {[30, 58, 86].map((r) => (
        <circle key={r} cx="100" cy="100" r={r} fill="none" stroke="currentColor" strokeOpacity="0.2" />
      ))}
      <path d="M100 8V192M8 100H192" stroke="currentColor" strokeOpacity="0.12" />
      {Array.from({ length: 72 }, (_, i) => (
        <path key={i} d="M100 6V11" stroke="currentColor" strokeOpacity={i % 6 ? 0.2 : 0.6} transform={`rotate(${i * 5} 100 100)`} />
      ))}
      <g className="pf-sweep">
        <path d="M100 100L100 14A86 86 0 0 1 150 30Z" fill="currentColor" fillOpacity="0.1" />
        <path d="M100 100L150 30" stroke="currentColor" strokeOpacity="0.5" />
      </g>
      {trips.map((trip) =>
        trip.cities.slice(1).map((city, i) => {
          const [x1, y1] = at(trip.cities[i]);
          const [x2, y2] = at(city);
          const bend = `${(x1 + x2) / 2 - (y2 - y1) * 0.18} ${(y1 + y2) / 2 + (x2 - x1) * 0.18}`;
          return (
            <path key={`${trip.id}-${city.id}`} d={`M${x1} ${y1}Q${bend} ${x2} ${y2}`} fill="none" stroke="currentColor" strokeWidth="1.8" />
          );
        }),
      )}
      {list.map((c) => {
        const [x, y] = at(c);
        return <circle key={c.id} cx={x} cy={y} r="4" fill="var(--surface)" stroke="currentColor" strokeWidth="2.2" />;
      })}
    </svg>
  );
}

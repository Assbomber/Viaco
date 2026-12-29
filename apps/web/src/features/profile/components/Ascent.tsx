"use client";

/** Radar rank drawn as a climb: four camps up a contour-lined mountain. */
const CAMPS = [
  { name: "Scout", trips: 0, label: "Base camp" },
  { name: "Voyager", trips: 3, label: "Camp I" },
  { name: "Pathfinder", trips: 8, label: "Camp II" },
  { name: "Trailblazer", trips: 15, label: "Summit" },
];

type Point = [number, number];

/** Trail between camps, one cubic curve per leg: start, two controls, end. */
const LEGS: Point[][] = [
  [[70, 268], [200, 290], [130, 205], [268, 205]],
  [[268, 205], [390, 205], [330, 128], [468, 140]],
  [[468, 140], [590, 150], [545, 70], [640, 52]],
];

const curve = ([a, b, c, d]: Point[]) => `M${a}C${b} ${c} ${d}`;

const mix = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** The first `t` of a cubic curve (de Casteljau), so the marker sits exactly at its tip. */
function cut([a, b, c, d]: Point[], t: number): Point[] {
  const ab = mix(a, b, t);
  const bc = mix(b, c, t);
  const cd = mix(c, d, t);
  const abc = mix(ab, bc, t);
  const bcd = mix(bc, cd, t);
  return [a, ab, abc, mix(abc, bcd, t)];
}

export function Ascent({ trips }: { trips: number }) {
  let camp = 0;
  while (camp + 1 < CAMPS.length && trips >= CAMPS[camp + 1].trips) camp++;
  const next = CAMPS[camp + 1];
  const t = next ? (trips - CAMPS[camp].trips) / (next.trips - CAMPS[camp].trips) : 0;
  const partial = next && t > 0 ? cut(LEGS[camp], t) : null;
  const camps: Point[] = [LEGS[0][0], ...LEGS.map((leg) => leg[3])];
  const here = partial ? partial[3] : camps[camp];

  return (
    <div className="overflow-hidden rounded-3xl border border-line bg-surface">
      <div className="flex flex-wrap items-end justify-between gap-2 px-6 pt-5">
        <p className="font-display text-4xl font-extrabold tracking-tighter text-fg sm:text-5xl">{CAMPS[camp].name}</p>
        <p className="text-sm text-fg-muted">
          {next ? (
            <>
              <span className="font-mono-num text-2xl font-bold text-accent">{next.trips - trips}</span> more{" "}
              {next.trips - trips === 1 ? "trip" : "trips"} to {next.name}
            </>
          ) : (
            "You're on the summit."
          )}
        </p>
      </div>

      <svg viewBox="0 0 720 300" className="block w-full" aria-hidden>
        <defs>
          <linearGradient id="ascent-rock" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--brand)" stopOpacity="0.28" />
            <stop offset="1" stopColor="var(--brand)" stopOpacity="0.02" />
          </linearGradient>
          <clipPath id="ascent-peak">
            <path d="M0 300L170 208 238 232 392 108 452 134 640 40 720 112V300z" />
          </clipPath>
        </defs>
        {/* Stars and a far ridge. */}
        {[[60, 40], [150, 76], [250, 34], [345, 62], [455, 30], [535, 58], [702, 34]].map(([x, y]) => (
          <circle key={x} cx={x} cy={y} r="1.6" fill="var(--fg-muted)" />
        ))}
        <path d="M0 220L90 140l60 46 90-96 80 86 70-42 90 58 120-88 120 70v126H0z" fill="var(--tint)" opacity="0.045" />

        <path d="M0 300L170 208 238 232 392 108 452 134 640 40 720 112V300z" fill="url(#ascent-rock)" />
        {/* Contour lines, as on a survey map. */}
        <g clipPath="url(#ascent-peak)" fill="none" stroke="var(--accent)" strokeOpacity="0.2">
          {Array.from({ length: 16 }, (_, i) => (
            <ellipse key={i} cx={640 - i * 9} cy={52 + i * 7} rx={24 + i * 38} ry={14 + i * 19} transform={`rotate(-14 640 52)`} />
          ))}
        </g>
        <path d="M612 54l28-14 24 25-14-5-9 9-10-12z" fill="var(--fg)" opacity="0.85" />

        {LEGS.map((leg) => (
          <path key={curve(leg)} d={curve(leg)} fill="none" stroke="var(--fg-muted)" strokeWidth="2.5" strokeDasharray="2 9" strokeLinecap="round" />
        ))}
        <g fill="none" stroke="var(--accent)" strokeWidth="4.5" strokeLinecap="round">
          {LEGS.slice(0, camp).map((leg) => (
            <path key={curve(leg)} d={curve(leg)} />
          ))}
          {partial ? <path d={curve(partial)} /> : null}
        </g>

        {camps.map(([x, y], i) => (
          <g key={CAMPS[i].name} transform={`translate(${x} ${y})`}>
            <path d="M-15 0L0 -20 15 0z" fill={i <= camp ? "var(--accent)" : "var(--surface)"} stroke={i <= camp ? "var(--accent)" : "var(--fg-muted)"} strokeWidth="2" strokeLinejoin="round" />
            <path d="M-4 0L0 -9 4 0z" fill="var(--surface)" />
          </g>
        ))}

        {/* Your flag. */}
        <g transform={`translate(${here[0]} ${here[1]})`}>
          <circle r="11" fill="var(--warning)" opacity="0.25" className="animate-radar-pulse" />
          <circle r="5" fill="var(--warning)" />
          <path d="M0 0V-48" stroke="var(--fg)" strokeWidth="2.5" />
          <path d="M1 -48q14-6 24 0t20 0v18q-10 6-20 0t-24 0z" fill="var(--warning)" />
        </g>
      </svg>

      <ol className="grid grid-cols-4 border-t border-dashed border-line">
        {CAMPS.map((c, i) => (
          <li key={c.name} className={`px-1 py-3 text-center ${i === camp ? "bg-emerald-500/10" : ""}`} aria-current={i === camp ? "step" : undefined}>
            <span className="font-mono-num block text-[9px] tracking-widest text-fg-subtle uppercase">{c.label}</span>
            <span className={`block text-[11px] font-bold sm:text-sm ${i <= camp ? "text-fg" : "text-fg-muted"}`}>{c.name}</span>
            <span className="font-mono-num block text-[10px] text-fg-subtle">
              {c.trips} {c.trips === 1 ? "trip" : "trips"}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

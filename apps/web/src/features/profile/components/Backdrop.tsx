/**
 * A faint map in motion behind the profile: drifting contour lines, travelers
 * gliding along dotted routes and city lights. Decorative SVG only; the motion
 * is CSS and SVG animation, with no script running per frame.
 */
const ROUTES = [
  { d: "M-40 640C220 520 300 760 560 600S900 260 1180 340 1420 220 1500 160", seconds: 46, ink: "var(--accent)" },
  { d: "M1500 700C1240 640 1180 820 900 760S560 420 340 420 80 220 -40 190", seconds: 62, ink: "var(--warning)" },
  { d: "M180 -40C220 160 480 150 640 280S760 620 1040 660 1300 900 1340 940", seconds: 54, ink: "var(--highlight)" },
];

const LIGHTS = [
  [120, 260], [340, 420], [560, 600], [640, 280], [900, 760], [1040, 660], [1180, 340], [1320, 120], [220, 790],
];

/** Uneven rings, like height lines on a survey map. */
function Contours({ className }: { className: string }) {
  return (
    <div className={`pf-contours ${className}`}>
      <svg viewBox="-200 -200 400 400" className="h-full w-full" fill="none" stroke="currentColor">
        {Array.from({ length: 7 }, (_, i) => {
          const r = 40 + i * 24;
          return (
            <path
              key={i}
              vectorEffect="non-scaling-stroke"
              d={`M0 ${-r}C${r * 0.7} ${-r * 1.1} ${r * 1.15} ${-r * 0.35} ${r} ${r * 0.15}S${r * 0.45} ${r * 1.15} ${-r * 0.1} ${r * 0.95}S${-r * 1.1} ${r * 0.5} ${-r * 0.95} ${-r * 0.15}S${-r * 0.55} ${-r * 0.9} 0 ${-r}Z`}
            />
          );
        })}
      </svg>
    </div>
  );
}

export function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <Contours className="-top-48 -right-48 h-[36rem] w-[36rem]" />
      <Contours className="pf-contours-reverse -bottom-64 -left-56 h-[44rem] w-[44rem]" />
      <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" className="h-full w-full">
        {ROUTES.map((route, i) => (
          <g key={route.d} style={{ color: route.ink }}>
            <path d={route.d} fill="none" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1.5" strokeDasharray="1 11" strokeLinecap="round" />
            <path className="pf-traveler" d="M11 0L-7 7-3 0-7-7z" fill="currentColor" opacity="0.55">
              {/* A negative start puts each traveler part-way along from the first frame. */}
              <animateMotion dur={`${route.seconds}s`} begin={`-${i * 17 + 8}s`} repeatCount="indefinite" rotate="auto" path={route.d} />
            </path>
          </g>
        ))}
        {LIGHTS.map(([x, y], i) => (
          <circle key={`${x}-${y}`} className="pf-light" cx={x} cy={y} r="2.5" fill="var(--accent)" style={{ animationDelay: `${i * -0.9}s` }} />
        ))}
      </svg>
    </div>
  );
}

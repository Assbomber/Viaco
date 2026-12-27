import type { ReactNode } from "react";
import { SectionHeading } from "./SectionHeading";

interface Tier {
  badge: string;
  title: string;
  body: string;
  /** Static Tailwind class strings (must be literal for the JIT). */
  card: string;
  pill: string;
  dot: string;
  diagram: ReactNode;
}

const TIERS: Tier[] = [
  {
    badge: "Tier 1 · Exact route",
    title: "Direct A → B co-travelers",
    body: "Match with verified travelers doing your exact leg around the same dates to split 4x4s, campervans, fuel or airport cabs.",
    card: "border-emerald-500/25 hover:border-emerald-500/50",
    pill: "border-emerald-500/30 bg-emerald-500/15 text-accent",
    dot: "bg-emerald-400 shadow-[0_0_10px_#10B981]",
    diagram: (
      <svg className="h-14 w-full" viewBox="0 0 240 56" fill="none" aria-hidden>
        <path d="M28 40 Q120 4 212 40" stroke="#10B981" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="28" cy="40" r="5" fill="#10B981" />
        <circle cx="212" cy="40" r="5" fill="#10B981" />
        <circle r="4" className="fill-fg motion-reduce:hidden">
          <animateMotion dur="3.2s" repeatCount="indefinite" path="M28 40 Q120 4 212 40" />
        </circle>
        <text x="20" y="54" className="fill-fg-muted" fontSize="10">A</text>
        <text x="207" y="54" className="fill-fg-muted" fontSize="10">B</text>
      </svg>
    ),
  },
  {
    badge: "Tier 2 · Overlapping corridor",
    title: "Hop into longer trips",
    body: "Catch open seats on longer overland journeys passing through your corridor, and join just for the segment you need.",
    card: "border-amber-500/25 hover:border-amber-500/50",
    pill: "border-amber-500/30 bg-amber-500/15 text-warning",
    dot: "bg-amber-400 shadow-[0_0_10px_#F59E0B]",
    diagram: (
      <svg className="h-14 w-full" viewBox="0 0 240 56" fill="none" aria-hidden>
        <path d="M18 36 L72 28 L168 28 L222 20" className="stroke-fg-subtle" strokeWidth="2" strokeDasharray="4 4" />
        <path d="M72 28 Q120 10 168 28" stroke="#F59E0B" strokeWidth="2.5" />
        <circle cx="18" cy="36" r="3.5" className="fill-fg-subtle" />
        <circle cx="72" cy="28" r="5" fill="#F59E0B" />
        <circle cx="168" cy="28" r="5" fill="#F59E0B" />
        <circle cx="222" cy="20" r="3.5" className="fill-fg-subtle" />
        <circle r="3.5" className="fill-fg motion-reduce:hidden">
          <animateMotion dur="2.6s" repeatCount="indefinite" path="M72 28 Q120 10 168 28" />
        </circle>
        <text x="68" y="48" fill="#F59E0B" fontSize="10" fontWeight="600">A</text>
        <text x="164" y="48" fill="#F59E0B" fontSize="10" fontWeight="600">B</text>
      </svg>
    ),
  },
  {
    badge: "Tier 3 · Destination convergence",
    title: "Meet everyone landing in B",
    body: "Even when you travel solo, see every traveler converging on your destination to split local tours, villas and treks.",
    card: "border-violet-500/25 hover:border-violet-500/50",
    pill: "border-violet-500/30 bg-violet-500/15 text-highlight",
    dot: "bg-violet-400 shadow-[0_0_10px_#8B5CF6]",
    diagram: (
      <svg className="h-14 w-full" viewBox="0 0 240 56" fill="none" aria-hidden>
        {["M26 16 Q110 8 195 30", "M36 44 Q115 48 195 30", "M120 12 Q160 14 195 30"].map((d, i) => (
          <g key={d}>
            <path d={d} stroke="#8B5CF6" strokeWidth="2" strokeOpacity="0.7" />
            <circle r="3" className="fill-fg motion-reduce:hidden">
              <animateMotion dur={`${2.4 + i * 0.6}s`} repeatCount="indefinite" path={d} />
            </circle>
          </g>
        ))}
        <circle cx="26" cy="16" r="3.5" fill="#A78BFA" />
        <circle cx="36" cy="44" r="3.5" fill="#A78BFA" />
        <circle cx="120" cy="12" r="3.5" fill="#A78BFA" />
        <circle cx="195" cy="30" r="6" fill="#8B5CF6" />
        <text x="191" y="50" className="fill-highlight" fontSize="10" fontWeight="600">B</text>
      </svg>
    ),
  },
];

export function MatchTiers() {
  return (
    <section id="matching" aria-labelledby="tiers-title" className="scroll-mt-16 border-y border-tint/[0.06] bg-surface/60 py-16 sm:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-12">
          <SectionHeading
            id="tiers-title"
            align="center"
            eyebrow="Zero dead ends"
            eyebrowClassName="text-fg-muted"
            title="Three ways to match, so you're never alone"
            description="Most travel apps show “0 results” when nobody matches your exact city. Viaco layers routes and dates so your journey always connects."
          />
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {TIERS.map((tier) => (
            <article key={tier.badge} className={`reveal rounded-2xl border bg-raised/90 p-6 transition-colors ${tier.card}`}>
              <div className="mb-5 flex items-center justify-between gap-2">
                <span className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${tier.pill}`}>{tier.badge}</span>
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${tier.dot}`} />
              </div>
              <div className="mb-5 flex h-20 items-center justify-center rounded-xl border border-tint/[0.06] bg-canvas px-4">
                {tier.diagram}
              </div>
              <h3 className="font-display text-lg font-bold text-fg">{tier.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-fg-muted">{tier.body}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

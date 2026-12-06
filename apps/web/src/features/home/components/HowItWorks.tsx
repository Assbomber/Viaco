import type { ReactNode } from "react";
import { SectionHeading } from "./SectionHeading";

const icon = (d: string): ReactNode => (
  <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
    <path strokeLinecap="round" strokeLinejoin="round" d={d} />
  </svg>
);

const STEPS = [
  {
    title: "Spot live routes",
    body: "Scan the live map or enter a destination to see verified travelers already moving along your corridor.",
    icon: icon("M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z"),
  },
  {
    title: "Pick peak dates",
    body: "See which departure days have the most travelers, compare split costs, or flex your dates by a few days.",
    icon: icon("M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5"),
  },
  {
    title: "Verify & request a seat",
    body: "Check each host's ID badge, itinerary and route history, then request an open seat or publish your own leg.",
    icon: icon("M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z"),
  },
  {
    title: "Split & travel together",
    body: "Coordinate pickup in a private route chat, split fuel, rentals and stays openly, and earn vouches after arrival.",
    icon: icon("M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z"),
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-title" className="relative scroll-mt-16 overflow-hidden border-t border-white/[0.06] bg-[#080D18] py-16 sm:py-20">
      <div className="pointer-events-none absolute top-0 left-1/2 h-[220px] w-[540px] -translate-x-1/2 rounded-full bg-emerald-500/[0.06] blur-3xl" />
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-12">
          <SectionHeading
            id="how-title"
            align="center"
            eyebrow="Simple & live"
            title="How Viaco works"
            description="Go from a solo trip idea to splitting costs with verified co-travelers in four steps."
          />
        </div>

        <ol className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, i) => (
            <li
              key={step.title}
              className="reveal relative space-y-4 rounded-2xl border border-white/[0.08] bg-obsidian-800/85 p-6 transition-colors hover:border-emerald-500/40"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono-num rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-xs font-extrabold text-emerald-400">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-obsidian-800 text-emerald-400">
                  {step.icon}
                </span>
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-white">{step.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

import Link from "next/link";

export function FinalCta() {
  return (
    <section aria-labelledby="cta-title" className="px-4 pb-20 sm:px-6 lg:px-8">
      <div className="reveal relative mx-auto max-w-5xl overflow-hidden rounded-3xl border border-emerald-500/20 bg-gradient-to-br from-obsidian-800 via-obsidian-850 to-obsidian-950 px-6 py-12 text-center sm:px-12 sm:py-16">
        <div className="pointer-events-none absolute -top-24 left-1/2 h-64 w-[36rem] -translate-x-1/2 rounded-full bg-emerald-500/15 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(30,41,59,0.25)_1px,transparent_1px),linear-gradient(90deg,rgba(30,41,59,0.25)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
        <div className="relative">
          <h2 id="cta-title" className="font-display text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
            Your next trip is already moving.
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-slate-400">
            Open the live map to see who&rsquo;s heading your way this week, or explore routes by
            destination.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/map"
              className="rounded-xl bg-emerald-500 px-6 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/25 transition-all hover:bg-emerald-400 active:scale-95"
            >
              Open the live map
            </Link>
            <Link
              href="#how-it-works"
              className="rounded-xl border border-white/[0.1] bg-white/[0.06] px-6 py-3 text-sm font-semibold text-white transition-all hover:bg-white/[0.12] active:scale-95"
            >
              How it works
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

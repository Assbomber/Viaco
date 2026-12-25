const PILLARS = [
  {
    title: "Verified ID & selfie",
    body: "Every host and seat-requester completes a liveness selfie matched to government ID before private route chats unlock.",
    tone: "border-emerald-500/25 bg-emerald-500/10 text-emerald-400",
    path: "M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z",
  },
  {
    title: "Route trust trail",
    body: "No fake star ratings. Vouches come only from verified co-travelers who completed a logged route leg together.",
    tone: "border-amber-500/25 bg-amber-500/10 text-amber-400",
    path: "M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0zM15 10.5a3 3 0 11-6 0 3 3 0 016 0z",
  },
  {
    title: "Refundable commitment",
    body: "Optional refundable seat deposits stop last-minute no-shows, held in escrow until everyone checks in at departure.",
    tone: "border-violet-500/25 bg-violet-500/10 text-violet-400",
    path: "M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z",
  },
  {
    title: "City-level privacy",
    body: "Your live position is never shared. The map shows routes at city level only, and exact pickup points stay in private chat.",
    tone: "border-cyan-500/25 bg-cyan-500/10 text-cyan-400",
    path: "M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88",
  },
];

export function TrustPillars() {
  return (
    <section id="trust" aria-labelledby="trust-title" className="mx-auto max-w-7xl scroll-mt-16 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
      <div className="mb-10 flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">Safety first</p>
          <h2 id="trust-title" className="mt-2 font-display text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Built for real-world trust
          </h2>
        </div>
        <p className="max-w-md text-sm text-slate-400">
          Designed from day one to keep out spam, ghosting and sketchy DMs, so solo travelers can
          share real journeys safely.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {PILLARS.map((p) => (
          <div key={p.title} className="reveal space-y-3 rounded-2xl border border-white/[0.07] bg-obsidian-800/70 p-6">
            <span className={`flex h-11 w-11 items-center justify-center rounded-xl border ${p.tone}`}>
              <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d={p.path} />
              </svg>
            </span>
            <h3 className="font-display text-base font-bold text-white">{p.title}</h3>
            <p className="text-sm leading-relaxed text-slate-400">{p.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

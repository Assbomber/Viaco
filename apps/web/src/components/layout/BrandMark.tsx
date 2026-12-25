import Link from "next/link";

interface BrandMarkProps {
  /** Show the "Live route radar" tagline under the wordmark. */
  tagline?: boolean;
  size?: "sm" | "md";
}

/** Viaco logo: pulsing radar glyph + wordmark, always linking home. */
export function BrandMark({ tagline = true, size = "md" }: BrandMarkProps) {
  const box = size === "sm" ? "h-7 w-7 rounded-lg" : "h-9 w-9 rounded-xl";
  const glyph = size === "sm" ? "h-4 w-4" : "h-5 w-5";
  const word = size === "sm" ? "text-base" : "text-xl";

  return (
    <Link href="/" aria-label="Viaco home" className="group flex items-center gap-2.5">
      <span
        className={`relative flex items-center justify-center border border-emerald-500/30 bg-emerald-500/10 transition-colors group-hover:border-emerald-400/60 ${box}`}
      >
        <span className="absolute inline-flex h-3 w-3 animate-radar-pulse rounded-full bg-emerald-400/70" />
        <svg className={`relative text-emerald-400 ${glyph}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
          <circle cx="12" cy="12" r="9" strokeOpacity="0.35" />
          <circle cx="12" cy="12" r="5" strokeOpacity="0.6" />
          <circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" />
          <path d="M12 12L18.5 5.5" strokeLinecap="round" />
        </svg>
      </span>
      <span className="flex flex-col">
        <span className={`font-display font-extrabold leading-none tracking-tight text-white ${word}`}>Viaco</span>
        {tagline ? (
          <span className="mt-0.5 hidden text-[10px] font-medium tracking-wide text-slate-400 sm:block">
            LIVE ROUTE RADAR
          </span>
        ) : null}
      </span>
    </Link>
  );
}

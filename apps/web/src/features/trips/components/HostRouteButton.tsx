import Link from "next/link";

interface HostRouteButtonProps {
  /** Smaller button for the map toolbar. */
  compact?: boolean;
}

/** "Host a Route": opens the /host page, which asks signed-out visitors to log in. */
export function HostRouteButton({ compact = false }: HostRouteButtonProps) {
  return (
    <Link
      href="/host"
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl whitespace-nowrap bg-emerald-400 font-semibold text-slate-950 shadow-lg shadow-emerald-500/25 transition-all hover:bg-emerald-300 active:scale-95 ${
        compact ? "px-2.5 py-1.5 text-xs" : "px-3.5 py-2 text-xs sm:px-4 sm:text-sm"
      }`}
    >
      <svg className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24" aria-hidden>
        <path strokeLinecap="round" d="M12 5v14M5 12h14" />
      </svg>
      Host a Route
    </Link>
  );
}

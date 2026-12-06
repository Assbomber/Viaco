import type { ActivityEvent, ActivityKind } from "../types";

const KIND_COPY: Record<ActivityKind, { verb: string; dot: string }> = {
  joined: { verb: "joined", dot: "bg-emerald-400" },
  hosted: { verb: "opened seats on", dot: "bg-amber-400" },
  departed: { verb: "set off on", dot: "bg-cyan-400" },
  arrived: { verb: "arrived via", dot: "bg-violet-400" },
};

function timeAgo(minutes: number): string {
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.floor(minutes / 60)}h ago`;
}

function TickerItem({ event }: { event: ActivityEvent }) {
  const copy = KIND_COPY[event.kind];
  return (
    <li className="flex shrink-0 items-center gap-2.5 px-6 text-sm">
      <span className={`h-1.5 w-1.5 rounded-full ${copy.dot}`} />
      <span className="font-semibold text-white">{event.actor}</span>
      <span className="text-slate-400">{copy.verb}</span>
      <span className="font-medium text-slate-200">
        {event.from} <span className="text-emerald-400">→</span> {event.to}
      </span>
      <span className="font-mono-num text-xs text-slate-500">{timeAgo(event.minutesAgo)}</span>
    </li>
  );
}

/**
 * Infinite marquee of recent activity. The list is rendered twice so the CSS
 * `marquee` animation (translateX −50%) loops seamlessly; hover pauses it.
 */
export function ActivityTicker({ events }: { events: ActivityEvent[] }) {
  if (events.length === 0) return null;

  return (
    <section aria-label="Recent activity" className="group relative overflow-hidden border-b border-white/[0.06] bg-obsidian-950 py-4">
      <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-24 bg-gradient-to-r from-obsidian-950 to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-24 bg-gradient-to-l from-obsidian-950 to-transparent" />
      <div
        className="flex w-max animate-marquee group-hover:[animation-play-state:paused]"
        style={{ ["--marquee-duration" as string]: `${events.length * 6}s` }}
      >
        <ul className="flex">
          {events.map((e) => (
            <TickerItem key={e.id} event={e} />
          ))}
        </ul>
        <ul className="flex" aria-hidden="true">
          {events.map((e) => (
            <TickerItem key={`dup-${e.id}`} event={e} />
          ))}
        </ul>
      </div>
    </section>
  );
}

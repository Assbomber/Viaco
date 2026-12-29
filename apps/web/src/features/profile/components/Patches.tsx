"use client";

/**
 * Badges as embroidered patches sewn on a canvas pack. Earned ones are in full
 * colour with a tick; the rest are grey pencil outlines with what's left to do.
 */
import { useId, type ReactNode } from "react";
import type { Badge } from "../types";

const SHAPES = {
  shield: "M60 6L110 22V68Q108 108 60 126Q12 108 10 68V22z",
  circle: "M60 8a58 58 0 1 1-0.1 0z",
  hexagon: "M60 5L112 35V95L60 125 8 95V35z",
  arch: "M12 124V58a48 50 0 0 1 96 0V124z",
  diamond: "M60 4L115 66 60 128 5 66z",
};

const PATCHES: Record<string, { shape: keyof typeof SHAPES; cloth: string; thread: string; art: ReactNode }> = {
  first_route: {
    shape: "shield",
    cloth: "#b3472f",
    thread: "#ffd37a",
    art: (
      <>
        <path d="M22 98q20-30 40-18t34-30" strokeDasharray="5 5" />
        <path d="M48 68V26M48 28h32l-8 11 8 11H48" />
      </>
    ),
  },
  multi_stop: {
    shape: "hexagon",
    cloth: "#2b6f77",
    thread: "#f4ecd2",
    art: (
      <>
        <path d="M30 82c46 2-8-34 32-34 30 0 6-18 28-20" strokeDasharray="5 5" />
        <circle cx="30" cy="82" r="7" />
        <circle cx="62" cy="48" r="6" />
        <circle cx="90" cy="30" r="5" />
      </>
    ),
  },
  road_regular: {
    shape: "circle",
    cloth: "#3f4a8a",
    thread: "#f6c94c",
    art: (
      <>
        <path d="M34 52a28 28 0 0 1 50-8M86 26v19H68" />
        <path d="M86 72a28 28 0 0 1-50 8M34 98V79h18" />
      </>
    ),
  },
  good_host: {
    shape: "arch",
    cloth: "#7a3b5e",
    thread: "#ffd9a8",
    art: (
      <>
        <path d="M26 60L60 32l34 28M34 56v34h52V56" />
        <path d="M60 84c-18-11-12-28 0-17 12-11 18 6 0 17z" />
        <path d="M44 24l-4-9M60 20V10M76 24l4-9" />
      </>
    ),
  },
  state_hopper: {
    shape: "diamond",
    cloth: "#9a6b1f",
    thread: "#fff1c4",
    art: (
      <>
        <path d="M32 46l18-7 20 7 18-7v42l-18 7-20-7-18 7zM50 39v42M70 46v42" />
        <path d="M40 30q20-22 40 0" strokeDasharray="4 5" />
      </>
    ),
  },
  explorer: {
    shape: "circle",
    cloth: "#2e5e3e",
    thread: "#f3e3b0",
    art: (
      <>
        <circle cx="60" cy="58" r="28" />
        <path d="M74 44L66 64 46 72l8-20zM60 20v10M60 86v10M22 58h10M88 58h10" />
      </>
    ),
  },
  long_hauler: {
    shape: "shield",
    cloth: "#1f3552",
    thread: "#ff9f5a",
    art: (
      <>
        <path d="M34 78H22V38h50l18 20 10 4v16H88M50 78h22" />
        <path d="M62 45h8l11 13H62zM32 46h20v12H32z" />
        <circle cx="42" cy="78" r="8" />
        <circle cx="80" cy="78" r="8" />
        <path d="M14 96h24M50 96h24M86 96h20" />
      </>
    ),
  },
};

function Patch({ badge }: { badge: Badge }) {
  const id = useId();
  const patch = PATCHES[badge.id] ?? PATCHES.explorer;
  const outline = SHAPES[patch.shape];
  const done = badge.progress >= badge.target;
  const name = badge.name.toUpperCase();

  const sewn = (
    <>
      <path d={outline} fill={patch.cloth} />
      <path d={outline} fill={`url(#${id}-weave)`} />
      {/* Overlocked edge: fine stripes of thread. */}
      <path d={outline} fill="none" stroke={patch.thread} strokeWidth="7" />
      <path d={outline} fill="none" stroke={patch.cloth} strokeWidth="7" strokeDasharray="0.8 2.2" />
      <path d={outline} fill="none" stroke={patch.thread} strokeWidth="1.4" strokeDasharray="5 3.5" transform="translate(60 66) scale(0.85) translate(-60 -66)" />
      <g fill="none" stroke={patch.thread} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" transform="translate(60 54) scale(0.66) translate(-60 -60)">
        {patch.art}
      </g>
    </>
  );
  // The name rides a ribbon across the patch, so it fits every shape.
  const ribbon = (
    <>
      <path d="M2 88H118L110 98 118 108H2L10 98z" fill={patch.thread} stroke={patch.cloth} strokeWidth="1.5" />
      <text x="60" y="101.5" textAnchor="middle" fill="#1c1a17" fontSize={Math.min(10.5, 118 / name.length)} fontWeight="800" letterSpacing="0.6" fontFamily="var(--font-jakarta)">
        {name}
      </text>
    </>
  );

  return (
    <svg viewBox="-4 -4 128 140" className={`w-28 sm:w-32 ${done ? "pf-patch" : ""}`} aria-hidden>
      <defs>
        <pattern id={`${id}-weave`} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0H3" stroke="#fff" strokeOpacity="0.13" strokeWidth="1.2" />
          <path d="M0 0V3" stroke="#000" strokeOpacity="0.18" strokeWidth="1.2" />
        </pattern>
      </defs>
      {done ? (
        <>
          {sewn}
          {ribbon}
          {/* A tick seal, so "earned" reads without relying on colour. */}
          <circle cx="104" cy="18" r="14" fill="#ffd37a" stroke="#2b3a33" strokeWidth="3" />
          <path d="M97 18l5 5 9-10" fill="none" stroke="#1c1a17" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          {/* Only the pencil pattern: no colour until it's earned. */}
          <path d={outline} fill="#000" fillOpacity="0.18" stroke="#cfd8c8" strokeOpacity="0.55" strokeWidth="1.5" strokeDasharray="4 4" />
          <g fill="none" stroke="#cfd8c8" strokeOpacity="0.45" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" transform="translate(60 56) scale(0.7) translate(-60 -60)">
            {patch.art}
          </g>
          <text x="60" y="101.5" textAnchor="middle" fill="#cfd8c8" fillOpacity="0.7" fontSize={Math.min(10.5, 108 / name.length)} fontWeight="800" letterSpacing="0.6" fontFamily="var(--font-jakarta)">
            {name}
          </text>
        </>
      )}
    </svg>
  );
}

const isEarned = (badge: Badge) => badge.progress >= badge.target;
const share = (badge: Badge) => badge.progress / badge.target;

/** Earned patches first, then the rest, closest to completion first. */
export function PatchBoard({ badges, own }: { badges: Badge[]; own: boolean }) {
  const groups = [
    { title: own ? "You have" : "Earned", list: badges.filter(isEarned) },
    { title: own ? "Still to earn" : "Not yet earned", list: badges.filter((b) => !isEarned(b)).sort((a, b) => share(b) - share(a)) },
  ].filter((group) => group.list.length > 0);

  return (
    <div className="pf-canvas space-y-8 px-4 py-8">
      {groups.map((group) => (
        <div key={group.title}>
          <h3 className="mb-5 flex items-center gap-3 px-3 font-display text-sm font-extrabold tracking-widest text-[#f2ead6] uppercase">
            {group.title}
            <span className="font-mono-num rounded-full bg-[#f2ead6] px-2 text-xs text-[#2b3a33]">{group.list.length}</span>
            <span aria-hidden className="flex-1 border-t border-dashed border-[#e9e0be]/30" />
          </h3>
          <ul className="flex flex-wrap justify-center gap-x-3 gap-y-8 sm:gap-x-12">
            {group.list.map((badge) => (
              <li key={badge.id} className="flex w-36 flex-col items-center text-center">
                <Patch badge={badge} />
                <p className="sr-only">{badge.name}</p>
                <p className="mt-2 text-[11px] leading-4 text-[#d5ddce]">{badge.description}</p>
                {isEarned(badge) ? null : (
                  <>
                    <div
                      role="progressbar"
                      aria-label={`${badge.name} progress`}
                      aria-valuenow={badge.progress}
                      aria-valuemin={0}
                      aria-valuemax={badge.target}
                      className="mt-2 h-1.5 w-24 overflow-hidden rounded-full bg-black/35"
                    >
                      <div className="h-full bg-[#ffd37a]" style={{ width: `${share(badge) * 100}%` }} />
                    </div>
                    <p className="font-mono-num mt-1 text-[11px] font-bold text-[#f2ead6]">
                      {(badge.target - badge.progress).toLocaleString()} {badge.id === "long_hauler" ? "km" : "more"} to go
                    </p>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

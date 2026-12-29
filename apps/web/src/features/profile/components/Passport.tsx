"use client";

/**
 * City Passport: an illustrated postage stamp per city, cancelled with a dated
 * postmark. The scenery follows the city's state, not the city itself.
 * Paper and ink colours are fixed: a passport page is cream in either theme.
 */
import { Fragment, useCallback, useId, useState, type ReactNode } from "react";
import type { City } from "@/features/trips/types";
import type { Profile } from "../types";
import { PostcardTray } from "./PostcardTray";

type Scene = "mountain" | "coast" | "desert" | "forest" | "town";

const SCENES: Array<[RegExp, Scene]> = [
  [/ladakh|himachal|uttarakhand|kashmir|sikkim|arunachal|meghalaya|nagaland/i, "mountain"],
  [/goa|kerala|andaman|puducherry|lakshadweep/i, "coast"],
  [/rajasthan|gujarat/i, "desert"],
  [/karnataka|assam|madhya|chhattisgarh|jharkhand|odisha/i, "forest"],
];

/** sky, sun, far, near */
const PALETTES: Record<Scene, string[][]> = {
  mountain: [["#9cc3d5", "#f6e3b4", "#5b7c99", "#2f4a66"], ["#e8b4a0", "#fbe9c6", "#8a6d8f", "#49395c"]],
  coast: [["#f2a65a", "#fce6a6", "#2a8c8a", "#135457"], ["#8fd0d8", "#fdf0b8", "#2f7fa8", "#174a70"]],
  desert: [["#f4c27a", "#fff0c2", "#d07b45", "#94452f"], ["#c96f6a", "#f9d99a", "#c9874a", "#7c4a2d"]],
  forest: [["#b8d8ba", "#f8edbb", "#4f8a5b", "#24533c"], ["#e9c893", "#fdf2cf", "#6f8f4e", "#34502f"]],
  town: [["#c9b6e4", "#fbe3b0", "#7566a3", "#3f356b"], ["#f3b391", "#fff1c9", "#a8586b", "#5d2f49"]],
};

function hash(text: string): number {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

function Scenery({ scene, far, near, light }: { scene: Scene; far: string; near: string; light: string }) {
  switch (scene) {
    case "mountain":
      return (
        <>
          <path d="M8 74L34 40l16 20 18-32 24 42v22H8z" fill={far} />
          <path d="M68 28l-9 16 6-3 5 5 4-4 5 2zM34 40l-7 9 7-3 7 4z" fill="#fff" />
          <path d="M8 82l26-18 20 14 18-12 20 14v12H8z" fill={near} />
        </>
      );
    case "coast":
      return (
        <>
          <path d="M8 64h84v28H8z" fill={far} />
          <path d="M14 72q5-3 10 0t10 0M54 70q5-3 10 0t10 0M40 80q5-3 10 0t10 0" fill="none" stroke={light} strokeWidth="1.2" />
          <path d="M8 92V80q22-8 44 12z" fill={near} />
          <path d="M22 84q8-20 2-40" fill="none" stroke={near} strokeWidth="3" />
          <path d="M24 44q-12-8-18 4 10-6 18-4zm0 0q2-14 16-12-12 2-16 12zm0 0q14-4 18 10-8-10-18-10zm0 0q-10 0-12 12 4-10 12-12z" fill={near} />
        </>
      );
    case "desert":
      return (
        <>
          <path d="M8 70q22-18 44-2t40-6v30H8z" fill={far} />
          <path d="M58 66V46q9-16 18 0v20h-6V54q-3-7-6 0v12z" fill={near} />
          <path d="M8 82q28-18 52 0t32-4v14H8z" fill={near} />
        </>
      );
    case "forest":
      return (
        <>
          <path d="M8 66q18-22 36-4 18-26 48-2v32H8z" fill={far} />
          {[16, 30, 46, 64, 80].map((x, i) => (
            <path key={x} d={`M${x} ${58 + (i % 2) * 8}l9 18h-5l8 14H${x - 12}l8-14h-5z`} fill={near} />
          ))}
        </>
      );
    default:
      return (
        <>
          <path d="M8 92V62h12V50h10v14h8V44q9-18 18 0v20h8V54h12v12h16v26z" fill={far} />
          <path d="M8 92V76h16V66h12v14h18V70h14v10h24v12z" fill={near} />
          <path d="M46 36v-8" stroke={far} strokeWidth="2" />
        </>
      );
  }
}

function CityStamp({ city, date, visits }: { city: City; date: string; visits: number }) {
  const id = useId();
  const seed = hash(city.id);
  const scene = SCENES.find(([re]) => re.test(city.region))?.[1] ?? "town";
  const [sky, sun, far, near] = PALETTES[scene][seed % 2];
  const name = city.name.toUpperCase();
  const holes = (count: number, step: number) => Array.from({ length: count + 1 }, (_, i) => i * step);

  return (
    <svg
      viewBox="0 0 120 132"
      className="w-full drop-shadow-md"
      style={{ rotate: `${(seed % 11) - 5}deg` }}
      role="img"
      aria-label={`${city.name}, first visited ${date}, ${visits} ${visits === 1 ? "visit" : "visits"}`}
    >
      <mask id={`${id}-perforation`}>
        <rect width="100" height="120" fill="#fff" />
        {holes(10, 10).map((x) => (
          <g key={x}>
            <circle cx={x} cy="0" r="3.4" />
            <circle cx={x} cy="120" r="3.4" />
          </g>
        ))}
        {holes(12, 10).map((y) => (
          <g key={y}>
            <circle cx="0" cy={y} r="3.4" />
            <circle cx="100" cy={y} r="3.4" />
          </g>
        ))}
      </mask>
      <g transform="translate(4 8)">
        <g mask={`url(#${id}-perforation)`}>
          <rect width="100" height="120" fill="#fffaf0" />
          <rect x="8" y="8" width="84" height="84" fill={sky} />
          <clipPath id={`${id}-window`}>
            <rect x="8" y="8" width="84" height="84" />
          </clipPath>
          <g clipPath={`url(#${id}-window)`}>
            <circle cx={28 + (seed % 46)} cy="28" r="10" fill={sun} />
            <Scenery scene={scene} far={far} near={near} light={sun} />
          </g>
          <text x="50" y="105" textAnchor="middle" fontSize={Math.min(12, 110 / name.length)} fontWeight="800" fill={near} fontFamily="var(--font-jakarta)" letterSpacing="0.5">
            {name}
          </text>
          <text x="50" y="113" textAnchor="middle" fontSize="5.5" fill="#7a6f5d" fontFamily="var(--font-jetbrains-mono)" letterSpacing="1">
            {(city.region || city.country_code).toUpperCase().slice(0, 22)}
          </text>
        </g>
      </g>

      {/* The postmark, struck across the corner. */}
      <g transform={`translate(88 28) rotate(${(seed % 40) - 20})`} fill="none" stroke="#3a2f55" strokeWidth="1.3" opacity="0.82">
        <circle r="24" />
        <circle r="15" />
        <path d="M-24 -6q-8-5-16 0t-16 0M-24 2q-8-5-16 0t-16 0M-24 10q-8-5-16 0t-16 0" />
        <path id={`${id}-ring`} d="M0 -17.5a17.5 17.5 0 1 1-0.1 0" stroke="none" />
        <g stroke="none" fill="#3a2f55" fontFamily="var(--font-jetbrains-mono)" fontWeight="800">
          <text fontSize="6">
            <textPath href={`#${id}-ring`} textLength="108">VIACO ✦ ARRIVED ✦</textPath>
          </text>
          <text textAnchor="middle" y="0" fontSize="6.5">{date}</text>
          <text textAnchor="middle" y="8" fontSize="6">×{visits}</text>
        </g>
      </g>
    </svg>
  );
}

function PassportPage({ number, children }: { number: number; children: ReactNode }) {
  return (
    <div className="pf-paper">
      <p className="font-mono-num mb-4 flex justify-between text-[9px] tracking-[0.3em] text-[#8a7a5c] uppercase">
        <span>{number % 2 ? "City entries" : "Viaco passport"}</span>
        <span>{String(number).padStart(2, "0")}</span>
      </p>
      {/* `dense` lets later stamps fill the row beside an open tray's stamp. */}
      <ul className="grid grid-flow-row-dense grid-cols-2 content-start gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-3">{children}</ul>
    </div>
  );
}

/** An open passport: stamped cities, then empty slots waiting for the wishlist. */
export function Passport({
  profile,
  own,
  scriptClass,
  onChanged,
}: {
  profile: Profile;
  own: boolean;
  scriptClass: string;
  onChanged: () => void;
}) {
  const { passport, wishlist } = profile;
  const [open, setOpen] = useState<{ city: string; closing: boolean } | null>(null);
  const postcards = profile.postcards ?? [];
  const canAdd = own && Boolean(profile.postcards_enabled);
  const dreams = wishlist.filter((w) => !passport.some((s) => s.city.id === w.city.id));
  const fold = () => setOpen((o) => o && { ...o, closing: true });
  const folded = useCallback(() => setOpen(null), []);

  const slots: ReactNode[] = passport.map((stamp) => {
    const cards = postcards.filter((p) => p.city_id === stamp.city.id);
    const art = (
      <CityStamp
        city={stamp.city}
        date={new Date(stamp.first_visited)
          .toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" })
          .toUpperCase()}
        visits={stamp.visits}
      />
    );
    if (cards.length === 0 && !canAdd) return <li key={stamp.city.id}>{art}</li>;
    const isOpen = open?.city === stamp.city.id;
    return (
      <Fragment key={stamp.city.id}>
        <li>
          <button
            type="button"
            onClick={() => (isOpen ? fold() : setOpen({ city: stamp.city.id, closing: false }))}
            aria-expanded={isOpen}
            aria-label={`Postcards from ${stamp.city.name} (${cards.length})`}
            className="group relative block w-full cursor-pointer"
          >
            {/* The latest print pokes out from behind the stamp until the tray takes it. */}
            {cards[0] && !isOpen ? (
              <span className="absolute top-0 right-0 w-3/5 rotate-12 bg-white p-1 pb-3 shadow-md transition-transform group-hover:translate-x-2 group-hover:rotate-[18deg] motion-reduce:transition-none">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={cards[0].url} alt="" loading="lazy" className="aspect-square w-full object-cover" />
              </span>
            ) : null}
            <span className={`relative block transition-transform motion-reduce:transition-none ${isOpen ? "scale-105 -rotate-3" : "group-hover:-rotate-3"}`}>
              {art}
            </span>
            <span className="font-mono-num absolute right-0 bottom-0 rounded-full bg-[#14493b] px-2 py-0.5 text-[10px] font-bold text-[#f2ead6] shadow">
              {cards.length > 0 ? `${cards.length} ✉` : "+ photo"}
            </span>
          </button>
        </li>
        {isOpen ? (
          <PostcardTray
            city={stamp.city}
            postcards={cards}
            canAdd={canAdd}
            own={own}
            scriptClass={scriptClass}
            closing={open.closing}
            onClose={fold}
            onClosed={folded}
            onChanged={onChanged}
          />
        ) : null}
      </Fragment>
    );
  });
  // At least one full row on each page.
  const blanks = Math.max(2, 12 - slots.length);
  for (let i = 0; i < blanks; i++) {
    slots.push(
      <li key={`blank-${i}`} className="flex aspect-[10/11] items-center justify-center border-2 border-dashed border-[#c9b994] p-2 text-center">
        <span className={`${scriptClass} -rotate-6 text-xl leading-5 text-[#9a8862]`}>{dreams[i] ? `${dreams[i].city.name}?` : ""}</span>
      </li>,
    );
  }
  const half = Math.ceil(slots.length / 2);

  return (
    <div className="pf-booklet">
      <div className="grid md:grid-cols-2">
        <PassportPage number={1}>{slots.slice(0, half)}</PassportPage>
        <PassportPage number={2}>{slots.slice(half)}</PassportPage>
      </div>
    </div>
  );
}

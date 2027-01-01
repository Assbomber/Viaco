"use client";

import dynamic from "next/dynamic";
import { Caveat } from "next/font/google";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { buildSearchUrl } from "@/features/trips/lib/searchUrl";
import { ApiError } from "@/lib/api/client";
import { setTripHidden } from "../api";
import { PACES, TRAVEL_STYLES, type Profile, type ProfileTrip } from "../types";
import { RadarPrint } from "./art";
import { Ascent } from "./Ascent";
import { EditProfileDialog } from "./EditProfileDialog";
import { Passport } from "./Passport";
import { PatchBoard } from "./Patches";
import "./profile.css";

const TrailMap = dynamic(() => import("./TrailMap").then((m) => m.TrailMap), { ssr: false });

/** For the traveler's own words. */
const hand = Caveat({ subsets: ["latin"], weight: ["500", "700"], display: "swap" });

const labelClass = "font-mono-num text-[10px] tracking-[0.18em] text-fg-subtle uppercase";

function format(iso: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(iso).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
}

const monthYear = (iso: string) => format(iso, { month: "short", year: "numeric" });

/** The two code lines at the foot of a passport. */
function machineLines(profile: Profile): string[] {
  const clean = (text: string) =>
    text.normalize("NFKD").replace(/[^A-Za-z0-9 ]/g, "").trim().toUpperCase().replace(/ +/g, "<");
  const line = (text: string) => text.padEnd(60, "<").slice(0, 60);
  return [
    line(`P<VIA<<${clean(profile.name) || "TRAVELER"}`),
    line(
      `${profile.id.replace(/-/g, "").slice(0, 9).toUpperCase()}<${profile.member_since.slice(0, 10).replace(/-/g, "")}<<${profile.stats.cities}CITIES<<${profile.stats.distance_km}KM`,
    ),
  ];
}

function Section({ id, title, note, children }: { id: string; title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 id={id} className="font-display text-2xl font-extrabold tracking-tight text-fg">
          {title}
        </h2>
        <span aria-hidden className="hidden flex-1 self-center border-t border-dashed border-line sm:block" />
        {note ? <p className="text-xs text-fg-muted">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function ProfileView({ profile, own, reload }: { profile: Profile; own: boolean; reload: () => void }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const { stats, rank, badges, passport, wishlist } = profile;
  const travelled = profile.trips.filter((t) => t.state === "completed");
  const earned = badges.filter((b) => b.progress >= b.target).length;

  const blanks = [
    [!profile.bio, "a bio"],
    [!profile.home_city, "your home city"],
    [profile.languages.length === 0, "languages"],
    [profile.travel_styles.length === 0, "trips you enjoy"],
    [!profile.pace, "your travel pace"],
    [wishlist.length === 0, "a dream destination"],
  ]
    .filter(([empty]) => empty)
    .map(([, label]) => label);

  const toggleHidden = async (trip: ProfileTrip) => {
    setError(null);
    try {
      await setTripHidden(trip.id, !trip.hidden);
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't update the trip.");
    }
  };

  const passFields = [
    ["Home", profile.home_city?.name ?? "—"],
    ["Next stop", wishlist[0]?.city.name ?? "Anywhere"],
    ["Since", monthYear(profile.member_since)],
    ["Speaks", profile.languages.join(", ") || "—"],
    ["Pace", profile.pace ? PACES[profile.pace] : "—"],
    ["Rank", rank.name],
  ];

  return (
    <div className="space-y-14">
      <div>
        {own ? (
          <div className="mb-3 flex justify-end gap-2">
            <Link href={`/users/${profile.id}`} className="btn btn-secondary px-4 py-2 text-sm font-semibold">
              View as others see it
            </Link>
            <button type="button" onClick={() => setEditing(true)} className="btn btn-primary px-4 py-2 text-sm font-bold">
              Edit profile
            </button>
          </div>
        ) : null}

        <header className="pf-pass grid md:grid-cols-[minmax(0,1fr)_17rem]">
          <div className="min-w-0 p-6 sm:p-8">
            <p className={`${labelClass} mb-5 text-accent`}>Viaco traveler pass{profile.email_verified ? " · email verified" : ""}</p>
            <div className="flex items-center gap-5">
              <div className="shrink-0 -rotate-3 rounded-xl border border-line bg-raised p-1.5 pb-4 shadow-lg shadow-black/25">
                {profile.avatar_url && !avatarFailed ? (
                  // Google avatar URLs are external and tiny; next/image adds nothing here.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={profile.avatar_url}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="h-20 w-20 rounded-lg object-cover sm:h-24 sm:w-24"
                  />
                ) : (
                  <span className={`${hand.className} flex h-20 w-20 items-center justify-center rounded-lg bg-emerald-500/15 text-6xl text-accent-soft sm:h-24 sm:w-24`}>
                    {profile.name.charAt(0).toUpperCase()}
                  </span>
                )}
              </div>
              <h1 className="min-w-0 font-display text-3xl leading-none font-extrabold tracking-tighter break-words text-fg sm:text-5xl">
                {profile.name}
              </h1>
            </div>

            {profile.bio ? (
              <p className={`${hand.className} mt-5 -rotate-1 text-2xl leading-7 break-words text-fg-secondary`}>“{profile.bio}”</p>
            ) : null}

            <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
              {passFields.map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className={labelClass}>{label}</dt>
                  <dd className="font-display text-base font-bold break-words text-fg">{value}</dd>
                </div>
              ))}
            </dl>
            {profile.travel_styles.length > 0 ? (
              <ul className="mt-5 flex flex-wrap gap-x-3 gap-y-1">
                {profile.travel_styles.map((s) => (
                  <li key={s} className={`${hand.className} text-xl text-warning`}>
                    #{(TRAVEL_STYLES[s] ?? s).toLowerCase()}
                  </li>
                ))}
              </ul>
            ) : null}
            {own && profile.email ? <p className="mt-4 text-xs break-all text-fg-subtle">{profile.email} · only you see this</p> : null}
          </div>

          <div className="pf-stub flex flex-col items-center justify-center gap-2 p-6">
            <RadarPrint profile={profile} />
            <p className="font-mono-num text-3xl font-bold text-fg">
              {stats.distance_km.toLocaleString()}
              <span className="ml-1 text-sm text-fg-muted">km</span>
            </p>
            <p className={labelClass}>Your radar print</p>
          </div>

          <div aria-hidden className="font-mono-num overflow-hidden border-t border-line bg-canvas/70 px-6 py-3 text-xs leading-5 tracking-[0.2em] whitespace-nowrap text-fg-subtle sm:px-8 md:col-span-2">
            {machineLines(profile).map((l) => (
              <p key={l}>{l}</p>
            ))}
          </div>
        </header>

        {own && blanks.length > 0 ? (
          <button type="button" onClick={() => setEditing(true)} className={`${hand.className} mt-3 ml-2 cursor-pointer text-left text-xl text-warning hover:underline`}>
            ↑ Still blank on your pass: {blanks.join(", ")}
          </button>
        ) : null}
      </div>

      <dl aria-label="Logbook" className="grid grid-cols-2 gap-y-6 border-y border-line py-6 sm:grid-cols-4">
        {[
          ["trips completed", stats.trips],
          ["cities stamped", stats.cities],
          ["states & regions", stats.regions],
          ["days on the road", stats.days_on_road],
        ].map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse border-l-2 border-accent/50 pl-4">
            <dt className={`${hand.className} text-xl text-fg-muted`}>{label}</dt>
            <dd className="font-mono-num text-5xl font-bold tracking-tighter text-fg">{String(value).padStart(2, "0")}</dd>
          </div>
        ))}
      </dl>

      <Section id="trail-heading" title={own ? "My Trail" : "Trail"} note="Ended trips only, city level. Never live location.">
        {travelled.length > 0 ? (
          <div className="rounded-3xl border border-line p-2">
            <div className="h-80 overflow-hidden rounded-2xl sm:h-[28rem]">
              <ErrorBoundary fallback={<p className="p-4 text-sm text-fg-muted">The map couldn&apos;t start on this device.</p>}>
                <TrailMap trips={travelled} />
              </ErrorBoundary>
            </div>
          </div>
        ) : (
          <div className="rounded-3xl border-2 border-dashed border-line px-6 py-12 text-center">
            <svg viewBox="0 0 240 50" className="mx-auto h-12 w-60 text-accent" aria-hidden>
              <path d="M12 38C60 -6 108 66 156 22s58-6 72-10" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="2 8" strokeLinecap="round" />
              <circle cx="12" cy="38" r="5" fill="currentColor" />
            </svg>
            <p className={`${hand.className} mt-3 text-2xl text-fg-muted`}>The first line appears when a trip ends.</p>
          </div>
        )}
      </Section>

      <Section id="passport-heading" title="City Passport" note={`${passport.length} ${passport.length === 1 ? "stamp" : "stamps"} · tap one for its postcards`}>
        <Passport profile={profile} own={own} scriptClass={hand.className} onChanged={reload} />
      </Section>

      <Section id="rank-heading" title="The ascent" note="Each completed trip takes you higher">
        <Ascent trips={stats.trips} />
      </Section>

      <Section id="badges-heading" title="Patches" note={`${earned} of ${badges.length} sewn on`}>
        <PatchBoard badges={badges} own={own} />
      </Section>

      <div className="grid gap-14 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
        <Section id="trips-heading" title={own ? "Ticket stubs" : "Trips"}>
          {own ? <p className="-mt-3 mb-4 text-xs text-fg-muted">Hidden trips don&apos;t show or count on your public profile.</p> : null}
          {error ? (
            <p role="alert" className="mb-3 text-xs text-danger">
              {error}
            </p>
          ) : null}
          {profile.trips.length === 0 ? <p className={`${hand.className} text-2xl text-fg-muted`}>No tickets yet.</p> : null}
          <ul className="space-y-3">
            {profile.trips.map((trip) => (
              <li
                key={trip.id}
                className={`flex overflow-hidden rounded-2xl border border-line bg-surface ${trip.hidden || trip.state === "cancelled" ? "opacity-55" : ""}`}
              >
                <div className="flex w-20 shrink-0 flex-col items-center justify-center border-r-2 border-dashed border-line bg-emerald-500/10 py-3">
                  <span className="font-mono-num text-2xl font-bold text-fg">{format(trip.departure_date, { day: "2-digit" })}</span>
                  <span className={labelClass}>{format(trip.departure_date, { month: "short" })}</span>
                  <span className="font-mono-num text-[10px] text-fg-subtle">{trip.departure_date.slice(0, 4)}</span>
                </div>
                <Link href={`/trips/${trip.id}`} className="group min-w-0 flex-1 px-4 py-3">
                  <span className={labelClass}>
                    {trip.state}
                    {trip.hosted ? "" : " · joined"}
                    {trip.hidden ? " · hidden" : ""}
                  </span>
                  <ol className="mt-1 flex flex-wrap items-center gap-y-1">
                    {trip.cities.map((city, i) => (
                      <li key={city.id} className="flex items-center">
                        {i > 0 ? <span aria-hidden className="mx-2 w-6 border-t-2 border-dotted border-accent/70" /> : null}
                        <span className="font-display text-sm font-bold text-fg group-hover:underline">{city.name}</span>
                      </li>
                    ))}
                  </ol>
                </Link>
                {own ? (
                  <button
                    type="button"
                    onClick={() => void toggleHidden(trip)}
                    className="shrink-0 cursor-pointer px-4 text-xs font-semibold text-fg-muted transition-colors hover:bg-tint/[0.05] hover:text-fg"
                  >
                    {trip.hidden ? "Show" : "Hide"}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </Section>

        <Section id="wishlist-heading" title="Next up">
          {wishlist.length === 0 ? (
            <p className={`${hand.className} text-2xl text-fg-muted`}>No tags on the bag yet.</p>
          ) : (
            <ul className="space-y-3">
              {wishlist.map(({ city, upcoming_trips }) => (
                <li key={city.id}>
                  <Link href={buildSearchUrl({ destId: city.id, destLabel: city.name })} className="pf-tag">
                    <span className={`${hand.className} block truncate text-2xl leading-6 font-bold text-fg`}>{city.name}</span>
                    <span className={labelClass}>
                      {upcoming_trips > 0 ? `${upcoming_trips} ${upcoming_trips === 1 ? "trip" : "trips"} heading there` : "no trips yet"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      {editing ? (
        <EditProfileDialog
          profile={profile}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            reload();
          }}
        />
      ) : null}
    </div>
  );
}

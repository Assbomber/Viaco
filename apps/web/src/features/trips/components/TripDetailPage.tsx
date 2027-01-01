"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { buildMapUrl } from "@/features/map/lib/mapUrl";
import { ToastBanner } from "@/components/ui/ToastBanner";
import { useSession } from "@/features/auth/hooks/useSession";
import { CampfireDock } from "@/features/chat/components/CampfireDock";
import { ChatPanel } from "@/features/chat/components/ChatPanel";
import { useConversations } from "@/features/chat/hooks/useConversations";
import { useChatSignals } from "@/features/chat/hooks/useLiveResource";
import { chatUrlSchema, tripChatUrl } from "@/features/chat/lib/chatUrl";
import { CrewSection } from "@/features/membership/components/CrewSection";
import { JoinAction } from "@/features/membership/components/JoinAction";
import { RequestDialog } from "@/features/membership/components/RequestDialog";
import { useTripCrew } from "@/features/membership/hooks/useTripCrew";
import { ApiError } from "@/lib/api/client";
import { readUrlState } from "@/lib/urlState";
import { getTrip } from "../api";
import { formatMinorUnits } from "../lib/money";
import { formatShortDate } from "../lib/tripDates";
import type { City, Trip } from "../types";
import { HostControls } from "./HostControls";

const TOAST_MS = 4000;

type LoadState =
  | { status: "loading" }
  | { status: "ready"; trip: Trip; closed: ClosedReason | null }
  | { status: "error"; notFound: boolean };

/** Why a trip is read-only. */
type ClosedReason = "Trip cancelled" | "Trip ended";

function closedReason(trip: Trip): ClosedReason | null {
  if (trip.status === "cancelled") return "Trip cancelled";
  return Date.parse(trip.closes_at) <= Date.now() ? "Trip ended" : null;
}

/** A content card of the page. */
const cardClass = "rounded-2xl border border-line bg-raised p-5 sm:p-6";
const labelClass = "block text-[10px] font-semibold tracking-wider text-fg-subtle uppercase";
const ghostButtonClass =
  "min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-tint/[0.1] bg-tint/[0.03] px-3 text-xs font-semibold text-fg-secondary transition-colors hover:border-emerald-500/40 hover:text-fg";

const MAP_ICON =
  "M9 6.75V15m6-6v8.25m.503 3.498l4.875-2.437c.381-.19.622-.58.622-1.006V4.82c0-.836-.88-1.38-1.628-1.006l-3.869 1.934c-.317.159-.69.159-1.006 0L9.503 3.252a1.125 1.125 0 00-1.006 0L3.622 5.689C3.24 5.88 3 6.27 3 6.695V19.18c0 .836.88 1.38 1.628 1.006l3.869-1.934c.317-.159.69-.159 1.006 0l4.994 2.497c.317.158.69.158 1.006 0z";

/**
 * The /trips/[id] page, from the prototype's Trip Details: a hero with the
 * cover and route, the stops in order, summary, itinerary and host, and a
 * price card that stays in view (a bottom bar on phones). Search results, the
 * search map and the live map all open it.
 */
export function TripDetailPage() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const session = useSession();
  // The result for the trip it was loaded for; another id means it is still loading.
  const [loaded, setLoaded] = useState<{ id: string; state: LoadState } | null>(null);
  const state: LoadState = loaded?.id === id ? loaded.state : { status: "loading" };
  const [toast, setToast] = useState<string | null>(null);
  // Just published from /host: say so once, then drop the flag so a reload doesn't repeat it.
  const justPublished = useRef(searchParams.get("published") === "1");
  // Bumped to fetch the trip again, e.g. when its seats change.
  const [revision, setRevision] = useState(0);
  const reloadTrip = useCallback(() => setRevision((n) => n + 1), []);
  useChatSignals(session.status === "authenticated", (signal) => {
    if (signal.type === "resync" || (signal.type === "membership" && signal.trip_id === id)) reloadTrip();
  });

  useEffect(() => {
    const controller = new AbortController();
    getTrip(id, controller.signal)
      .then((trip) => {
        setLoaded({ id, state: { status: "ready", trip, closed: closedReason(trip) } });
        if (justPublished.current) {
          justPublished.current = false;
          setToast(`Live on the radar: ${trip.origin.name} → ${trip.destination.name}`);
          router.replace(`/trips/${id}`, { scroll: false });
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        const notFound = err instanceof ApiError && (err.status === 404 || err.status === 400);
        // A failed refresh keeps the trip on screen.
        setLoaded((prev) =>
          prev?.id === id && prev.state.status === "ready" ? prev : { id, state: { status: "error", notFound } }
        );
      });
    return () => controller.abort();
  }, [id, router, revision]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const share = async (trip: Trip) => {
    const url = `${window.location.origin}/trips/${trip.id}`;
    const title = `${trip.origin.name} → ${trip.destination.name} on Viaco`;
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
      } catch {
        // The share sheet was closed: nothing to do.
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setToast("Link copied");
    } catch {
      setToast("Couldn't copy the link");
    }
  };

  const trip = state.status === "ready" ? state.trip : null;
  const userId = session.status === "authenticated" ? session.user.id : null;

  return (
    <div className={`surface-flat mx-auto w-full max-w-6xl px-4 pt-5 sm:px-6 lg:px-8 lg:pb-16 ${trip ? "pb-32" : "pb-16"}`}>
      {trip ? (
        <div className="flex items-center justify-end gap-2">
          <Link href={buildMapUrl({ cityId: trip.origin.id, cityName: trip.origin.name })} className={`${ghostButtonClass} hidden sm:inline-flex`}>
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d={MAP_ICON} />
            </svg>
            See on live map
          </Link>
          <button type="button" onClick={() => void share(trip)} className={`${ghostButtonClass} inline-flex`}>
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M7.217 10.907a2.25 2.25 0 100 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186l9.566-5.314m-9.566 7.5l9.566 5.314m0 0a2.25 2.25 0 103.935 2.186 2.25 2.25 0 00-3.935-2.186zm0-12.814a2.25 2.25 0 103.933-2.185 2.25 2.25 0 00-3.933 2.185z"
              />
            </svg>
            Share
          </button>
        </div>
      ) : null}

      <div className={trip ? "mt-3" : undefined}>
        {state.status === "loading" ? (
          <TripSkeleton />
        ) : state.status === "error" ? (
          <TripUnavailable notFound={state.notFound} />
        ) : (
          <TripDetails
            key={state.trip.id}
            trip={state.trip}
            closed={state.closed}
            userId={userId}
            onShare={() => void share(state.trip)}
            onChanged={reloadTrip}
            onError={setToast}
          />
        )}
      </div>
      <ToastBanner message={toast} />
    </div>
  );
}

interface TripDetailsProps {
  trip: Trip;
  closed: ClosedReason | null;
  /** Null while signed out. */
  userId: string | null;
  onShare: () => void;
  onChanged: () => void;
  onError: (message: string) => void;
}

function TripDetails({ trip, closed, userId, onShare, onChanged, onError }: TripDetailsProps) {
  const isHost = userId === trip.host.id;
  // A closed trip is read-only: nothing about its crew or chat is loaded or offered.
  const actorId = closed ? null : userId;
  const crewState = useTripCrew(trip.id, actorId, onChanged, onError);
  const { conversations, loading: chatLoading } = useConversations(actorId, trip.id);
  const router = useRouter();
  const openChatId = readUrlState(chatUrlSchema, useSearchParams()).chat;
  const setOpenChat = (conversationId: string | null) => router.replace(tripChatUrl(trip.id, conversationId), { scroll: false });
  const [requesting, setRequesting] = useState(false);
  const crewChat = conversations.find((c) => c.kind === "crew");
  const joinAction = closed ? null : (
    <JoinAction
      tripId={trip.id}
      seatsAvailable={trip.seats_available}
      signedIn={userId !== null}
      state={crewState}
      conversations={conversations}
      onRequest={() => setRequesting(true)}
      onOpenChat={setOpenChat}
    />
  );
  const itinerary = trip.itinerary ?? [];
  const stopsOnTheWay = Math.max(0, trip.stops.length - 2);
  const dateRange =
    trip.end_date && trip.end_date !== trip.departure_date
      ? `${formatShortDate(trip.departure_date)} – ${formatShortDate(trip.end_date)}`
      : formatShortDate(trip.departure_date);

  return (
    <article aria-labelledby="trip-title">
      <TripHero trip={trip} isHost={isHost} closed={closed} dateRange={dateRange} stopsOnTheWay={stopsOnTheWay} />

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="order-2 min-w-0 space-y-6 lg:order-none">
          <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <Fact label="From City">
              <span className="block truncate">{trip.origin.name}</span>
            </Fact>
            <Fact label="To City">
              <span className="block truncate">{trip.destination.name}</span>
            </Fact>
            <Fact label="Departure Date">{formatShortDate(trip.departure_date)}</Fact>
            <Fact label="Duration">
              {trip.duration_days} {trip.duration_days === 1 ? "day" : "days"}
            </Fact>
          </dl>

          {isHost && !closed ? <HostControls trip={trip} onCancelled={onChanged} /> : null}

          {actorId ? (
            <CrewSection
              tripId={trip.id}
              seatsAvailable={trip.seats_available}
              state={crewState}
              userId={actorId}
              onOpenChat={setOpenChat}
            />
          ) : null}

          <section aria-labelledby="trip-route" className={cardClass}>
            <div className="mb-4 flex items-baseline justify-between gap-3">
              <h2 id="trip-route" className="font-display text-base font-bold text-fg">
                Planned Route Corridor
              </h2>
              <span className="text-xs text-fg-muted">
                {trip.stops.length} {trip.stops.length === 1 ? "city" : "cities"}
              </span>
            </div>
            <RouteTimeline stops={trip.stops} />
          </section>

          <section aria-labelledby="trip-summary" className={cardClass}>
            <h2 id="trip-summary" className="mb-2 font-display text-base font-bold text-fg">
              Trip Summary
            </h2>
            <p className="text-sm leading-relaxed break-words whitespace-pre-line text-fg-soft">
              {trip.summary || "No additional summary provided."}
            </p>
          </section>

          {itinerary.length > 0 ? (
            <section aria-labelledby="trip-itinerary" className={`${cardClass} space-y-3`}>
              <div className="flex items-baseline justify-between gap-3">
                <h2 id="trip-itinerary" className="font-display text-base font-bold text-fg">
                  Trip Itinerary &amp; Descriptions
                </h2>
                <span className="text-xs font-semibold text-accent">
                  {itinerary.length} {itinerary.length === 1 ? "item" : "items"}
                </span>
              </div>
              <div
                aria-hidden
                className="hidden gap-3 px-3 text-[10px] font-semibold tracking-wider text-fg-subtle uppercase sm:grid sm:grid-cols-12"
              >
                <div className="sm:col-span-4">Itinerary Item</div>
                <div className="pl-3 sm:col-span-8">Item Description</div>
              </div>
              <ol className="space-y-2">
                {itinerary.map((item, i) => (
                  <li key={item.position} className="panel grid grid-cols-1 items-start gap-2 rounded-xl p-3 sm:grid-cols-12 sm:gap-3">
                    <div className="flex items-start gap-2 sm:col-span-4">
                      <span
                        aria-hidden
                        className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-emerald-500/30 bg-emerald-500/15 text-[10px] font-extrabold text-accent-soft"
                      >
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <span className="text-sm leading-snug font-bold break-words text-fg sm:text-xs">{item.title}</span>
                    </div>
                    <p className="pl-8 text-sm leading-relaxed break-words whitespace-pre-line text-fg-secondary sm:col-span-8 sm:border-l sm:border-tint/[0.07] sm:pl-3 sm:text-xs">
                      {item.description || <span className="text-fg-subtle">No description</span>}
                    </p>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          <section aria-label="Host" className={`${cardClass} flex items-center gap-4`}>
            <HostAvatar name={trip.host.name} url={trip.host.avatar_url} />
            <div className="min-w-0">
              <p className={labelClass}>Hosted by</p>
              <p className="truncate font-display text-base font-bold text-fg">{isHost ? `${trip.host.name} (you)` : trip.host.name}</p>
              <p className="text-xs text-fg-muted">Signed in with Google</p>
            </div>
            <Link
              href={isHost ? "/profile" : `/users/${trip.host.id}`}
              className="btn btn-secondary ml-auto shrink-0 px-3 py-2 text-xs font-semibold"
            >
              View profile
            </Link>
          </section>
        </div>

        <aside aria-label="Price and seats" className="order-1 lg:order-none">
          <div className="lg:sticky lg:top-24">
            <PriceCard trip={trip} isHost={isHost} closed={closed} joinAction={joinAction} onShare={onShare} />
          </div>
        </aside>
      </div>

      {/* The bottom of the screen: the crew dock once there is a crew, else the price bar on phones and tablets. */}
      {closed || openChatId ? null : crewChat && userId && crewState.crew ? (
        <CampfireDock crew={crewState.crew.members} crewChat={crewChat} conversations={conversations} userId={userId} onOpen={setOpenChat} />
      ) : (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-tint/[0.08] bg-canvas/90 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-xl lg:hidden">
          <div className="mx-auto flex max-w-3xl items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-base font-extrabold text-fg">
                {formatMinorUnits(trip.cost_per_seat_minor, trip.currency)}
                <span className="text-xs font-semibold text-fg-muted"> /seat</span>
              </p>
              <p className="text-[11px] text-fg-muted">
                {trip.seats_available} of {trip.open_seats} seats open
              </p>
            </div>
            {isHost ? (
              <button type="button" onClick={onShare} className="btn btn-primary shrink-0 px-5 py-2.5 text-sm font-bold">
                Share route
              </button>
            ) : (
              <div className="shrink-0">{joinAction}</div>
            )}
          </div>
        </div>
      )}

      {actorId && openChatId ? (
        <ChatPanel
          conversations={conversations}
          activeId={openChatId}
          userId={actorId}
          loading={chatLoading}
          onSelect={setOpenChat}
          onClose={() => setOpenChat(null)}
        />
      ) : null}
      {requesting ? (
        <RequestDialog tripId={trip.id} hostName={trip.host.name} onClose={() => setRequesting(false)} onDone={crewState.refresh} />
      ) : null}
    </article>
  );
}

/** Cover with the title over it (below it on phones), or a tinted header when there is no photo. */
function TripHero({
  trip,
  isHost,
  closed,
  dateRange,
  stopsOnTheWay,
}: {
  trip: Trip;
  isHost: boolean;
  closed: ClosedReason | null;
  dateRange: string;
  stopsOnTheWay: number;
}) {
  const meta = [
    `Hosted by ${isHost ? "you" : trip.host.name}`,
    stopsOnTheWay > 0 ? `${stopsOnTheWay} ${stopsOnTheWay === 1 ? "stop" : "stops"} on the way` : "Direct route",
    closed ?? `${trip.seats_available} ${trip.seats_available === 1 ? "seat" : "seats"} open`,
  ].join(" · ");

  if (!trip.cover_image_url) {
    return (
      <header className="rounded-3xl border border-line bg-raised p-6 sm:p-10">
        <HeroPills dateRange={dateRange} days={trip.duration_days} isHost={isHost} overlay={false} />
        <h1 id="trip-title" className="mt-3 font-display text-3xl font-extrabold tracking-tight break-words text-fg sm:text-4xl">
          {trip.origin.name} → {trip.destination.name}
        </h1>
        <p className="mt-2 text-sm text-fg-muted">{meta}</p>
      </header>
    );
  }

  return (
    <header className="relative overflow-hidden rounded-3xl border border-line bg-raised">
      {/* Stored covers are already framed 5:2 by the host (lib/image.ts renderCover). */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={trip.cover_image_url}
        alt={`Cover photo for ${trip.origin.name} to ${trip.destination.name}`}
        className="aspect-[5/2] w-full bg-sunken object-cover"
      />
      <div aria-hidden className="pointer-events-none absolute inset-0 hidden bg-gradient-to-t from-black/85 via-black/30 to-transparent sm:block" />
      <div className="p-5 sm:absolute sm:inset-x-0 sm:bottom-0 sm:p-8 lg:p-10">
        <HeroPills dateRange={dateRange} days={trip.duration_days} isHost={isHost} overlay />
        <h1
          id="trip-title"
          className="mt-3 font-display text-3xl font-extrabold tracking-tight break-words text-fg sm:text-4xl sm:text-white sm:drop-shadow-md lg:text-5xl"
        >
          {trip.origin.name} → {trip.destination.name}
        </h1>
        <p className="mt-2 text-sm text-fg-muted sm:text-white/80">{meta}</p>
      </div>
    </header>
  );
}

function HeroPills({ dateRange, days, isHost, overlay }: { dateRange: string; days: number; isHost: boolean; overlay: boolean }) {
  // Over the photo (sm and up) the pills turn white on dark glass so they read on any image.
  const onPhoto = overlay ? "sm:border-white/25 sm:bg-black/40 sm:text-white sm:backdrop-blur-md" : "";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={`inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-accent ${onPhoto}`}>
        <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5"
          />
        </svg>
        {dateRange} · {days} {days === 1 ? "day" : "days"}
      </span>
      {isHost ? (
        <span
          className={`rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-warning ${
            overlay ? "sm:border-amber-300/40 sm:bg-amber-400/25 sm:text-amber-100 sm:backdrop-blur-md" : ""
          }`}
        >
          Your Hosted Route
        </span>
      ) : null}
    </div>
  );
}

function PriceCard({
  trip,
  isHost,
  closed,
  joinAction,
  onShare,
}: {
  trip: Trip;
  isHost: boolean;
  closed: ClosedReason | null;
  joinAction: ReactNode;
  onShare: () => void;
}) {
  const takenSeats = trip.open_seats - trip.seats_available;
  const takenShare = trip.open_seats > 0 ? takenSeats / trip.open_seats : 0;
  return (
    <section aria-labelledby="trip-price" className="overflow-hidden rounded-2xl border border-line bg-raised">
      <div className="border-b border-line p-5">
        <h2 id="trip-price" className="text-[11px] font-semibold tracking-wider text-accent-soft uppercase">
          Est. Cost Split ({trip.currency})
        </h2>
        <p className="mt-1.5 font-display text-3xl leading-tight font-extrabold text-fg">
          {formatMinorUnits(trip.cost_per_seat_minor, trip.currency)}
          <span className="text-sm font-semibold text-fg-muted"> /seat</span>
        </p>
        <p className="mt-1 text-xs text-fg-muted">Shared transport &amp; expenses split evenly</p>
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3 text-xs">
          <span className="text-fg-muted">Total est. ({trip.open_seats + 1} seats incl. host)</span>
          <span className="font-semibold text-accent-soft">{formatMinorUnits(trip.estimated_total_minor, trip.currency)}</span>
        </div>
      </div>

      <div className="space-y-4 p-5">
        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="font-medium text-fg-secondary">Seats taken</span>
            <span className={`font-semibold ${trip.seats_available > 0 ? "text-accent" : "text-warning"}`}>
              {trip.seats_available} of {trip.open_seats} open
            </span>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-tint/[0.08]"
            role="meter"
            aria-label="Seats taken"
            aria-valuemin={0}
            aria-valuemax={trip.open_seats}
            aria-valuenow={takenSeats}
          >
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${takenShare * 100}%` }} />
          </div>
        </div>

        {closed ? (
          <p className="rounded-xl border border-line bg-tint/[0.04] px-3 py-2 text-center text-xs font-semibold text-fg-secondary">
            {closed}. This route is read-only.
          </p>
        ) : null}

        {/* On phones and tablets the bottom bar carries the main action. */}
        <div className={closed ? "hidden" : "hidden lg:block"}>
          {isHost ? (
            <div className="space-y-2">
              <p className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-fg-secondary">
                This is your route. Share it so travelers heading your way can find it.
              </p>
              <button type="button" onClick={onShare} className="btn btn-primary w-full px-5 py-2.5 text-sm font-bold">
                Share route
              </button>
            </div>
          ) : (
            joinAction
          )}
        </div>

        <Link href={buildMapUrl({ cityId: trip.origin.id, cityName: trip.origin.name })} className="btn btn-secondary w-full px-4 py-2.5 text-sm">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d={MAP_ICON} />
          </svg>
          See on live map
        </Link>
      </div>
    </section>
  );
}

let countryNames: Intl.DisplayNames | null = null;

/** "Rajasthan, India" in the visitor's language. */
function placeLine(city: City): string {
  try {
    countryNames ??= new Intl.DisplayNames(undefined, { type: "region" });
    const country = countryNames.of(city.country_code) ?? city.country_code;
    return [city.region, country].filter(Boolean).join(", ");
  } catch {
    return city.region;
  }
}

/** The stops in travel order, as a vertical timeline with their dates. */
function RouteTimeline({ stops }: { stops: Trip["stops"] }) {
  return (
    <ol>
      {stops.map((stop, i) => {
        const first = i === 0;
        const last = i === stops.length - 1;
        const when = first
          ? stop.departure_date && `Departs ${formatShortDate(stop.departure_date)}`
          : last
            ? stop.arrival_date && `Arrives ${formatShortDate(stop.arrival_date)}`
            : [stop.arrival_date && `Arrive ${formatShortDate(stop.arrival_date)}`, stop.departure_date && `leave ${formatShortDate(stop.departure_date)}`]
                .filter(Boolean)
                .join(" · ");
        return (
          <li key={`${stop.position}-${stop.city.id}`} className={`relative flex gap-3.5 ${last ? "" : "pb-5"}`}>
            {!last ? <span aria-hidden className="absolute top-6 bottom-0 left-[0.6875rem] w-px bg-emerald-500/30" /> : null}
            <span
              aria-hidden
              className={`relative mt-0.5 flex h-[1.375rem] w-[1.375rem] shrink-0 items-center justify-center rounded-full border-2 ${
                first || last ? "border-emerald-500 bg-emerald-500/20" : "border-emerald-500/50 bg-raised"
              }`}
            >
              {first || last ? <span className="h-2 w-2 rounded-full bg-emerald-500" /> : null}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
              <div className="min-w-0">
                <p className="font-semibold break-words text-fg">
                  {stop.city.name}
                  <span className="sr-only">{first ? " (start)" : last ? " (final destination)" : ""}</span>
                </p>
                <p className="truncate text-xs text-fg-muted">{placeLine(stop.city)}</p>
              </div>
              {when ? <p className="shrink-0 text-xs font-medium text-fg-secondary">{when}</p> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-raised p-3.5">
      <dt className={labelClass}>{label}</dt>
      <dd className="mt-1 text-sm font-bold text-fg">{children}</dd>
    </div>
  );
}

function HostAvatar({ name, url }: { name: string; url: string }) {
  const [failed, setFailed] = useState(false);
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?";
  if (url && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-12 w-12 shrink-0 rounded-full border border-tint/[0.1] object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/15 text-base font-bold text-accent-soft"
    >
      {initials}
    </span>
  );
}

function TripSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading trip">
      <div className="aspect-[5/2] animate-pulse rounded-3xl bg-tint/[0.05]" />
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {[0, 1, 2, 3].map((n) => (
              <div key={n} className="h-16 animate-pulse rounded-xl bg-tint/[0.05]" />
            ))}
          </div>
          <div className="h-44 animate-pulse rounded-2xl bg-tint/[0.05]" />
          <div className="h-28 animate-pulse rounded-2xl bg-tint/[0.05]" />
        </div>
        <div className="hidden h-80 animate-pulse rounded-2xl bg-tint/[0.05] lg:block" />
      </div>
    </div>
  );
}

function TripUnavailable({ notFound }: { notFound: boolean }) {
  return (
    <div role="alert" className="mx-auto flex max-w-lg flex-col items-center rounded-3xl border border-line bg-raised px-6 py-14 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-tint/[0.06] text-fg-muted" aria-hidden>
        <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d={MAP_ICON} />
        </svg>
      </span>
      <h1 className="mt-4 font-display text-xl font-bold text-fg">
        {notFound ? "This trip isn't available" : "Couldn't load this trip"}
      </h1>
      <p className="mt-1 max-w-sm text-sm text-fg-muted">
        {notFound ? "It may have been cancelled, or the link is wrong." : "Check your connection and try again."}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {notFound ? null : (
          <button type="button" onClick={() => window.location.reload()} className="btn btn-secondary px-4 py-2.5 text-sm">
            Try again
          </button>
        )}
        <Link href="/search" className="btn btn-primary px-4 py-2.5 text-sm font-bold">
          Find routes
        </Link>
      </div>
    </div>
  );
}

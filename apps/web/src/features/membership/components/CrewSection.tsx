"use client";

import Link from "next/link";
import { Avatar } from "@/features/chat/components/Avatar";
import { approveRequest, declineRequest, leaveTrip, removeMember } from "../api";
import type { TripCrewState } from "../hooks/useTripCrew";
import { ConfirmButton } from "./ConfirmButton";

interface CrewSectionProps {
  tripId: string;
  seatsAvailable: number;
  state: TripCrewState;
  userId: string;
  onOpenChat: (conversationId: string) => void;
}

const card = "rounded-2xl border border-line bg-raised p-5 sm:p-6";
const small = "btn btn-secondary shrink-0 px-3 py-1.5 text-xs font-semibold";

/** The host's pending requests, and the crew list for host and members. */
export function CrewSection({ tripId, seatsAvailable, state, userId, onOpenChat }: CrewSectionProps) {
  const { crew, busy, run } = state;
  if (!crew || crew.members.length === 0) return null;
  const isHost = crew.membership.status === "host";

  return (
    <>
      {isHost && crew.requests.length > 0 ? (
        <section aria-labelledby="trip-requests" className={card}>
          <h2 id="trip-requests" className="mb-3 font-display text-base font-bold text-fg">
            Join requests ({crew.requests.length})
          </h2>
          {seatsAvailable < 1 ? <p className="mb-3 text-xs text-warning">No seats left. Remove someone before approving.</p> : null}
          <ul className="space-y-3">
            {crew.requests.map(({ traveler, conversation_id: conversationId, message }) => (
              <li key={traveler.id} className="rounded-xl border border-dashed border-emerald-500/40 p-3">
                <div className="flex items-center gap-3">
                  <Avatar person={traveler} className="h-10 w-10" />
                  <Link href={`/users/${traveler.id}`} className="truncate font-semibold text-fg hover:underline">
                    {traveler.name}
                  </Link>
                </div>
                <p className="mt-2 text-sm break-words whitespace-pre-line text-fg-secondary">{message}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy || seatsAvailable < 1}
                    onClick={() => void run(() => approveRequest(tripId, traveler.id))}
                    className="btn btn-primary px-3 py-1.5 text-xs font-bold"
                  >
                    Approve
                  </button>
                  <button type="button" onClick={() => onOpenChat(conversationId)} className={small}>
                    Reply
                  </button>
                  <ConfirmButton
                    label="Decline"
                    confirmLabel="Confirm decline"
                    disabled={busy}
                    className={small}
                    onConfirm={() => void run(() => declineRequest(tripId, traveler.id))}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="trip-crew" className={card}>
        <h2 id="trip-crew" className="mb-1 font-display text-base font-bold text-fg">
          Crew ({crew.members.length})
        </h2>
        <p className="mb-3 text-xs text-fg-muted">Only the host and members can see this.</p>
        <ul className="space-y-2">
          {crew.members.map((member) => (
            <li key={member.id} className="flex items-center gap-3">
              <Avatar person={member} className="h-9 w-9" />
              <Link href={member.id === userId ? "/profile" : `/users/${member.id}`} className="truncate text-sm font-semibold text-fg hover:underline">
                {member.name}
                {member.id === userId ? " (you)" : ""}
              </Link>
              <span className="ml-auto shrink-0">
                {member.host ? (
                  <span className="text-xs font-bold text-warning">Host</span>
                ) : isHost ? (
                  <ConfirmButton
                    label="Remove"
                    confirmLabel="Confirm remove"
                    disabled={busy}
                    className={small}
                    onConfirm={() => void run(() => removeMember(tripId, member.id))}
                  />
                ) : member.id === userId ? (
                  <ConfirmButton
                    label="Leave trip"
                    confirmLabel="Confirm leave"
                    disabled={busy}
                    className={small}
                    onConfirm={() => void run(() => leaveTrip(tripId))}
                  />
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

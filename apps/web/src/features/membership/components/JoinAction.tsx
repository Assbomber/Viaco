"use client";

import { useState } from "react";
import { LoginDialog } from "@/features/auth/components/LoginDialog";
import type { Conversation } from "@/features/chat/types";
import { withdrawRequest } from "../api";
import type { TripCrewState } from "../hooks/useTripCrew";

interface JoinActionProps {
  tripId: string;
  seatsAvailable: number;
  signedIn: boolean;
  state: TripCrewState;
  conversations: Conversation[];
  onRequest: () => void;
  onOpenChat: (conversationId: string) => void;
}

const primary = "btn btn-primary w-full px-5 py-2.5 text-sm font-bold";
const link = "cursor-pointer text-xs font-semibold text-accent underline-offset-2 hover:underline disabled:opacity-50";
const note = "text-center text-[11px] text-fg-subtle";

/** A traveler's main action on an open trip: ask to join, follow the request, or reach the crew. */
export function JoinAction({ tripId, seatsAvailable, signedIn, state, conversations, onRequest, onOpenChat }: JoinActionProps) {
  const [loginOpen, setLoginOpen] = useState(false);
  const { crew, failed, busy, run, refresh } = state;

  if (!signedIn) {
    return (
      <>
        <button type="button" onClick={() => setLoginOpen(true)} className={primary}>
          Log in to join
        </button>
        <LoginDialog open={loginOpen} onClose={() => setLoginOpen(false)} />
      </>
    );
  }
  if (!crew) {
    return failed ? (
      <button type="button" onClick={refresh} className="btn btn-secondary w-full px-4 py-2.5 text-sm">
        Couldn&apos;t check your status. Retry
      </button>
    ) : (
      <button type="button" disabled className={primary}>
        Checking…
      </button>
    );
  }

  const { status, can_request: canRequest } = crew.membership;
  const thread = conversations.find((c) => c.kind === "request");
  const crewChat = conversations.find((c) => c.kind === "crew");
  const threadLink = thread ? (
    <button type="button" onClick={() => onOpenChat(thread.id)} className={link}>
      {status === "pending" ? "Message the host" : "View conversation with host"}
      {thread.unread > 0 ? ` (${thread.unread} new)` : ""}
    </button>
  ) : null;

  if (status === "approved") {
    return (
      <div className="space-y-1.5">
        <button type="button" disabled={!crewChat} onClick={() => crewChat && onOpenChat(crewChat.id)} className={primary}>
          Open crew chat
        </button>
        <p className={note}>You&apos;re in the crew</p>
      </div>
    );
  }
  if (status === "pending") {
    return (
      <div className="space-y-2 text-center">
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-warning">
          Waiting for the host&apos;s approval
        </p>
        <div className="flex items-center justify-center gap-4">
          {threadLink}
          <button type="button" disabled={busy} onClick={() => void run(() => withdrawRequest(tripId))} className={link}>
            Withdraw
          </button>
        </div>
      </div>
    );
  }

  let label = "Requests closed";
  if (seatsAvailable < 1) label = "Route Full";
  else if (canRequest || status === "removed") label = "Request to Join";

  let explanation: string | null = null;
  if (status === "removed") explanation = "The host removed you from this trip";
  else if (status === "declined") explanation = "The host declined your last request";

  return (
    <div className="space-y-1.5 text-center">
      <button type="button" disabled={!canRequest} onClick={onRequest} className={primary}>
        {label}
      </button>
      {explanation ? <p className={note}>{explanation}</p> : null}
      {threadLink}
    </div>
  );
}

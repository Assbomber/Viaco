"use client";

import { listConversations } from "../api/chat";
import { useLiveResource } from "./useLiveResource";

/**
 * The user's conversations, kept current: all of them, or those of one trip.
 * Pass a null userId while signed out.
 */
export function useConversations(userId: string | null, tripId: string | null = null) {
  const { data, failed } = useLiveResource(userId ? `${userId}:${tripId ?? ""}` : null, (signal) =>
    listConversations(tripId, signal)
  );
  return { conversations: data ?? [], loading: data === null && !failed, failed };
}

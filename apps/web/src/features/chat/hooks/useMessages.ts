"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api/client";
import { listMessages, sendMessage } from "../api/chat";
import type { ChatMessage } from "../types";
import { useChatSignals } from "./useLiveResource";

interface Thread {
  id: string;
  /** Oldest first. */
  messages: ChatMessage[];
  /** Cursor of the next older page, if any. */
  older?: string;
  status: "ready" | "gone" | "error";
}

/**
 * Adds a fetched newest page to what is shown; if they don't overlap, messages
 * were missed, so start over. Responses can arrive out of order, so a late one
 * never drops newer messages or brings back deleted text.
 */
function mergeLatest(prev: Thread | null, id: string, page: ChatMessage[], older: string | undefined): Thread {
  if (prev?.id === id && prev.messages.some((m) => page.some((p) => p.id === m.id))) {
    const deleted = new Map(prev.messages.filter((m) => m.deleted).map((m) => [m.id, m]));
    const kept = prev.messages.filter((m) => m.id < page[0].id);
    const newer = prev.messages.filter((m) => m.id > page[page.length - 1].id);
    return {
      id,
      messages: [...kept, ...page.map((m) => deleted.get(m.id) ?? m), ...newer],
      older: kept.length > 0 ? prev.older : older,
      status: "ready",
    };
  }
  // An empty late response must not clear a conversation that has messages.
  if (prev?.id === id && page.length === 0 && prev.messages.length > 0) return prev;
  return { id, messages: page, older, status: "ready" };
}

/** The messages of one open conversation, kept current. */
export function useMessages(conversationId: string) {
  const [thread, setThread] = useState<Thread | null>(null);

  const refresh = useCallback(
    (signal?: AbortSignal) =>
      listMessages(conversationId, undefined, signal)
        .then((res) => setThread((prev) => mergeLatest(prev, conversationId, res.data.toReversed(), res.next_cursor)))
        .catch((err) => {
          if (signal?.aborted) return;
          // 404: the trip closed, or the viewer is no longer part of it.
          const gone = err instanceof ApiError && err.status === 404;
          setThread((prev) =>
            gone || prev?.id !== conversationId ? { id: conversationId, messages: [], status: gone ? "gone" : "error" } : prev
          );
        }),
    [conversationId]
  );

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  useChatSignals(true, (signal) => {
    if (signal.type === "read") return;
    if ("conversation_id" in signal && signal.conversation_id !== conversationId) return;
    if (signal.type === "message_deleted") {
      // It may be older than the page a refresh returns.
      setThread(
        (prev) => prev && { ...prev, messages: prev.messages.map((m) => (m.id === signal.message_id ? { ...m, body: "", deleted: true } : m)) }
      );
    }
    void refresh();
  });

  const send = useCallback(
    async (clientMsgId: string, body: string) => {
      await sendMessage(conversationId, clientMsgId, body);
      await refresh();
    },
    [conversationId, refresh]
  );

  const current = thread?.id === conversationId ? thread : null;
  const older = current?.older;
  const loadOlder = useCallback(async () => {
    if (!older) return;
    const res = await listMessages(conversationId, older);
    setThread((prev) =>
      prev?.id === conversationId && prev.older === older
        ? { ...prev, messages: [...res.data.toReversed(), ...prev.messages], older: res.next_cursor }
        : prev
    );
  }, [conversationId, older]);

  return {
    status: current?.status ?? "loading",
    messages: current?.messages ?? [],
    hasOlder: Boolean(older),
    loadOlder,
    send,
    refresh,
  };
}

import { apiFetch } from "@/lib/api/client";
import type { ChatMessage, Conversation } from "../types";

const JSON_HEADERS = { "Content-Type": "application/json" };

/** The signed-in user's conversations on open trips, most recent first. */
export async function listConversations(tripId: string | null, signal?: AbortSignal): Promise<Conversation[]> {
  const query = tripId ? `?${new URLSearchParams({ trip_id: tripId })}` : "";
  const res = await apiFetch<{ data: Conversation[] }>(`/v1/chat/conversations${query}`, { credentials: "include", signal });
  return res.data;
}

/** A page of messages, newest first; `cursor` continues to older ones. */
export function listMessages(conversationId: string, cursor?: string, signal?: AbortSignal) {
  const query = cursor ? `?${new URLSearchParams({ cursor })}` : "";
  return apiFetch<{ data: ChatMessage[]; next_cursor?: string }>(`/v1/chat/conversations/${conversationId}/messages${query}`, {
    credentials: "include",
    signal,
  });
}

/** Sends a message. Retrying with the same `clientMsgId` never duplicates it. */
export function sendMessage(conversationId: string, clientMsgId: string, body: string): Promise<ChatMessage> {
  return apiFetch<ChatMessage>(`/v1/chat/conversations/${conversationId}/messages`, {
    method: "POST",
    credentials: "include",
    headers: JSON_HEADERS,
    body: JSON.stringify({ client_msg_id: clientMsgId, body }),
  });
}

export function markRead(conversationId: string, messageId: number): Promise<void> {
  return apiFetch<void>(`/v1/chat/conversations/${conversationId}/read`, {
    method: "PUT",
    credentials: "include",
    headers: JSON_HEADERS,
    body: JSON.stringify({ message_id: messageId }),
  });
}

export function deleteMessage(messageId: number): Promise<void> {
  return apiFetch<void>(`/v1/chat/messages/${messageId}`, { method: "DELETE", credentials: "include" });
}

export function reportMessage(messageId: number): Promise<void> {
  return apiFetch<void>(`/v1/chat/messages/${messageId}/report`, { method: "POST", credentials: "include" });
}

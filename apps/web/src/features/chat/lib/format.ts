import type { Conversation } from "../types";

const DAY_MS = 86_400_000;
/** A crew member "lights up" in the dock for this long after speaking. */
const RECENT_MS = 10 * 60_000;

export function closesLabel(closesAt: string, now = Date.now()): string {
  const days = Math.ceil((Date.parse(closesAt) - now) / DAY_MS);
  if (days <= 0) return "Chat closed";
  return days === 1 ? "Chat closes within a day" : `Chat closes in ${days} days`;
}

export function recentSpeaker(conversation: Conversation, now = Date.now()): string | null {
  const last = conversation.last_message;
  return last && !last.deleted && now - Date.parse(last.created_at) < RECENT_MS ? last.sender.id : null;
}

export function conversationTitle(conversation: Conversation, userId: string): string {
  if (!conversation.counterpart) return "Crew chat";
  const { name } = conversation.counterpart;
  return conversation.trip.host_id === userId ? name : `${name} (host)`;
}

export function previewText(conversation: Conversation, userId: string): string {
  const last = conversation.last_message;
  if (!last) return "No messages yet";
  if (last.deleted) return "Message deleted";
  if (last.kind === "trip_update") return last.body;
  return `${last.sender.id === userId ? "You" : last.sender.name}: ${last.body}`;
}

export function messageTime(createdAt: string): string {
  return new Date(createdAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export const totalUnread = (list: Conversation[]) => list.reduce((sum, c) => sum + c.unread, 0);

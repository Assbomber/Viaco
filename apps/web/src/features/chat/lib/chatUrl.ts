import { textParam, toQueryString } from "@/lib/urlState";

/** The trip page's open conversation, so that links can lead straight to it. */
export const chatUrlSchema = { chat: textParam("chat") };

export function tripChatUrl(tripId: string, conversationId: string | null): string {
  return `/trips/${tripId}${toQueryString(chatUrlSchema, { chat: conversationId })}`;
}

/** Shapes from api-spec/openapi.yaml (Chat). */

export interface Person {
  id: string;
  name: string;
  avatar_url: string;
}

export interface ChatMessage {
  id: number;
  conversation_id: string;
  /** "trip_update" is a notice that the host changed the trip. */
  kind: "user" | "trip_update";
  sender: Person;
  client_msg_id: string;
  body: string;
  deleted: boolean;
  created_at: string;
}

export interface Conversation {
  id: string;
  kind: "crew" | "request";
  trip: { id: string; host_id: string; origin_name: string; destination_name: string; closes_at: string };
  /** The other side of a private request conversation; null for the crew. */
  counterpart: Person | null;
  writable: boolean;
  last_message: ChatMessage | null;
  unread: number;
}

/**
 * Something to reload. "message", "message_deleted" and "membership" come from
 * the server; "resync" means anything may have changed, and "read" that this
 * browser marked messages as read.
 */
export type ChatSignal =
  | { type: "resync" }
  | { type: "read" }
  | { type: "message" | "message_deleted" | "membership"; trip_id: string; conversation_id?: string; message_id?: number };

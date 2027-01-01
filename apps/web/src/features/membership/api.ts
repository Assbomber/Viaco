/** Shapes and calls from api-spec/openapi.yaml (Membership). */
import type { Person } from "@/features/chat/types";
import { apiFetch } from "@/lib/api/client";

export type MembershipStatus = "none" | "host" | "pending" | "approved" | "declined" | "withdrawn" | "left" | "removed";

export interface Membership {
  status: MembershipStatus;
  can_request: boolean;
}

export type CrewMember = Person & { host: boolean };

export interface JoinRequest {
  traveler: Person;
  conversation_id: string;
  message: string;
}

export interface TripCrew {
  membership: Membership;
  /** Empty unless the viewer is the host or a member. */
  members: CrewMember[];
  /** Pending requests; empty unless the viewer is the host. */
  requests: JoinRequest[];
}

const tripPath = (tripId: string) => `/v1/trips/${encodeURIComponent(tripId)}`;

/** Everything the viewer may know about a trip's crew. */
export async function getTripCrew(tripId: string, signal?: AbortSignal): Promise<TripCrew> {
  const get = <T>(path: string) => apiFetch<T>(`${tripPath(tripId)}${path}`, { credentials: "include", signal });
  const membership = await get<Membership>("/membership");
  const { status } = membership;
  const [members, requests] = await Promise.all([
    status === "host" || status === "approved" ? get<{ data: CrewMember[] }>("/members") : { data: [] },
    status === "host" ? get<{ data: JoinRequest[] }>("/join-requests") : { data: [] },
  ]);
  return { membership, members: members.data, requests: requests.data };
}

const act = (method: "POST" | "DELETE", tripId: string, path: string, body?: object) =>
  apiFetch<void>(`${tripPath(tripId)}${path}`, {
    method,
    credentials: "include",
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });

export const requestToJoin = (tripId: string, clientMsgId: string, message: string) =>
  act("POST", tripId, "/join-requests", { client_msg_id: clientMsgId, message });
export const withdrawRequest = (tripId: string) => act("DELETE", tripId, "/join-requests/mine");
export const approveRequest = (tripId: string, userId: string) => act("POST", tripId, `/join-requests/${userId}/approve`);
export const declineRequest = (tripId: string, userId: string) => act("POST", tripId, `/join-requests/${userId}/decline`);
export const leaveTrip = (tripId: string) => act("DELETE", tripId, "/members/me");
export const removeMember = (tripId: string, userId: string) => act("DELETE", tripId, `/members/${userId}`);

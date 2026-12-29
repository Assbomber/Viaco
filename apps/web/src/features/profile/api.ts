import { uploadImage } from "@/features/trips/api";
import { apiFetch } from "@/lib/api/client";
import type { Profile, ProfileDetails } from "./types";

/** A traveler's public profile, or the signed-in user's own when `userId` is null. */
export function getProfile(userId: string | null, signal?: AbortSignal): Promise<Profile> {
  const path = userId ? `/v1/users/${encodeURIComponent(userId)}` : "/v1/me/profile";
  return apiFetch<Profile>(path, { credentials: "include", signal });
}

function put(path: string, body: unknown): Promise<void> {
  return apiFetch<void>(path, {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export const saveProfile = (details: ProfileDetails) => put("/v1/me/profile", details);

export const saveWishlist = (cityIds: string[]) => put("/v1/me/wishlist", { city_ids: cityIds });

export const setTripHidden = (tripId: string, hidden: boolean) =>
  put(`/v1/me/trips/${encodeURIComponent(tripId)}/visibility`, { hidden });

/** Uploads an already compressed photo and puts it on a city's postcards. */
export async function addPostcard(cityId: string, photo: Blob, caption: string): Promise<void> {
  const key = await uploadImage(photo, "postcard");
  await apiFetch<void>("/v1/me/postcards", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ city_id: cityId, image_key: key, caption }),
  });
}

export const deletePostcard = (id: string) =>
  apiFetch<void>(`/v1/me/postcards/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "include" });

export const reportPostcard = (id: string) =>
  apiFetch<void>(`/v1/postcards/${encodeURIComponent(id)}/report`, { method: "POST", credentials: "include" });

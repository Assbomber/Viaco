import { apiFetch } from "@/lib/api/client";
import type { LiveStats } from "../types";

/** Browser-side read of `GET /v1/stats/live`. Throws `ApiError` on failure. */
export function fetchLiveStats(signal?: AbortSignal): Promise<LiveStats> {
  return apiFetch<LiveStats>("/v1/stats/live", { signal, cache: "no-store" });
}

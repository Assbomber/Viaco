import { cacheLife } from "next/cache";
import { apiFetch } from "@/lib/api/client";
import { isHomeLiveDataEnabled } from "./config";
import { MOCK_HOME_SNAPSHOT } from "../data/mock";
import type { HomeSnapshot } from "../types";

/**
 * Server-side homepage data (`GET /v1/home`).
 *
 * Cached with `"use cache"` so the page stays part of the static shell and is
 * revalidated in the background every few minutes. Live counters are kept
 * fresh separately on the client by `useLiveStats`.
 *
 * Falls back to mock data when live data is disabled or the API is unreachable, so
 * the homepage never renders empty.
 */
export async function getHomeSnapshot(): Promise<HomeSnapshot> {
  "use cache";
  cacheLife("minutes");

  if (!isHomeLiveDataEnabled()) return MOCK_HOME_SNAPSHOT;

  try {
    return await apiFetch<HomeSnapshot>("/v1/home");
  } catch (error) {
    console.warn("[home] /v1/home unavailable, serving fallback data:", error);
    return MOCK_HOME_SNAPSHOT;
  }
}

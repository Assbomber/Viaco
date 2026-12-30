"use server";

import { updateTag } from "next/cache";
import { HOME_CACHE_TAG } from "./getHomeSnapshot";

/**
 * Called after this visitor publishes a trip: the cached homepage data is
 * marked stale and the next homepage render reads fresh data (Next.js
 * read-your-own-writes; also refreshes the browser's copy of the page).
 * Visitors who didn't publish still get it within the cache lifetime.
 */
export async function refreshHomeAfterPublish(): Promise<void> {
  updateTag(HOME_CACHE_TAG);
}

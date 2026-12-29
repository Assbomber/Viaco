import { enumParam, readUrlState, textParam, toQueryString, type UrlState, type UrlStateInput } from "@/lib/urlState";
import type { MatchType } from "../types";

export const SEARCH_VIEWS = ["split", "list", "map"] as const;
export type SearchViewMode = (typeof SEARCH_VIEWS)[number];

/** Match tier shown in the results ("all" when no tier is picked). */
export const SEARCH_TIERS = ["all", "exact", "overlap", "convergence"] as const satisfies readonly ("all" | MatchType)[];
export type SearchTier = (typeof SEARCH_TIERS)[number];

export const SEARCH_SORTS = ["best", "soonest", "cheapest", "seats"] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];

/**
 * Everything the /search page keeps in its URL. A new filter is one entry here
 * plus reading it in the page; defaults are never written.
 */
const searchUrlSchema = {
  originId: textParam("origin"),
  originLabel: textParam("originName"),
  destId: textParam("destination"),
  destLabel: textParam("destName"),
  /** YYYY-MM-DD; absent means any date. */
  date: textParam("date"),
  view: enumParam("view", SEARCH_VIEWS, "split"),
  tier: enumParam("tier", SEARCH_TIERS, "all"),
  sort: enumParam("sort", SEARCH_SORTS, "best"),
};

export type SearchQuery = UrlState<typeof searchUrlSchema>;
export type SearchQueryInput = UrlStateInput<typeof searchUrlSchema>;

/** Reads the search query from the URL; missing or unknown values read as defaults. */
export function parseSearchQuery(params: { get(key: string): string | null }): SearchQuery {
  return readUrlState(searchUrlSchema, params);
}

/** Builds a shareable `/search?...` URL; default values are left out. */
export function buildSearchUrl(input: SearchQueryInput): string {
  return `/search${toQueryString(searchUrlSchema, {
    ...input,
    // A label only means something next to its id.
    originLabel: input.originId ? input.originLabel : undefined,
    destLabel: input.destId ? input.destLabel : undefined,
  })}`;
}

/** Turns a slug like "sao-paulo" into "Sao Paulo" when no display name was passed in the URL. */
export function humanizeCitySlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

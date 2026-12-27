export type SearchViewMode = "split" | "list" | "map";

export interface SearchQueryInput {
  originId?: string;
  originLabel?: string;
  destId?: string;
  destLabel?: string;
  date?: string | null;
  view?: SearchViewMode;
}

/** Builds a shareable `/search?...` URL for the trip search results page. */
export function buildSearchUrl(input: SearchQueryInput): string {
  const qs = new URLSearchParams();
  if (input.originId) {
    qs.set("origin", input.originId);
    if (input.originLabel) qs.set("originName", input.originLabel);
  }
  if (input.destId) {
    qs.set("destination", input.destId);
    if (input.destLabel) qs.set("destName", input.destLabel);
  }
  if (input.date) qs.set("date", input.date);
  if (input.view && input.view !== "split") qs.set("view", input.view);
  const query = qs.toString();
  return query ? `/search?${query}` : "/search";
}

export function parseSearchView(raw: string | null | undefined): SearchViewMode {
  if (raw === "list" || raw === "map" || raw === "split") return raw;
  return "split";
}

/** Turns a slug like "sao-paulo" into "Sao Paulo" when no display name was passed in the URL. */
export function humanizeCitySlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

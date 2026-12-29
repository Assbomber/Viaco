# URL state

Pages keep their shareable state (search, filters, view) in the URL, so a link, a reload or Back shows the same page. The URL is the source of truth: components read it and change it; they don't keep a second copy.

## Conventions

- **Defaults are left out.** A page with no filters has a clean URL (`/map`, not `/map?view=regional&days=90`).
- **Bad values never break a page.** A missing or unknown value reads as its default and drops out of the URL.
- **Ids identify things; labels ride along.** A city is `city=goa&cityName=Goa`: the id is what's used, the name is for display and lookups.
- **History:**
  - A new search adds a history entry (`router.push`).
  - Changing a filter, sort or layout replaces the current entry, so Back leaves the page instead of undoing filters one by one.
- **Not in the URL:** UI preferences (theme, labels on/off, panel open), hover state and form drafts.

## How it's built

`apps/web/src/lib/urlState.ts` turns a schema into typed read and write helpers. Each page declares its params once:

```ts
const mapUrlSchema = {
  cityId: textParam("city"),
  view: enumParam("view", ["regional", "worldwide"], "regional"),
  days: numberEnumParam("days", [30, 60, 90], 90),
};
readUrlState(mapUrlSchema, searchParams); // { cityId: string | null, view: "regional" | "worldwide", days: 30 | 60 | 90 }
toQueryString(mapUrlSchema, { view: "worldwide", days: 90 }); // "?view=worldwide"
```

Param types:

| Type | Use |
|---|---|
| `textParam` | Free text: ids, names, dates. |
| `enumParam` | One of a fixed set of strings. |
| `numberEnumParam` | One of a fixed set of numbers. |

## Pages

### `/search` (`features/trips/lib/searchUrl.ts`)

| Param | Meaning | Default |
|---|---|---|
| `origin`, `originName` | From city id and name | none |
| `destination`, `destName` | To city id and name | none |
| `date` | Travel date, `YYYY-MM-DD` | any date |
| `view` | `split`, `list` or `map` | `split` |
| `tier` | `exact`, `overlap` or `convergence` | all tiers |
| `sort` | `soonest`, `cheapest` or `seats` | `best` |

- A new search keeps the layout and sort but resets the tier, because the results change.

### `/map` (`features/map/lib/mapUrl.ts`, `hooks/useMapUrlSync.ts`)

| Param | Meaning | Default |
|---|---|---|
| `city`, `cityName` | Show only routes to and from this city | all routes |
| `view` | `worldwide` | `regional` |
| `days` | Date window: `30` or `60` | `90` |
| `tier` | Route volume: `heavy`, `medium` or `light` | all |
| `q` | A place name, for links with no city id (e.g. trending destinations). Looked up once, then replaced by `city` and `cityName`. | none |

- The map store stays the live state. `useMapUrlSync` copies the URL into the store on load and whenever the URL changes. It also writes store changes back with `history.replaceState`, which Next.js keeps in step with `useSearchParams`; no server request is made.
- An unknown city shows a toast and all routes.
- Build links with `buildMapUrl` and `buildSearchUrl`; never hand-write query strings.

## Adding a filter

1. Add one entry to the page's schema (`searchUrl.ts` or `mapUrl.ts`), with its default.
2. Read it where the page uses it:
   - Search: from `parseSearchQuery`, and change it with `replaceQuery`.
   - Map: apply it to the store in `useMapUrlSync`, and add it to `writeUrl` and the change check there.
3. Add a row to the table above.

# Viaco Web

Next.js 16 frontend for Viaco (React 19, TypeScript, Tailwind CSS v4).

Setup and commands are run from the repo root. See the [root README](../../README.md).

```bash
make dev-web     # http://localhost:3000
make lint-web
make build-web
```

## Routes

| Route  | Source                          | What it is |
|--------|---------------------------------|------------|
| `/`    | `src/app/(marketing)/page.tsx`  | Homepage: live route map in the hero, "now moving" counters, trending trips |
| `/map` | `src/app/(main)/map/page.tsx`   | Full-screen 2D live route map (MapLibre + deck.gl) with filters. Accepts `?q=<city>` |

## Structure

```
src/
├── app/            Routes only: thin pages that compose feature components
├── components/     Shared, feature-agnostic UI: ui/ (primitives), layout/ (header, footer, brand)
├── features/
│   ├── auth/       api.ts (/auth/*), components/ (AccountMenu, LoginDialog), hooks/useSession
│   ├── home/       api/ (data access), components/, data/mock.ts, hooks/, types.ts
│   └── map/        2D live route map shared by / and /map: components/ (RouteMapViewport…),
│                   data/, lib/ (curves, deck.gl layers, palette), store/ (zustand), types.ts
├── hooks/          Generic hooks (useInView, useReducedMotion)
└── lib/api/        Typed HTTP client for the Go API
```

## Data & the API

The homepage reads data through `src/features/home/api/`:

| Function            | Endpoint              | Runs on | Freshness |
|---------------------|-----------------------|---------|-----------|
| `getHomeSnapshot()` | `GET /v1/home`        | Server  | `"use cache"` + `cacheLife("minutes")` |
| `fetchLiveStats()`  | `GET /v1/stats/live`  | Browser | Polled every 15s by `useLiveStats` |

Response shapes are defined in `src/features/home/types.ts`.

Until those endpoints exist, keep `NEXT_PUBLIC_HOME_LIVE_DATA=false` (in the repo-root `.env`).
The app then serves `features/home/data/mock.ts`, and the live counters simulate small changes.
To switch to the real API, set it to `true` in the root `.env`. No component changes are needed.
If the API is down, the homepage falls back to mock data instead of breaking.

## Auth

Login and signup are one flow: **Continue with Google** (`features/auth/`). The browser goes to
`GET /auth/google/login` on the API, and the API sets an HttpOnly `viaco_session` cookie and
redirects back to the web app. The header and map toolbar show `AccountMenu`, which reads
`GET /auth/me` and logs out via `POST /auth/logout`. All auth calls send `credentials: "include"`.
If the API isn't running, visitors are simply treated as signed out.

## Live route map

`features/map/components/RouteMapViewport.tsx` renders the map on both pages: one curved strand
per traveler, with dots moving along them, coloured by group size (amber 80+, emerald 20–79,
teal under 20).

- `/map` uses `variant="full"`.
- The homepage hero uses `variant="embedded"`, which turns on MapLibre's cooperative gestures:
  the page keeps scrolling, Ctrl/⌘ + scroll zooms, and two fingers pan on touch screens.
  It also takes `padding`, so routes centre beside the hero copy.
- Animation pauses while the map is offscreen or the tab is hidden.
- If WebGL is unavailable, the hero falls back to a static backdrop.

Routes come from the API. `features/map/api/fetchMapRoutes.ts` calls `GET /v1/map/routes?days=`
and maps the response into the view model in `types.ts`. Both pages call `useLiveRoutes()`:

- It loads routes when a map mounts and refreshes them every 60s while the tab is visible.
- Changing the 30/60/90-day window reloads them.
- Routes live in the shared zustand store, so going from the homepage to `/map` is instant.
- If a refresh fails, the last routes stay on screen. `MapFeedStatus` explains a loading, failed
  or empty map and offers a retry.
- The Regional / Worldwide toggle is only a camera preset (`lib/views.ts`).

Volume tiers (`getVolumeTier`) count travelers per corridor: each trip's host plus its filled seats.

## Theme

Design tokens (obsidian surfaces, emerald brand, tier colors) live in `src/app/globals.css`.
Use them as Tailwind classes (`bg-obsidian-900`, `font-display`, `animate-radar-pulse`).
The original prototype is `index.html` at the repo root (currently hosted on GitHub Pages).

# Viaco

Viaco (*Via*: "by way of / journey" + *Co*: "together / community") is a social travel platform where you can watch live journeys unfold across the globe, host local or multi-day trips, and connect with fellow travelers heading your way.

> **Status:** early stage. The repo contains the project skeleton: a Next.js frontend and a Go API with a health check. Features are being built.

---

## Quick start

```bash
git clone https://github.com/Assbomber/Viaco.git
cd Viaco
cp .env.example .env   # one file for API, web and Docker: add Google OAuth credentials to test login
make setup             # one-time: installs Go, Node, pnpm and all dependencies
make infra-up          # starts Postgres + Grafana LGTM (requires Docker)
make seed              # loads dev data: cities, demo hosts and ~180 trips for the live map
make dev               # starts the web app and the API (the API runs DB migrations on start)
```

| Service  | URL                            |
|----------|--------------------------------|
| Web      | http://localhost:3000          |
| API      | http://localhost:8080/healthz  |
| Grafana  | http://localhost:3001          |

Press `Ctrl+C` to stop the web and API servers. Run `make infra-down` to stop Docker containers.

### Prerequisites

You need `git`, `make`, `curl`, `tar`, and **Docker** (for `make infra-up`). You **don't** need to install Go, Node or pnpm. `make setup` downloads the exact versions the project uses.

| OS      | What to do |
|---------|------------|
| macOS   | Run `xcode-select --install` once, if you haven't already. It provides `git` and `make`. |
| Linux   | Usually preinstalled. If not, install them, e.g. `sudo apt install build-essential curl git` on Debian/Ubuntu. |
| Windows | Use [WSL](https://learn.microsoft.com/windows/wsl/install) (Ubuntu) and run everything inside it. |

### Check that it works

```bash
curl http://localhost:8080/healthz    # → {"status":"ok"}
```

Then open http://localhost:3000 for the homepage and http://localhost:3000/map for the full live route map.

---

## Everyday commands

Run `make` with no arguments to list every command.

| Command          | What it does |
|------------------|--------------|
| `make setup`     | Installs tools, dependencies and git hooks. Run again after pulling changes that add dependencies. |
| `make dev`       | Runs the web app and API together |
| `make dev-web`   | Runs only the frontend |
| `make dev-api`   | Runs only the API |
| `make infra-up`  | Starts local infra (Postgres + Grafana LGTM) via Docker Compose |
| `make infra-down`| Stops local infra containers |
| `make seed`      | Loads dev data (cities, demo hosts, trips). Safe to re-run: it skips if seed trips exist |
| `make seed-reset`| Replaces the seeded trips with a fresh set (departure dates move with today) |
| `make build`     | Production build of the web app, plus API binaries in `apps/api/bin/` |
| `make lint`      | ESLint and TypeScript typecheck for the frontend; `go vet` and a `gofmt` check for the API |
| `make fmt`       | Auto-formats Go code |
| `make test`      | Runs tests |
| `make clean`     | Removes build output |

**Before opening a pull request, run `make lint test build`.**

---

## Git hooks & commit messages

`make setup` installs git hooks (via [Lefthook](https://lefthook.dev), configured in `lefthook.yml`). They run automatically:

| When          | What runs | On |
|---------------|-----------|----|
| `git commit`  | `gofmt` (auto-fixes and re-stages), `go vet` | Staged Go files |
| `git commit`  | `eslint --fix` (auto-fixes and re-stages; blocks on remaining errors or warnings) | Staged web files |
| `git commit`  | Commit message format check | The message |
| `git push`    | `go test`, web TypeScript typecheck | Whole project |

### Commit message format

We use [Conventional Commits](https://www.conventionalcommits.org): `<type>(<optional scope>): <description>`

```
feat(trips): allow hosts to approve join requests
fix(api): return 404 for unknown trip
docs: add API setup notes
chore: bump Go to 1.27.4
```

**Types:** `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`. Add `!` for breaking changes, e.g. `feat(api)!: rename trip fields`.

### Useful commands

```bash
make hooks-run                  # run pre-commit checks on all files
make hooks-run HOOK=pre-push    # run pre-push checks now
LEFTHOOK=0 git commit ...       # skip hooks (emergencies only)
```

---

## Tooling: pinned versions

Everyone on the team uses the same versions:

| Tool | Version         |
|------|-----------------|
| Go   | 1.27.4          |
| Node | 26.13.1 (LTS)   |
| pnpm | 12.23.0         |
| Lefthook | 2.2.4       |

- `make setup` installs them into **`.tools/`** inside the repo. The downloads are checksum-verified, and git ignores the folder.
- Every `make` command uses these tools automatically, even if you have other versions installed globally.
- **To change a version,** edit the variables at the top of the `Makefile`, then run `make tools`.

### Using the tools directly in your terminal

To run `go`, `node` or `pnpm` yourself (e.g. to add a dependency), first load the pinned tools into your shell:

```bash
eval "$(make env)"     # current terminal session only
go version             # → go1.27.4
```

### Adding dependencies

```bash
eval "$(make env)"

# Frontend (npm package)
cd apps/web && pnpm add <package>          # e.g. pnpm add maplibre-gl
cd apps/web && pnpm add -D <package>       # dev dependency

# Backend (Go module)
cd apps/api && go get <module>@latest && go mod tidy
```

Commit the updated lockfiles (`apps/web/pnpm-lock.yaml`, `apps/api/go.mod`, `apps/api/go.sum`) with your change.

### Editor setup (VS Code)

- Install the **Go**, **ESLint** and **Tailwind CSS IntelliSense** extensions.
- Point the Go extension at the pinned Go by adding this to your user or workspace settings:
  ```json
  { "go.goroot": "${workspaceFolder}/.tools/go" }
  ```
- Alternatively, start VS Code from a terminal after running `eval "$(make env)"`, so it inherits the pinned tools.

---

## Project structure

```
Viaco/
├── apps/
│   ├── web/                    Next.js 16 frontend (React 19, TypeScript, Tailwind CSS v4)
│   │   ├── public/             Static assets
│   │   └── src/
│   │       ├── app/            Routes (App Router). (marketing) = homepage, (main) = app pages (/map)
│   │       ├── components/     Shared UI: ui/ (primitives), layout/ (header, footer, brand)
│   │       ├── features/       Feature modules, each with components/, api/, data/, hooks/, types.ts
│   │       │                   (auth = Google login, home = landing page, map = live route map)
│   │       ├── hooks/          Reusable React hooks
│   │       ├── lib/            API client (lib/api/client.ts), utilities
│   │       └── types/          Shared TypeScript types
│   │
│   └── api/                    Go backend (Echo)
│       ├── cmd/
│       │   ├── api/            HTTP server entry point  → make dev-api
│       │   ├── seed/           Dev data loader          → make seed
│       │   └── worker/         Background jobs entry point
│       ├── internal/           Business logic, one folder per feature: auth, user, trip,
│       │   │                   event, membership, chat, review, notification, mapfeed
│       │   └── platform/       Shared infra: config, database, cache, httpx, realtime, logger
│       ├── db/                 migrations/, queries/, seeds/
│       └── test/               Integration tests
│
├── api-spec/                   OpenAPI spec, the contract between web and API
├── infra/scripts/              Tooling scripts (e.g. install-tools.sh used by make setup)
├── docs/architecture/          Architecture notes and decisions
├── .github/workflows/          CI
└── Makefile                    Single entry point for all dev commands
```

### Configuration

Everything is configured from the repo-root `.env` (template: `.env.example`, which lists every
variable). The API reads it in dev, `apps/web/next.config.ts` loads it for the web app, and
`make infra-up` uses it for Docker Compose ports. Values already set in the shell win, and
`apps/web/.env.local` can override web values.

| Variable   | Used by | Default | Purpose |
|------------|---------|---------|---------|
| `API_PORT` | API     | `8080`  | Port the API listens on |
| `DATABASE_URL` | API | — | Postgres connection string. Keep its port in step with `POSTGRES_PORT`. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | API | — | Google login. Login is disabled when unset. |
| `NEXT_PUBLIC_API_URL` | Web | `http://localhost:8080` | Base URL of the API, used for login and data |
| `NEXT_PUBLIC_HOME_LIVE_DATA` | Web | `false` | `true` = homepage stats read `/v1/home` + `/v1/stats/live`; otherwise built-in mock data. The live map always uses the API. |
| `POSTGRES_PORT`, `GRAFANA_PORT`, `OTLP_GRPC_PORT`, `OTLP_HTTP_PORT` | Docker | `5432`, `3001`, `4317`, `4318` | Host ports for `make infra-up`. Change them if another project uses them. |

### API endpoints

The full contract (request/response schemas, errors, auth) is [`api-spec/openapi.yaml`](api-spec/openapi.yaml)
(OpenAPI 3.1). Update it in the same change as the handlers.

| Method & path | Auth | Purpose |
|---------------|------|---------|
| `GET /v1/cities` | — | Cities a route can connect (the From / To dropdowns) |
| `GET /v1/trips` | — | Upcoming published trips. Query: `origin`, `destination`, `from`, `to` (YYYY-MM-DD), `limit` (≤100), `cursor` |
| `GET /v1/trips/:id` | — | One trip with its itinerary |
| `POST /v1/trips` | Session | Host a route ("Publish Live on Radar"). Returns `201` + `Location` |
| `DELETE /v1/trips/:id` | Session (host) | Cancel a published trip |
| `GET /v1/me/trips` | Session | The signed-in user's hosted trips |
| `GET /v1/map/routes?days=90` | — | Live map: trips departing in the next `days` (1–365), aggregated into city-to-city corridors |

Money is sent in minor units (`cost_per_seat_minor`: paise for INR, cents for USD; JPY has none).
The response adds `estimated_total_minor` = per-seat cost × (open seats + the host).
Errors are `{"error": "..."}`. Validation failures are `422` with a `fields` map, e.g.
`{"error":"validation failed","fields":{"departure_date":"must not be in the past"}}`.

Example: host a route (with a session cookie from Google login):

```bash
curl -X POST http://localhost:8080/v1/trips -b "viaco_session=<cookie>" -H 'Content-Type: application/json' -d '{
  "origin_city_id": "bengaluru", "destination_city_id": "goa", "departure_date": "2027-01-15",
  "open_seats": 3, "currency": "INR", "cost_per_seat_minor": 450000,
  "summary": "Weekend in Goa", "cover_image_url": null,
  "itinerary": [{"title": "Day 1: Drive down", "description": "Leave at 6am"}]
}'
```

Schema: `apps/api/db/migrations/000002_create_trips.up.sql` (`cities`, `trips`, `trip_itinerary_items`).
City rows are data, not migrations: `make seed` loads them for now.

Example: `API_PORT=9000 make dev-api`

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `make: command not found` (macOS) | Run `xcode-select --install`. |
| Postgres or OTLP port already in use (`make infra-up` fails) | Set `POSTGRES_PORT` (and the port in `DATABASE_URL`), `OTLP_HTTP_PORT` / `OTLP_GRPC_PORT` (and `OTEL_EXPORTER_OTLP_ENDPOINT`) in `.env`. |
| Live map says "Couldn't load live routes" | Start the API (`make dev-api`) and check `NEXT_PUBLIC_API_URL`. |
| Live map says "No trips departing…" | Run `make seed`, or `make seed-reset` if the seeded dates have passed. |
| `Port 3000/8080 already in use` | Stop the other process (`lsof -i :3000`), or for the API use another port: `API_PORT=9000 make dev-api`. |
| `go`, `node` or `pnpm` not found when running directly | Run `eval "$(make env)"` in that terminal first. |
| Wrong tool version, or a broken install | `make clean-tools && make setup` reinstalls everything from scratch. |
| Dependencies out of date after `git pull` | Run `make setup` again. |
| Commit rejected: "doesn't follow Conventional Commits" | Reword it as `type(scope): description`. See [Commit message format](#commit-message-format). |
| Hooks not running | Run `make hooks` to reinstall them. Hooks need `.tools/`, so run `make setup` if you deleted it. |
| `Unsupported OS` during setup | Native Windows isn't supported. Use WSL. |

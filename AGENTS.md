# AGENTS.md

Entry point for AI agents working in this repository. Read this first, then the
linked doc for the area you are changing.

## Project

Viaco is a social travel platform: people host multi-stop trips, others search
for them, and published trips show as routes on a live world map.

Working today: Google login, hosting, editing and cancelling trips, city and trip search,
the live map, traveler profiles (wishlist, badges, postcards), photo uploads,
join requests and trip chat.

Not built yet:

- Events, reviews and notifications. The matching packages in
  `apps/api/internal/` (`event`, `review`, `notification`) hold only a `doc.go`.
- `GET /v1/home` and `GET /v1/stats/live`. The homepage stats use mock data; keep
  `NEXT_PUBLIC_HOME_LIVE_DATA=false`.

## Layout

| Path | Contents |
|---|---|
| `apps/web/` | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, MapLibre + deck.gl, Zustand |
| `apps/api/` | Go, Echo v5, Postgres via pgx (hand-written SQL, no ORM) |
| `api-spec/openapi.yaml` | HTTP contract between web and API |
| `docs/architecture/` | Design notes per topic |
| `infra/` | Docker Compose (local), tool scripts, systemd unit for production |
| `.github/` | CI, API deploy, issue and PR templates |
| `index.html` | Standalone static page, not part of either app or any build |

### API (`apps/api`)

- `cmd/api`: HTTP server. Routes are wired in `cmd/api/server.go`; public API
  routes live under `/v1`, login routes under `/auth`.
- `cmd/worker`: rebuilds map snapshots, reconciles derived tables and deletes
  closed trips' chats.
- `cmd/sync-cities`: loads the city catalog from GeoNames.
- `internal/<domain>/`: usually `handler.go` (HTTP), `store.go` (SQL behind a
  `Store` interface), `models.go`, and tests beside them. Main domains: `auth`,
  `trip`, `membership`, `chat`, `user`, `mapfeed`, `upload`, `projection`.
- `internal/platform/`: config, database, HTTP helpers (`httpx`), storage,
  telemetry.
- `db/migrations/`: numbered SQL, applied when the API starts.
- `config/{dev,prod}.yaml`: non-secret defaults; env vars override them.

### Web (`apps/web/src`)

- `app/`: routes only. Groups: `(marketing)` and `(main)` (map, search).
- `features/<name>/`: the feature code (`auth`, `chat`, `home`, `map`,
  `membership`, `profile`, `trips`).
- `components/`, `hooks/`, `lib/`: shared code. Import with the `@/` alias.

## Commands

Run from the repo root. `make` uses the pinned tools in `.tools/`; to call `go`
or `pnpm` directly, run `eval "$(make env)"` first.

| Command | Purpose |
|---|---|
| `make setup` | Install tools, dependencies and git hooks |
| `make infra-up` | Postgres, object storage and Grafana (needs Docker) |
| `make sync-cities` | Load cities; city pickers are empty without it |
| `make dev` | Web on `:3000` and API on `:8080` (`make dev-worker` is separate) |
| `make lint test build` | Run before opening a PR |
| `make test-db` | Trip, membership, chat and projection integration tests (needs `.env` and `make infra-up`) |
| `make test-storage` | Storage integration tests (same requirements) |

`make test` covers Go unit tests only. Tests behind the `integration` build tag
need the two commands above, and CI does not run them. The web app has no test
runner; verify it with `make lint`, `make build` and in the browser.

## Engineering standards (mandatory)

**Always write code that is maintainable, extensible and scalable.** This applies
to every change, however small: features, bug fixes, refactors, scripts and
tests. Hold the work to the bar of a code review at a large technology company.
Code that merely works is not finished. Do not submit quick hacks, copy-pasted
blocks, hard-coded special cases or designs that must be rewritten to support the
next obvious requirement.

### Standard patterns come first (mandatory, no exceptions for convenience)

**You MUST use standard, industry-accepted patterns and idioms in all new and
changed code, whether or not the existing code does.** This is a requirement, not
a preference: deadlines, small changes and consistency with weak existing code do
not excuse skipping it. Existing code is not proof that an approach is right, so
never copy a weak pattern just for consistency. A change that does not meet this
requirement is incomplete and must be fixed before you report it as done.

- Follow the official guidance of the language and framework in use (Effective
  Go, React and Next.js docs) and established design principles such as SOLID and
  separation of concerns.
- Reuse existing code and conventions when they are sound. When they are not, use
  the standard approach for your change and tell the user where the two differ.
- Don't rewrite unrelated code as part of a task. Propose that refactor
  separately.
- The [Rules](#rules) below protect correctness (derived tables, migrations, the
  API contract). Don't break them in the name of a different pattern; propose a
  change to the rule instead.

### Before writing code

- Read the surrounding code and the relevant doc. Look for existing helpers
  before writing new ones.
- Find the root cause of a bug. Fix it there instead of patching the symptom.
- Ask how the change behaves when there is a second provider, a new status,
  another filter, 100 times more data or several API instances.
- For a large change or a new dependency, state the design and its trade-offs
  before implementing it.

### Maintainability

- Optimize for the next reader. Prefer clear, explicit code to clever code.
- Give each function, type, component and package one responsibility. Split them
  when they start doing unrelated things.
- Keep layers separate. In the API, handlers deal with HTTP, stores deal with
  SQL, and domain rules don't depend on either transport or storage details where
  it can be avoided. In the web app, keep data access in `api` modules, stateful
  logic in hooks and stores, pure logic in `lib`, and rendering in components.
- Use descriptive names from the domain (trip, stop, leg, corridor), consistently
  across the database, API and web.
- Don't repeat business rules. Give each one a single source of truth.
- Replace magic numbers and strings with named constants or configuration.
- Comment the reason for non-obvious decisions, not what the code already says.
- Remove dead code, unused parameters and debugging output.

### Extensibility

- Depend on small interfaces declared by the code that uses them, and pass
  dependencies in through constructors. Follow `upload.Storage`,
  `trip.CoverImages` and `user.Photos`. Avoid mutable global state.
- Isolate third-party services behind one module, so that replacing a provider
  is a local change. `features/map/lib/basemaps.ts` and
  `internal/platform/storage` are the models.
- Prefer data-driven definitions to growing `if`/`switch` chains. See the theme
  registry in `lib/theme/themes.ts` and the URL schemas built on
  `lib/urlState.ts`.
- Compose small units instead of adding boolean flags that change what a function
  or component does.
- Keep public contracts backward compatible. Add fields instead of renaming or
  removing them, unless all callers change together and the break is intentional.
- Do not over-engineer. Extensible means easy to change, not full of speculative
  layers. Add an abstraction for a real boundary or a real second use.

### Scalability and performance

- Assume tables and traffic will grow. Paginate or cap every list.
- Index the columns that new queries filter, join or sort on. Avoid N+1 queries
  and unbounded scans.
- Don't aggregate large tables on every request. Precompute, as the map and
  search tables in `internal/projection` do.
- Keep the API stateless so that several instances can run. Background jobs must
  be safe to retry and safe to run concurrently.
- Make migrations safe for existing data and for the code already in production.
- In the web app, avoid unnecessary renders, requests and bundle weight. Load
  heavy libraries only where they are used.

### Reliability and security

- Validate all input on the server. Never trust client-side checks alone.
- Use parameterized SQL. Never build queries from user input.
- Pass `context.Context` through I/O and set timeouts on external calls.
- Use transactions for writes that must succeed or fail together, and consider
  concurrent requests.
- Never ignore errors. Wrap them with context (`fmt.Errorf("...: %w", err)`), log
  server failures with `slog`, and don't expose internal details to clients.
- Keep TypeScript strict. Avoid `any`, unchecked casts and suppressed lint rules.
- Handle loading, empty and error states, and keep the UI accessible.

### Definition of done

- New or fixed behaviour has focused tests, including edge and failure cases.
- `make lint test build` passes, plus the integration tests when storage or trip
  data access changes.
- The OpenAPI spec, docs and `.env.example` match the code.
- The diff contains only what the task needs. Report unrelated problems instead
  of silently fixing them, and state any shortcut or known limitation.

## Rules

### API

- **Contract:** change `api-spec/openapi.yaml` together with any handler or
  response change, and update the matching web types.
- **Trip writes and derived tables:** any change to `trips` or `trip_stops` must
  keep `internal/projection` exact. In one transaction: `projection.Apply(...,
  Remove)` with the old trip, make the change, then `Apply(..., Add)`. A new trip
  only needs `Add`. Reconcile drift means there is a bug.
- **Migrations:** add a new numbered `.up.sql` and `.down.sql` pair. Never edit an
  applied migration: it is tracked by filename and will not run again.
- **HTTP:** use `internal/platform/httpx`: `DecodeJSON` for request bodies,
  `Error` / `ValidationFailed` (422 with `fields`) for errors, `NewList` for
  collections.
- **Auth:** protect routes with `authHandler.RequireAuth`, read the user with
  `auth.CurrentUser(c)`, and check ownership before writing.
- **Money** is in integer minor units (`cost_per_seat_minor`).
- **Uploads:** store object keys, not URLs, and verify that a key belongs to the
  caller.

### Web

- Read [apps/web/AGENTS.md](apps/web/AGENTS.md) first: this Next.js version
  differs from older ones. `next dev` manages that file, so put project notes
  here instead.
- Call the API with `apiFetch` from `lib/api/client.ts`. Browser requests go
  through the `/api` proxy, which keeps the session cookie first-party.
- Use the semantic color tokens from `app/globals.css` (`bg-canvas`, `text-fg`,
  `text-accent`), not raw colors, and check both light and dark themes.
- Shareable page state belongs in the URL. Use the helpers described in
  [url-state.md](docs/architecture/url-state.md).

### Git and safety

- [Conventional Commits](https://www.conventionalcommits.org), subject up to 100
  characters: `feat(trips): ...`. A hook enforces this.
- Follow [the PR template](.github/pull_request_template.md).
- Never commit `.env` or secrets. Add new variables to `.env.example` and the
  README.
- A push to `main` that touches `apps/api/` deploys the API to production, and
  its migrations run on startup. The worker ships too once it is set up on the
  server ([chat.md](docs/architecture/chat.md)).

## Further reading

| Topic | Doc |
|---|---|
| Setup, configuration, troubleshooting | [README.md](README.md) |
| Live map and basemap | [map.md](docs/architecture/map.md) |
| City catalog and search | [cities.md](docs/architecture/cities.md) |
| Join requests and trip chat | [chat.md](docs/architecture/chat.md) |
| Uploads and object storage | [storage.md](docs/architecture/storage.md) |
| URL state | [url-state.md](docs/architecture/url-state.md) |

# Join requests and trip chat

Travelers ask to join a trip, talk privately with the host, and once approved
join the crew chat. Code: `internal/membership` and `internal/chat` (API),
`features/membership` and `features/chat` (web).

## Lifecycle

`trips.closes_at` is a generated column: the cancellation time, or the end of the
day after `end_date` (UTC), whichever comes first. It is the only definition of
"closed".

| When | Trip page | Chat | Messages |
|---|---|---|---|
| Before `closes_at` | public | available | stored |
| After `closes_at` | public, read-only | unavailable to everyone | stored, unreadable |
| `closes_at` + 29 days | unchanged | gone | deleted by the worker |

The worker (`cmd/worker`) purges hourly, so nothing is stored more than 30 days
after closure. **Without a running worker nothing is deleted.** It logs an error
if anything is overdue. Database backups can keep messages longer, so set backup
retention with this in mind.

## Membership

`none → pending → approved | declined | withdrawn`, then `approved → left | removed`.
Only removed travelers cannot ask again. Each change locks the trip row, and seat
changes update the search and map tables in the same transaction.

## Chat

- One **crew** conversation per trip (host and approved members), created on the
  first approval. New members see its history.
- One **request** conversation per traveler (host and that traveler), writable
  only while the request is pending.
- `chat/policy.go` is the only access rule. Every request is authorized while the
  trip row is share-locked.
- Messages are plain text, at most 2000 characters, 20 per sender per 30 seconds.
  `client_msg_id` makes retries safe. Deleting erases the text.

## Editing a trip

The host may edit an open trip (`PUT /v1/trips/:id`). Before departure anything
may change, but seats can't go below those filled. After it, only the summary,
itinerary, cover, stops not yet reached and the end date may change
(`trip/edit.go`). If travelers have joined, a `trip_update` notice saying what
changed is posted to the crew chat in the same transaction. Notices can't be
deleted or reported.

## Live delivery

Sending is a normal POST. Open pages learn of changes from
`GET /v1/chat/stream` (Server-Sent Events). Events carry ids only, and each lists
the users who may receive it, decided in the same transaction as the change.
Clients reload through the normal endpoints, and reload on every reconnect, so a
lost event is harmless.

Instances share events through a broker (`chat.Broker`), implemented on Postgres
`LISTEN/NOTIFY`.

## Changing providers

Chat needs an HTTP server, Postgres and a process for the worker. No host
specific services are used.

| Concern | Boundary | To change it |
|---|---|---|
| Fan-out between instances | `chat.Broker` | Add an adapter and run `realtimetest` against it |
| Database | pgx, standard SQL | Change `DATABASE_URL`. `LISTEN` needs a session connection, not a transaction-mode pooler |
| Browser delivery | `ChatTransport` (`features/chat/api/transport.ts`) | Set `NEXT_PUBLIC_CHAT_TRANSPORT=poll` if a proxy cannot stream |
| Worker | plain binary | Run it under any supervisor |

A proxy in front of the API must not buffer or cache `/v1/chat/stream`, and must
keep a response open while it sends a heartbeat every 15 seconds.

## Running the worker in production

One-time setup on the server, using `infra/oci/viaco-worker.service`:

```bash
sudo cp viaco-worker.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable viaco-worker
```

The next API deploy installs the binary and starts it. The deploy user needs the
same `sudo` rights for `viaco-worker` as for `viaco-api`. The worker also builds
the live map snapshots and reconciles the search and map tables.

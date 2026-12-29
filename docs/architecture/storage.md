# Object storage (user uploads)

How user files (today: trip cover photos) are uploaded and served, which
storage providers work, and what to change to switch. Provider details were
checked in December 2026; recheck the provider's own docs before going live.

## How uploads work

```
 Browser                         Viaco API                     Object storage
    │  1. POST /v1/uploads           │                               │
    │  {purpose, type, size} ───────▶│ checks limits, signs a PUT    │
    │◀─── {key, upload_url, headers} │ (10 min, exact type + size)   │
    │                                                                │
    │  2. PUT file to upload_url ───────────────────────────────────▶│ rejects other type/size (403)
    │                                                                │
    │  3. POST /v1/trips {cover_image_key} ─▶│ key is the user's?    │
    │                                        │ object exists? ──────▶│ HEAD (Stat)
    │◀──────── trip with cover_image_url ────│ stores the key        │
    │                                                                │
    │  4. GET cover_image_url (public, via CDN in production) ──────▶│
```

- **The file never passes through the API.** The API only signs requests and checks metadata. This is the standard pattern: it keeps the API small and fast and lets storage/CDN handle bandwidth.
- **Keys, not URLs, are stored.** A trip row holds `cover_image_key` (`trip-covers/<user id>/<uuid>.webp`). Responses build `cover_image_url` from `STORAGE_PUBLIC_BASE_URL`, so moving to another host or adding a CDN needs no data migration.
- **Ownership:** the key contains the uploader's user id; `POST /v1/trips` rejects a key that isn't the caller's, isn't uploaded, or is the wrong type or too large.
- **Privacy:** the web app resizes photos (max 1600 px) and re-encodes them to WebP (JPEG where the browser can't encode WebP). Re-encoding drops EXIF metadata, including GPS location.
- **Limits:** JPEG, PNG or WebP. Trip covers at most 2 MiB, postcards at most 1 MiB; the web app compresses photos to fit (`upload.rules` in Go). Presigned URLs live 10 minutes (`storage.presign_ttl`).
- **Postcards** (`postcards/<user id>/<uuid>.webp`, `user_postcards` table): the web app resizes to 1600 px on the longest side and saves WebP at quality 0.82 (JPEG where WebP isn't supported), lowering quality and then size only if still over 1 MiB. At most 3 per city and 100 per user. Deleting a postcard deletes its object. Three users' reports hide it from profiles, though its direct URL works until the owner deletes it.

## Code map

| Where | What |
|---|---|
| `apps/api/internal/platform/storage/storage.go` | The only code that talks to storage: presign PUT, Stat (HEAD), public URL, and dev-only bucket setup. Uses the official **AWS SDK for Go v2** (`service/s3`), the reference S3 client that S3-compatible providers test against. Path-style URLs for every endpoint except `*.amazonaws.com`, and the SDK's default request checksums are turned off (`WhenRequired`) because several S3-compatible providers reject them. |
| (tracing) | Every storage call is a span (`storage HEAD`, `storage PUT`, …) via an `otelhttp` transport on the S3 client, so it shows inside the API request's trace in Grafana Tempo. |
| `apps/api/internal/upload/` | Upload rules per purpose (prefix, types, size), `POST /v1/uploads`, key verification. Depends on a 4-method `Storage` interface, not on a provider. |
| `apps/api/internal/trip/handler.go` | Verifies `cover_image_key` on create; fills `cover_image_url` in responses. |
| `apps/api/db/migrations/000002_create_trips.up.sql` | `trips.cover_image_key` with a format CHECK. |
| `apps/api/config/{dev,prod}.yaml` + `internal/platform/config` | `storage:` settings and `STORAGE_*` env overrides. |
| `apps/web/src/features/trips/lib/image.ts` | Resize and re-encode before upload. |
| `apps/web/src/features/trips/api.ts` | `uploadTripCover`: presign, then PUT. Provider-agnostic: it sends whatever `headers` the API returns. |
| `infra/docker/docker-compose.yml` | Local RustFS (`object-storage`: S3 API on 9000, web console on 9001). |

## Configuration

| Variable | Default (dev) | Meaning |
|---|---|---|
| `STORAGE_ENDPOINT` | `localhost:9000` | Host[:port] of the S3 API, no scheme. |
| `STORAGE_REGION` | `us-east-1` (prod: `auto`) | Region used in signatures. |
| `STORAGE_BUCKET` | `viaco-media` | Bucket name. |
| `STORAGE_USE_SSL` | `false` (prod: `true`) | HTTPS to the endpoint. |
| `STORAGE_ACCESS_KEY_ID` / `STORAGE_SECRET_ACCESS_KEY` | `.env` | Credentials. Uploads are disabled (503) when unset. Locally they also create the RustFS user. |
| `STORAGE_PUBLIC_BASE_URL` | `http://localhost:9000/viaco-media` | Where public objects are served: the bucket's public URL or, in production, a CDN/custom domain. |
| `storage.ensure_bucket` (yaml) | `true` in dev, must be `false` in prod | Dev only: create the bucket, public-read on `trip-covers/*` and `postcards/*`, CORS for `web.url` at startup. |

What every production bucket needs, whichever provider (set up once with the infra):

1. **CORS** allowing `PUT` (and `GET`/`HEAD`) from the web app's origin, header `Content-Type`, expose `ETag`. Without it browser uploads fail even though the URL is valid.
2. **Public read on `trip-covers/*` and `postcards/*`** only (or a CDN in front of a private bucket).
3. **A key with least privilege:** object read, write and delete on this bucket only, no bucket admin.
4. **Lifecycle rule (recommended):** see Known gaps.

## Local development

`make infra-up` starts RustFS (container `viaco-object-storage`). The API
creates the `viaco-media` bucket, its public-read policy and CORS when it
starts, so start the API (`make dev`) at least once before looking for it.

| What | Where |
|---|---|
| S3 API (uploads, public photos) | http://localhost:9000 (`STORAGE_PORT`) |
| Web console | http://localhost:9001/rustfs/console/ (`STORAGE_CONSOLE_PORT`) |
| Login | `STORAGE_ACCESS_KEY_ID` / `STORAGE_SECRET_ACCESS_KEY` from `.env` (defaults in `.env.example`: `viaco` / `viaco-dev-secret`, local only) |
| Data | Docker volume `viaco_s3data` (kept across `make infra-down`) |

**Browse uploaded files**

1. Run `make infra-up`, then `make dev`.
2. Open http://localhost:9001/rustfs/console/ and log in with the two values above.
3. Open the `viaco-media` bucket → `trip-covers/` → one folder per user id, holding `<uuid>.webp` (or `.jpg`/`.png`).

**Other ways to check**

- Open a trip's `cover_image_url` directly, e.g. `http://localhost:9000/viaco-media/trip-covers/<user-id>/<file>.webp`. Objects under `trip-covers/` are public.
- `http://localhost:9000` on its own answers "Access Denied": that is the S3 API, not a website.

**Good to know**

- Don't change the bucket's access policy or CORS in the console: the API resets them on every start in dev, and they are what make public photos and browser uploads work.
- No `viaco-media` bucket? The API hasn't started with storage enabled. Check its log for `object storage enabled`. If it says `uploads disabled`, set the `STORAGE_*` credentials in `.env`.
- Changed `STORAGE_ACCESS_KEY_ID` / `STORAGE_SECRET_ACCESS_KEY`? RustFS reads them at container start: run `make infra-down && make infra-up`, then restart the API.
- Wipe all local uploads: `make infra-down`, then `docker volume rm docker_viaco_s3data` (the volume name is prefixed with the Compose project, `docker`; check with `docker volume ls`).

### Tests

| Command | What it checks |
|---|---|
| `make test-api` | Unit tests: endpoint parsing, path vs virtual-hosted style, and that presigned URLs sign `content-length` and `content-type` (no network). |
| `make test-storage` | Integration test against the local RustFS (`make infra-up` first). Uses a throwaway bucket and deletes it afterwards. Checks bucket setup (twice, idempotent), an upload with a different size or type is **rejected**, the signed upload succeeds, `Stat`, public read of `trip-covers/`, other prefixes stay private, and the CORS preflight from the web origin. Point `STORAGE_ENDPOINT` and the keys at another provider to check it before switching. |

## Providers

### Works by configuration only (S3-compatible)

The AWS SDK speaks the S3 API with AWS Signature V4, so any provider that
implements it works by changing the env vars above. No code changes.

Why the AWS SDK and not `minio-go`: the MinIO server repository was archived
in 2026 after the company stepped back from its open-source edition. The
`minio-go` client is still maintained, but the AWS SDK is vendor-neutral in
practice (every S3-compatible provider tests against it) and is maintained by
AWS. `gocloud.dev/blob` was also considered: it hides providers behind one API
but cannot sign the upload size or set up buckets, which we need.

| Provider | `STORAGE_ENDPOINT` | `STORAGE_REGION` | Public URL for `STORAGE_PUBLIC_BASE_URL` | Notes |
|---|---|---|---|---|
| **Cloudflare R2** | `<account-id>.r2.cloudflarestorage.com` | `auto` | Custom domain (or `r2.dev` for testing) | No egress (download) fees: usually the cheapest for public images. Presigned **PUT is supported, presigned POST is not** (we use PUT). Needs a CORS policy for browser uploads. Public access is a bucket setting / custom domain, not an S3 bucket policy. |
| **AWS S3** | `s3.<region>.amazonaws.com` | e.g. `ap-south-1` | CloudFront domain (recommended) or bucket URL | The reference implementation. Egress fees apply. "Block Public Access" must allow the read policy, or keep the bucket private behind CloudFront. |
| **Google Cloud Storage** | `storage.googleapis.com` | e.g. `asia-south1` | `https://storage.googleapis.com/<bucket>` or Cloud CDN | Through GCS's S3-compatible XML API with **HMAC keys** (create in Cloud Storage → Settings → Interoperability). AWS4 signatures are accepted. Set CORS with `gcloud storage buckets update --cors-file`. |
| **DigitalOcean Spaces** | `<region>.digitaloceanspaces.com` | e.g. `blr1` | Spaces CDN endpoint | S3-compatible with built-in CDN. |
| **Backblaze B2** | `s3.<region>.backblazeb2.com` | e.g. `us-west-004` | Bucket's friendly URL or Cloudflare in front | S3-compatible API; low storage cost. |
| **Wasabi** | `s3.<region>.wasabisys.com` | e.g. `ap-southeast-1` | Bucket URL or CDN | S3-compatible; minimum storage duration/size billing rules apply. |
| **Self-hosted RustFS** (local dev) | `localhost:9000` | `us-east-1` | `http://localhost:9000/<bucket>` | Apache-2.0, actively developed. Tested here: presigned PUT, type/size enforcement, bucket policy, CORS. |
| Self-hosted SeaweedFS / Garage | their S3 port | — | — | Mature alternatives for self-hosting. |
| MinIO | — | — | — | Stopped publishing free community Docker images in Oct 2025 (source only). Avoid for new setups. |

Check each provider's S3 compatibility notes for presigned PUT with signed
`Content-Type`/`Content-Length`, CORS and public read before switching. R2 and
GCS were checked above. The others are listed as S3-compatible by their vendors
but were not tested here.

### Needs a small code change: Azure Blob Storage

Azure Blob is **not** S3-compatible. It uses SAS (shared access signature)
URLs instead of S3 presigned URLs. To support it:

1. Add an Azure implementation of the `upload.Storage` interface (four
   methods: `PresignPut` → SAS URL with write permission and short expiry,
   returning header `x-ms-blob-type: BlockBlob`; `Stat` → blob properties;
   `PublicURL`; `Delete`) using the Azure SDK for Go.
2. Choose it in `cmd/api/server.go` `initUploads` from a setting such as
   `storage.provider: azure`.
3. Configure CORS on the storage account and public read (or Azure CDN).

The upload rules, trip code, database and web app stay the same. The web
client already sends whatever headers the API returns.

## Switching provider: checklist

1. Create the bucket; set CORS, public read on `trip-covers/*` and `postcards/*` (or CDN), and a least-privilege key (object read, write and delete).
2. Set `STORAGE_ENDPOINT`, `STORAGE_REGION`, `STORAGE_BUCKET`, `STORAGE_USE_SSL=true`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, `STORAGE_PUBLIC_BASE_URL`.
3. Keep `storage.ensure_bucket: false` outside dev (config validation enforces it in prod).
4. Moving existing images? Copy the objects with the same keys (e.g. `rclone copy`); rows need no change because they store keys.
5. Restart the API; the log shows `object storage enabled`. Upload a cover in "Host a Route" and open the returned `cover_image_url`.

## Known gaps / next steps

- **Orphaned uploads:** a photo uploaded but never attached to a trip stays in the bucket. Fix: upload to a `tmp/` prefix with a 24 h lifecycle expiry and copy to `trip-covers/` when the trip is created, or periodically delete `trip-covers/` objects no row references.
- **No server-side image processing:** the web app re-encodes photos, but a crafted client could upload any valid-type file within limits. If needed later: an async job that re-encodes server-side and generates thumbnails.
- **Deleting images:** cancelling a trip keeps its cover. Decide on a retention rule when trip deletion exists.

## Sources

- Cloudflare R2 presigned URLs: https://developers.cloudflare.com/r2/api/s3/presigned-urls/
- Cloudflare R2 CORS: https://developers.cloudflare.com/r2/buckets/cors
- Google Cloud Storage signatures / HMAC: https://docs.cloud.google.com/storage/docs/authentication/signatures, https://docs.cloud.google.com/storage/docs/access-control/signed-urls
- MinIO community edition status: https://rmoff.net/2026/01/14/alternatives-to-minio-for-single-node-local-s3/, https://pinggy.io/blog/minio_archived_self_hosted_s3_alternatives/
- AWS SDK for Go v2 (S3 client): https://github.com/aws/aws-sdk-go-v2
- SDK default checksums and third-party S3 providers: https://github.com/aws/aws-sdk-go-v2/discussions/2960

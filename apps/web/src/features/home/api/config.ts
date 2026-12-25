/**
 * The homepage reads from the API only when explicitly enabled, because
 * `GET /v1/home` and `GET /v1/stats/live` are not implemented yet.
 * Until then it serves `data/mock.ts`. Flip `NEXT_PUBLIC_HOME_LIVE_DATA=true`
 * when the endpoints ship, then delete the mock fallback.
 */
export function isHomeLiveDataEnabled(): boolean {
  return process.env.NEXT_PUBLIC_HOME_LIVE_DATA === "true";
}

# API

Base URL: `API_ORIGIN` (locally `http://localhost:8787`; deployed `https://api.<domain>` via CloudFront). Contracts (Zod schemas) live in `packages/shared/src/api/`.

## Conventions

- JSON in and out. Errors always look like:

  ```json
  { "error": { "code": "forbidden", "message": "Request origin not allowed", "requestId": "4f0c…" } }
  ```

  `message` is safe to show to people. Internal errors return `internal_error` with a generic message; details go to the logs only.
- Every response carries `x-request-id`; quote it when reporting a problem.
- Browsers send cookies (`credentials: 'include'`). CORS allows only `APP_ORIGIN`.
- `POST`, `PUT`, `PATCH` and `DELETE` require `Origin: APP_ORIGIN`, otherwise the response is `403 forbidden`.
- Deployed: requests that don't come through CloudFront get `403 forbidden`.

| Code | HTTP | Meaning |
|---|---|---|
| `not_found` | 404 | Unknown route or resource |
| `unauthorized` | 401 | Sign-in required (from Phase 2) |
| `forbidden` | 403 | Origin not allowed, or not permitted |
| `validation_failed` | 400 | Input failed validation (`details` in logs) |
| `bad_request` | 4xx | Malformed request |
| `internal_error` | 500 | Unexpected failure |

## Endpoints

### `GET /v1/health`

`200 { "status": "ok", "version": "0.0.0-dev", "time": "2026-11-28T11:10:49.374Z" }`, with `Cache-Control: no-store`.

### Deploy spike (only when `ENABLE_SPIKE_ROUTES=true`)

| Method and path | Response | Purpose |
|---|---|---|
| `POST /v1/spike/cookie` | `204`, with `Set-Cookie: autodm_spike=1; Max-Age=600; Domain=<COOKIE_DOMAIN>; Path=/; HttpOnly; Secure; SameSite=Lax` | Sets a test cookie |
| `GET /v1/spike/cookie` | `200 { "present": boolean }` | Checks whether the browser sent it back across subdomains |
| `POST /v1/spike/pings` | `201 { "id": string }` | Stores a ping and queues a `spike.ping` job |
| `GET /v1/spike/pings/:id` | `200 { "id", "sentAt", "processedAt", "latencyMs" }` or `404` | Shows queue latency once the worker has processed it |

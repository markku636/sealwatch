# Monitor and maintenance REST API

The authenticated `/api-docs` page and `/api/swagger-json` use the same current OpenAPI contract. Requests use cookie sessions, `x-api-key`, or `Authorization: Bearer`; use one credential method. API keys authenticate only `/api/v1`. Never put a key in a URL. Examples below use caller-provided environment variables and placeholder request values.

| Principal | Read selected scope | Monitor/window write | Workspace owners/members/secrets | Platform runtime |
|---|---|---|---|---|
| viewer/session | yes | no | no | no |
| editor/session | yes | yes | no | no |
| owner/session | yes | yes | yes | no |
| read key | yes | no | no | no |
| write key | yes | yes | no | no |
| platform admin session | membership applies | membership applies | owner membership applies | yes |

Select workspace/environment with `x-workspace-id` and `x-environment-id`. A key's bound workspace and optional environment cannot be changed by headers. Maintenance is a workspace resource and session/workspace-wide keys can link monitors across its environments. An environment-bound key can only access windows whose existing and proposed monitors all belong to that environment, and cannot access windows linked to status pages. Empty associations mean no affected monitors, not the whole workspace.

Set `BASE_URL`, `API_KEY`, `WORKSPACE_ID`, and `ENVIRONMENT_ID` yourself. Exported keys are displayed only at creation and stored hashed; avoid shell tracing.

```sh
curl -sS "$BASE_URL/api/v1/monitors" \
 -H "x-api-key: $API_KEY" -H "x-workspace-id: $WORKSPACE_ID" -H "x-environment-id: $ENVIRONMENT_ID"

curl -sS -X POST "$BASE_URL/api/v1/monitors" \
 -H "x-api-key: $API_KEY" -H "x-workspace-id: $WORKSPACE_ID" -H "x-environment-id: $ENVIRONMENT_ID" \
 -H 'content-type: application/json' --data '{"name":"Health contract","type":"http","url":"https://example.invalid/health","active":false,"interval":60,"timeout":5,"assertions":{"version":1,"mode":"all","rules":[{"id":"status","source":"status","operator":"equals","expected":200}]}}'
```

Network monitor types use the same endpoint (bodies shown without the common headers):

```jsonc
{"name":"Port","type":"tcp","hostname":"db.example.com","port":5432}
{"name":"MX","type":"dns","hostname":"example.com","dnsRecordType":"MX","dnsResolver":"1.1.1.1"}
// WebSocket: body is an optional text message sent after the handshake; keyword is text the reply must contain
{"name":"Feed","type":"websocket","url":"wss://ws.example.com/feed","body":"{\"type\":\"ping\"}","keyword":"pong"}
// gRPC health: calls grpc.health.v1.Health/Check; grpcServiceName optional, grpcEnableTls for TLS
{"name":"Orders","type":"grpc","hostname":"grpc.example.com","port":443,"grpcServiceName":"orders.v1.Orders","grpcEnableTls":true}
```

Take the returned `data.id` as `MONITOR_ID`. Creation returns HTTP200 with `{ok,data}`. Request URL, headers/body and credentials are write-only. Safe responses expose configured flags; omitted secret fields on PUT preserve existing configuration, supplied values replace it, `clearSecrets:["headers"]` explicitly clears it. Replacement wins if the same field is supplied and cleared. Editors are trusted to use workspace secrets; this does not prevent them sending preserved secrets to a changed destination.

`resendInterval` is 0–1440 minutes; 0 disables repeated DOWN reminders. Each channel receives at most one `STILL_DOWN` reminder per interval bucket **within one continuous DOWN incident** (`statusChangedAt` defines the incident). Recovery and a later DOWN start a new incident with a fresh reminder sequence, so an old dedupe record cannot suppress the new incident's reminders.

```sh
curl -sS -X POST "$BASE_URL/api/v1/monitors/$MONITOR_ID/test" \
 -H "x-api-key: $API_KEY" -H "x-workspace-id: $WORKSPACE_ID" -H "x-environment-id: $ENVIRONMENT_ID" \
 -H 'content-type: application/json' --data '{}'

# Use the same headers for each operation:
# PUT /api/v1/monitors/{id} {"name":"Renamed health contract"}
# POST /api/v1/monitors/{id}/resume
# POST /api/v1/monitors/{id}/pause
# DELETE /api/v1/monitors/{id}
```

Lists default to100/max200 and return `page.nextCursor`; pass it unchanged and URL-encoded as `cursor` with the same scope/filters. No all-monitor endpoint is implied. History defaults50/max200, ordered `(time DESC,id DESC)` with a cursor-bound upper cutoff; `from`/`to` are RFC3339 timestamps. `summary` covers the full selected environment; `state`, `lookup`, and `recent-heartbeats` accept at most200 comma-separated IDs, rejecting the whole request if any ID is outside scope.

```sh
curl -sS -X POST "$BASE_URL/api/v1/maintenances" \
 -H "x-api-key: $API_KEY" -H "x-workspace-id: $WORKSPACE_ID" -H "x-environment-id: $ENVIRONMENT_ID" \
 -H 'content-type: application/json' \
 --data '{"title":"Planned deployment","strategy":"single","active":true,"startDate":"2026-12-01T02:00:00Z","endDate":"2026-12-01T02:30:00Z","timezone":"UTC","monitorIds":[],"statusPageIds":[]}'
```

Use the returned maintenance ID with GET/PUT/DELETE `/api/v1/maintenances/{id}` and POST `/{id}/pause` or `/{id}/resume`. PUT merges supplied fields with existing configuration before validating strategy requirements. Omitted relation arrays preserve; `[]` clears; mixed foreign IDs produce404 with no partial writes. Set monitorIds to the intended IDs to make the window effective.

Strategies: manual means enabled; single requires start/end, start inclusive/end exclusive; recurring-interval requires an anchor startDate, intervalDay and `["HH:mm","HH:mm"]` timeRange; recurring-weekday adds weekdays0–6; recurring-day-of-month adds days1–31 or `lastDay1`; cron uses a validated Croner expression, IANA timezone and duration **seconds** (1800=30minutes). Cross-midnight recurrence belongs to the starting day. Unsupported strategies and invalid timezone/time input return400.

401 means missing/expired/disabled credentials;403 means insufficient role or key scope;404 hides foreign resources/associations;400 means invalid input/cursor;409 means a preview/configuration changed. Monitor and maintenance changes invalidate in-flight results. During maintenance workers record status3 without making outbound requests. A maintenance heartbeat cancels not-yet-due delayed DOWN alerts using the same rule as recovery; already claimed or delivered notifications cannot be recalled, and leaving maintenance with the monitor still DOWN starts a new status transition. Pausing an active monitor cancels its not-yet-due delayed DOWN alerts too, while already-due, claimed or delivered notifications remain.

Bruno: POST `/api/v1/bruno/preview` with collectionId, files `[{path,content}]`, optional mode create/skip/replace, variables/secrets and sourceEnvironment. Scripts/tests/hooks/settings outside the supported declarative subset are blocked. POST `/import` with the exact original input plus preview digest; commit is atomic and monitors start paused. Owner-session `/export?ids=...` exports1–20 supported monitors with unresolved secret placeholders. See BRUNO_COMPATIBILITY.md.

Prometheus `/api/v1/metrics` returns fixed-dimensional scoped current-state counts and ping sums/counts. It does not scan raw history or export URLs/hostnames. `/api/metrics` is platform-admin-only. Historical uptime returns null/N/A without observations and exposes coverage; see DATA_RETENTION.md.

Delivery gauges (no high-cardinality labels, no payloads/URLs): `uptime_kuma_notification_outbox{status="pending|processing|delivered|cancelled|dead"}` is the **current retained row count** for each status — do not use `rate()` on it, because retries and bounded cleanup move/remove rows. `uptime_kuma_notification_outbox_oldest_unfinished_seconds` is the age of the oldest pending/processing row (0 when empty) and includes intentional alert delay, retry backoff and active leases; use it for diagnosis only. `uptime_kuma_notification_outbox_oldest_due_seconds` counts from when the oldest due row became eligible for delivery (`next_attempt_at` past, no active lease), excluding future schedules and leased rows (0 when none). Recommended alerts: `uptime_kuma_notification_outbox{status="dead"} > 0` and `uptime_kuma_notification_outbox_oldest_due_seconds > 900`. `/api/v1/metrics` is workspace/environment scoped; `/api/metrics` aggregates the whole platform.

Website audit, comparison and sharing (2026-12-07):

- `POST /api/v1/site-audit` accepts `lab: true` to also load the page once in headless Chromium and return `lab` (LCP, CLS, TBT, FCP, requests, transfer and third-party bytes, a Lighthouse-style `score`, and a 480 px JPEG `screenshot`). Pass `lab: {"device": "mobile", "runs": 3}` instead for a mobile measurement (412 px viewport, 4× CPU slowdown, slow 4G, Lighthouse mobile score curves) and/or three cold-cache runs; the run with the median LCP is returned with `device`, `runs` and `runLcpMs` (WebPageTest-style median run, so metrics are never mixed across runs). Every sub-request goes through the same public-address guard; it never changes the audit score, and a failed measurement only sets `labError`. The audit also returns `composition` (resource counts from the HTML) and `crawlability` (robots.txt + one sitemap; two extra GET requests, disable with `checks.crawl=false`).
- `POST /api/v1/site-compare/uptime` `{"urls":[...]}` returns 30-day uptime, downtime and average response for URLs that match an HTTP monitor in the selected environment (read-only rollups).
- `POST /api/v1/shares` creates a read-only link for a site comparison (`kind:"site-compare"`, `payload:{baselineIndex,sites}`) or a security-scan report (`kind:"security-scan"`, `payload:{report}`); `ttlDays` is 1/7/30/90. URLs lose their query string and internal monitor names are hidden. `GET /api/v1/shares` lists active links, `DELETE /api/v1/shares/{token}` revokes one, and `GET /api/public/shares/{token}` (no authentication, `noindex`) serves the snapshot; expired or revoked tokens return 404.
- Security scans: see SECURITY_SCAN.md for `crawl`, `auth` (signed-in scans with an environment secret), the `surface` summary and the finding lifecycle endpoints.
- `GET /api/v1/monitors/summary?view=security`（2026-12-11）：安全總覽（併在既有路由，避免多一支路由觸發 Nitro typed routes 的 TS2589）——每個開了安全掃描的監控一列（`id`、`name`、`host`（只有主機）、最新報告的 `grade`／`score`／`riskLevel`／`findingCount`、`openBySeverity`、`openHigh`（未處理 high＋critical）、`newLast7d`、`lastScanAt`、`minScore`、`status`），`totals` 有 `byGrade`（A–F）、`monitors`、`scanned`、`openHigh`、`monitorsWithOpenHigh`、`newLast7d`。「未處理」＝未解決且沒有仍有效的分流（接受風險／誤報）。純讀、viewer 可用、限目前 workspace／environment，最多 500 個監控（超過時 `truncated: true`）。只開網站健檢的 Website Security audit 監控不列入。
- 延遲異常告警（D9）：監控設 `latencyAnomalyAlert: true` 後，worker 每 5 分鐘比較最近 1 小時 UP 延遲中位數與過去 7 天同一（UTC）小時的中位數／MAD（`GET /api/v1/monitors/{id}/latency-baseline` 同一套計算），robust z ≥ 3 且至少慢 1.5 倍時發 `latency-anomaly` 通知（每個監控／通道每 3 小時最多一次）。分數型監控（網站安全健檢、兩站比較）與 push 不適用。


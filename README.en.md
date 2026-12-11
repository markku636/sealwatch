# SealWatch

> 繁體中文版本：**[README.md](README.md)**

SealWatch is a self-hosted monitoring platform for websites and APIs: it checks your services on a schedule, tells you when something breaks, and can run a regular security health check on your sites.

It follows the design of [Uptime Kuma](https://github.com/louislam/uptime-kuma) and is rebuilt on Nuxt 4, Prisma and PostgreSQL. Source: https://github.com/markku636/sealwatch

## Screenshots

| | |
| --- | --- |
| ![Website security audit monitor: scores, reports and findings](docs/screenshots/monitor-security.png) | ![HTTP monitor detail](docs/screenshots/monitor-detail.png) |
| ![Add monitor: types grouped by purpose](docs/screenshots/monitor-add.png) | ![Swagger UI](docs/screenshots/api-docs.png) |

## What SealWatch has that Uptime Kuma does not

Both projects cover the usual monitoring basics (HTTP, TCP, DNS, push, status pages, maintenance windows, notifications, 2FA). The table lists only what SealWatch has built in and Uptime Kuma does not:

| Feature | What it does for you |
| --- | --- |
| Website security audit | Checks your site's security headers, cookies, TLS certificate and DNS mail records on a schedule and gives it a 0–100 score |
| Vulnerability database matching | Compares the software versions your site exposes with public data such as CISA KEV, NVD, OWASP Top 10 and EUVD |
| Light active probing | After you prove you own the site, tries a few common leak paths (such as `/.env`); you can also import simple Nuclei-format templates |
| Finding tracking | Remembers when each issue first appeared, when it was fixed and whether it came back; you can mark it "accepted risk" or "false positive" |
| Full REST API | Create and change monitors, maintenance windows, status pages and more from code; ships an OpenAPI spec and Swagger UI; API keys are read-only or read-write |
| MCP for AI assistants | Lets tools such as Claude Code look up monitor status, events and security findings (read-only) |
| Horizontal scaling and autoscaling | The API that serves requests and the workers that run checks are separate; when checks pile up, KEDA adds workers |
| Workspace and environment isolation | Several people, teams and environments (for example staging and production) each see their own data; secrets are stored encrypted |
| Browser flows | Walks through a flow in a real browser using declarative steps (open, click, fill, wait, assert) |
| Bruno requests and test suites | Monitors imported Bruno `.bru` requests; a test suite runs several collections in order, passes variables between steps and keeps a step-by-step report for each check |
| Visual diff | Opens the page on a schedule, compares a screenshot with a baseline and checks layout rules, and alerts when the layout breaks |
| Two-site comparison | Audits two sites (for example the old and new version) and compares their scores |
| Monitoring as code | Exports monitor settings as JSON; after you edit it, shows the diff before applying |
| Reports and SLA | Uptime, downtime and remaining SLA budget for 24 hours, 7 days, 30 days and 1 year, with CSV export |

## How the security checks work

Create a "Website & security audit" monitor (or run a one-off scan on the `/security-scan` page first). SealWatch checks in three layers.

![Security scan tool page](docs/screenshots/security-scan.png)

**1. Passive checks (default)**: SealWatch only looks at what the site already sends to any browser. No attack traffic.

- Response headers: whether CSP, HSTS, X-Frame-Options and similar protections are set (CSP tells the browser which sources it may load scripts from)
- Cookies: whether the login cookie has Secure, HttpOnly and SameSite
- TLS and certificate: expired, about to expire or issued for another name; whether the server still accepts old TLS 1.0/1.1
- DNS: whether a domain that receives mail publishes SPF and DMARC (these stop others from sending mail as your domain)
- Technology fingerprint: which software and version the headers and page reveal, for example `Server: nginx/1.24.0`

A passive check sends about 2–4 requests (the home page and its redirects, plus one request to see whether `http://` redirects to https).

**2. Vulnerability matching**: the versions found above are compared with the public vulnerability data you load on `/settings/vulnerability-db` (CISA KEV, NVD, OWASP Top 10 and EUVD by default; OSV, GitHub Advisory and CIRCL are optional). A vulnerability listed in CISA KEV (known to be exploited in the wild) is raised to at least high.

**3. Light active probing (entry-level penetration testing; you must prove ownership first)**

- Set the usage mode to Company in Settings › General; only then can you pick "Active light" on the scan page
- Get a verification code and publish it as a DNS TXT record at `_sealscan-verify.<your domain>` or in `/.well-known/sealscan-verify.txt` on the site; the code is valid for 90 days
- Once verified, SealWatch sends one HEAD request to each of 6 fixed paths (`/.env`, `/.git/config`, `/.DS_Store`, `/server-status`, `/actuator/env`, `/phpinfo.php`); you can lower that to 0–6
- Manual scans also run the detection templates you imported: only a safe subset of the Nuclei format (GET/HEAD only, fixed paths, status or text matchers), at most 50 templates and 30 requests per scan
- A scheduled monitor can also enable "check whether sensitive paths are public": it confirms ownership with the stored code, probes at most once every 24 hours and does not run templates

**What it does not do**: no injection, fuzzing, brute force, DoS or port scanning, no remote code execution, and scan data is not sent to third parties. Every request blocks private networks, cloud metadata addresses and DNS rebinding. These are light checks you can automate and repeat, not a full penetration test; for a formal vulnerability assessment use a professional tool and manual review. Only scan sites you own or are authorized to test.

### Scores, grades and tracking

- Each finding takes points off 100 by severity: info 0, low 2, medium 6, high 14, critical 30
- Grades: A from 90, B from 75, C from 60, D from 40, otherwise F
- The website audit (performance, SEO, best practices and so on) has its own 0–100 score; the monitor page shows both side by side
- Every scheduled scan is reconciled with the previous one: new findings are recorded, missing ones are marked resolved, and ones that come back after a fix count as reopened; the mean time to fix is calculated
- A single finding can be marked "accepted risk" or "false positive" (with a note and an optional expiry date); this only affects alerts, never the score

### Daily monitoring with alerts

Create a Website & security audit monitor, choose a daily check, then set:

- **Minimum score** (60 by default for the security scan): below it, the monitor goes DOWN and notifies you
- **failOn**: an untriaged finding at or above a severity (for example high) marks the monitor DOWN
- **alertOnNew**: alerts when a new high or critical finding appears

Notifications go to the channels you configure (Webhook, Discord, Slack, Telegram, LINE, Email). Reports can be downloaded as JSON, CSV or SARIF, printed to PDF, or shared through a read-only link. Details: [docs/SECURITY_SCAN.md](docs/SECURITY_SCAN.md).

## REST API

Most things you can do in the UI you can also do through the API. All endpoints live under `/api/v1` and are described with OpenAPI 3.

- Swagger UI: `/api-docs` after signing in, with "Try it out"
- OpenAPI JSON: `/api/swagger-json`
- MCP endpoint: `POST /api/v1/mcp` (setup on `/settings/mcp` and in [docs/MCP.md](docs/MCP.md))

**1. Create an API key**: a workspace owner creates it under Settings › API Keys (`/settings/api-keys`). Keys start with `uk_` and are shown only once. A `read` key can only read; a `write` key can also create and change things. A key belongs to one workspace and can be limited to one environment.

**2. List monitors**

```sh
export BASE_URL=https://sealwatch.example.com
export API_KEY=uk_xxxxxxxx   # never put the key in a URL
curl -sS "$BASE_URL/api/v1/monitors" -H "x-api-key: $API_KEY"
```

If the key is not limited to an environment, add `-H "x-environment-id: <id>"` to choose one (without it, the workspace's first environment is used). `Authorization: Bearer $API_KEY` works too.

**3. Create an HTTP monitor** (needs a `write` key)

```sh
curl -sS -X POST "$BASE_URL/api/v1/monitors" \
  -H "x-api-key: $API_KEY" -H 'content-type: application/json' \
  --data '{"name":"Homepage","type":"http","url":"https://example.com/","interval":60,"active":true}'
```

The response is `{"ok":true,"data":{"id":123,...}}`; keep `data.id`.

**4. Check it now**

```sh
curl -sS -X POST "$BASE_URL/api/v1/monitors/123/check-now" -H "x-api-key: $API_KEY"
```

An active monitor is queued for an immediate check; a paused monitor runs one trial check right away (no history, no notifications). More examples (assertions, maintenance windows, pagination): [docs/REST_API.md](docs/REST_API.md).

## Architecture

```mermaid
flowchart LR
  B["Browser"] --> API
  C["API client / CI"] --> API
  M["AI assistant (MCP)"] --> API
  API["API pod<br/>Nuxt / Nitro"] <--> DB[("PostgreSQL<br/>settings, schedule, results, notification outbox")]
  W["Worker pod<br/>runs checks, Playwright"] <--> DB
  W --> T["Monitored sites and services"]
  W --> N["Notification channels<br/>Webhook / Slack / Email…"]
  K["KEDA"] -. "sets replicas from the number of due checks" .-> W
```

- **API pod**: serves the web UI, REST API, MCP and live updates (WebSocket). It does not run checks.
- **PostgreSQL**: stores all settings and results, and doubles as the work queue: every monitor has a "next check at" time.
- **Worker pod**: takes due checks from the database and runs them; browser checks use Playwright (headless Chromium).
- **Notification outbox**: a check result and the notifications it triggers are written in the same transaction, then a worker sends them and retries on failure.
- **KEDA**: an event-driven autoscaler for Kubernetes; it adds or removes workers based on how many due checks nobody has picked up yet.

## How autoscaling works

Think of a bank queue: each monitor holds a ticket that says when it is next due, and the workers are the counters.

1. **Only workers run checks.** API pods just handle requests. To run more checks, add workers.
2. **Database leases prevent duplicates.** A worker claims due monitors with PostgreSQL `FOR UPDATE SKIP LOCKED` and stamps them "mine, lease 15 seconds", renewing every 3 seconds. Other workers skip rows that are locked or still leased, so one monitor is never checked twice at the same time. If a worker dies, its lease expires and another worker takes over.
3. **KEDA sizes the pool from the queue.** By default it asks every 15 seconds how many checks are due and unclaimed, aiming for `WORKER_CONCURRENCY` (32 by default) per worker: 100 waiting checks means 4 workers. It can read the Prometheus metric `sealwatch_due_now` instead. A CPU trigger at 70% keeps busy workers from being removed right after the queue empties.
4. **Scale-down is cautious.** It starts only after 300 quiet seconds and removes at most one worker per 60 seconds.
5. **Workers drain before they stop.** On SIGTERM a worker stops claiming work at once, gives running checks up to 15 seconds (`WORKER_DRAIN_MS`) to finish, then cancels the rest so another worker can pick them up. The pod's termination grace period is 45 seconds.
6. **Database connection budget.** Every pod holds database connections. When rendering, the Helm chart computes "max pods × connections per pod + reserved" and fails if it exceeds `database.maxConnections` (200 by default), instead of hitting `too many clients` halfway through a scale-up. With the defaults and autoscaling on, that is 6×7 + 10×9 + 10 = 142.

Defaults (`deploy/helm/uptime-api/values.yaml`):

| Setting | Worker (KEDA) | API (HPA) |
| --- | --- | --- |
| Switch | `autoscaling.worker.enabled: false` | `autoscaling.api.enabled: false` |
| Replicas | 1–10 | 2–6 |
| Signal | Due checks (target per replica = `WORKER_CONCURRENCY`) + CPU 70% | CPU 70% |
| Polling / cooldown | 15 s / 300 s | — |

Autoscaling is off by default. Worker autoscaling needs KEDA installed in the cluster; check the output of `helm template` before turning it on. Platform admins can see each worker's load under Settings › Nodes or ask the MCP tool `get_autoscaling_status`. More in [deploy/README.md](deploy/README.md) and [docs/CLUSTER_RUNTIME.md](docs/CLUSTER_RUNTIME.md).

## Quick start

### Requirements

- Node.js 22.18 or later (the Dockerfile uses Node 24)
- PostgreSQL (docker compose uses 16)
- npm

### Install and run

```bash
npm ci
cp .env.example .env   # set DATABASE_URL, NUXT_SESSION_PASSWORD, APP_ENCRYPTION_KEY
node --env-file=.env scripts/migrate.mjs
npm run dev            # http://localhost:32400
```

On first use, open `/setup` to create the admin account.

### Build and test

```bash
npm run build          # build
npm run start:worker   # worker only (APP_ROLE=worker)
npm test               # unit tests
npm run typecheck      # type check
```

Integration tests are described in [docs/TESTING.md](docs/TESTING.md). The README screenshots come from `tests/readme-screenshots.integration.test.ts`, which runs only when `README_SCREENSHOTS=1` is set.

## Deployment

### Docker Compose (single host)

```bash
docker compose -f docker-compose.single.yml up -d --build
```

Set `POSTGRES_PASSWORD`, `DATABASE_URL`, `NUXT_SESSION_PASSWORD` and `APP_ENCRYPTION_KEY` first. Compose runs the migration and starts the app only if it succeeds; open http://localhost:32401.

### Kubernetes

API and worker run as separate deployments that share PostgreSQL. Kustomize manifests are in `deploy/k8s/` and the Helm chart is in `deploy/helm/uptime-api/`. See [deploy/README.md](deploy/README.md) and [docs/KUBERNETES_DEPLOYMENT.md](docs/KUBERNETES_DEPLOYMENT.md).

## Environment variables

| Variable | Description |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `NUXT_SESSION_PASSWORD` | Session secret; required in production, at least 32 characters |
| `APP_ENCRYPTION_KEY` | 64 hex characters used to encrypt secrets; keep a backup |
| `NUXT_PUBLIC_APP_URL` | Public URL |
| `APP_ALLOWED_ORIGINS` | Extra allowed origins, comma-separated |
| `APP_ROLE` | `api` / `worker` / `all` (default `all`) |
| `WORKER_CONCURRENCY` / `WORKER_PER_ORIGIN` | Checks one worker runs at once / per target host (default 32 / 8) |
| `HEARTBEAT_RETENTION_ENABLED` | Whether old heartbeats are deleted (default `false`) |
| `TRUST_PROXY_HEADERS` | Whether to trust client IP headers from a reverse proxy |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_FROM` / `SMTP_USER` / `SMTP_PASS` | SMTP relay for email notifications |

The full list with defaults is in [.env.example](.env.example).

## More screenshots

| | |
| --- | --- |
| ![Dashboard](docs/screenshots/dashboard.png) | ![Monitor list](docs/screenshots/monitors.png) |
| ![Step-by-step report of a Bruno test suite](docs/screenshots/bruno-suite.png) | ![Availability report](docs/screenshots/reports.png) |
| ![Status pages](docs/screenshots/status-pages.png) | |

## More documentation

- REST API: [docs/REST_API.md](docs/REST_API.md); MCP: [docs/MCP.md](docs/MCP.md)
- Security checks: [docs/SECURITY_SCAN.md](docs/SECURITY_SCAN.md); reporting a vulnerability: [SECURITY.md](SECURITY.md)
- Bruno support: [docs/BRUNO_COMPATIBILITY.md](docs/BRUNO_COMPATIBILITY.md); site comparison: [docs/SITE_COMPARE.md](docs/SITE_COMPARE.md); visual diff: [docs/visual-diff-monitor.md](docs/visual-diff-monitor.md)
- Health checks: `/api/health/live`, `/api/health/ready`; Prometheus metrics: `/api/v1/metrics`

## Acknowledgements

SealWatch follows the design of [Uptime Kuma](https://github.com/louislam/uptime-kuma) by Louis Lam.

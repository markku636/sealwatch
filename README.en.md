# SealWatch

> 繁體中文版本：**[README.md](README.md)**

SealWatch is a **self-hosted monitoring platform for websites and APIs**. It checks your websites, APIs, database ports and other services on a schedule and tells you when something breaks. It can also run regular security health checks on your sites, compare your site with others, and let AI assistants look up monitor status directly.

It follows the design of [Uptime Kuma](https://github.com/louislam/uptime-kuma), is rebuilt on Nuxt 4, Prisma and PostgreSQL, and is designed for many teams, many environments and horizontal scaling. Source: https://github.com/markku636/sealwatch

![Dashboard](docs/screenshots/dashboard.png)

## Contents

- [Nine key features](#nine-key-features)
- [1. RESTful API](#1-restful-api)
- [2. Workspaces, environments and groups](#2-workspaces-environments-and-groups)
- [3. Centrally managed variables and keys](#3-centrally-managed-variables-and-keys)
- [4. Bruno requests and test suites](#4-bruno-requests-and-test-suites)
- [5. Multiple workers and autoscaling](#5-multiple-workers-and-autoscaling)
- [6. Kubernetes-native deployment](#6-kubernetes-native-deployment)
- [7. MCP: let AI assistants read your monitors](#7-mcp-let-ai-assistants-read-your-monitors)
- [8. Site comparison and visual diff](#8-site-comparison-and-visual-diff)
- [9. Vulnerability scanning and light penetration checks](#9-vulnerability-scanning-and-light-penetration-checks)
- [Architecture](#architecture) · [Quick start](#quick-start) · [Deployment](#deployment) · [Server environment variables](#server-environment-variables) · [More documentation](#more-documentation)

## Nine key features

| # | Feature | In one sentence |
| --- | --- | --- |
| 1 | **RESTful API** | Everything you can do in the UI you can do through the API; ships an OpenAPI spec and Swagger UI; API keys are read-only or read-write |
| 2 | **Workspaces and groups** | Each team gets its own workspace and cannot see the others; inside a workspace you split monitors by environment (staging, production) and nested folders |
| 3 | **Central variables and keys** | Write URLs and tokens as variables such as `{{baseUrl}}` and manage them in one place; secrets are stored encrypted, so switching environments or rotating a password never means editing every monitor |
| 4 | **Bruno support** | Import Bruno `.bru` requests as monitors, or chain several collections into a test suite; API integration testing is coming next |
| 5 | **Autoscaling with many workers** | Checks run on workers you can add or remove freely; when you monitor more services, more workers start automatically |
| 6 | **Kubernetes-native** | Helm chart and kustomize included: health probes, graceful shutdown, PDB, HPA/KEDA and a database connection budget are built in |
| 7 | **MCP support** | Tools such as Claude Code can look up monitor status, incidents and security findings (read-only) |
| 8 | **Site comparison** | Compare performance, SEO and security scores of 2–5 sites side by side; also screenshot pages on a schedule, compare with a baseline and alert when the layout breaks |
| 9 | **Vulnerability scanning and light pentesting** | Regularly checks security headers, cookies, TLS and DNS, matches public vulnerability databases, and after you prove ownership runs light active probes |

The usual monitoring features are there too: HTTP, keyword, JSON, TCP, DNS, gRPC, WebSocket, push, status pages, maintenance windows, notifications, 2FA, and uptime and SLA reports.

| | |
| --- | --- |
| ![HTTP monitor detail](docs/screenshots/monitor-detail.png) | ![Add monitor: types grouped by purpose](docs/screenshots/monitor-add.png) |

---

## 1. RESTful API

**What it is**: monitors, maintenance windows, status pages, groups, notifications and other resources can all be created, read, updated and deleted through a standard REST API. The web UI calls the same API, so anything you can do on screen you can also do from code.

**How it works**:

- Every endpoint lives under `/api/v1` and is named after its resource: `GET /monitors` lists, `POST /monitors` creates, `PUT /monitors/{id}` updates, `DELETE /monitors/{id}` deletes.
- The API is described with OpenAPI 3: after signing in, `/api-docs` opens Swagger UI where you can try requests, and the machine-readable spec is at `/api/swagger-json`.
- Responses have one shape: success is `{"ok":true,"data":...}`; errors carry a matching HTTP status and a message.
- Authenticate with an API key in the `x-api-key` or `Authorization: Bearer` header (**never put it in a URL**). A key belongs to one workspace; `read` can only read, `write` can also create and change things.

![Swagger UI](docs/screenshots/api-docs.png)

**Try it**:

1. A workspace owner creates a key on the API keys tab of Settings › Variables & Keys (`/settings/secrets`). Keys start with `uk_` and are shown only once.
2. List monitors:

   ```sh
   export BASE_URL=https://sealwatch.example.com
   export API_KEY=uk_xxxxxxxx
   curl -sS "$BASE_URL/api/v1/monitors" -H "x-api-key: $API_KEY"
   ```

   If the key is not limited to an environment, add `-H "x-environment-id: <id>"` to choose one (without it, the workspace's first environment is used).

3. Create an HTTP monitor (needs a `write` key). The response is `{"ok":true,"data":{"id":123,...}}`; keep `data.id`:

   ```sh
   curl -sS -X POST "$BASE_URL/api/v1/monitors" \
     -H "x-api-key: $API_KEY" -H 'content-type: application/json' \
     --data '{"name":"Homepage","type":"http","url":"https://example.com/","interval":60,"active":true}'
   ```

4. Check it now (an active monitor is queued for an immediate check; a paused one runs a single trial check with no history and no notifications):

   ```sh
   curl -sS -X POST "$BASE_URL/api/v1/monitors/123/check-now" -H "x-api-key: $API_KEY"
   ```

More examples (assertions, maintenance windows, pagination): [docs/REST_API.md](docs/REST_API.md). There is also monitoring as code (`/monitoring-as-code`): export monitor settings as JSON, edit them, and preview the diff before applying.

## 2. Workspaces, environments and groups

**What it is**: one SealWatch installation can serve many teams, and none of them can see the others' data. Within a team, monitors are organized by environment and by folder.

**How it works**:

```text
Workspace (a team or a customer; members and roles live here)
├─ Environment: production, staging… (each has its own variables and secrets; every monitor belongs to one)
└─ Group: nested folders such as Storefront › Checkout (one group tree shared by all environments of the workspace)
```

- **Workspace isolation**: every monitor, notification, status page and tag records which workspace it belongs to, and every query filters on it. A user or API key from team A cannot read team B's data.
- **Three roles**: `owner` (manages members, variables, secrets and API keys), `editor` (creates and changes monitors), `viewer` (read-only).
- **Environment switcher**: the selectors at the top of the page pick the workspace and environment you are looking at. Combined with variables (next section), the same monitor definition can point at different URLs in different environments.
- **Groups**: on `/monitors/groups` you create folders and move monitors into them. Groups can be nested and exported as a Bruno collection; importing a Bruno collection turns its folders into groups.

![Monitor groups: nested folders](docs/screenshots/monitor-groups.png)

Workspaces are created and members invited under Settings › Workspaces (`/settings/workspaces`).

## 3. Centrally managed variables and keys

**What it is**: keep URLs, API versions, tokens and passwords in the environment and refer to them by name from your monitors. Switching environments or rotating a password is a change in one place.

**How it works**:

1. Under Settings › Variables & Keys (`/settings/secrets`), set for each environment:
   - **Variables** (plain text), for example `baseUrl = https://shop.example.com`
   - **Secrets** (encrypted), for example `apiToken`
2. Reference them with double braces in a monitor: URL `{{baseUrl}}/api/health`, header `Authorization: Bearer {{apiToken}}`.
3. A worker fills in the values each time it runs the check. URLs, headers, bodies, query parameters, Basic auth and OAuth fields all accept variables.
4. A reference to a variable that does not exist is reported as a configuration error; SealWatch **never** falls back to the server's own environment variables.

![Environment variables and encrypted secrets](docs/screenshots/environment-variables.png)

**How secrets are protected**:

- They are encrypted with AES-256-GCM before they reach the database; the key is the server's `APP_ENCRYPTION_KEY`.
- Each secret is bound to "workspace:environment:name" when it is encrypted, so ciphertext copied to another environment or renamed cannot be decrypted.
- Once saved, the UI and API return only the name, never the value, and backups leave secrets out.

**API keys live on the same page**:

| Kind | Prefix | Scope | Typical use |
| --- | --- | --- | --- |
| Workspace API key | `uk_` | One workspace, optionally pinned to one environment; `read` or `write`; can expire, be disabled or rotated | CI, scripts, Grafana, MCP |
| Global API key | `gk_` | The whole installation | Platform operations tools |

The database stores only a hash of each key; the key itself is shown once, when it is created.

![API key management](docs/screenshots/api-keys.png)

## 4. Bruno requests and test suites

**What it is**: [Bruno](https://www.usebruno.com/) is an open-source API client that stores requests as plain-text `.bru` files you can keep in Git. SealWatch reads those files directly, so you do not have to define the same API twice.

**Supported today**:

- **Import requests as monitors**: pick a collection folder, one or more `.bru` files or a ZIP, or paste a request. You preview first and confirm; new monitors start paused. Folders become groups.
- **Test suites (`bruno-suite` monitors)**: run several collections in order and pass values from one response to the next step (for example a token returned by login). Each check keeps a step-by-step report showing which step and which assertion failed.
- **Export back to Bruno**: a monitor or a whole group exports as `.bru` files or a ZIP that Bruno opens directly, with secrets replaced by `{{variable}}` placeholders.

**How it works**: files are parsed with Bruno's official `@usebruno/lang`, and SealWatch keeps only the declarative parts (URL, method, headers, body, assertions, variable capture). JavaScript in the file (script and tests blocks) is imported and flagged but **never run**, so importing someone else's collection cannot execute unknown code on your server.

![Step-by-step report of a Bruno test suite](docs/screenshots/bruno-suite.png)

**Coming next**: **API integration testing**, so a Bruno collection can run as an integration test inside your deployment pipeline. Today you can already use the CI gate, `POST /api/v1/ci/gate`: right after a deploy it re-runs the monitors you name, waits for the results and tells the pipeline whether to proceed. Supported syntax: [docs/BRUNO_COMPATIBILITY.md](docs/BRUNO_COMPATIBILITY.md).

## 5. Multiple workers and autoscaling

**What it is**: the more services you monitor, the more checks there are to run. SealWatch separates the API that serves requests from the workers that run checks, and you can run as many workers as you need; on Kubernetes their number can follow the workload **automatically**.

**How it works**: think of a bank queue. Each monitor holds a ticket that says when it is next due, and the workers are the counters.

1. **Only workers run checks.** API pods serve the UI, the API and live updates. To run more checks, add workers.
2. **Database leases prevent duplicates.** A worker claims due monitors with PostgreSQL `FOR UPDATE SKIP LOCKED` and stamps them "mine, lease 15 seconds", renewing every 3 seconds. Other workers skip rows that are locked, so a monitor is never checked twice at once. If a worker dies, its lease expires and another worker takes over.
3. **KEDA sizes the pool from the queue.** By default it asks every 15 seconds how many checks are due and unclaimed, aiming for `WORKER_CONCURRENCY` (32 by default) per worker: 100 waiting checks means 4 workers. It can read the Prometheus metric `sealwatch_due_now` instead. A CPU trigger at 70% keeps busy workers from being removed right after the queue empties.
4. **Scale-down is cautious.** It starts only after 300 quiet seconds and removes at most one worker per 60 seconds.
5. **Workers drain before they stop.** On a stop signal a worker stops claiming work, gives running checks up to 15 seconds (`WORKER_DRAIN_MS`) to finish, and hands the rest to other workers.
6. **Database connection budget.** Every pod holds database connections. When rendering, the Helm chart computes "max pods × connections per pod + reserved" and fails if it exceeds `database.maxConnections` (200 by default), instead of hitting `too many clients` halfway through a scale-up. With the defaults and autoscaling on, that is 6×7 + 10×9 + 10 = 142.

```mermaid
flowchart LR
  Q[("PostgreSQL<br/>next check time of every monitor")] -- "claim due checks<br/>FOR UPDATE SKIP LOCKED" --> W1["worker 1"]
  Q --> W2["worker 2"]
  Q --> W3["worker N"]
  K["KEDA"] -. "checks the queue every 15 s<br/>adds or removes workers" .-> W3
```

Platform admins see every API and worker pod live under Settings › Nodes:

![Worker nodes and runtime status](docs/screenshots/worker-nodes.png)

Defaults (`deploy/helm/uptime-api/values.yaml`):

| Setting | Worker (KEDA) | API (HPA) |
| --- | --- | --- |
| Switch | `autoscaling.worker.enabled: false` | `autoscaling.api.enabled: false` |
| Replicas | 1–10 | 2–6 |
| Signal | Due checks (target per replica = `WORKER_CONCURRENCY`) + CPU 70% | CPU 70% |
| Polling / cooldown | 15 s / 300 s | — |

Autoscaling is off by default, and worker autoscaling needs KEDA in the cluster. You can scale out without it: raise the worker replica count, or start more containers with `APP_ROLE=worker` under Docker. AI assistants can ask the MCP tool `get_autoscaling_status` for the current state. More in [docs/CLUSTER_RUNTIME.md](docs/CLUSTER_RUNTIME.md).

## 6. Kubernetes-native deployment

**What it is**: SealWatch was designed for Kubernetes from the start: API and workers are separate, stateless deployments that share PostgreSQL. It ships a Helm chart (`deploy/helm/uptime-api/`) and kustomize manifests (`deploy/k8s/`, with a multi-node overlay).

**What the Helm chart contains**:

| Resource | Purpose |
| --- | --- |
| API Deployment + Service | Web UI, REST API, MCP, WebSocket; 2 replicas by default, spread across nodes where possible |
| Worker Deployment | Runs checks; 2 replicas by default, optionally autoscaled by a KEDA `ScaledObject` |
| Migration Job | Runs database migrations on upgrade |
| PodDisruptionBudget | Keeps a minimum number of replicas during node maintenance and drains |
| HorizontalPodAutoscaler | Scales the API on CPU |
| Database connection budget | Computes the maximum connection count at render time and refuses to deploy if it is too high |
| PostgreSQL StatefulSet | A bundled PostgreSQL 16 (`postgres.enabled`); turn it off to use an external database |

**How it works**:

- **Health probes**: `/api/health/live` means the process is alive (liveness) and `/api/health/ready` means it can take traffic, for example the database is reachable (readiness); a startupProbe covers cold starts. Kubernetes uses them to decide when to restart a pod and when to send it traffic.
- **Graceful shutdown**: a 45-second termination grace period; workers drain their running checks before they exit.
- **Config and secrets kept apart**: ordinary settings go in a ConfigMap; `DATABASE_URL`, `APP_ENCRYPTION_KEY` and the like go in a Secret.
- **Observability**: Prometheus metrics at `/api/v1/metrics`, including the queue length `sealwatch_due_now`.

```bash
helm template sealwatch deploy/helm/uptime-api -f my-values.yaml   # review the rendered output first
helm upgrade --install sealwatch deploy/helm/uptime-api -n sealwatch --create-namespace -f my-values.yaml
```

Full guide: [deploy/README.md](deploy/README.md) and [docs/KUBERNETES_DEPLOYMENT.md](docs/KUBERNETES_DEPLOYMENT.md).

## 7. MCP: let AI assistants read your monitors

**What it is**: [MCP](https://modelcontextprotocol.io/) (Model Context Protocol) is an open standard that lets AI assistants call external tools. SealWatch has a built-in MCP endpoint, so once Claude Code, OpenCode or a similar tool is connected you can ask "which services went down recently?" or "what high-risk findings does this site have?".

**How it works**:

- The endpoint is `POST /api/v1/mcp` (Streamable HTTP, JSON-RPC 2.0). It **shares authentication and workspace isolation with the REST API**: it uses the same `uk_` API keys, and the assistant sees only the workspace and environment that key can see.
- Every MCP tool is **read-only**; the assistant cannot change settings or delete data.
- More than 20 tools are available, for example `monitor_overview`, `search_monitors`, `investigate_monitor`, `list_incidents`, `monitor_uptime`, `list_certificates`, `list_security_findings` and `get_autoscaling_status`.

**Setup**: copy the ready-made configuration from Settings › MCP (`/settings/mcp`), or add it yourself:

```json
{
  "mcpServers": {
    "sealwatch": {
      "type": "http",
      "url": "https://sealwatch.example.com/api/v1/mcp",
      "headers": { "x-api-key": "${SEALWATCH_API_KEY}" }
    }
  }
}
```

The same page has a **Test connection** button and a live list of the available tools:

![MCP settings page](docs/screenshots/mcp-settings.png)

Details: [docs/MCP.md](docs/MCP.md).

## 8. Site comparison and visual diff

**Site compare**: in the "Compare sites" section of `/site-audit`, enter 2–5 URLs (for example your site and a competitor's, or the old and new version). SealWatch runs an audit and a security scan on each site and lays the results side by side.

**How it works**:

- For each site it collects: audit score, security score, response time, redirects, SEO items (title, description, canonical, Open Graph, image alt text), page composition (number of scripts, third-party hosts) and technology stack.
- Sites you already monitor also get their 30-day uptime and average response time.
- With "Measure Core Web Vitals in a real browser" ticked, headless Chromium loads each page and measures LCP, CLS, TBT and other Core Web Vitals.
- Mark your own site as the **baseline**: the table highlights the best and worst value in every row and lists "where the baseline is behind" at the top.
- Results can be exported as CSV, printed to PDF, shared through a read-only link, or turned into a daily benchmark monitor that tracks the trend.

![Two sites compared side by side](docs/screenshots/site-compare.png)

**Visual diff**: opens a page on a schedule, compares the screenshot pixel by pixel with a baseline and checks layout rules (for example "this element must be visible"), and alerts when the difference passes a threshold, which catches layouts that broke after a release. **Browser flow** monitors go further and walk through a flow in a real browser with declarative steps (open, click, fill, wait, assert).

Details: [docs/SITE_COMPARE.md](docs/SITE_COMPARE.md), [docs/visual-diff-monitor.md](docs/visual-diff-monitor.md).

## 9. Vulnerability scanning and light penetration checks

Create a "Website & security audit" monitor (or run a one-off scan on `/security-scan` first). SealWatch checks in three layers.

![Website security audit monitor: scores, reports and findings](docs/screenshots/monitor-security.png)

**Layer 1: passive checks (default)**: SealWatch only looks at what the site already sends to any browser. No attack traffic; about 2–4 requests per check.

- Response headers: whether CSP, HSTS, X-Frame-Options and similar protections are set (CSP tells the browser which sources it may load scripts from)
- Cookies: whether the login cookie has Secure, HttpOnly and SameSite
- TLS and certificate: expired, about to expire or issued for another name; whether the server still accepts old TLS 1.0/1.1
- DNS: whether a domain that receives mail publishes SPF and DMARC (these stop others from sending mail as your domain)
- Technology fingerprint: which software and version the headers and page reveal, for example `Server: nginx/1.24.0`

**Layer 2: vulnerability database matching**: the versions found above are compared with the public vulnerability data you load on `/settings/vulnerability-db` (CISA KEV, NVD, OWASP Top 10 and EUVD by default; OSV, GitHub Advisory and CIRCL are optional). A vulnerability listed in CISA KEV (known to be exploited in the wild) is raised to at least high.

**Layer 3: light active probing (entry-level penetration testing; prove ownership first)**

1. Set the usage mode to Company in Settings › General; only then can you pick "Active light" on the scan page.
2. Get a verification code and publish it as a DNS TXT record at `_sealscan-verify.<your domain>` or in `/.well-known/sealscan-verify.txt` on the site (valid for 90 days).
3. Once verified, SealWatch sends one HEAD request to each of 6 common leak paths (`/.env`, `/.git/config`, `/.DS_Store`, `/server-status`, `/actuator/env`, `/phpinfo.php`) to see whether they are public; you can lower that to 0–6.
4. Manual scans also run the detection templates you imported: only a safe subset of the Nuclei format (GET/HEAD only, fixed paths, status or text matchers), at most 50 templates and 30 requests per scan.
5. A scheduled monitor can also enable "check whether sensitive paths are public": it confirms ownership with the stored code, probes at most once every 24 hours and does not run templates.

**What it does not do**: no injection, fuzzing, brute force, DoS or port scanning, no remote code execution, and scan data is not sent to third parties. Every request blocks private networks, cloud metadata addresses and DNS rebinding. These are light checks you can automate and repeat, **not a full penetration test**; for a formal vulnerability assessment use a professional tool and manual review. Only scan sites you own or are authorized to test.

![Security scan tool page](docs/screenshots/security-scan.png)

**Scores and tracking**:

- Each finding takes points off 100 by severity: info 0, low 2, medium 6, high 14, critical 30. Grades: A from 90, B from 75, C from 60, D from 40, otherwise F.
- The website audit (performance, SEO, best practices and so on) has its own 0–100 score; the monitor page shows both side by side.
- Every scheduled scan is reconciled with the previous one: new findings are recorded, missing ones are marked resolved, ones that come back after a fix count as reopened, and the mean time to fix is calculated.
- A single finding can be marked "accepted risk" or "false positive" (with a note and an optional expiry date); this only affects alerts, never the score.

**Daily monitoring with alerts**: set a **minimum score** (60 by default for the security scan; below it the monitor goes DOWN and notifies you), **failOn** (an untriaged finding at or above a severity marks the monitor DOWN) and **alertOnNew** (alert when a new high or critical finding appears). Notifications go to Webhook, Discord, Slack, Telegram, LINE or Email. Reports can be downloaded as JSON, CSV or SARIF, printed to PDF, or shared through a read-only link. Details: [docs/SECURITY_SCAN.md](docs/SECURITY_SCAN.md).

---

## Architecture

```mermaid
flowchart LR
  B["Browser"] --> API
  C["API client / CI"] --> API
  M["AI assistant (MCP)"] --> API
  API["API pod<br/>Nuxt / Nitro"] <--> DB[("PostgreSQL<br/>settings, schedule, results, notification outbox")]
  W["Worker pods × N<br/>run checks, Playwright"] <--> DB
  W --> T["Monitored sites and services"]
  W --> N["Notification channels<br/>Webhook / Slack / Email…"]
  K["KEDA"] -. "sets replicas from the number of due checks" .-> W
```

- **API pod**: serves the web UI, REST API, MCP and live updates (WebSocket). It does not run checks.
- **PostgreSQL**: stores all settings and results and doubles as the work queue (every monitor has a "next check at" time), so no Redis or message broker is needed.
- **Worker pod**: takes due checks from the database and runs them; browser checks use Playwright (headless Chromium).
- **Notification outbox**: a check result and the notifications it triggers are written in the same transaction, then a worker sends them and retries on failure.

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

Integration tests are described in [docs/TESTING.md](docs/TESTING.md). The README screenshots are generated from demo data by `tests/readme-screenshots.integration.test.ts`, which runs only when `README_SCREENSHOTS=1` is set.

## Deployment

### Docker Compose (single host)

```bash
docker compose -f docker-compose.single.yml up -d --build
```

Set `POSTGRES_PASSWORD`, `DATABASE_URL`, `NUXT_SESSION_PASSWORD` and `APP_ENCRYPTION_KEY` first. Compose runs the migration and starts the app only if it succeeds; open http://localhost:32401.

### Kubernetes

See [6. Kubernetes-native deployment](#6-kubernetes-native-deployment).

## Server environment variables

These configure **the SealWatch server itself**, not the monitor variables from section 3:

| Variable | Description |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `NUXT_SESSION_PASSWORD` | Session secret; required in production, at least 32 characters |
| `APP_ENCRYPTION_KEY` | 64 hex characters used to encrypt secrets; **if you lose it, stored secrets cannot be decrypted, so keep a backup** |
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
| ![Monitor list](docs/screenshots/monitors.png) | ![Availability report](docs/screenshots/reports.png) |
| ![Status pages](docs/screenshots/status-pages.png) | |

## More documentation

- REST API: [docs/REST_API.md](docs/REST_API.md); MCP: [docs/MCP.md](docs/MCP.md)
- Security checks: [docs/SECURITY_SCAN.md](docs/SECURITY_SCAN.md); reporting a vulnerability: [SECURITY.md](SECURITY.md)
- Bruno support: [docs/BRUNO_COMPATIBILITY.md](docs/BRUNO_COMPATIBILITY.md); site comparison: [docs/SITE_COMPARE.md](docs/SITE_COMPARE.md); visual diff: [docs/visual-diff-monitor.md](docs/visual-diff-monitor.md)
- Cluster and scaling: [docs/CLUSTER_RUNTIME.md](docs/CLUSTER_RUNTIME.md); Kubernetes: [deploy/README.md](deploy/README.md), [docs/KUBERNETES_DEPLOYMENT.md](docs/KUBERNETES_DEPLOYMENT.md)
- Health checks: `/api/health/live`, `/api/health/ready`; Prometheus metrics: `/api/v1/metrics`

## Acknowledgements

SealWatch follows the design of [Uptime Kuma](https://github.com/louislam/uptime-kuma) by Louis Lam.

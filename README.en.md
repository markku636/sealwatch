# SealWatch

> 繁體中文版本：**[README.md](README.md)**

A service monitoring platform built with Nuxt 4, Prisma and PostgreSQL. It provides monitors, notifications, public status pages, a REST API and a read-only MCP endpoint.

Source: https://github.com/markku636/sealwatch

## Features

### Monitor types

- HTTP(s), HTTP keyword, JSON query; status / header / body / JSON / response-time assertions with dry-run
- Push (reported externally; turns DOWN when a report is overdue)
- TCP port, DNS, WebSocket, gRPC health check (`grpc.health.v1`)
- Browser flow: declarative steps (goto / click / fill / waitFor / assert…) run by the worker in headless Chromium via Playwright
- Bruno: `.bru` import and a Bruno-style editor; JavaScript scripts/tests are not executed, see the [Bruno compatibility matrix](docs/BRUNO_COMPATIBILITY.md)
- Bruno suite (multi-step): one monitor runs several collections in order with variable extraction between steps, alerts on failure and keeps a step-by-step report per check (the former `/bruno-tests` page now lives under Monitors)
- Others: ELK / Elasticsearch, visual diff, site comparison ([docs/SITE_COMPARE.md](docs/SITE_COMPARE.md)), composite (combine monitors)
- Legacy types (Ping, Docker, databases, MQTT, Kafka, RabbitMQ, etc.) can be stored but are not scheduled; the form marks them as unsupported

### Security checks

- Website Security audit monitor: runs a site audit and a passive security scan against the same URL and records a 0–100 score; legacy `site-audit` / `security-scan` monitors are converted automatically
- Site audit (`POST /api/v1/site-audit`): HTTP status and redirects, TLS, DNS, security headers, page metadata, mixed content
- Security scan (`/security-scan`): headers, cookies, TLS, SPF / DMARC, technology fingerprints; active probes require ownership verification via DNS TXT or a well-known file, see [docs/SECURITY_SCAN.md](docs/SECURITY_SCAN.md)
- Vulnerability database settings: `/settings/vulnerability-db`
- Private network ranges and metadata addresses are rejected as check targets by default

### Notifications

- Webhook, Discord, Slack, Telegram, LINE and email, delivered through an outbox with a delivery log
- Email only uses the operator-configured SMTP relay (`SMTP_*` environment variables); without it, deliveries are marked `UNSUPPORTED_PROVIDER`
- Optional response-time threshold alerts

### Status pages and reports

- Public status pages with incidents, maintenance and optional password protection
- Subscriptions: email (double opt-in, unsubscribe) and webhook subscribers
- Optional automatic incidents when a monitor goes DOWN (`autoIncidentOnDown` in Settings › General)
- Reports (`/reports`): 24h / 7d / 30d / 1y uptime and SLA with CSV export; heartbeat CSV export on the monitor detail page

### API, MCP and more

- REST `/api/v1` with Swagger UI at `/api-docs`; API keys and global keys (`gk_`)
- Read-only MCP at `POST /api/v1/mcp`, authenticated by API key or session; `.mcp.json` in the repo root is a connection example (requires `SEALWATCH_API_KEY`), see [docs/MCP.md](docs/MCP.md)
- Monitoring as code (`/monitoring-as-code`): export JSON (secrets excluded), preview the diff, apply
- Workspace / environment isolation; request and environment secrets are stored encrypted and never returned in plain text
- 2FA, revocable login sessions, maintenance windows, tags
- 73 locales in `locales/` (falls back to `en`), dark / light theme

## Screenshots

| | |
| --- | --- |
| ![dashboard](docs/screenshots/dashboard.png) | ![monitor-detail](docs/screenshots/monitor-detail.png) |
| ![reports](docs/screenshots/reports.png) | ![security-scan](docs/screenshots/security-scan.png) |
| ![browser-flows](docs/screenshots/browser-flows.png) | ![status-pages](docs/screenshots/status-pages.png) |

## Getting started

### Requirements

- Node.js 22.18 or later (`package.json` engines; the Dockerfile uses Node 24)
- PostgreSQL (docker compose uses 16)
- npm

### Install and run

```bash
npm ci
cp .env.example .env   # set DATABASE_URL, NUXT_SESSION_PASSWORD, APP_ENCRYPTION_KEY
node --env-file=.env scripts/migrate.mjs
npm run dev            # http://localhost:32400
```

On first use, create the admin account at `/setup`.

### Build and test

```bash
npm run build          # build
npm run preview        # preview the build
npm run start:worker   # worker only (APP_ROLE=worker)
npm test               # unit tests
npm run typecheck      # type check
```

## Deployment

### Docker Compose (single host)

```bash
docker compose -f docker-compose.single.yml up -d --build
```

Set `POSTGRES_PASSWORD`, `DATABASE_URL`, `NUXT_SESSION_PASSWORD` and `APP_ENCRYPTION_KEY` first. Compose runs the migration before starting the app, which listens on http://localhost:32401. `docker-compose.yml` points to the same single-host setup.

### Kubernetes

API and worker run as separate deployments sharing an external PostgreSQL. Manifests are in `deploy/k8s/` (kustomize base / overlays) and the Helm chart is in `deploy/helm/uptime-api/`. See [deploy/README.md](deploy/README.md), [docs/KUBERNETES_DEPLOYMENT.md](docs/KUBERNETES_DEPLOYMENT.md) and [docs/CLUSTER_RUNTIME.md](docs/CLUSTER_RUNTIME.md).

## Environment variables

| Variable | Description |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `NUXT_SESSION_PASSWORD` | Session secret, required in production, at least 32 characters |
| `APP_ENCRYPTION_KEY` | 64 hex characters used to encrypt secrets; keep a backup |
| `NUXT_PUBLIC_APP_URL` | Public URL |
| `APP_ALLOWED_ORIGINS` | Additional allowed origins, comma-separated |
| `APP_ROLE` | `api` / `worker` / `all` (default `all`) |
| `WORKER_CONCURRENCY` / `WORKER_PER_ORIGIN` | Worker concurrency limits (default 32 / 8) |
| `HEARTBEAT_RETENTION_ENABLED` | Delete old heartbeats (default `false`) |
| `TRUST_PROXY_HEADERS` | Trust forwarded IP headers from a reverse proxy |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_FROM` / `SMTP_USER` / `SMTP_PASS` | SMTP relay for email notifications |

See [.env.example](.env.example) for the full list and defaults.

## API documentation

- Swagger UI: `/api-docs`
- OpenAPI JSON: `/api/swagger-json`
- REST guide: [docs/REST_API.md](docs/REST_API.md)
- Health checks: `/api/health/live`, `/api/health/ready`
- Prometheus metrics: `/api/v1/metrics`, `/api/metrics`
- Testing: [docs/TESTING.md](docs/TESTING.md)

## Credits

Based on the design of [Uptime Kuma](https://github.com/louislam/uptime-kuma) by Louis Lam, reimplemented in Nuxt.

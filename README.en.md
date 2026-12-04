# SealWatch Nuxt

> 繁體中文版本：**[README.md](README.md)**

A modern monitoring system built on **Nuxt.js 4**, inspired by [Uptime Kuma](https://github.com/louislam/uptime-kuma).

![Nuxt](https://img.shields.io/badge/Nuxt-4.x-00DC82?style=flat-square&logo=nuxt.js)
![Vue](https://img.shields.io/badge/Vue-3.5-4FC08D?style=flat-square&logo=vue.js)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql)
![Prisma](https://img.shields.io/badge/Prisma-6.x-2D3748?style=flat-square&logo=prisma)
![Docker](https://img.shields.io/badge/Dockerfile-provided-2496ED?style=flat-square&logo=docker)

---

## ✨ Features

- **73 locales** with lazy-loaded messages, `fallbackLocale=en`, header + mobile switcher,
  locale-in-route (`prefix_except_default`), language picker on the login page, `html lang`, and a
  coverage auditor (`scripts/check-i18n.mjs`); zh-TW has 0 missing keys.
- HTTP(s), keyword, JSON/JSON-Schema assertions, Push with missed-report detection, response-time
  assertions, dry-run; monitoring-as-code; Bruno `.bru` import + Bruno-style editor; browser flows.
- **Workspace + environment** multi-tenant isolation, URL-routed (`?ws=&env=`), API-key permissions,
  encrypted non-readable secrets.
- **AI inspection via MCP**: read-only `POST /api/v1/mcp`, API key or session.
- **Security**: Website audit, security scan + vulnerability DB (CISA KEV / OSV / NVD / GitHub
  Advisory / OWASP / EUVD / CIRCL + FIRST EPSS), SSRF-strict, ownership verification.
- **Reports**: SLA, error budget, compare period, CSV, 25-per-page pagination, URL-preserved columns;
  response-time percentiles/outliers; 24h response detail with pagination (`?rpage=`).
- **Status pages**: public, email double-opt-in/unsubscribe + webhook subscribers, durable outbox,
  auto incident on down, password protection, SEO.
- **PostgreSQL + Prisma 6**, multi API/worker, PostgreSQL lease/fencing, Kubernetes multi-node.
- REST `/api/v1` + **OpenAPI `/api-docs`**, `gk_` global API key.
- 2FA, responsive, dark/light, `app-select`/`app-native-select`, no hardcoded nav strings.

> Some legacy monitor types (TCP/Ping/DNS/Docker/etc.) may be stored but are **unsupported** in the
> distributed worker. HTTP proxy / NTLM / mTLS are not supported. See README.md for the full,
> authoritative feature matrix and operational notes.

## 🆚 vs. Uptime Kuma — what it doesn't have / pain points

SealWatch is an independent Nuxt rewrite inspired by Uptime Kuma, **not a drop-in replacement**.
The table lists capabilities **not in stock Uptime Kuma** and the pain points they address.
(Unsupported legacy types and unsupported proxy/auth transports are marked; a checkmark is not a
claim of full parity.)

| Area | Stock Uptime Kuma | SealWatch (more complete) | Pain point solved |
| --- | --- | --- | --- |
| 🤖 **AI inspection MCP** | no | read-only Streamable HTTP MCP `/api/v1/mcp`; API key/session; monitors, heartbeats, events, notifications, status pages; `.mcp.json`; [docs/MCP.md](docs/MCP.md) | query monitoring data from any AI agent without hand-written API |
| 🏢 **Multi-tenant workspace / environment** | single instance | `workspace` + `environment` isolation; **URL routing** `?ws=&env=`; shareable links; API-key perms | one instance for many teams/environments, isolated |
| 🗄️ **DB & deploy** | mainly SQLite | **PostgreSQL + Prisma 6**, multi API/worker, **lease/fencing**, Kubernetes multi-node | SQLite single-node can't do HA / many workers |
| 🔐 **Encrypted secrets** | partial | request/environment **secrets encrypted, non-readable**; keys not returned in clear; no `enc:v1:` leak | secrets captured by screenshots / API responses |
| ✅ **Declarative assertions + JSON Schema** | basic keyword | status/header/body/JSON/response-time + **bounded JSON Schema subset** (`jsonSchema`/`schemaValid`, `$ref` rejected) + dry-run | API shape changed and you didn't notice |
| 🛡️ **Website audit** | no | `POST /api/v1/site-audit`: HTTP/redirect, TLS, DNS, 6 security headers, metadata, same-site links/mixed content, keyword, status; 0–100/A–F; SSRF-strict; schedulable `site-audit` monitor | only knowing "up", not security posture |
| 🛡️ **Vulnerability / CVE scan** | no | `/security-scan` + `/settings/vulnerability-db`: headers, cookies, TLS, SPF/DMARC, fingerprinting, **CISA KEV / OSV / NVD / GitHub Advisory / OWASP / EUVD / CIRCL + FIRST EPSS**, security rules + auto-update, **SSRF-strict, DNS/well-known ownership verification**, OCSF-style findings, JSON | not knowing a site has a known CVE / missing headers |
| 🤖 **Synthetic browser flows** | basic | `/browser-flows` declarative steps (goto/click/fill/waitFor/assertVisible/assertText/assertValue), Playwright headless, **per-step timing + failure screenshot + trace**, no arbitrary JS, schedulable | page loads but login flow silently breaks |
| 🧪 **Bruno `.bru` + Bruno-style editor** | no | `.bru` preview / **atomic paused import** / Bruno-style UI (10 tabs, Raw, Bulk Edit, `{{var}}` autocomplete, Send panel, in-page envs); JS **kept but never executed**; see [BRUNO_COMPATIBILITY](docs/BRUNO_COMPATIBILITY.md) | migrating an existing Bruno collection |
| 🧪 **Bruno multi-API test suite** | no | whitelisted cross-step extraction (`res.body.token`…), step report, **JSON/CSV**; not in availability/notifications | multiple interdependent API requests to verify |
| 📜 **Monitoring as code** | no | `/monitoring-as-code` export declarative JSON (**secrets stripped**), diff preview, **atomic apply**; browser-flow/site-audit bodies preserved | version-control / review monitor config |
| 📊 **Reports + SLA** | basic | `/reports`: 24h/7d/30d/1y uptime/downtime/checks, SLA, **error budget**, **compare**, groups, filters, sort, **CSV**, **25/page + pagination**, URL-preserved columns; **Response Time 24h + pagination** (`?rpage=`); **percentiles/outliers** | customer/SLO reports |
| 📈 **Investigation pack** | no | "Investigate" bundles heartbeats/TLS/audit/flow trace/notifications, **downloadable JSON**; **auto incident on down** + status page | gathering evidence for postmortems |
| 📣 **Advanced status pages** | basic | public + **email double-opt-in/unsubscribe** + **webhook subscribers** + **durable outbox** + notification log + `impact` + password + SEO | customers self-subscribe to incidents |
| 🌐 **Multilingual** | many locales, uneven | **73 locales**, `fallbackLocale=en`, lazy-loaded, header/mobile switcher, **`prefix_except_default`**, **login-page picker**, `html lang`, `scripts/check-i18n.mjs`, zh-TW 0 missing | non-English users see half-translated UI |
| 🔌 **API v1 + OpenAPI** | mostly Socket.IO | REST **`/api/v1`** + **OpenAPI `/api-docs`** + `gk_` API key + MCP | integrating from other systems |

## 📸 Screenshots

> Captured on a public demo instance (`uptime.226network.com`); no real secrets.

| | |
| --- | --- |
| **Login (language picker)**<br>![login](docs/screenshots/login.png) | **Dashboard**<br>![dashboard](docs/screenshots/dashboard.png) |
| **Monitors**<br>![monitors](docs/screenshots/monitors.png) | **Monitor detail + Response Time 24h pagination**<br>![monitor-detail](docs/screenshots/monitor-detail.png) |
| **Reports + SLA + CSV**<br>![reports](docs/screenshots/reports.png) | **Vulnerability DB**<br>![vulnerability-db](docs/screenshots/vulnerability-db.png) |
| **Security scan**<br>![security-scan](docs/screenshots/security-scan.png) | **Browser flows**<br>![browser-flows](docs/screenshots/browser-flows.png) |
| **Monitoring as code**<br>![monitoring-as-code](docs/screenshots/monitoring-as-code.png) | **Status pages**<br>![status-pages](docs/screenshots/status-pages.png) |
| **MCP settings**<br>![mcp](docs/screenshots/mcp.png) | |

## 🚀 Quick start

See [README.md](README.md#-快速開始) for full instructions (requirements, local dev, Docker/Kubernetes,
scripts, API, env vars). In short:

```bash
# PostgreSQL + pnpm/npm
npm install
npm run dev
```

## 🙏 Credits

Inspired by [Uptime Kuma](https://github.com/louislam/uptime-kuma) (Uptime Kuma by Louis Lam).
SealWatch is an independent re-implementation; see LICENSE for details.

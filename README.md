# SealWatch

> English version: **[README.en.md](README.en.md)**

以 Nuxt 4、Prisma 與 PostgreSQL 開發的服務監控平台，提供監控、通知、公開狀態頁、REST API 與唯讀 MCP。

原始碼：https://github.com/markku636/sealwatch

## 主要功能

### 監控類型

- HTTP(s)、HTTP 關鍵字、JSON 查詢；可設 status／header／body／JSON／回應時間斷言，並可試跑
- Push（由外部回報，逾時未回報轉為 DOWN）
- TCP 連接埠、DNS、WebSocket、gRPC 健康檢查（`grpc.health.v1`）
- Browser flow：宣告式步驟（goto／click／fill／waitFor／assert…），worker 以 Playwright headless Chromium 執行
- Bruno：匯入 `.bru` 與 Bruno 風格編輯器，JavaScript scripts／tests 不執行，見 [Bruno 相容矩陣](docs/BRUNO_COMPATIBILITY.md)
- Bruno 測試套件（多步）：一個監控依序跑多個 collection、步驟間可擷取變數，失敗發通知、每次檢查留逐步報告（舊的 `/bruno-tests` 已併入監控）
- 其他：ELK／Elasticsearch、Visual diff、網站比較（[docs/SITE_COMPARE.md](docs/SITE_COMPARE.md)）、Composite（組合多個監控）
- 舊型別（Ping、Docker、資料庫、MQTT、Kafka、RabbitMQ 等）可保存但不排程，表單會標示 unsupported

### 安全檢查

- Website Security audit 監控：同一網址依序做網站健檢與被動安全掃描，輸出 0–100 分；舊的 `site-audit`／`security-scan` 監控會自動轉換
- 網站健檢（`POST /api/v1/site-audit`）：HTTP 狀態與重新導向、TLS、DNS、security headers、頁面 metadata、混合內容
- Security scan（`/security-scan`）：headers、cookie、TLS、SPF／DMARC、技術指紋；主動探測需先以 DNS TXT 或 well-known 檔驗證擁有權，見 [docs/SECURITY_SCAN.md](docs/SECURITY_SCAN.md)
- 漏洞資料庫設定頁：`/settings/vulnerability-db`
- 檢查目的地預設拒絕私有網段與 metadata 位址

### 通知

- 支援 Webhook、Discord、Slack、Telegram、LINE、Email，經 outbox 投遞並保留投遞紀錄
- Email 只走操作者設定的 SMTP relay（`SMTP_*` 環境變數）；未設定時標記 `UNSUPPORTED_PROVIDER`
- 可設回應時間超標提醒

### 狀態頁與報表

- 公開狀態頁：事件、維護、可選密碼保護
- 訂閱：Email（雙重確認、退訂）與 webhook 訂閱者
- 監控轉 DOWN 時可自動開事件（Settings › General 的 `autoIncidentOnDown`）
- 報表（`/reports`）：24h／7d／30d／1y 可用率與 SLA，可匯出 CSV；監控詳情可匯出心跳 CSV

### API、MCP 與其他

- REST `/api/v1`，Swagger UI 在 `/api-docs`；支援 API key 與全域 key（`gk_`）
- 唯讀 MCP：`POST /api/v1/mcp`，用 API key 或登入 session；repo 根的 `.mcp.json` 是連線範例（需設 `SEALWATCH_API_KEY`），見 [docs/MCP.md](docs/MCP.md)
- Monitoring as code（`/monitoring-as-code`）：匯出 JSON（不含 secret）、預覽差異、套用
- Workspace／environment 隔離；request 與環境 secrets 加密存放、不回傳明文
- 2FA、可撤銷的登入工作階段、維護排程、標籤
- 多語系（`locales/` 共 73 個語系，缺字回退 `en`）、深色／淺色主題

## 畫面

| | |
| --- | --- |
| ![dashboard](docs/screenshots/dashboard.png) | ![monitor-detail](docs/screenshots/monitor-detail.png) |
| ![reports](docs/screenshots/reports.png) | ![security-scan](docs/screenshots/security-scan.png) |
| ![browser-flows](docs/screenshots/browser-flows.png) | ![status-pages](docs/screenshots/status-pages.png) |

## 快速開始

### 環境需求

- Node.js 22.18 以上（`package.json` engines；Dockerfile 使用 Node 24）
- PostgreSQL（docker compose 使用 16）
- npm

### 安裝與開發

```bash
npm ci
cp .env.example .env   # 填入 DATABASE_URL、NUXT_SESSION_PASSWORD、APP_ENCRYPTION_KEY
node --env-file=.env scripts/migrate.mjs
npm run dev            # http://localhost:32400
```

第一次使用時到 `/setup` 建立管理員帳號。

### 建置與測試

```bash
npm run build          # 建置
npm run preview        # 預覽建置結果
npm run start:worker   # 只跑 worker（APP_ROLE=worker）
npm test               # 單元測試
npm run typecheck      # 型別檢查
```

## 部署

### Docker Compose（單機）

```bash
docker compose -f docker-compose.single.yml up -d --build
```

先設好 `POSTGRES_PASSWORD`、`DATABASE_URL`、`NUXT_SESSION_PASSWORD`、`APP_ENCRYPTION_KEY`。compose 會先跑 migration，成功後才啟動應用，入口為 http://localhost:32401。`docker-compose.yml` 也指向同一份單機設定。

### Kubernetes

API 與 worker 分開部署、共用外部 PostgreSQL。manifests 在 `deploy/k8s/`（kustomize base／overlays），Helm chart 在 `deploy/helm/uptime-api/`。說明見 [deploy/README.md](deploy/README.md)、[docs/KUBERNETES_DEPLOYMENT.md](docs/KUBERNETES_DEPLOYMENT.md)、[docs/CLUSTER_RUNTIME.md](docs/CLUSTER_RUNTIME.md)。

## 環境變數

| 變數 | 說明 |
| --- | --- |
| `DATABASE_URL` | PostgreSQL 連線字串 |
| `NUXT_SESSION_PASSWORD` | session 密鑰，正式環境必填、至少 32 字元 |
| `APP_ENCRYPTION_KEY` | 64 個十六進位字元，用於加密 secrets；請妥善備份 |
| `NUXT_PUBLIC_APP_URL` | 對外網址 |
| `APP_ALLOWED_ORIGINS` | 額外允許的 origin，逗號分隔 |
| `APP_ROLE` | `api`／`worker`／`all`（預設 `all`） |
| `WORKER_CONCURRENCY`／`WORKER_PER_ORIGIN` | worker 並行上限（預設 32／8） |
| `HEARTBEAT_RETENTION_ENABLED` | 是否刪除舊心跳（預設 `false`） |
| `TRUST_PROXY_HEADERS` | 是否信任反向代理轉送的 IP 標頭 |
| `SMTP_HOST`／`SMTP_PORT`／`SMTP_FROM`／`SMTP_USER`／`SMTP_PASS` | Email 通知用的 SMTP relay |

完整清單與預設值見 [.env.example](.env.example)。

## API 文件

- Swagger UI：`/api-docs`
- OpenAPI JSON：`/api/swagger-json`
- REST 使用說明：[docs/REST_API.md](docs/REST_API.md)
- 健康檢查：`/api/health/live`、`/api/health/ready`
- Prometheus 指標：`/api/v1/metrics`、`/api/metrics`
- 測試說明：[docs/TESTING.md](docs/TESTING.md)

## 致謝

本專案參考 [Uptime Kuma](https://github.com/louislam/uptime-kuma)（Louis Lam）的設計，以 Nuxt 重新實作。

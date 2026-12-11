# SealWatch

> English version: **[README.en.md](README.en.md)**

SealWatch 是一套自架的網站與 API 監控平台：定時檢查你的服務是否正常，壞了就通知你，也能定期幫網站做安全健檢。

它參考 [Uptime Kuma](https://github.com/louislam/uptime-kuma) 的設計，以 Nuxt 4、Prisma 與 PostgreSQL 重新實作。原始碼：https://github.com/markku636/sealwatch

## 畫面

| | |
| --- | --- |
| ![網站安全健檢監控：分數、報告與發現](docs/screenshots/monitor-security.png) | ![HTTP 監控內頁](docs/screenshots/monitor-detail.png) |
| ![新增監控：類型依用途分組](docs/screenshots/monitor-add.png) | ![Swagger UI](docs/screenshots/api-docs.png) |

## Uptime Kuma 沒有、SealWatch 有的功能

一般的監控功能（HTTP、TCP、DNS、Push、狀態頁、維護時段、通知、2FA）兩邊都有。下表只列 Uptime Kuma 沒有內建、SealWatch 有的部分：

| 功能 | 它幫你做什麼 |
| --- | --- |
| 網站安全健檢 | 定期檢查網站的安全標頭、Cookie、TLS 憑證、DNS 郵件設定，打 0–100 分 |
| 弱點資料庫比對 | 把網站用的軟體版本對照 CISA KEV、NVD、OWASP Top 10、EUVD 等公開弱點資料 |
| 輕量主動探測 | 你證明網站是你的之後，才去試幾個常見的外洩路徑（例如 `/.env`）；也能匯入 Nuclei 格式的簡單模板 |
| 發現追蹤 | 每個問題記下第一次出現、何時修好、有沒有再出現；可以標「接受風險」或「誤報」 |
| 完整 REST API | 監控、維護時段、狀態頁等都能用程式建立與修改；附 OpenAPI 規格與 Swagger UI；API key 分唯讀／可寫 |
| MCP（給 AI 助理） | 讓 Claude Code 等 AI 工具直接查監控狀態、事件與安全發現（唯讀） |
| 水平擴充與自動擴縮 | 收請求的 API 與做檢查的 worker 分開跑；檢查變多時，KEDA 自動加 worker |
| Workspace／環境隔離 | 多人、多團隊、多環境（例如 staging／production）各看各的；密碼等機密加密存放 |
| Browser flow | 用宣告式步驟（開頁、點擊、填表、等待、檢查）在真的瀏覽器裡走完一段流程 |
| Bruno 請求與測試套件 | 匯入 Bruno 的 `.bru` 請求來監控；測試套件依序跑多個 collection、步驟間可傳遞變數，每次檢查留逐步報告 |
| Visual diff | 定期開頁截圖，跟基準圖比對並檢查版面規則，跑版就告警 |
| 兩站比較 | 把兩個網站（例如新版與舊版）一起健檢並比較分數 |
| Monitoring as code | 把監控設定匯出成 JSON，修改後先預覽差異再套用 |
| 報表與 SLA | 依 24 小時／7 天／30 天／1 年算可用率、停機時間與 SLA 剩餘額度，可匯出 CSV |

## 資安檢查怎麼運作

建立一個「Website & security audit」監控（或先在 `/security-scan` 頁手動掃一次），SealWatch 分三層檢查。

![安全掃描工具頁](docs/screenshots/security-scan.png)

**1. 被動檢查（預設）**：只看網站平常就會回給瀏覽器的內容，不送攻擊流量。

- 回應標頭：有沒有 CSP、HSTS、X-Frame-Options 等保護設定（CSP 是告訴瀏覽器「只准載入哪些來源的程式」的標頭）
- Cookie：登入用的 Cookie 有沒有加 Secure、HttpOnly、SameSite
- TLS 與憑證：是否過期、快過期、網域不符，伺服器是否還接受舊的 TLS 1.0／1.1
- DNS：有收信的網域有沒有設 SPF、DMARC（防止別人冒用你的網域寄信）
- 技術指紋：從標頭與頁面辨識用了什麼軟體與版本，例如 `Server: nginx/1.24.0`

一次被動檢查大約送 2–4 個請求（首頁與轉址，加上確認 `http://` 會不會轉到 https）。

**2. 弱點比對**：把上一步辨識出的版本，對照你在 `/settings/vulnerability-db` 匯入的公開弱點資料（預設 CISA KEV、NVD、OWASP Top 10、EUVD，另可選 OSV、GitHub Advisory、CIRCL）。列在 CISA KEV（已知正被實際攻擊）的漏洞，嚴重度至少提高到 high。

**3. 輕量主動探測（滲透測試的入門層級，要先證明網站是你的）**

- 在 Settings › General 把使用模式設成 Company，掃描頁才能選「Active light」
- 取得驗證碼，放到 DNS TXT `_sealscan-verify.<你的網域>`，或網站的 `/.well-known/sealscan-verify.txt`；驗證碼 90 天有效
- 驗證通過後，對 6 條固定路徑（`/.env`、`/.git/config`、`/.DS_Store`、`/server-status`、`/actuator/env`、`/phpinfo.php`）各送 1 個 HEAD 請求，數量可調為 0–6
- 手動掃描還會跑你匯入的偵測模板：只收 Nuclei 格式的安全子集（只能 GET／HEAD、固定路徑、比對狀態碼或文字），每次最多 50 個模板、30 個請求
- 排程監控可另外勾「檢查敏感路徑是否公開」：用已存的驗證碼確認擁有權，每 24 小時最多探測一次，不跑模板

**它不做的事**：不做注入、模糊測試（fuzz）、暴力破解、DoS 或 port scan，不執行遠端程式碼，不把掃描資料送給第三方。所有請求都擋私有網段、雲端 metadata 位址與 DNS rebinding。這是可自動化、可重複的輕量檢查，不是完整的滲透測試；需要正式弱掃報告時，請用專業工具並人工驗證。只掃你擁有或已取得授權的網站。

### 分數、等級與追蹤

- 每個發現依嚴重度從 100 分往下扣：info 0、low 2、medium 6、high 14、critical 30
- 等級：90 以上 A、75 以上 B、60 以上 C、40 以上 D，其餘 F
- 網站健檢（效能、SEO、最佳實務等）有自己的 0–100 分，監控內頁兩個分數並列
- 每次排程掃描都和上一次對帳：新出現的建檔、消失的標成已解決、修好又出現的算「重新開啟」，並算出平均修復時間
- 單一發現可標「接受風險」或「誤報」（要寫理由、可設到期日）；只影響告警，不改分數

### 設成每日監控並告警

建立 Website & security audit 監控、選每天檢查，再設定：

- **最低分數**（安全掃描預設 60）：低於就把監控標成 DOWN 並發通知
- **failOn**：出現某個嚴重度以上（例如 high）且沒被分流的發現，就標成 DOWN
- **alertOnNew**：出現新的 high 或 critical 發現時告警

通知走你設定的管道（Webhook、Discord、Slack、Telegram、LINE、Email）。報告可下載 JSON、CSV、SARIF，也能列印成 PDF 或建立唯讀分享連結。細節見 [docs/SECURITY_SCAN.md](docs/SECURITY_SCAN.md)。

## REST API

畫面上能做的事大多也能用 API 做。端點都在 `/api/v1`，規格是 OpenAPI 3。

- Swagger UI：登入後開 `/api-docs`，可直接試打
- OpenAPI JSON：`/api/swagger-json`
- MCP 端點：`POST /api/v1/mcp`（設定方式見 `/settings/mcp` 與 [docs/MCP.md](docs/MCP.md)）

**1. 建立 API key**：workspace 擁有者到 Settings › API Keys（`/settings/api-keys`）建立。key 以 `uk_` 開頭、只在建立時顯示一次；`read` 只能讀，`write` 可以新增與修改。key 綁定一個 workspace，也可以只限某個環境。

**2. 列出監控**

```sh
export BASE_URL=https://sealwatch.example.com
export API_KEY=uk_xxxxxxxx   # 不要把 key 放進網址
curl -sS "$BASE_URL/api/v1/monitors" -H "x-api-key: $API_KEY"
```

key 沒限定環境時，加 `-H "x-environment-id: <id>"` 指定環境（不帶就用該 workspace 的第一個環境）。也可以改用 `Authorization: Bearer $API_KEY`。

**3. 建立一個 HTTP 監控**（需要 `write` key）

```sh
curl -sS -X POST "$BASE_URL/api/v1/monitors" \
  -H "x-api-key: $API_KEY" -H 'content-type: application/json' \
  --data '{"name":"Homepage","type":"http","url":"https://example.com/","interval":60,"active":true}'
```

回應是 `{"ok":true,"data":{"id":123,...}}`，記下 `data.id`。

**4. 立刻檢查一次**

```sh
curl -sS -X POST "$BASE_URL/api/v1/monitors/123/check-now" -H "x-api-key: $API_KEY"
```

啟用中的監控會排進下一輪立即檢查；暫停中的監控會直接試跑一次（不寫歷史、不發通知）。更多範例（斷言、維護時段、分頁）見 [docs/REST_API.md](docs/REST_API.md)。

## 架構

```mermaid
flowchart LR
  B["瀏覽器"] --> API
  C["API 用戶端 / CI"] --> API
  M["AI 助理（MCP）"] --> API
  API["API pod<br/>Nuxt / Nitro"] <--> DB[("PostgreSQL<br/>設定、排程、結果、通知 outbox")]
  W["worker pod<br/>執行檢查、Playwright"] <--> DB
  W --> T["被監控的網站與服務"]
  W --> N["通知管道<br/>Webhook / Slack / Email…"]
  K["KEDA"] -. "依待檢查數調整副本數" .-> W
```

- **API pod**：提供網頁、REST API、MCP 與即時更新（WebSocket），本身不做檢查。
- **PostgreSQL**：存所有設定與結果，同時也是工作佇列：每個監控都有一個「下次檢查時間」。
- **worker pod**：向資料庫領到期的檢查去執行；瀏覽器類檢查用 Playwright（無頭 Chromium）。
- **通知 outbox**：檢查結果與「要發的通知」在同一筆交易寫進資料庫，再由 worker 送出，失敗會重試。
- **KEDA**：Kubernetes 上依事件擴縮的工具，看「到期還沒人做的檢查數」增減 worker。

## 自動擴縮的原理

可以把它想成銀行叫號：每個監控是一張號碼牌，上面寫著「下次檢查時間」，worker 是櫃台。

1. **只有 worker 做檢查**。API pod 只收請求；要處理更多檢查，只要加 worker。
2. **用資料庫租約避免重複**。worker 領工作時用 PostgreSQL 的 `FOR UPDATE SKIP LOCKED` 鎖住到期的監控，寫上「我在做，租約 15 秒」，每 3 秒續約。其他 worker 會跳過已鎖住或租約未到期的監控，所以同一個監控不會被同時檢查。worker 當掉時租約會過期，由別的 worker 接手。
3. **KEDA 看排隊數決定副本數**。預設每 15 秒查一次「到期、還沒被領走的檢查數」，目標是每個 worker 分到 `WORKER_CONCURRENCY` 個（預設 32），例如排隊 100 個就需要 4 個 worker。也可改讀 Prometheus 指標 `sealwatch_due_now`。另有 CPU 70% 的條件，避免佇列剛清空時把還在跑的 worker 縮掉。
4. **縮容保守**。安靜 300 秒後才開始縮，每 60 秒最多少 1 個 worker。
5. **縮容前先排空（draining）**。worker 收到 SIGTERM 立刻停止領新工作，最多等 15 秒（`WORKER_DRAIN_MS`）讓手上的檢查做完，沒做完的取消並交給別人；Pod 的終止寬限是 45 秒。
6. **資料庫連線預算**。每個 pod 都占資料庫連線。Helm 渲染時計算「最多 pod 數 × 每 pod 連線數 ＋ 保留數」，超過 `database.maxConnections`（預設 200）就直接失敗，不會擴到一半才出現 `too many clients`。預設值全開時是 6×7 ＋ 10×9 ＋ 10 ＝ 142。

預設值（`deploy/helm/uptime-api/values.yaml`）：

| 項目 | worker（KEDA） | API（HPA） |
| --- | --- | --- |
| 開關 | `autoscaling.worker.enabled: false` | `autoscaling.api.enabled: false` |
| 副本數 | 1–10 | 2–6 |
| 依據 | 待檢查數（每副本目標＝`WORKER_CONCURRENCY`）＋ CPU 70% | CPU 70% |
| 輪詢／冷卻 | 15 秒／300 秒 | — |

自動擴縮預設關閉；worker 的擴縮需要叢集先裝 KEDA，開啟前請先用 `helm template` 確認渲染結果。平台管理員可在 Settings › Nodes 看每個 worker 的負載，或用 MCP 工具 `get_autoscaling_status` 查詢。細節見 [deploy/README.md](deploy/README.md)、[docs/CLUSTER_RUNTIME.md](docs/CLUSTER_RUNTIME.md)。

## 快速開始

### 環境需求

- Node.js 22.18 以上（Dockerfile 使用 Node 24）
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
npm run start:worker   # 只跑 worker（APP_ROLE=worker）
npm test               # 單元測試
npm run typecheck      # 型別檢查
```

整合測試見 [docs/TESTING.md](docs/TESTING.md)；README 的截圖由 `tests/readme-screenshots.integration.test.ts` 產生（設 `README_SCREENSHOTS=1` 才會執行）。

## 部署

### Docker Compose（單機）

```bash
docker compose -f docker-compose.single.yml up -d --build
```

先設好 `POSTGRES_PASSWORD`、`DATABASE_URL`、`NUXT_SESSION_PASSWORD`、`APP_ENCRYPTION_KEY`。compose 會先跑 migration，成功後才啟動應用，入口為 http://localhost:32401。

### Kubernetes

API 與 worker 分開部署、共用 PostgreSQL。kustomize 設定在 `deploy/k8s/`，Helm chart 在 `deploy/helm/uptime-api/`。說明見 [deploy/README.md](deploy/README.md) 與 [docs/KUBERNETES_DEPLOYMENT.md](docs/KUBERNETES_DEPLOYMENT.md)。

## 環境變數

| 變數 | 說明 |
| --- | --- |
| `DATABASE_URL` | PostgreSQL 連線字串 |
| `NUXT_SESSION_PASSWORD` | session 密鑰，正式環境必填、至少 32 字元 |
| `APP_ENCRYPTION_KEY` | 64 個十六進位字元，用來加密機密；請妥善備份 |
| `NUXT_PUBLIC_APP_URL` | 對外網址 |
| `APP_ALLOWED_ORIGINS` | 額外允許的 origin，逗號分隔 |
| `APP_ROLE` | `api`／`worker`／`all`（預設 `all`） |
| `WORKER_CONCURRENCY`／`WORKER_PER_ORIGIN` | 每個 worker 同時檢查的上限／對同一主機的上限（預設 32／8） |
| `HEARTBEAT_RETENTION_ENABLED` | 是否刪除舊心跳（預設 `false`） |
| `TRUST_PROXY_HEADERS` | 是否信任反向代理轉送的 IP 標頭 |
| `SMTP_HOST`／`SMTP_PORT`／`SMTP_FROM`／`SMTP_USER`／`SMTP_PASS` | Email 通知用的 SMTP relay |

完整清單與預設值見 [.env.example](.env.example)。

## 其他畫面

| | |
| --- | --- |
| ![Dashboard](docs/screenshots/dashboard.png) | ![監控列表](docs/screenshots/monitors.png) |
| ![Bruno 測試套件的逐步報告](docs/screenshots/bruno-suite.png) | ![可用率報表](docs/screenshots/reports.png) |
| ![狀態頁列表](docs/screenshots/status-pages.png) | |

## 更多文件

- REST API：[docs/REST_API.md](docs/REST_API.md)；MCP：[docs/MCP.md](docs/MCP.md)
- 安全檢查：[docs/SECURITY_SCAN.md](docs/SECURITY_SCAN.md)；回報安全問題：[SECURITY.md](SECURITY.md)
- Bruno 相容範圍：[docs/BRUNO_COMPATIBILITY.md](docs/BRUNO_COMPATIBILITY.md)；兩站比較：[docs/SITE_COMPARE.md](docs/SITE_COMPARE.md)；Visual diff：[docs/visual-diff-monitor.md](docs/visual-diff-monitor.md)
- 健康檢查：`/api/health/live`、`/api/health/ready`；Prometheus 指標：`/api/v1/metrics`

## 致謝

本專案參考 [Uptime Kuma](https://github.com/louislam/uptime-kuma)（Louis Lam）的設計。

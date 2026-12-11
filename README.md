# SealWatch

> English version: **[README.en.md](README.en.md)**

SealWatch 是一套**自架的網站與 API 監控平台**。它會定時檢查你的網站、API、資料庫連接埠等服務是否正常，出問題就通知你；也能定期幫網站做安全健檢、和其他網站比較，並讓 AI 助理直接查詢監控狀態。

它參考 [Uptime Kuma](https://github.com/louislam/uptime-kuma) 的設計，以 Nuxt 4、Prisma 與 PostgreSQL 重新實作，並為「多團隊、多環境、可水平擴充」而設計。原始碼：https://github.com/markku636/sealwatch

![Dashboard](docs/screenshots/dashboard.png)

## 目錄

- [九個重點功能](#九個重點功能)
- [1. RESTful API](#1-restful-api)
- [2. 多工作區、多環境與分組](#2-多工作區多環境與分組)
- [3. 環境變數與金鑰統一管理](#3-環境變數與金鑰統一管理)
- [4. Bruno 請求與測試套件](#4-bruno-請求與測試套件)
- [5. 多 worker 與自動擴縮](#5-多-worker-與自動擴縮)
- [6. Kubernetes 原生部署](#6-kubernetes-原生部署)
- [7. MCP：讓 AI 助理查監控](#7-mcp讓-ai-助理查監控)
- [8. 網站比較與畫面比對](#8-網站比較與畫面比對)
- [9. 弱點掃描與輕量滲透檢查](#9-弱點掃描與輕量滲透檢查)
- [架構總覽](#架構總覽) · [快速開始](#快速開始) · [部署](#部署) · [伺服器環境變數](#伺服器環境變數) · [更多文件](#更多文件)

## 九個重點功能

| # | 功能 | 一句話說明 |
| --- | --- | --- |
| 1 | **RESTful API** | 畫面上能做的事都能用 API 做；附 OpenAPI 規格與 Swagger UI，API key 分唯讀／可寫 |
| 2 | **多工作區、分組** | 每個團隊一個工作區，資料互不相通；工作區內再分環境（staging／production）與多層資料夾分組 |
| 3 | **環境變數與金鑰統一管理** | 網址、Token 寫成 `{{baseUrl}}` 這類變數集中管理，密碼類加密存放；換環境、換密碼不用逐一改監控 |
| 4 | **支援 Bruno** | 直接匯入 Bruno 的 `.bru` 請求來監控，或把多個 collection 串成測試套件；未來將支援 API 整合測試 |
| 5 | **自動擴縮、多 worker** | 檢查工作交給可任意增減的 worker；要監控的服務變多時自動加 worker，輕鬆橫向擴充 |
| 6 | **Kubernetes 原生部署** | 附 Helm chart 與 kustomize：健康檢查、優雅關閉、PDB、HPA／KEDA、資料庫連線預算都已內建 |
| 7 | **支援 MCP** | Claude Code 等 AI 工具可直接查監控狀態、事件與安全發現（唯讀） |
| 8 | **網站比較** | 2–5 個網站並排比較效能、SEO、安全分數；也能定期截圖和基準圖比對，跑版就告警 |
| 9 | **弱點掃描與輕量滲透** | 定期檢查安全標頭、Cookie、TLS、DNS，比對公開弱點資料庫；證明網站是你的之後，再做輕量主動探測 |

一般監控功能（HTTP、關鍵字、JSON、TCP、DNS、gRPC、WebSocket、Push、狀態頁、維護時段、通知、2FA、可用率與 SLA 報表）也都有。

| | |
| --- | --- |
| ![HTTP 監控內頁](docs/screenshots/monitor-detail.png) | ![新增監控：類型依用途分組](docs/screenshots/monitor-add.png) |

---

## 1. RESTful API

**是什麼**：監控、維護時段、狀態頁、分組、通知等資源，都能用標準的 REST API 建立、查詢、修改、刪除。網頁介面本身也是呼叫同一套 API，所以畫面能做的，程式也都能做。

**原理**：

- 端點都在 `/api/v1`，依資源命名：`GET /monitors` 列出、`POST /monitors` 新增、`PUT /monitors/{id}` 修改、`DELETE /monitors/{id}` 刪除。
- 規格用 OpenAPI 3 描述：登入後開 `/api-docs` 有 Swagger UI 可直接試打，機器可讀的規格在 `/api/swagger-json`。
- 回應格式一致：成功是 `{"ok":true,"data":...}`，失敗帶對應的 HTTP 狀態碼與訊息。
- 用 API key 驗證：放在 `x-api-key` 或 `Authorization: Bearer` 標頭（**不要放進網址**）。key 綁定一個工作區，`read` 只能讀、`write` 可以新增與修改。

![Swagger UI](docs/screenshots/api-docs.png)

**動手試**：

1. 工作區擁有者到 Settings › Variables & Keys（`/settings/secrets`）的 API keys 分頁建立 key。key 以 `uk_` 開頭，只在建立時顯示一次。
2. 列出監控：

   ```sh
   export BASE_URL=https://sealwatch.example.com
   export API_KEY=uk_xxxxxxxx
   curl -sS "$BASE_URL/api/v1/monitors" -H "x-api-key: $API_KEY"
   ```

   key 沒限定環境時，可加 `-H "x-environment-id: <id>"` 指定環境（不帶就用工作區的第一個環境）。

3. 建立一個 HTTP 監控（需要 `write` key），回應是 `{"ok":true,"data":{"id":123,...}}`，記下 `data.id`：

   ```sh
   curl -sS -X POST "$BASE_URL/api/v1/monitors" \
     -H "x-api-key: $API_KEY" -H 'content-type: application/json' \
     --data '{"name":"Homepage","type":"http","url":"https://example.com/","interval":60,"active":true}'
   ```

4. 立刻檢查一次（啟用中的監控會排進下一輪立即檢查；暫停中的會直接試跑一次，不寫歷史、不發通知）：

   ```sh
   curl -sS -X POST "$BASE_URL/api/v1/monitors/123/check-now" -H "x-api-key: $API_KEY"
   ```

更多範例（斷言、維護時段、分頁）見 [docs/REST_API.md](docs/REST_API.md)。另有 Monitoring as code（`/monitoring-as-code`）：把監控設定匯出成 JSON，修改後先預覽差異再套用。

## 2. 多工作區、多環境與分組

**是什麼**：一套 SealWatch 可以給很多團隊共用，彼此看不到對方的資料；同一個團隊的監控，也能依環境與資料夾整理。

**原理**：

```text
工作區 Workspace（一個團隊或客戶；成員與角色設在這一層）
├─ 環境 Environment：production、staging…（各自有一組變數與密鑰，監控屬於某個環境）
└─ 分組 Group：多層資料夾，例如 Storefront › Checkout（同一工作區的各環境共用同一棵分組樹）
```

- **工作區隔離**：每筆監控、通知、狀態頁、標籤都記著屬於哪個工作區，查詢時一律帶上這個條件。所以 A 團隊的帳號或 API key 查不到 B 團隊的資料。
- **三種角色**：`owner`（管成員、變數、密鑰、API key）、`editor`（新增與修改監控）、`viewer`（只能看）。
- **環境切換**：畫面上方切換工作區與環境，看到的就是該環境的監控。搭配下一節的變數，同一份監控設定在不同環境可以指向不同網址。
- **分組**：在 `/monitors/groups` 建立資料夾、勾選監控搬進去，可以多層巢狀，也能整組匯出成 Bruno collection。匯入 Bruno collection 時，資料夾結構會自動變成分組。

![監控分組：多層資料夾](docs/screenshots/monitor-groups.png)

工作區在 Settings › Workspaces（`/settings/workspaces`）建立與邀請成員。

## 3. 環境變數與金鑰統一管理

**是什麼**：把網址、API 版本、Token、密碼這類設定集中放在「環境」裡，監控設定只寫變數名稱。換環境、換密碼時只改一個地方。

**原理**：

1. 在 Settings › Variables & Keys（`/settings/secrets`）替每個環境設定：
   - **變數**（明文）：例如 `baseUrl = https://shop.example.com`
   - **密鑰**（加密）：例如 `apiToken`
2. 監控設定裡用雙大括號引用：網址寫 `{{baseUrl}}/api/health`，標頭寫 `Authorization: Bearer {{apiToken}}`。
3. worker 每次執行檢查時才把值代入。網址、標頭、body、查詢參數、Basic auth、OAuth 欄位都能用變數。
4. 引用了不存在的變數會直接回報設定錯誤，**不會**改讀伺服器自己的環境變數。

![環境變數與加密密鑰](docs/screenshots/environment-variables.png)

**密鑰怎麼保護**：

- 用 AES-256-GCM 加密後才寫進資料庫，加密金鑰是伺服器的 `APP_ENCRYPTION_KEY`。
- 每個密鑰加密時綁上「工作區:環境:名稱」，密文被搬到別的環境或改名就解不開。
- 存好之後，畫面與 API 只回名稱、不回明文；匯出備份時也會省略。

**API key 也在同一頁管理**：

| 種類 | 開頭 | 範圍 | 用途 |
| --- | --- | --- | --- |
| 工作區 API key | `uk_` | 一個工作區，可再限定某個環境；分 `read`／`write`；可設到期日、停用、輪替 | 給 CI、腳本、Grafana、MCP 用 |
| 全域 API key | `gk_` | 整個站台 | 給平台維運工具用 |

key 在資料庫只存雜湊值，原文只在建立當下顯示一次。

![API key 管理](docs/screenshots/api-keys.png)

## 4. Bruno 請求與測試套件

**是什麼**：[Bruno](https://www.usebruno.com/) 是開源的 API 測試工具，請求存成純文字 `.bru` 檔，適合放進 Git。SealWatch 可以直接讀這些檔案，同一支 API 不用在兩個地方各設定一次。

**目前支援**：

- **匯入請求當監控**：選 collection 資料夾、一或多個 `.bru`、ZIP，或直接貼上；先預覽、確認後才建立（建立後預設暫停）。資料夾會變成分組。
- **測試套件（`bruno-suite` 監控）**：把多個 collection 依序執行，前一步回應裡的值（例如登入拿到的 token）可以傳給下一步；每次檢查都留逐步報告，看得出哪一步、哪個斷言失敗。
- **匯出回 Bruno**：監控或整個分組可匯出成 Bruno 能直接開啟的 `.bru`／ZIP，密碼類的值會換成 `{{變數}}` 佔位。

**原理**：用 Bruno 官方的 `@usebruno/lang` 解析檔案，只取「宣告式」的部分（網址、方法、標頭、body、斷言、變數擷取）。檔案裡的 JavaScript（script、tests 區塊）會匯入但標示出來，**不會執行**，所以匯入別人的 collection 不會在伺服器上跑未知的程式。

![Bruno 測試套件的逐步報告](docs/screenshots/bruno-suite.png)

**接下來**：將支援 **API 整合測試**，讓 Bruno collection 可以當成整合測試，放進部署流程裡執行。現在已經可以用 CI 閘門 `POST /api/v1/ci/gate`：部署後立即重跑指定的監控、等結果，決定要不要放行。相容範圍見 [docs/BRUNO_COMPATIBILITY.md](docs/BRUNO_COMPATIBILITY.md)。

## 5. 多 worker 與自動擴縮

**是什麼**：要監控的服務越多，檢查工作就越多。SealWatch 把「收請求的 API」和「做檢查的 worker」拆開，worker 可以開很多個；在 Kubernetes 上還能依工作量**自動**增減。

**原理**：可以想成銀行叫號。每個監控是一張號碼牌，上面寫著「下次檢查時間」；worker 是櫃台。

1. **只有 worker 做檢查**。API pod 只負責網頁、API 與即時更新；要處理更多檢查，加 worker 就好。
2. **用資料庫租約避免重複**。worker 領工作時，用 PostgreSQL 的 `FOR UPDATE SKIP LOCKED` 鎖住到期的監控，寫上「我在做，租約 15 秒」，每 3 秒續約。其他 worker 會跳過已鎖住的監控，所以同一個監控不會被同時檢查兩次；worker 當掉時租約會過期，由別的 worker 接手。
3. **KEDA 看排隊數決定 worker 數量**。預設每 15 秒查一次「到期、還沒人領的檢查數」，目標是每個 worker 分到 `WORKER_CONCURRENCY` 個（預設 32）：排隊 100 個，就開 4 個 worker。也可改讀 Prometheus 指標 `sealwatch_due_now`。另有 CPU 70% 的條件，避免佇列剛清空就把還在忙的 worker 縮掉。
4. **縮容保守**。安靜 300 秒後才開始縮，每 60 秒最多減 1 個 worker。
5. **縮容前先排空**。worker 收到停止訊號就不再領新工作，最多等 15 秒（`WORKER_DRAIN_MS`）把手上的檢查做完，沒做完的交給別人。
6. **資料庫連線預算**。每個 pod 都會佔資料庫連線。Helm 渲染時先算「最多 pod 數 × 每 pod 連線數 ＋ 保留數」，超過 `database.maxConnections`（預設 200）就直接失敗，不會擴到一半才出現 `too many clients`。預設值全開時是 6×7 ＋ 10×9 ＋ 10 ＝ 142。

```mermaid
flowchart LR
  Q[("PostgreSQL<br/>每個監控的「下次檢查時間」")] -- "領到期的檢查<br/>FOR UPDATE SKIP LOCKED" --> W1["worker 1"]
  Q --> W2["worker 2"]
  Q --> W3["worker N"]
  K["KEDA"] -. "每 15 秒看排隊數<br/>增減 worker" .-> W3
```

平台管理員可在 Settings › Nodes 看到每個 API 與 worker 的即時狀態：

![Worker 節點與執行狀態](docs/screenshots/worker-nodes.png)

預設值（`deploy/helm/uptime-api/values.yaml`）：

| 項目 | worker（KEDA） | API（HPA） |
| --- | --- | --- |
| 開關 | `autoscaling.worker.enabled: false` | `autoscaling.api.enabled: false` |
| 副本數 | 1–10 | 2–6 |
| 依據 | 待檢查數（每副本目標＝`WORKER_CONCURRENCY`）＋ CPU 70% | CPU 70% |
| 輪詢／冷卻 | 15 秒／300 秒 | — |

自動擴縮預設關閉；worker 擴縮需要叢集先裝 KEDA。不開自動擴縮也能橫向擴充：調高 worker 副本數，或在 Docker 環境用 `APP_ROLE=worker` 多開幾個容器。AI 助理可用 MCP 工具 `get_autoscaling_status` 查目前狀態。細節見 [docs/CLUSTER_RUNTIME.md](docs/CLUSTER_RUNTIME.md)。

## 6. Kubernetes 原生部署

**是什麼**：SealWatch 從一開始就照 Kubernetes 的方式設計：API 與 worker 分開部署、無狀態、共用 PostgreSQL。附 Helm chart（`deploy/helm/uptime-api/`）與 kustomize 設定（`deploy/k8s/`，含多節點 overlay）。

**Helm chart 內容**：

| 資源 | 作用 |
| --- | --- |
| API Deployment ＋ Service | 網頁、REST API、MCP、WebSocket；預設 2 副本，盡量分散到不同節點 |
| worker Deployment | 執行檢查；預設 2 副本，可用 KEDA `ScaledObject` 自動擴縮 |
| migration Job | 升版時先跑資料庫 migration |
| PodDisruptionBudget | 節點維護、排空時保留最少可用副本 |
| HorizontalPodAutoscaler | API 依 CPU 擴縮 |
| 資料庫連線預算檢查 | 渲染時算好最大連線數，超過就拒絕部署 |
| PostgreSQL StatefulSet | 內建一份 PostgreSQL 16（`postgres.enabled`）；使用外部資料庫時關掉 |

**原理**：

- **健康檢查**：`/api/health/live` 表示程序還活著（liveness）、`/api/health/ready` 表示可以接流量（readiness，例如資料庫連得上），另有 startupProbe 給冷啟動時間。Kubernetes 依這些結果決定要不要重啟 pod、要不要把流量導過來。
- **優雅關閉**：終止寬限 45 秒；worker 先排空手上的檢查再結束。
- **設定與機密分開**：一般設定放 ConfigMap，`DATABASE_URL`、`APP_ENCRYPTION_KEY` 等放 Secret。
- **可觀測**：Prometheus 指標在 `/api/v1/metrics`（含排隊數 `sealwatch_due_now`）。

```bash
helm template sealwatch deploy/helm/uptime-api -f my-values.yaml   # 先看渲染結果
helm upgrade --install sealwatch deploy/helm/uptime-api -n sealwatch --create-namespace -f my-values.yaml
```

完整說明見 [deploy/README.md](deploy/README.md) 與 [docs/KUBERNETES_DEPLOYMENT.md](docs/KUBERNETES_DEPLOYMENT.md)。

## 7. MCP：讓 AI 助理查監控

**是什麼**：[MCP](https://modelcontextprotocol.io/)（Model Context Protocol）是讓 AI 助理呼叫外部工具的開放標準。SealWatch 內建 MCP 端點，Claude Code、OpenCode 等工具接上之後，就能直接問「哪些服務最近掛過？」「這個網站有哪些高風險發現？」。

**原理**：

- 端點是 `POST /api/v1/mcp`（Streamable HTTP、JSON-RPC 2.0），和 REST API **共用同一套驗證與工作區隔離**：用的就是上面的 `uk_` API key，AI 只看得到這把 key 能看的工作區與環境。
- 所有 MCP 工具都是**唯讀**，AI 不能改設定或刪資料。
- 目前提供 20 多個工具，例如 `monitor_overview`、`search_monitors`、`investigate_monitor`、`list_incidents`、`monitor_uptime`、`list_certificates`、`list_security_findings`、`get_autoscaling_status`。

**設定方式**：在 Settings › MCP（`/settings/mcp`）複製現成設定，或手動加入：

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

同一頁有 **Test connection** 按鈕與即時讀出的工具清單：

![MCP 設定頁](docs/screenshots/mcp-settings.png)

細節見 [docs/MCP.md](docs/MCP.md)。

## 8. 網站比較與畫面比對

**網站比較（Site compare）**：在 `/site-audit` 的「比較網站」區塊輸入 2–5 個網址（例如自家網站和同業、新版和舊版），SealWatch 會對每個網站各跑一次健檢與安全掃描，再並排比較。

**原理**：

- 每個網站各自取得：健檢分數、安全分數、回應時間、轉址次數、SEO 項目（標題、描述、canonical、Open Graph、圖片 alt）、頁面組成（script 數、第三方網域）、技術堆疊。
- 已經在監控中的網站，會一併帶上近 30 天的可用率與平均回應時間。
- 勾選「在真瀏覽器中量測」時，用無頭 Chromium 實際載入頁面，量 LCP、CLS、TBT 等 Core Web Vitals。
- 把自己的網站設為**基準**，表格會標出每一列的最佳者與落後者，並在上方列出「基準站落後的地方」。
- 結果可匯出 CSV、列印成 PDF、建立唯讀分享連結，或建立每日比較的監控追蹤趨勢。

![兩個網站並排比較](docs/screenshots/site-compare.png)

**畫面比對（Visual diff）**：定期開頁截圖，和基準圖逐像素比對，並檢查版面規則（例如某個元素必須看得到），差異超過門檻就告警，適合抓「改版後跑版」。另有 **Browser flow** 監控，用宣告式步驟（開頁、點擊、填表、等待、檢查）在真的瀏覽器裡走完一段流程。

細節見 [docs/SITE_COMPARE.md](docs/SITE_COMPARE.md)、[docs/visual-diff-monitor.md](docs/visual-diff-monitor.md)。

## 9. 弱點掃描與輕量滲透檢查

建立一個「Website & security audit」監控（或先在 `/security-scan` 手動掃一次），SealWatch 分三層檢查。

![網站安全健檢監控：分數、報告與發現](docs/screenshots/monitor-security.png)

**第 1 層：被動檢查（預設）**：只看網站平常就會回給瀏覽器的內容，不送攻擊流量，一次大約 2–4 個請求。

- 回應標頭：有沒有 CSP、HSTS、X-Frame-Options 等保護設定（CSP 是告訴瀏覽器「只准載入哪些來源的程式」的標頭）
- Cookie：登入用的 Cookie 有沒有加 Secure、HttpOnly、SameSite
- TLS 與憑證：是否過期、快過期、網域不符，伺服器是否還接受舊的 TLS 1.0／1.1
- DNS：收信的網域有沒有設 SPF、DMARC（防止別人冒用你的網域寄信）
- 技術指紋：從標頭與頁面辨識軟體與版本，例如 `Server: nginx/1.24.0`

**第 2 層：弱點資料庫比對**：把辨識出的軟體版本，對照你在 `/settings/vulnerability-db` 匯入的公開弱點資料（預設 CISA KEV、NVD、OWASP Top 10、EUVD，可另選 OSV、GitHub Advisory、CIRCL）。列在 CISA KEV（已知正被實際攻擊）的漏洞，嚴重度至少提高到 high。

**第 3 層：輕量主動探測（滲透測試的入門層級，要先證明網站是你的）**

1. 在 Settings › General 把使用模式設成 Company，掃描頁才能選「Active light」。
2. 取得驗證碼，放到 DNS TXT `_sealscan-verify.<你的網域>`，或網站的 `/.well-known/sealscan-verify.txt`（90 天有效）。
3. 驗證通過後，對 6 條常見外洩路徑（`/.env`、`/.git/config`、`/.DS_Store`、`/server-status`、`/actuator/env`、`/phpinfo.php`）各送 1 個 HEAD 請求，看有沒有被公開；數量可調為 0–6。
4. 手動掃描還能跑你匯入的 Nuclei 格式偵測模板（只收安全子集：只能 GET／HEAD、固定路徑、比對狀態碼或文字；每次最多 50 個模板、30 個請求）。
5. 排程監控可另外勾「檢查敏感路徑是否公開」：用已存的驗證碼確認擁有權，每 24 小時最多探測一次，不跑模板。

**它不做的事**：不做注入、模糊測試（fuzz）、暴力破解、DoS 或 port scan，不執行遠端程式碼，不把掃描資料送給第三方；所有請求都擋私有網段、雲端 metadata 位址與 DNS rebinding。這是可自動化、可重複的輕量檢查，**不是完整的滲透測試**；需要正式弱掃報告時，請用專業工具並人工驗證。只掃你擁有或已取得授權的網站。

![安全掃描工具頁](docs/screenshots/security-scan.png)

**分數與追蹤**：

- 每個發現依嚴重度從 100 分往下扣：info 0、low 2、medium 6、high 14、critical 30；90 以上 A、75 以上 B、60 以上 C、40 以上 D，其餘 F。
- 網站健檢（效能、SEO、最佳實務等）有自己的 0–100 分，監控內頁兩個分數並列。
- 每次排程掃描都和上一次對帳：新出現的建檔、消失的標成已解決、修好又出現的算「重新開啟」，並算出平均修復時間。
- 單一發現可標「接受風險」或「誤報」（要寫理由、可設到期日）；只影響告警，不改分數。

**設成每日監控並告警**：設定**最低分數**（安全掃描預設 60，低於就標成 DOWN 並通知）、**failOn**（出現某個嚴重度以上、且沒被標記的發現就標成 DOWN）、**alertOnNew**（出現新的 high／critical 發現就告警）。通知走 Webhook、Discord、Slack、Telegram、LINE、Email；報告可下載 JSON、CSV、SARIF，也能列印成 PDF 或建立唯讀分享連結。細節見 [docs/SECURITY_SCAN.md](docs/SECURITY_SCAN.md)。

---

## 架構總覽

```mermaid
flowchart LR
  B["瀏覽器"] --> API
  C["API 用戶端 / CI"] --> API
  M["AI 助理（MCP）"] --> API
  API["API pod<br/>Nuxt / Nitro"] <--> DB[("PostgreSQL<br/>設定、排程、結果、通知 outbox")]
  W["worker pod × N<br/>執行檢查、Playwright"] <--> DB
  W --> T["被監控的網站與服務"]
  W --> N["通知管道<br/>Webhook / Slack / Email…"]
  K["KEDA"] -. "依待檢查數調整副本數" .-> W
```

- **API pod**：提供網頁、REST API、MCP 與即時更新（WebSocket），本身不做檢查。
- **PostgreSQL**：存所有設定與結果，同時也是工作佇列（每個監控都有「下次檢查時間」），不必另外架 Redis 或訊息佇列。
- **worker pod**：向資料庫領到期的檢查去執行；瀏覽器類檢查用 Playwright（無頭 Chromium）。
- **通知 outbox**：檢查結果與「要發的通知」在同一筆交易寫進資料庫，再由 worker 送出，失敗會重試。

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

整合測試見 [docs/TESTING.md](docs/TESTING.md)。README 的截圖由 `tests/readme-screenshots.integration.test.ts` 用示範資料產生（設 `README_SCREENSHOTS=1` 才會執行）。

## 部署

### Docker Compose（單機）

```bash
docker compose -f docker-compose.single.yml up -d --build
```

先設好 `POSTGRES_PASSWORD`、`DATABASE_URL`、`NUXT_SESSION_PASSWORD`、`APP_ENCRYPTION_KEY`。compose 會先跑 migration，成功後才啟動應用，入口為 http://localhost:32401。

### Kubernetes

見 [6. Kubernetes 原生部署](#6-kubernetes-原生部署)。

## 伺服器環境變數

這裡是 **SealWatch 伺服器本身**的設定，和第 3 節「監控用的環境變數」不同：

| 變數 | 說明 |
| --- | --- |
| `DATABASE_URL` | PostgreSQL 連線字串 |
| `NUXT_SESSION_PASSWORD` | session 密鑰，正式環境必填、至少 32 字元 |
| `APP_ENCRYPTION_KEY` | 64 個十六進位字元，用來加密密鑰；**遺失後已存的密鑰就解不開，請妥善備份** |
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
| ![監控列表](docs/screenshots/monitors.png) | ![可用率報表](docs/screenshots/reports.png) |
| ![狀態頁列表](docs/screenshots/status-pages.png) | |

## 更多文件

- REST API：[docs/REST_API.md](docs/REST_API.md)；MCP：[docs/MCP.md](docs/MCP.md)
- 安全檢查：[docs/SECURITY_SCAN.md](docs/SECURITY_SCAN.md)；回報安全問題：[SECURITY.md](SECURITY.md)
- Bruno 相容範圍：[docs/BRUNO_COMPATIBILITY.md](docs/BRUNO_COMPATIBILITY.md)；網站比較：[docs/SITE_COMPARE.md](docs/SITE_COMPARE.md)；Visual diff：[docs/visual-diff-monitor.md](docs/visual-diff-monitor.md)
- 叢集與擴縮：[docs/CLUSTER_RUNTIME.md](docs/CLUSTER_RUNTIME.md)；K8s：[deploy/README.md](deploy/README.md)、[docs/KUBERNETES_DEPLOYMENT.md](docs/KUBERNETES_DEPLOYMENT.md)
- 健康檢查：`/api/health/live`、`/api/health/ready`；Prometheus 指標：`/api/v1/metrics`

## 致謝

本專案參考 [Uptime Kuma](https://github.com/louislam/uptime-kuma)（Louis Lam）的設計。

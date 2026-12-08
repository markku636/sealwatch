# SealWatch Nuxt

> English version: **[README.en.md](README.en.md)**

基於 [Uptime Kuma](https://github.com/louislam/uptime-kuma) 設計理念，使用 **Nuxt.js 4** 重新開發的現代化監控系統。

![Nuxt](https://img.shields.io/badge/Nuxt-4.x-00DC82?style=flat-square&logo=nuxt.js)
![Vue](https://img.shields.io/badge/Vue-3.5-4FC08D?style=flat-square&logo=vue.js)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql)
![Prisma](https://img.shields.io/badge/Prisma-6.x-2D3748?style=flat-square&logo=prisma)
![Docker](https://img.shields.io/badge/Dockerfile-provided-2496ED?style=flat-square&logo=docker)

---

## ✨ 功能特色

### 🤖 AI 尋檢（MCP）

`POST /api/v1/mcp` 提供唯讀 Streamable HTTP MCP；AI 可用既有 API key 或已登入 session
跨監控項、心跳／可用率、事件／維護、通知／投遞與狀態頁搜尋。 repo 根 `.mcp.json` 已附
OpenCode / Claude Code 連線設定（需先設 `SEALWATCH_API_KEY`），工具清單與安全邊界見 [docs/MCP.md](docs/MCP.md)。

### 🖥️ 監控與 API 能力

- HTTP(s)、關鍵字與安全 JSON 查詢；支援 status/header/body/JSON/response-time 宣告式回應斷言與試跑。
  JSON 斷言另可用 `jsonSchema`／`schemaValid` 做 bounded JSON Schema 子集驗證（type／required／
  properties／items／enum／數值與字串限制／pattern；`$ref` 等未知關鍵字拒絕）。
- Push 回報與漏報偵測（超過間隔兩倍、至少 60 秒沒回報就轉為 DOWN 並發通知）；
  workspace／environment 隔離、API key 權限、加密且不可回讀的 request／環境 secrets。
- Bruno `.bru` 宣告式子集 preview／原子 paused import／placeholder export；monitor 編輯頁提供 **Bruno 風格 UI 編輯器**（Params/Body/Headers/Auth/Vars/Script/Assert/Tests/Docs/Settings 十分頁、Raw 切換、Bulk Edit、`{{變數}}` 自動完成、頁內環境變數編輯、Send 回應面板）。JavaScript scripts/tests **保留但永不執行**；未支援 auth 與格式會明確拒絕，見 [相容矩陣](docs/BRUNO_COMPATIBILITY.md)。
- **Website audit（網站健檢）**：dashboard 一鍵對 URL 做 bounded 巡檢——HTTP 狀態／重新導向、
  TLS 憑證（有效期／信任／SAN）、DNS、六項 security headers、頁面 metadata、同站連結與混合內容，
  另可指定預期關鍵字與預期 HTTP 狀態碼；輸出 0–100 分／A–F 等級與逐項結果（含重新導向鏈）。
  Bulk audit 頁面可一次查多筆 URL，或並排比較 2–5 個站點（基準站落後處、Lighthouse 式分類分數、
  真瀏覽器 Core Web Vitals〔桌機／手機、3 次取中位數、TTFB〕、首屏縮圖、filmstrip、請求 waterfall、
  安全標頭逐項、技術堆疊、監控可用率；可列印／PDF、唯讀分享連結、一鍵建立每日競品基準監控與趨勢圖），
  見 [網站比較文件](docs/SITE_COMPARE.md)。走 `POST /api/v1/site-audit`，
  強制 deny private/metadata 目的地，不寫歷史、不發通知。排程請用 **Website Security audit** 監控（見下）。
- **SLO 與錯誤預算**：每個監控可設可用率目標（例如 99.9%）與視窗（7／28／30／90 天）。詳情頁顯示剩餘預算、達成率與 1／6 小時燒速；
  燒太快（Google SRE 多視窗：1 小時 ≥ 14.4 倍且 6 小時 ≥ 6 倍）與預算用完各發一次通知（走既有通知佇列與去重）。
- **延遲對比平常與請求時間分段**：最近 1 小時延遲對照過去 7 天同時段（robust z-score），可勾選「異常慢也告警」；
  詳情頁顯示 DNS／連線／TLS／TTFB／下載各段 24 小時中位數對照前 6 天，指出變慢的是哪一段與排查方向（REST 與 MCP 皆可查）。
- **Website Security audit（網站安全健檢監控）**：原本的 Website audit 與 Security scan 兩個監控類型已合併
  （`website-security-audit`）。同一個網址每次依序跑網站健檢與被動安全掃描，兩邊都達門檻才 UP，心跳記較低的分數；
  任一半可在表單關掉。舊的 `site-audit`／`security-scan` 監控在啟動時自動轉換（加密設定解開、搬到對應的一半、
  另一半關閉，行為不變），API 收到舊型別也會轉換。範例網站：`SEALWATCH_API_KEY=… node scripts/create-wsa-examples.mjs --url <SealWatch 網址>`
  （自家網站含安全掃描，競品只做健檢）。
- **Security scan（弱點檢查）**：`/security-scan` 以 bounded、SSRF-strict 的方式檢查 security headers、
  cookie 屬性、TLS 憑證、DNS SPF／DMARC、技術指紋與舊版特徵；`active_light` 需先用 DNS TXT 或
  well-known 檔證明擁有權才會做 6 條固定路徑的 HEAD 探測與 Nuclei 相容安全子集的偵測模板（含內建入門模板）。
  另有同網域被動爬蟲、登入後掃描、CSP 品質、DNS（SPF／DMARC／CAA／MTA-STS／TLS-RPT）、攻擊面摘要、
  發現生命週期與分流、OWASP Top 10 對照。報告給 0–100 分／A–F 等級、仿 OCSF 的 finding，可下載
  JSON／CSV／SARIF、列印／PDF、唯讀分享、一鍵開 GitHub／GitLab issue，見 [Security scan 文件](docs/SECURITY_SCAN.md)。
- **Browser flows（合成瀏覽器流程）**：`/browser-flows` 提供宣告式步驟編輯器
  （goto／click／fill／waitFor／assertVisible／assertText／assertValue）、Test draft、Save、Test now、
  間隔（預設每小時）；worker 以 Playwright headless Chromium 順序執行、逐步計時與失敗原因，不執行任意 JS。
  排程失敗會在監控詳情頁留一張截圖與逐步 trace。
  可貼上 `npx playwright codegen` 錄出的腳本（JavaScript／TypeScript／Python）轉成步驟（只剖析、不執行；getByRole 等定位器轉成 Playwright 選擇器，
  轉不了的行逐行說明原因）。
  每一步可設最多 3 個備援 selector（線上錄製會自動記下）：主要 selector 找不到元素時改用備援，檢查仍通過但標 `FLOW_FALLBACK_USED`，提醒更新。
  artifact 已內建 Chromium 與 bookworm 系統函式庫（`PLAYWRIGHT_BROWSERS_PATH`／`LD_LIBRARY_PATH`）。
- **Bruno multi-API tests**：Bruno collection 可宣告式建立測試流程（suite），跨步驟以
  `res.body.token` 等白名單萃取變數帶到下一步，手動執行後在站內看逐步報告並下載 JSON／CSV；
  不執行 Bruno script/tests、不進 availability／通知，見 [Bruno 相容矩陣](docs/BRUNO_COMPATIBILITY.md)。
- **狀態頁訂閱**：公開頁可 Email 訂閱（雙重確認、退訂），管理端可加 webhook 訂閱者（公網 guard、
  加密存放、Test 按鈕）；事件建立／更新／解決與維護開始／結束都有 durable outbox 投遞與通知日誌。
  事件的 `impact`（major／partial／degraded／maintenance／none）會提高狀態頁整體狀態。
- **Monitoring as code**：`/monitoring-as-code` 可匯出宣告式 JSON（去 secret）、預覽 diff、原子套用；
  browser-flow／site-audit 的宣告式 body 會保留，一般 HTTP body 不匯出。
- **調查證據包**：監控詳情「Investigate」彙整心跳／TLS／健檢報告／流程 trace／通知狀態，可下載 JSON；並依規則列出「可能原因」與下一步（DNS、TLS、拒絕連線、HTTP 狀態、內容不符、改設定後開始失敗、同時失敗的其他監控、時好時壞、哪一段變慢、憑證快到期；標信心程度、不依賴 LLM），MCP `investigate_monitor` 也回傳。
- **失敗自動事件**：Settings › General 開啟 `autoIncidentOnDown` 後，monitor 轉為 DOWN 時會在
  已發布且包含該 monitor 的狀態頁自動開一件事件（含 investigating 更新），恢復 UP 時補 resolved
  並從公開頁隱藏；以事件標題綁定 monitor，避免重複開立。
- PostgreSQL lease/fencing、多 API／worker、Kubernetes 多節點部署設定。

網路層型別已有可取消、有資源上限的排程 checker：**TCP 連接埠、DNS、WebSocket（握手＋可選送訊息比對回覆）、gRPC 健康檢查（標準 grpc.health.v1，不需 .proto）**，都與 HTTP 共用目的地規則（先解析驗證、再連已驗證的 IP）。舊 Ping、Docker、gRPC keyword（需 .proto）、database、MQTT、Kafka、RabbitMQ、GameDig 等配置可保留，但目前分散 worker 沒有對應 bounded adapter，會顯示 unsupported；不要視為已可排程。HTTP proxy、NTLM/mTLS 同樣未支援，不會悄悄改成直接連線。

2026-11-22 迭代新增：
- **Quick add**：首頁輸入單一 URL 即以 HTTP/GET、60 秒間隔建立監控；進階表單仍保留完整選項。
- **24 小時可用率**：首頁卡片與列表顯示近期 uptime%（無 24h 觀測值時回退顯示 30d 並標明期間），
  透過 `/api/v1/monitors/uptime-batch` 以 workspace/environment 範圍批量查詢。
- **Response-time alerts**：監控 Timing 可設「Alert if response time exceeds (ms)」。
  健康檢查從未超標跨到超標時，經既有 durable outbox 發出通知，每個監控/通道每小時最多一次；
  90 天以上的 dedupe key 由 cleanup 定期移除。
- **可撤銷工作階段**：登入會建立伺服器端 session record；Settings > Security 可列出裝置/IP/最後活動、
  撤銷單一或撤銷其他所有工作階段（後者同時提升 sessionVersion 並重發目前 cookie）；
  改密碼與登出會撤銷對應 record，WebSocket ticket 亦綁定 session record。

### 🔔 通知渠道

Webhook、Discord、Slack、Telegram、LINE 與 email 透過 bounded transport 與 durable outbox 發送。
Email 僅能走操作者設定的 SMTP relay（`SMTP_HOST`／`SMTP_PORT`／`SMTP_FROM`，選擇性
`SMTP_USER`／`SMTP_PASS`）；收件者寫在通知資源內，SMTP host/憑證不接受使用者輸入以避免 SSRF。
未設定 relay 時 email 通知會標記為 `UNSUPPORTED_PROVIDER` 而不重試。其他提供者仍明確 unsupported。
通知送出後本機 ACK 前故障仍可能重送，不承諾外部 exactly-once。

#### Discord → Hermes agent / OpenClaw

Discord 通知資源（`type: discord`）除了 `webhookUrl`、`username`，可選填三個欄位：

- `agentHint`：只在 DOWN／still-down 事件附加到 embed 描述的操作指令（上限 1000 字）。
- `content`：embed 上方的純文字，可放 `@提及`（`<@userId>`／`<@&roleId>`／`<#channelId>`）讓訂閱該頻道的 agent 收到；上限 1000 字。
- `monitorUrlBase`：SealWatch 監控詳情頁前綴（例如 `https://uptime.example.com/monitors/`），
  搭配 embed 的 `Monitor ID` 產生可點擊標題。刻意不把目標站網址放進通知，避免 query string 中的
  token 外洩。

Settings → Notifications 的每條 Discord 頻道都有 `Test`（UP）與 `Test DOWN` 兩個按鈕；
後者等於 `POST /api/v1/notifications/test` 帶 `eventStatus: 'down'`，可用來驗證 agent 是否被觸發。
編輯頻道時也可用 `Test event status` 下拉選 UP/DOWN，結果會標示 `DOWN alert → CONNECTION_OK`。

監測編輯頁的通知清單會把未設定 config 的頻道標為 `Not configured` 並显示摘要，避免選到無法送達的頻道。
通知資源清單可依名稱／類型搜尋、依啟用狀態篩選，並在 `Last test` 欄看到該頻道最近一次測試結果；設定欄位附常見範例 placeholder；
平台管理員的 Delivery log 另有狀態摘要、關鍵字搜尋、新舊排序、狀態與工作區 ID 篩選、Workspace 欄、
`Copy summary`（TSV）與錯誤碼 tooltip（payload 與 webhook URL 仍不落地）。

### 🎛️ 表單與選單一致性
- 全站原生下拉改用 `CommonAppNativeSelect`，與 `All statuses` / `All types` 共用同一樣式（含 focus ring）；`CommonAppSelect`（USelectMenu）補上淺/深色文字色，多語系下拉的選取値清楚可見。
- 載入頁只保留一處 `Loading...`（spinner 改為 `aria-hidden`），選單 logo 放大到 `h-10`。

#### 操作員 runbook（本站實際設定）

1. Settings → Notifications → Add resource，Provider 選 `discord`，勾「Replace stored configuration」。
2. 填 `webhookUrl`；`agentHint` 填要 agent 做的事；`content` 填目標頻道的提及（例如 `<#channelId>`）；
   `monitorUrlBase` 填 `https://<本站域名>/monitors/`；`mentionEveryone` 保持不勾。
3. 按 `Test DOWN`：Settings 应顯示 `CONNECTION_OK (down probe)`，Discord 頻道应出現紅色 embed。
4. 到 Delivery log 確認該通道最近一筆 `eventType=test-down` 為 `delivered`。
5. 正式告警只在 monitor 從 UP 轉 DOWN（或持續 DOWN 跨過 resend 間隔）時送出；回復 UP 不會再通知 agent。

現有綁定：monitor 65 `http://esim.226network.com/`、66 `https://blog.markkulab.net/`、
67 `https://trip-morrow.com/` 皆指向 Discord 頻道 `Discord — Hermes agent`。

### 📊 功能亮點
- 📈 多語言支援（**73 個語系**，header 切換、語系藏路由、`fallbackLocale=en`、可在登入頁選語系）
- 🎨 深色/淺色主題
- 🔐 雙因素驗證 (2FA)
- 📱 響應式設計
- 📄 公開狀態頁面
- 🔧 維護排程管理
- 🏷️ 標籤分組管理
- 🔑 API Key 管理
- 🔒 Proxy／Remote Browser 設定有安全憑證管理；不代表本版 HTTP worker 已整合這些 transport

---

近期迭代（2026-11-28）：
- 新增 Website audit 與 Browser flows，兩者都只做 bounded、明確拒絕私網目的地；
  browser-flow 為可排程 monitor（心跳／通知沿用既有機制），Website audit 為按需檢查不落 DB。
- OpenAPI 補 `/v1/site-audit`、`SiteAuditRequest`、`BrowserFlowConfig`，並更新可排程型別說明。
- 既有 Bruno 測試流程（多支 `.bru` 順序執行＋跨步驟變數＋JSON/CSV 報告）上線。

近期迭代（2026-11-22）：
- 首頁／監控列表顯示近期 uptime%（24h，無資料時回退 30d），Quick add 單一 URL 建立 HTTP 監控。
- 通知：response-time 超標提醒、持續 DOWN 的週期性提醒、email 走操作者設定的 SMTP relay。
- 工作階段可逐筆撤銷（撤銷後該 socket 也斷線）；登出不再把其他裝置一起登出。
- 狀態頁：可選密碼保護（防 RSS 繞過）、新增時正確保存 monitor／GA／密碼、公開頁有 SEO meta。
- 監控詳情可匯出最近 10,000 筆心跳為 CSV；心跳欄位若含試算表公式字元會自動转义。
- Debug Info 顯示真實版本／DB version／容器狀態；設定頁的無效欄位已移除或改為真正生效。
- **Reports**：24h／7d／30d／1y 可用性與 SLA 報表，可排序並匯出 CSV。
- 監控詳情 **Check now**：執行中的 monitor 提前下一次檢查；paused monitor 做一次性 bounded 檢查（不寫歷史、不發通知）。
- 狀態頁可切換個別 monitor 是否顯示目標網址；全域 API key（`gk_`）可在 Settings 產生／Rotate／Revoke。
- TLS 到期通知天數的全域設定現在與通知引擎使用同一設定鍵；時區設定套用於通用時間元件與監控詳情。

不支援（畫面已明確標示）：Real Browser screenshot、Ping packet count/size、
Monitor Conditions、自訂網域、舊類型 checker（Ping／SNMP 等可保存但不排程）。
多地點探測、SMS/voice 通知不在本部署範圍。

## 🆚 與 Uptime Kuma 比較（Uptime Kuma 沒有 / 痛點）

SealWatch 是受 [Uptime Kuma](https://github.com/louislam/uptime-kuma) 啟發、用 **Nuxt 4** 重新開發的監控系統，
不是 drop-in replacement；下表列出 **Uptime Kuma 原生沒有、SealWatch 補上的能力** 與它解決的痛點。
（TCP、DNS、WebSocket、gRPC 健康檢查已可排程；既有 Ping／Docker 等可保留但目前分散 worker 無 bounded adapter → 顯示 unsupported，不要視為可排程；
HTTP proxy／NTLM／mTLS 未支援；非本表綠勾不代表功能完整對齊。）

| 領域 | Uptime Kuma 原生 | SealWatch（這裡更完整） | 解決的痛點 |
| --- | --- | --- | --- |
| 🤖 **AI 尋檢 MCP** | 沒有 | `POST /api/v1/mcp` 唯讀 Streamable HTTP MCP；AI 可用 API key／session 跨監控、心跳、事件、通知、狀態頁查詢；`.mcp.json` + [docs/MCP.md](docs/MCP.md) | 監控資料要能被 AI agent 直接查詢，不必自己寫 API |
| 🏢 **多租戶 workspace／environment** | 單實例 | `workspace` + `environment` 隔離、**URL 路由切開** `?ws=&env=`、可分享連結；API key 權限 | 一個實例要分團隊／環境，互不看到對方資料 |
| 🗄️ **資料庫與部署** | 以 SQLite 為主 | **PostgreSQL + Prisma 6**、多 API／worker、**PostgreSQL lease/fencing**、Kubernetes 多節點 | 單機 SQLite 不夠撐 HA／多 worker |
| 🔐 **加密 secrets** | 部分 | request／環境 **secrets 加密且不可回讀**、API key 不回傳明文、不外洩 `enc:v1:` | secrets 被截圖／被 API 回傳帶走 |
| ✅ **宣告式回應斷言 + JSON Schema** | 基本 keyword | status/header/body/JSON/response-time 斷言 + **bounded JSON Schema 子集**（`jsonSchema`/`schemaValid`、拒 `$ref`）+ 試跑 | API 回傳結構變了才發現 |
| 🛡️ **網站健檢 Website audit** | 沒有 | `POST /api/v1/site-audit`：HTTP/redirect、TLS、DNS、6 security headers、metadata、同站連結／混合內容、關鍵字、狀態碼；0–100／A–F；SSRF-strict；可排程 `site-audit` monitor | 只看「有沒有 up」，不看安全設定 |
| 🛡️ **弱點／CVE 檢查 Security scan** | 沒有 | `/security-scan` + `/settings/vulnerability-db`：security headers、cookie、TLS、SPF/DMARC、技術指紋、**CISA KEV／OSV／NVD／GitHub Advisory／OWASP／EUVD／CIRCL + FIRST EPSS**、security rules + auto-update、**SSRF-strict、DNS/well-known 擁有權驗證**、OCSF-style finding、JSON | 不知道站台有已知 CVE／缺安全 header |
| 🤖 **合成瀏覽器流程 Browser flows** | 基本 | `/browser-flows` 宣告式步驟（goto/click/fill/waitFor/assertVisible/assertText/assertValue）、Playwright headless、**逐步計時 + 失敗截圖 + trace**、不執行任意 JS、可排程 | 頁面能開但登入後流程壞了沒人知道 |
| 🧪 **Bruno `.bru` + Bruno 風格編輯器** | 沒有 | `.bru` preview／**原子 paused import**／**Bruno 風格 UI 編輯器**（10 分頁、Raw、Bulk Edit、`{{變數}}` 自動完成、Send 回應面板、頁內環境變數）；JS **保留但不執行**；見 [BRUNO_COMPATIBILITY](docs/BRUNO_COMPATIBILITY.md) | 已有 Bruno collection 要搬進監控 |
| 🧪 **Bruno multi-API test suite** | 沒有 | 跨步驟白名單萃取（`res.body.token`…）帶下一步、手動跑看逐步報告、**JSON/CSV**；不進 availability／通知 | API 之間有資料相依的多支請求要驗 |
| 📜 **Monitoring as code（匯入／匯出）** | 沒有 | 監控頁的「Import / export」（`/monitoring-as-code`）匯出宣告式 JSON（**去 secret**）、diff 預覽、**原子套用**；browser-flow／Website Security audit body 保留 | monitor 設定要進版本控管／review |
| 📊 **報表 Reports + SLA** | 基本 | `/reports`：24h／7d／30d／1y uptime／downtime／checks、SLA、**error budget**、**compare period**、分組、篩選、排序、**CSV**、**每頁 25 + 分頁**、URL 保留欄位；監控詳情 **Response Time 24h + 分頁**（`?rpage=`）+ **response-time percentiles/outliers** | 要出報表給客戶／SLO review |
| 📈 **調查證據包** | 沒有 | 「Investigate」彙整心跳／TLS／健檢／flow trace／通知，**下載 JSON**；**失敗自動事件** `autoIncidentOnDown` + 狀態頁 | 故障後要把證據收齊給事後檢討 |
| 📣 **狀態頁進階** | 基本 | 公開狀態頁 + **Email 雙重確認／退訂訂閱** + **webhook 訂閱者** + **durable outbox** + 通知日誌 + `impact` + 密碼保護 + SEO | 客戶要自助訂閱故障通知 |
| 🌐 **多語系** | 多語但覆蓋不齊 | **73 個語系**、`fallbackLocale=en`、**懶載入**、header／手機切換器、**語系藏路由 `prefix_except_default`**、**登入頁選語系**、`html lang`、`scripts/check-i18n.mjs`、zh-TW 0 缺 | 非英語使用者看到半套 |
| 🔌 **API v1 + OpenAPI** | Socket.IO 為主 | REST **`/api/v1`** + **OpenAPI `/api-docs`** + `gk_` 全域 API key + MCP | 要從其他系統串接 |

## 📸 畫面截圖

> 截圖為 demo 實例（`uptime.226network.com`，無真實 secrets）。

| | |
| --- | --- |
| **登入頁（可選語系）**<br>![login](docs/screenshots/login.png) | **監控總覽 Dashboard**<br>![dashboard](docs/screenshots/dashboard.png) |
| **監控列表 Monitors**<br>![monitors](docs/screenshots/monitors.png) | **監控詳情 + Response Time 24h 分頁**<br>![monitor-detail](docs/screenshots/monitor-detail.png) |
| **報表 + SLA + CSV**<br>![reports](docs/screenshots/reports.png) | **漏洞資料庫 Vulnerability DB**<br>![vulnerability-db](docs/screenshots/vulnerability-db.png) |
| **弱點檢查 Security scan**<br>![security-scan](docs/screenshots/security-scan.png) | **合成瀏覽器流程 Browser flows**<br>![browser-flows](docs/screenshots/browser-flows.png) |
| **Monitoring as code**<br>![monitoring-as-code](docs/screenshots/monitoring-as-code.png) | **狀態頁 Status pages**<br>![status-pages](docs/screenshots/status-pages.png) |
| **MCP 設定**<br>![mcp](docs/screenshots/mcp.png) | |

## 📁 專案結構

```
nuxtjs/
├── app.vue                 # 應用程式入口
├── nuxt.config.ts          # Nuxt 配置
├── package.json            # 依賴配置
├── prisma/
│   └── schema.prisma       # 資料庫模型定義
├── assets/
│   └── css/                # 全域樣式
├── components/             # Vue 元件
│   ├── auth/               # 認證相關元件
│   ├── dashboard/          # 儀表板元件
│   ├── monitor/            # 監控相關元件
│   ├── notification/       # 通知元件
│   ├── status-page/        # 狀態頁面元件
│   ├── maintenance/        # 維護管理元件
│   └── ...
├── composables/            # Vue Composables
│   ├── useAuth.ts          # 認證邏輯
│   ├── useMonitors.ts      # 監控邏輯
│   ├── useSocket.ts        # WebSocket 連接
│   └── ...
├── layouts/                # 頁面布局
│   ├── default.vue         # 預設布局
│   ├── auth.vue            # 認證頁面布局
│   └── public.vue          # 公開頁面布局
├── locales/                # 國際化語言檔
├── middleware/             # 路由中介層
├── pages/                  # 頁面路由
│   ├── index.vue           # 首頁
│   ├── login.vue           # 登入頁
│   ├── setup.vue           # 設定頁
│   ├── dashboard/          # 儀表板頁面
│   ├── monitors/           # 監控管理頁面
│   ├── status-pages/       # 狀態頁面管理
│   ├── maintenance/        # 維護管理
│   └── settings/           # 設定頁面
├── plugins/                # Nuxt 插件
├── server/                 # 後端 API
│   ├── api/                # API 路由
│   │   ├── auth/           # 認證 API
│   │   ├── v1/             # RESTful API v1
│   │   │   ├── monitors/   # 監控 CRUD
│   │   │   ├── notifications/ # 通知 CRUD
│   │   │   ├── status-pages/  # 狀態頁面 CRUD
│   │   │   ├── maintenances/  # 維護 CRUD
│   │   │   ├── tags/       # 標籤 CRUD
│   │   │   ├── proxies/    # 代理 CRUD
│   │   │   └── ...
│   │   ├── cluster/        # 叢集管理 API
│   │   ├── health.get.ts   # 健康檢查
│   │   └── metrics.get.ts  # Prometheus 指標
│   ├── jobs/               # 背景任務
│   ├── services/           # 業務邏輯服務
│   └── utils/              # 工具函數
├── stores/                 # Pinia 狀態管理
├── types/                  # TypeScript 類型定義
└── docker-compose*.yaml    # Docker 部署配置
```

---

## 🛠️ 技術棧

| 類別 | 技術 |
|------|------|
| **Frontend** | Nuxt 4, Vue 3.5, Nuxt UI 4, Pinia |
| **Backend** | Nitro (Nuxt Server), Prisma ORM |
| **Database** | PostgreSQL 16 |
| **Real-time** | Socket.IO |
| **Authentication** | nuxt-auth-utils, bcryptjs, otplib (2FA) |
| **i18n** | @nuxtjs/i18n (70+ 語言) |
| **Styling** | Tailwind CSS, @nuxt/ui |
| **Container** | Docker, Docker Compose |
| **多節點協調** | PostgreSQL leases／NOTIFY＋bounded resync；API Service／自有 ingress |

---

## 🚀 快速開始

### 環境需求

- Node.js 24（package engines 最低 22.18）
- PostgreSQL 16
- npm 與已提交的 package-lock.json

### 本地開發

1. **安裝依賴**

```bash
npm ci
```

2. **設定環境變數**

由 `.env.example` 建立本機不提交的 `.env`，填入自己的 PostgreSQL URL、隨機 `NUXT_SESSION_PASSWORD`（至少32字元）與 `APP_ENCRYPTION_KEY`（64 hex）。不要沿用公開預設值。保留 encryption key 與 DB 備份，否則密文無法恢復。

3. **以版本化 migration 初始化資料庫**

```bash
npm run db:generate
node --env-file=.env scripts/migrate.mjs
```

既有安裝先備份並停止舊 scheduler；未知／不完整 legacy schema 會拒絕遷移，不能用 `db push` 覆蓋。第一次登入前在私人入口完成 admin setup，再公開服務。

4. **啟動開發伺服器**

```bash
npm run dev
```

訪問 http://localhost:32400

---

## 🐳 Docker 與 Kubernetes 部署

單機使用 Docker Compose V2 的 canonical 配置。先私下設定 `POSTGRES_PASSWORD`、指向 `db:5432/uptime_kuma` 的 `DATABASE_URL`、session/encryption keys；URL中的特殊密碼字元需正確編碼。

```bash
docker compose -f docker-compose.single.yml up -d --build
```

DB健康後執行獨立 migration service，成功才啟動 APP_ROLE=all；入口為 http://localhost:32401。預設不提供帳密。`docker-compose.yml` 與舊 `docker-compose-cluster.yaml` 現在透過 Compose include 導向同一單機配置，**不再啟動3／5個 OpenResty nodes**，也沒有 `--profile extended` 叢集。

Kubernetes 正式多節點使用 immutable application image、外部 PostgreSQL、兩 API＋兩 worker；application Pods 不依賴 shared artifact PVC。詳見 [Kubernetes 操作流程](docs/KUBERNETES_DEPLOYMENT.md)、[實際 manifests](deploy/README.md) 與 [runtime 契約](docs/CLUSTER_RUNTIME.md)。修改／發布本任務部署仍由 root 走 v-terminal GitOps。

本次 lab 只有一個 Ready node。官方 Node base＋SHA artifact 的 demo 可驗多 Pod 協調與重建，不能宣稱跨 node failover；Dockerfile build、built-image runtime、artifact runtime 亦分開記錄。最新結果與未完成項見 [證據索引](docs/validation/EVIDENCE_INDEX.md)。使用者已取消 4000 活躍容量驗證，最終保留5筆 demo。

---

## 📦 可用腳本

```bash
# 開發
npm run dev           # 啟動開發伺服器 (port 32400)

# 建置
npm run build         # 建置生產版本
npm run preview       # 預覽生產版本
npm run generate      # 生成靜態網站

# 資料庫
npm run db:generate   # 生成 Prisma Client
node --env-file=.env scripts/migrate.mjs  # 套用版本化 migrations（先備份）
```

---

## 🔌 API 文件

啟動伺服器後，訪問以下端點：

- **Swagger UI**: `/api-docs`
- **OpenAPI JSON**: `/api/swagger-json`
- **Monitor／maintenance REST 使用說明**: [REST_API.md](docs/REST_API.md)
- **健康檢查**: `/api/health/live`、`/api/health/ready`
- **Prometheus 指標**: `/api/v1/metrics`（workspace/environment scoped）；`/api/metrics`（platform admin）
- **測試重現**: [TESTING.md](docs/TESTING.md)

---

## 🌐 環境變數

| 變數名稱 | 說明 |
|----------|------|
| `DATABASE_URL` | PostgreSQL URL；多節點所有 process 連同一 DB |
| `NUXT_SESSION_PASSWORD` | 隨機 session secret，32+ 字元，所有 API 相同 |
| `APP_ENCRYPTION_KEY` | 隨機64 hex，所有 API／worker相同，需安全備份 |
| `APP_ROLE` | `api`／`worker`／`all`，預設 all；K8s分開兩種 Deployment |
| `NUXT_PUBLIC_APP_URL` | 主要公開 origin |
| `APP_ALLOWED_ORIGINS` | 額外完整 origins，逗號分隔；無 wildcard |
| `WORKER_CONCURRENCY`／`WORKER_PER_ORIGIN` | 每 process 全域／origin並行上限，預設32／8 |
| `HEARTBEAT_RETENTION_ENABLED` | 預設false；先驗聚合／備份再顯式開啟刪除 |

`NODE_ID`／`IS_PRIMARY` 不再分配工作，worker 每次啟動使用新 UUID。完整設定見 [.env.example](.env.example) 與 [CLUSTER_RUNTIME.md](docs/CLUSTER_RUNTIME.md)。

---

## 📝 License

MIT License

---

## 🙏 致謝

- [SealWatch](https://github.com/louislam/uptime-kuma) - 原始專案靈感來源
- [Nuxt](https://nuxt.com) - Vue.js 全端框架
- [Prisma](https://prisma.io) - 現代化 ORM
- [Nuxt UI](https://ui.nuxt.com) - UI 元件庫 

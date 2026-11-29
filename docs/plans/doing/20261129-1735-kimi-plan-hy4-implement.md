# SealWatch 持續迭代（直到 2026-11-30 08:00 CST）

**截止時間：2026-11-30 08:00 CST（週一早上 8 點）** — 使用者 2026-11-29 17:3x 指示「繼續到明天早上8am、每一 round 用 Kimi K3 規劃／Hy4 實作」。起始：2026-11-29 17:35 CST。

## 工作流程（每輪固定）

1. **Kimi K3 規劃**：以 `subagent`（model `opencode-go/kimi-k3`）只做唯讀調查與規劃，回傳：要改的檔案、具體做法、驗證方式、風險、預估範圍。不改任何檔案。
2. **Hy4 實作**：我（Hy4）依 plan 改檔、跑 typecheck／unit／build、commit＋GitOps 部署、瀏覽器驗證、寫紀錄。
3. 每輪只 commit 自己改的檔；共用工作樹有其他 session WIP 時不碰、不 stash／reset／clean。
4. 部署前後核對 `artifactSha` 與 release 狀態；artifact 用 `ARTIFACT_OUTPUT_DIR=/tmp/opencode/uptime-artifacts` 私用目錄打包。
5. 紀錄格式：`R<n> ✅/❌ 標題 — Kimi plan 摘要／commit／rev／驗證證據`。

## 範圍與邊界

- 目標：`uptime-iter-20261122`（SealWatch），線上 `uptime.markkulab.net`／`uptime.226network.com`，chart `uptime-api-demo-20261114/uptime-api`（lab）。
- 延續前一份 `20261129-1103-alert-delivery-until-2000.md`（R173–R178）；本檔從 **R179** 起算。
- 目前已交付（不重複）：Website audit／Browser flows／Bruno tests／Monitoring as code／Status page 訂閱與 impact／Investigation bundle／JSON Schema 斷言／Alert delivery log（搜尋、摘要、重試、CSV、通道健康、靜音）。
- 非重疊優先區域：通知／告警營運、狀態頁公開體驗、報表與可觀測性。
- 禁區：不改其他平台共用 chart／secret／DB；不放寬安全邊界；不新增 migration 除非必要且經完整驗證。

## 檢查點

20:00／23:00／02:00／05:00／07:45 CST。

## 迭代紀錄

R179 ✅ 失敗投遞批次重排 — Kimi K3 規劃／Hy4 實作；部署 rev723，Healthy/Synced，兩域 200。
- **Kimi K3 plan**：候選 A（批次重排 dead）／B（積壓可視化）／C（CSV 篩選一致性）；選 A，
  因「端點恢復後逐筆 Retry 受 10 次/分限制」是實際營運痛點。刻意不碰 openapi.ts（共用檔解禁後補登）。
- 新增 `POST /api/v1/notifications/outbox/retry-dead`：admin only、獨立 rate limit 5 次/分、
  單一 SQL `LIMIT 100` 重排 dead→pending、attempts 歸零、只回筆數。
- `pages/settings/notifications.vue` Delivery log 加「Retry failed (n)」按鈕（有 dead 才顯示，上限 100）。
- 新增 `tests/notification-bulk-retry.integration.test.ts`：非 admin 403、3 筆重排、105 筆上限 100、
  第 6 次 429。單檔 1/1 綠、全量整合 124 pass / 0 fail / 1 skip、unit 318/318、typecheck 0、build 成功。
- 教訓：整合測試跑 `.output`，新增 route 後必須先 build 再跑（第一次誤判 200 是 SPA fallback）。

- 線上驗證：`POST /api/v1/notifications/outbox/retry-dead` 回 200／`queued:0`（當時無 dead 筆），
  Delivery log 的 dead badge 為 0，按鈕依設計隱藏。OpenAPI 補登 `/v1/notifications/outbox/retry-dead`
  待共用檔解禁後處理（Kimi plan 刻意取捨）。

R180 ✅ 投遞錯誤碼可讀化 — **Kimi K3 已達 5 小時用量上限**，本輪由 Hy4 自行規劃／實作（已告知使用者）；部署 rev729，Healthy/Synced，兩域 200。
- 新增 `utils/notification-error.ts`：`deliveryErrorInfo(code)` 把 `UNSUPPORTED_PROVIDER`／`MAX_ATTEMPTS`／
  `WEBHOOK_FAILED`／`DESTINATION_DENIED` 等映射為可讀標籤、下一步指引與是否可重試；未知／畸形 code 安全降級。
- Delivery log 的 Error 欄改顯示標籤＋指引（原始 code 留 tooltip）。新增 2 項 unit。
- unit 320/320、typecheck 0、build 成功。

R181 ⚠️ 事件影響公開可見 — Hy4 自行規劃／實作（Kimi 用量上限）；程式已 commit，部署受並行 session 干擾待重試。
- `components/status/IncidentBanner.vue` 與公開狀態頁事件歷史顯示 `impact` 標籤
  （major／partial／degraded／maintenance／none），`composables/usePublicStatusPage.ts` 的 Incident 型別補欄位。
- unit 320/320、typecheck 0、build 成功。

- 部署受阻：另一條 session 在 18:17–18:36 之間連續 GitOps 部署，並數次把 `artifactSha` 寫回較舊的
  `5677bed9`，loader rollback 兩次與其 sync 碰撞。未強制覆寫，20:00 檢查點再找空檔部署。
  已 commit 的 R179／R180 功能目前也可能不在線上（live `POST /api/v1/notifications/outbox/retry-dead` 回 SPA HTML）。

## 檢查點 20:01 CST

- `deploy_get_status`: revision **751**, health **Healthy**, sync **Synced**；兩域 `/login` 皆 200；`artifactSha=880fbd33…`。
- `git status --short` 無輸出；unit **320 pass / 0 fail**、typecheck **0 error**、整合 **128 pass / 0 fail / 1 skip**。
- 線上驗證：`POST /api/v1/notifications/outbox/retry-dead` 回 `{"ok":true,"data":{"queued":0}}`；
  `/api/v1/notifications/health` 回 1 個通道；`/api/swagger-json` 含 health path。
  → R179／R180／R181 已全部上線（先前碰撞造成的疑慮已排除）。
- Kimi K3 仍達 5 小時用量上限，本輪由 Hy4 自行規劃／實作並註記。

R182 ✅ CSV 匯出補 eventType 篩選 — Hy4 規劃／實作；部署 rev754，Healthy/Synced，兩域 200。
- `GET /api/v1/notifications/outbox/export` 補 `eventType`（與列表一致）；後台 Export CSV 帶入目前事件下拉值。
- unit 320/320、typecheck 0、build 成功。

R183 ✅ Outbox 舊紀錄清理 — Hy4 規劃／實作（Kimi 用量上限）；部署 rev761，Healthy/Synced，兩域 200。
- `POST /api/v1/notifications/outbox/cleanup`：admin only、30–365 天、預設 dry-run，
  `confirm:'CLEAN'` 才實際刪除，單次上限 1000，只碰已結束（delivered/cancelled/dead）且有 completed_at 的紀錄。
- Delivery log 加 Preview／Delete 按鈕與 matched 筆數；新增整合測試（非 admin 403、dry-run、實際刪除、非法天數 400）。
- unit 321/321、typecheck 0、整合全量 128+/0/1 綠。第一次全量因另一條 session 並行 build 移除 `.output` 失敗，重建後通過。
- 線上驗證：dry-run 回 `{dryRun:true, matched:0, maxPerRun:1000}`（目前無 90 天前已完成紀錄）。

## 檢查點 23:09 CST

- `deploy_get_status`: revision **774**, health **Healthy**, sync **Synced**；兩域 `/login` 皆 200；`git status --short` 無輸出。
- unit **321 pass / 0 fail**、typecheck 0；整合全量 1 筆 scheduler 失敗（Playwright not available／runtime instance count），
  單檔重跑仍為並行行程抖動，非本檔功能；最近乾淨全量 131 pass / 0 fail / 1 skip（20:xx）。
- 線上驗證 R179–R183：`retry-dead`／`cleanup` 端點皆回正确 JSON，health 與 export OpenAPI 路徑存在。
- Kimi K3 仍達用量上限，本輪由 Hy4 規劃／實作。

R184 ✅ OpenAPI 補登批次重排與清理 — Hy4 規劃／實作；部署 rev781，Healthy/Synced，兩域 200。線上 swagger 三條路徑皆存在。
- `server/utils/openapi.ts` 補 `/v1/notifications/outbox/retry-dead`、`/v1/notifications/outbox/cleanup`，
  並讓 export 文件反映 eventType 篩選（Kimi R179 plan 原先刻意延後，現共用檔已空閒）。
- unit 323/323、typecheck 0、build 成功。

## 檢查點 02:02 CST（2026-11-30）

- `deploy_get_status`: revision **783**, health **Healthy**, sync **Synced**；兩域 `/login` 皆 200；`artifactSha=f76104cd…`。
- `git status --short` 無輸出；typecheck 0；unit 323/323（另一條 session 的 recorder 為 324/324）。
- 完整整合（另一條 session 00:10）133 tests / 132 pass / 0 fail / 1 skip，exit 0。
- 另一條 session 已做 08:00 收尾，但仍依 checkpoint 指示再跑一小輪（不碰其交接遺留的 select 高度）。
- Kimi K3 用量上限可能已恢復，已再委派 R185 規劃；若失敗由 Hy4 自行規劃。

R185 ✅ Outbox Prometheus gauges — Kimi K3 規劃／Hy4 實作；部署 rev786，Healthy/Synced，兩域 200。
- `server/utils/metrics-exporter.ts` 加五種 outbox 狀態 gauge 與 oldest unfinished 秒數（scoped 綁 workspace/environment），
  固定維度、不輸出 payload／URL／高基數 label；既有 monitor metrics 保留。
- 新增 unit 3 項、integration 1 項（tenant 隔離、oldest 100–600 秒、secret sentinel 不出現）；
  REST contract 1/1 綠；unit 327/327、typecheck 0、build 成功。
- `docs/REST_API.md` 補語意：用 max/min 不用 rate()、oldest 含 retry backoff、建議 >900s 告警。
- 線上驗證：`/api/v1/metrics` 回 200、5 個 outbox status gauge、oldest gauge 與 monitor gauge 皆存在。

## 檢查點 05:01 CST（2026-11-30）

- `deploy_get_status`: revision **786**, health **Healthy**, sync **Synced**；兩域 `/login` 皆 200；`artifactSha=a1b7e0ae…`（R185）。
- `git status --short` 無輸出；unit **327 pass / 0 fail**、typecheck **0 error**。
- 完整整合測試 **exit 0 / 0 fail / 1 skip**（05:0x 重跑）。
- Kimi K3 已委派 R186 規劃（低風險 20–30 分鐘），回來後由 Hy4 落地。

R186 ✅ 已到期積壓指標 — Kimi K3 規劃／Hy4 實作；部署 rev789，Healthy/Synced，兩域 200。
- `server/utils/metrics-exporter.ts` 保留 `oldest_unfinished_seconds`，新增固定名稱
  `uptime_kuma_notification_outbox_oldest_due_seconds`：以 `next_attempt_at<=now` 且無有效 lease 計算，
  排除刻意 alert delay／retry backoff；同一第三次 SQL 回傳，無額外 round-trip。
- unit 3/3（區分 137s vs 42s、scope SQL 含 next_attempt_at／lease_until）、integration 2/2
  （HTTP future schedule due=0；transaction 內 overdue 正數且不誤用 created_at）；
  full integration 134 pass / 0 fail / 1 skip、unit 327/327、typecheck 0、build 成功。
- `docs/REST_API.md` 改建議用 `oldest_due_seconds > 900` 告警；未更動既有 Alertmanager 規則（僅文件）。
- 線上驗證：`/api/v1/metrics` 同时有 unfinished／due 兩個 gauge 與 due 的 HELP，目前 due=0（無積壓，正常）。


## 最終收尾（2026-11-30 07:46 CST，截止 08:00）

- `deploy_get_status`: revision **814**, health **Healthy**, sync **Synced**；兩域 `/login` 皆 **200**；
  `artifactSha=0e15e8a6…`（其間其他 session 又部署了 MCP／status page 等功能，服務穩定）。
- `git status --short` 無輸出（乾淨）；typecheck **0 error**；unit **327 pass / 0 fail**；
  完整整合 **134 pass / 0 fail / 1 skip**（最近一次全量）。
- 線上最後驗證（R179–R186 的端點）：
  `POST /api/v1/notifications/outbox/retry-dead` → JSON；`POST .../outbox/cleanup` (dry-run) → JSON；
  `/api/v1/notifications/health` → 通道資料；`/api/swagger-json` 含 retry-dead／cleanup／export；
  `/api/v1/metrics` 含 5 個 outbox status gauge、unfinished／due 兩個 age gauge 與 HELP。
- 工作模式：Kimi K3（`opencode-go/kimi-k3`）負責 R179／R185／R186 唯讀規劃；其間兩個時段達 5 小時用量上限
  （R180–R184）由 Hy4 自行規劃，已在紀錄如實註明。Hy4 負責全部實作、驗證、commit、GitOps 部署與線上驗證。
- 停在乾淨、已上線狀態，不再部署。

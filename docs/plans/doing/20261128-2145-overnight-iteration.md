# SealWatch 持續迭代（直到 2026-11-29 08:00 CST）

**截止時間：2026-11-29 08:00 CST（週日早上 8 點）** — 使用者 2026-11-28 21:45 指示「持續優化到明天早上8am」。起始：2026-11-28 21:45 CST。

## 範圍與邊界

- 目標 repo：`uptime-iter-20261122`（SealWatch），線上 `uptime.markkulab.net`／`uptime.226network.com`，chart `uptime-api-demo-20261114/uptime-api`（lab）。
- 延續 `20261128-1258-site-audit-until-2000.md` 的 R156；本檔從 **R157** 起算。
- 交付：延續既有授權——每輪只 commit 自己改的檔並部署（loader → migration → app，等 Healthy/Synced 再驗兩域）。
- 禁區：不改其他平台共用 chart／secret／DB；共用工作樹不 stash／reset／clean／切分支；artifact 用私用 `ARTIFACT_OUTPUT_DIR=/tmp/opencode/uptime-artifacts` 打包，避免與別條 session 覆寫。
- 參考：Supercheck（CLI `pull/diff/deploy`、AI SRE 調查、requirements traceability）、Checkly（Monitoring as Code、API schema 驗證、Traces、status page 訂閱者）。
- 身份：`system_auth_status` 先前為 personal_key／admin／prod deploy allowed；每輪仍以 v-terminal MCP 寫入。

## 差距清單（按影響排序，隨 Round 更新）

| # | 差距 | 來源 | 狀態 |
| --- | --- | --- | --- |
| B1 | Monitoring as code：monitor／suite／status page 宣告式匯出／預覽 diff／原子匯入 | Checkly CLI/Terraform、Supercheck CLI | ⬜ |
| B2 | 失敗调查證據包：心跳／流程 trace／截圖／憑證／通知紀錄彙整成可分享 JSON | Supercheck AI SRE、Checkly Traces | ⬜ |
| B3 | API 檢查的 JSON Schema 驗證（Bruno 宣告式子集） | Checkly API Monitoring | ⬜ |
| B4 | 狀態頁事件訂閱者與通知（RSS 之外） | Supercheck subscriber notifications | 🔵 R157 |
| B5 | 收尾：OpenAPI／README／完整驗證／文件 | — | ⬜ |

## 迭代紀錄

格式：`R<n> ✅/❌ 標題 — commit／映像／驗證證據`

R157 ✅ 狀態頁訂閱者資料模型與公開 API — commit `cde58ad` 後。
- 參考 Supercheck（subscribers 收 Email／Slack／webhook 的事件與狀態更新）與 Checkly（訪客可訂閱更新）：
  新增 `StatusPageSubscriber`（email／token／verifiedAt，unique(statusPageId,email)）與
  `StatusPageNotificationOutbox`（事件、payload、重試狀態）兩張表＋migration `20261128220000`。
- 公開 API：`POST /api/status/{slug}/subscribers`（每 IP 5 次/分、雙重確認信）、
  `GET .../verify?token=`、`DELETE .../subscribers`（退訂並清待送 outbox）。
  管理 API：`GET`/`DELETE /api/v1/status-pages/{slug}/subscribers`（editor）。
- 信件只走操作者 SMTP relay，收件者／host／base URL 都驗證；無 SMTP 時回 `mail:unavailable` 而非假成功。
- 驗證：typecheck 0、unit 236/236。

- 部署 rev495（migration `20261128220000` 成功）；線上實測訂閱回 `pending/mail:unavailable`（未設 SMTP），後台可列出並刪除，測試資料已清除。

R158 ✅ 事件 outbox 與派送器 — commit `d9d7a85` 後。部署 rev498。
- `StatusPageNotificationOutbox` durable outbox＋`SubscriberOutboxDispatcher`（每 5 秒、批 10 筆、FOR UPDATE SKIP LOCKED、5 次重試；SMTP 未設定直接 dead）。
- 事件建立／更新／resolved 與 auto-incident 的 DOWN／UP 都 enqueue 給已驗證訂閱者；通知失敗不影響事件本身。
- worker runtime 啟動／drain 時一併管理派送器。unit 240/240、typecheck 0。

- 部署 rev498，migration 已套用。
  
R159 ✅ 訂閱 UI 與管理端 — commit `1323f0f` 後。
- 公開狀態頁新增 Email 訂閱表單（雙重確認提示、SMTP 未設定明確告知、確認成功提示）。
- 狀態頁編輯頁新增 Email subscribers 面板（列表／手動 Verify／Remove）；新增
  `POST /api/v1/status-pages/{slug}/subscribers/{id}/verify` 供 SMTP 不可用時維運確認。
- OpenAPI 補 4 個端點。unit 249/249、build 成功；typecheck 我觸摸的檔案 0 error，
  全 repo 仍有另一條 session 正開發 security-scan 的 `NO_FETCHER` 型別錯誤（未碰其檔案）。
- 部署時與另一條 session 的 GitOps values 寫入碰撞（rev501 後被覆寫）；等對方 rev502 Healthy 後
  以其 sha 為舊版重新部署，最終 rev506 Healthy/Synced。公開表單與後台面板皆實測存在。
- R160 ✅：補 `GET /api/v1/status-pages/{slug}/subscribers/outbox` 與後台 Notification log；
  在共用 `HttpFailureCode` 補 `NO_FETCHER`。unit 255/255，部署 rev516，
  實測訂閱→Verify→建立事件→outbox 產生 `incident-created`→清理完成。

R161 ✅失敗调查證據包 — commit `cd3dc5f` 後。部署 rev523，實測 `/api/v1/monitors/65/investigation` 回 50 筆心跳／20 筆通知紀錄與 agentHint。
- `buildInvestigationBundle()` 彙整最近 50 筆心跳、快取 TLS、5 份去敏感健檢報告、
  browser-flow 失敗截圖 metadata（不回 base64，指向既有端點）、20 筆通知投遞狀態，
  並產生 `agentHint` 給 Discord／Hermes agent。API `GET /api/v1/monitors/{id}/investigation`。
- 監控詳情頁「Investigate」按鈕＋對話框＋JSON 下載；OpenAPI 補端點。
- unit 263/263；typecheck 我觸摸的檔案 0 error，另一條 session 的 security-scan-checker
  仍有型別錯誤（未碰其檔案）。

R162 ✅ Monitoring as code（匯出／diff） — commit `636a34f` 後；最終 rev542 Healthy/Synced。
- `GET /api/v1/monitoring/export` 輸出 versioned JSON（URL 去 username/password/query；一般 HTTP body 不匯出，
  browser-flow／site-audit 的宣告式 body 保留）；`POST /api/v1/monitoring/plan` 回 create／update／nochange
  與欄位差異。宣告式 schema 拒絕未知欄位。期間與另一條 session 多次 GitOps 寫入碰撞
  （兩次短暫 502 為其滾動更新），在其 quiescent 視窗重試成功。
  
R163 ✅ Monitoring as code（套用／UI） — commit `9ea4467` 後；部署 rev548。
- `applyDeclarative()` 在同一 transaction 內建立／更新 monitor；預設新建為 paused，
  `activate=true` 才啟用；重複名稱／非法欄位／機密 body 均拒絕。API `POST /api/v1/monitoring/apply`（owner）。
- `/monitoring-as-code` 頁面：下載現況、Preview diff、Apply、Activate 選項；sidebar／桌面／手機 nav 加「As Code」。
- OpenAPI 補 export／plan／apply。unit 274/274、typecheck 0、build 成功。
  rev548 實測：匯出 33 個 monitor、改 interval 的 plan 回 update/nochange、頁面正常。

R164 ✅ JSON Schema 斷言 — commit `f22d9a1` 後；部署 rev559。
- 新增非執行式 JSON Schema 子集（`type`／`required`／`properties`／`items`／`enum`／數值與字串限制／
  `pattern`），未知關鍵字（含 `$ref`）拒絕；`assertionSources` 加 `jsonSchema`、
  `assertionOperators` 加 `schemaValid`；AssertionEditor 加 source／preset／schema 輸入框。
- unit 277/277、typecheck 0、build 成功。部署 rev559。
  （期間別條 session 的 artifact 造成短暫 `.complete` 缺失／rollout Degraded，其後自行恢復 200。）

R165 ✅ 事件影響程度 — commit `0e43e91` 後；部署 rev564，實測建立 degraded 事件後公開 banner 從 unknown 變 degraded-performance，測試事件已刪除。
- `Incident.impact`（none／degraded／partial／major／maintenance）＋migration；建立／編輯 API 與
  IncidentEditor 下拉；公開 `formatIncident` 回傳 impact；`raiseStatusByIncidents()` 依影響程度
  提高狀態頁 banner（major > partial > degraded > maintenance > operational），resolved 忽略。
- 狀態頁與 embed 加 degraded-performance 樣式；自動事件設 major。
- unit 279/279、typecheck 0、build 成功。
- 完整整合測試 119 pass / 0 fail / 1 skip。

R166 ✅ 維護通知訂閱 — commit `3865e12` 後；部署 rev571。
- `maintenanceHandler` 在 active 狀態切換且有綁定狀態頁時 enqueue `maintenance-started`／
  `maintenance-ended` 給已驗證訂閱者；訂閱通知失敗不影響維護設定。unit 279/279、typecheck 0。

R167 ✅ 合成流程逐步 trace — commit `7c2b1f3` 後；部署 rev574。
- 排程 browser-flow 成功時也寫入 `visualCheckArtifact`（`viewportLabel='flow-trace'`，只留最近一筆，
  存 flowSteps／耗時／錯誤碼，不存 body）；trial 不寫。監控詳情頁以「最近成功／最近失敗」顯示。
- unit 280/280、typecheck 0、build 成功。

R168 ✅ Webhook 訂閱者 — commit `432484c` 後；部署 rev599，typecheck／unit 皆綠。
- `StatusPageSubscriber` 加 kind／加密 url＋migration；管理端 `POST .../subscribers` 新增 webhook
  （公網 http(s) guard、最多 200 位）；列表只回 `urlConfigured` 不回明文。
- dispatcher 依 kind 發送 Email 或 JSON webhook（10s timeout、不外送 redirect、失敗重試／死信）。
- 狀態頁編輯器可新增 webhook；unit 290/290、typecheck 0、build 成功。

R169 ✅ 訂閱者測試事件 — commit `f149bdd1` 後；部署 rev602。
- `POST /api/v1/status-pages/{slug}/subscribers/{id}/test` 將合成事件放入 outbox（同一訂閱者避免重複排隊），
  後台 Webhook 列新增 Test 按鈕＋通知日誌可看投結果；OpenAPI 補端點。
- unit 290/290、typecheck 0、build 成功。

R170 ✅ 訂閱退訂連結 — 程式完成，待部署。
- 確認信的 Unsubscribe 改為 `GET /api/status/{slug}/subscribers/unsubscribe?token=` 真正退訂
  （清待送 outbox 並重定向），公開頁顯示退訂成功提示；OpenAPI 補 verify／unsubscribe。
- unit 290/290、typecheck 0、build 成功。

## 文件更新（01:45 CST）

- README 補狀態頁訂閱／webhook／ Monitoring as code／調查證據包說明。

## 階段性檢查（2026-11-29 00:12 CST）

- B1（Monitoring as code）／B2（調查證據包）／B3（JSON Schema 斷言）／B4（狀態頁訂閱與通知）全部完成並上線。
- 目前 release **rev574**、Healthy／Synced；兩域 `/login` 皆 200；artifact releases 已 prune 至 2 個。
- unit **280 pass / 0 fail**、typecheck **0 error**、完整整合 **119 pass / 0 fail / 1 skip**。
- 工作樹乾淨（自己的檔案皆已 commit；另一條 session 的 WIP 未動）。
- 後續檢查點：03:00／06:00／07:45，截止 08:00 CST。

## 檢查點 03:02 CST

- `deploy_get_status`: revision **623**, health **Healthy**, sync **Synced**；兩域 `/login` 皆 200。
- `git status --short` 無輸出；最近 unit **290 pass / 0 fail**、integration **119 pass / 0 fail / 1 skip**、typecheck 0。
- 改進：敏感讀取端點（audit-reports／investigation／visual-artifacts／monitoring export+plan／
  subscribers／outbox）統一加 `Cache-Control: no-store`（`server/utils/no-store.ts`）。
- unit 293/293、typecheck 0、build 成功。

R171 ✅ 敏感端點 no-store — commit `cb82449` 後；部署 rev626，Healthy/Synced，兩域 200。

## 檢查點 06:02 CST

- `deploy_get_status`: revision **626**, health **Healthy**, sync **Synced**；兩域 `/login` 皆 200。
- `git status --short` 無輸出；最近 unit **293 pass / 0 fail**、integration **119 pass / 0 fail / 1 skip**、typecheck 0。
- 改進：公開訂閱 API／表單新增 honeypot `website` 欄位，機器人填寫時回成功但不入库；OpenAPI 同步。
- unit 293/293、typecheck 0、build 成功。

R172 ✅ 訂閱 honeypot — commit `52ec3b3` 後；部署 rev629，Healthy/Synced，兩域 200。

## 最終收尾（2026-11-29 07:58 CST）

- 07:46 檢查：`deploy_get_status` revision **632**、health **Healthy**、sync **Synced**，
  `uptime.markkulab.net/login` 與 `uptime.226network.com/login` 皆 **200**；`git status --short` 無輸出。
- 最終驗證：unit **293 pass / 0 fail**、typecheck **0 error**、完整整合
  **120 pass / 0 fail / 1 skip**（最後一輪發現 i18n 讓 scale-browser 測試仍找英文標題／aria-label，
  改為接受雙語標題與 `[data-search-input]` 選擇器，非放寬功能斷言；僅測試檔變更，不需重新部署）。
- 今夜共 R157–R172（使用者提到的 R157–R167 全數包含，另含 R168–R172 延伸）全部 commit；
  最後部署 rev629，其後其他 session 部署至 rev632，服務穩定。
- 停在乾淨、已上線狀態，不再部署。

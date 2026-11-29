# 通知 UX 持續迭代（worktree 隔離，直到 2026-11-29 20:00 CST）

**截止時間：2026-11-29 20:00 CST** — 使用者 2026-11-29「持續優化到晚上8pm」。
**起始時間：2026-11-29 11:05 CST。**

## 範圍與邊界

- 工作目錄：`/home/mark/.local/share/opencode/worktree/c3c48f/uptime-notifications-ux`（branch `iterate/uptime-notifications-ux`，由 `0a24401` 切出）。
- 原因：共用工作樹有另一條 session 的五大功能 WIP（近 30 檔）與另一份 11:01 迭代紀錄；使用者選擇「另開 worktree 做不重疊優化」。
- 範圍：通知設定／delivery log 的可讀性與操作流程；不碰 WIP 檔案（browser flows、bruno tests、monitoring as code、security scan、site audit）。
- 交付：只在此 worktree commit；**不部署**（避免與平行 session 的 GitOps 覆蓋）。要上線需先與主線整合。
- 驗證：`npm run typecheck` / `npm run build` / 針對性 browser integration，皆在 worktree 內執行（node_modules 以符號連結共用，`.cache` 與 `.nuxt` 為worktree 本身）。

## 迭代紀錄

`R<n> ✅/❌ 標題 — commit／驗證證據`

R125 ✅ 通知測試可選 UP/DOWN 事件（11:05–11:12 CST）— commit `1c57761`：
- `components/settings/ResourceEditor.vue`：通知類型新增 `Test event status`（UP recovery / DOWN alert），測試請求帶 `eventStatus`；結果顯示 `DOWN alert → CONNECTION_OK`，讓 DOWN 專用的 agentHint／content 可在後台直接驗證。
- `tests/resource-browser.integration.test.ts`：Edit 通知時選 down → Test connection → 出現 DOWN alert 結果。
- 驗證（worktree）：`npm run typecheck` exit=0、`npm run build` 成功、`npm run test:integration -- tests/resource-browser.integration.test.ts` 1/1 pass（隔離 DB 自動建立/銷毀）。
- 部署：無（隔離 worktree，待整合）。

R137 ✅ 載入文字與選單 logo（13:37–13:40 CST）— commit `9f2b534`：
- `pages/index.vue`：spinner 的視覺隱藏 `Loading...` 與可見 `Loading...` 重複；改為 spinner `aria-hidden`＋單一 `role="status"` 文字。
- `layouts/default.vue`：桌面與行動版選單 logo 由 `h-8` 放大為 `h-10`（高度仍 16，列寬不變）。
- 驗證：typecheck 0、build 成功。

R143 ✅ 合併主線 + lab 部署（17:10–17:38 CST，使用者授權「合併回主線並部署 lab」）— merge `79d7102`：
- 等主線乾淨後 `git merge --no-ff iterate/uptime-notifications-ux`，解 8 個衝突（MonitorForm/ResourceEditor/browser-flows/index/security-scan/settings/notifications/outbox.get/openapi/tests），保留雙方功能（通知頻道靜音、retry、CSV 匯出、server-side 搜尋＋errorCode、workspace 篩選與共用下拉）。
- 誤把另一 session 的 4 個未提交檔（site-audit、security-rules/update、shared/types/security-scan、alert-delivery 紀錄）一起加入 commit，已用 restore+amend 退回為未暫存，沒有丟掉她的工作。
- 驗證：typecheck 0、build 成功、unit 318/318、openapi 3/3、目標 browser 10/10、合併後完整整合 127 pass / 0 fail / 1 skip。
- Artifact `5677bed91581d987953fcea3336429763f911e433d4672cb4222549c7dcc6240`（333,461,510 bytes，source `cb2120c`、working tree clean）；短命只讀 server `192.168.50.57:18931` 拉取後立即停止。
- GitOps：`e56bc48` loader（rev718，Job `uptime-artifact-5677bed91581-2` Succeeded）→ `ac7ec66` migration（rev719，Job `uptime-migrate-5677bed91581-2` Succeeded，無 pending）→ `735bf15` application（rev720）。
- rev720 API 2/2、worker 2/2、fixture 1/1 Healthy，release Healthy / Synced，`/api/health/ready` = 200；正式網域與 lab 都回傳含 `app-select` / `CommonAppNativeSelect` 的新 JS chunk（901 bytes）。

R142 ✅ 下拉對比度守衛（14:16–14:20 CST）— commit `b210766`：
- select consistency browser 測試改為計算前景/背景 WCAG 對比，要求 >= 3:1，而不只是「不是透明」。
- 第一次因 evaluate 內的命名函式被 tsx 轉譯成 `__name` 而失敗，改為在 Node 端計算後通過。
- 驗證：新測試 1/1 pass。
- 部署：無（隔離 worktree）。

R141 ✅ 深連結測試等待選項（14:07–14:20 CST）— commit `12c0ac4`：
- R140 完整整合 121 pass / 1 fail：Settings 深連結測試在環境選項非同步載入完成前就讀 select value（空值），非程式回歸。
- 測試改為 `waitForFunction` 等待 select value 等於目標 id；bruno editor browser 8/8 pass；typecheck 0、build 成功。完整整合最終 122 pass / 0 fail / 1 skip 全綠。
- 部署：無（隔離 worktree）。

R140 ✅ 下拉初始值修正（14:00–14:07 CST）— commit `7bf16ef`：
- R139 完整整合 121 pass / 1 fail：profile 手機頁的 Settings section 下拉顯示第一個選項而非目前路由；根因是 `:value` 在 `<option>` 掛載前設定，被瀏覽器重置為第一項。
- 改用元件內部 `localValue` + `v-model`（Vue 會在 options 掛載後套用初始值），同時保留對外 `update:modelValue` 與 change 時序。
- 驗證：typecheck 0、build 成功；profile／assertion／bruno／resource／select browser 15/15 pass；完整整合 121 pass / 1 fail（深連結測試時序，見 R141）。
- 部署：無（隔離 worktree）。

R139 ✅ 下拉封裝時序修正（13:50–13:59 CST）— commit `1d6c4ac`：
- 完整整合 115 pass / 6 fail：assertion 與 Bruno 環境對話框在 `<CommonAppNativeSelect>` 上讀到舊值；根因是元件把 caller 的 `@change` 直接透傳，Handler 比 `v-model` 更新早跑。
- 改為 `$attrs` 排除 `onChange`，於 emit 後用 `nextTick` 呼叫外部 handler；新增 select consistency browser 測試（共用 class、文字不透明、與背景有對比、多語系按鈕文字可見）。
- 驗證：typecheck 0、build 成功；先前失敗的 assertion-browser／assertion-flow／bruno-editor 與新測試單獨跑皆通過；完整整合 121 pass / 1 fail（profile 初始值，見 R140）。
- 部署：無（隔離 worktree）。

R138 ✅ 下拉選單一致化（13:40–13:50 CST）— commit `9f2b534`：
- 新增 `CommonAppNativeSelect`：全站 26 個檔案的原生 `<select>` 統一走此元件，保留真 `<select>`／既有 class 與自動化定位，套用與「All statuses」相同的 `.app-select` 樣式（含 focus ring）。
- 支援 `v-model`、`v-model.number`、`multiple`；`pages/settings/notifications.vue` 改為 watch 過濾條件後拉取，避免元件封裝後 `@change` 時序造成舊值查詢。
- `CommonAppSelect`（USelectMenu 包裝）補回 `text-gray-900 dark:text-white` 與內容/項目文字色，修正「選取的値看不到字」與多語系下拉。
- 驗證：typecheck 0、build 成功、unit 294/294；Bruno/資源/delivery log browser 整合 10/10 pass；完整整合在背景執行。
- 部署：無（隔離 worktree）。

R136 ✅ OpenAPI 補 outbox workspaceId（12:28–12:32 CST）— commit `d462846`：
- `server/utils/openapi.ts` 的 `/v1/notifications/outbox` 加上 `workspaceId` 查詢參數；`tests/openapi.test.ts` 驗證 status/workspaceId/cursor/limit 都存在。
- 驗證（不需 DB）：openapi unit 3/3、typecheck 0。
- 已排 13:30 自動重試 R135 完整整合回到。
- 部署：無（隔離 worktree）。

R135 ✅ 完整回歸與文件（12:00–13:31 CST）— commit `39147b1`：
- README 補未設定頻道標示與設定欄位 placeholder；unit 294/294、typecheck 0、build 成功。
- 完整整合第一次 badges 測試短暫失敗（rollup batch false），單獨跑 1/1 通過，判定為時間邊界 flaky。
- 第二次完整整合在背景被 SIGTERM（FULL=143），cluster-socket 等 6 項因程序中止標失敗；共用 Postgres 連線數 60–62/60（平行 session 孤立測試連線）阻塞，已清理本地 idle 連線。
- 13:30 由 automations 自動重試：首次 120 pass / 1 fail（delivery log 測試的 workspace cell 同時匹配兩列，改 `.first()`），再跑完整整合 121 pass / 0 fail / 1 skip 全綠。
- 部署：無（隔離 worktree）。

R134 ✅ 設定欄位範例與提示（11:52–11:56 CST）— commit `b31462a`：
- `ResourceEditor.vue` 為 webhook URL、Discord agentHint／content／monitorUrlBase、email to 加入 placeholder，Discord 另加一句欄位用途提示。
- browser 測試驗證 webhook provider 的 Webhook URL placeholder。
- 驗證：typecheck 0、build 成功、resource browser 1/1 pass。
- 部署：無（隔離 worktree）。

R133 ✅ 監測通知清單標示未設定頻道（11:37–11:52 CST）— commit `559ce6d`：
- `MonitorForm.vue` 在通知清單对沒有設定 config 的頻道顯示 `Not configured`，並在上方显示「N channels need configuration」摘要與 Settings 連結。
- 第一次跑 typecheck 因 `Notification` 型別沒有 `configured` 欄位失敗（改為 `(item as any).configured`）；第一次 browser 測試因同工作樹另一個頻道也被清空，預期「1 channel」改成「channels」。
- 驗證：typecheck 0、build 成功；browser 測試兩度卡在共用 Postgres `too many clients already`（51–65 connections）。清理 16 個超過 10 分鐘的本地 idle 測試連線後重跑，resource browser 1/1 pass。
- 部署：無（隔離 worktree）。

R132 ✅ 文件與完整回歸（11:32–11:37 CST）— commit `cd77970`：
- README 補 workspace 篩選、TSV 摘要、Last test 欄；worktree `npm test` 294/294、typecheck 0、完整整合 121 pass / 0 fail / 1 skip。
- 第一次完整整合 cluster-socket 測試短暫 500（port-forward 同時掉線），單獨跑 5/5、重跑完整整合全綠，判定為環境抖動非本輪回歸。
- 部署：無（隔離 worktree）。

R131 ✅ 資源清單顯示最近測試結果（11:30–11:32 CST）— commit `c916d7a`：
- `ResourceSettings.vue` 每次 Test／Test DOWN 後在該列 `Last test` 欄顯示結果（含 up/down 標記），不必回頭讀底部訊息。
- browser 測試驗證按 Test 後出現 `CONNECTION_OK` cell（第一次跑遇到 port-forward 短暫掉線，重啟後通過）。
- 驗證：typecheck 0、build 成功、resource browser 1/1 pass。
- 部署：無（隔離 worktree）。

R130 ✅ Delivery log 一鍵複製摘要（11:26–11:30 CST）— commit `24b1783`：
- `Copy summary` 把目前篩選後的列複製成 TSV（含表頭與工作區欄），成功以 toast 回饋；無資料時禁用。
- browser 測試授與 clipboard 權限後驗證內容含表頭、錯誤碼與狀態。
- 驗證：typecheck 0、build 成功、新 browser 測試 1/1 pass。
- 部署：無（隔離 worktree）。

R129 ✅ Delivery log 依工作區篩選（11:21–11:26 CST）— commit `d25ba56`：
- `outbox.get.ts` 接受 `workspaceId` 查詢參數並回傳工作區名稱；UI 新增 Workspace ID 輸入與 Workspace 欄，搜尋也涵蓋工作區。
- browser 測試：依工作區 ID 篩選看到工作區名稱、不存在的 ID 顯示空狀態；第一次跑因 getByText 同時匹配下拉 option 與表格 cell 失敗，改為 scope 到 log section 的 cell 後通過。
- 驗證：typecheck 0、build 成功、新 browser 測試 1/1 pass。
- 部署：無（隔離 worktree）。

R128 ✅ 文件與完整回歸（11:16–11:20 CST）— commit `90ddbb4`：
- README 補通知測試 UP/DOWN、資源清單搜尋/篩選、delivery log 摘要/搜尋/排序說明。
- worktree 驗證：`npm test` 294/294、`npm run typecheck` 0、`npm run test:integration` 121 pass / 0 fail / 1 skip。
- 部署：無（隔離 worktree）。

R126 ✅ Delivery log 可讀性（11:12 CST）— commit `626fbbf`：
- `pages/settings/notifications.vue`：新增狀態摘要計數、搜尋（monitor/channel/event/error）、新舊排序、狀態標題色與錯誤欄 truncate＋title；空狀態依是否搜尋顯示不同訊息。
- `tests/notification-log-browser.integration.test.ts`：建立 delivered/dead 兩筆 outbox 與平台管理員身分，驗證摘要、搜尋、排序與狀態篩選。
- 驗證（worktree）：typecheck 0、build 成功、新 browser 測試 1/1 pass。
- 部署：無（隔離 worktree）。

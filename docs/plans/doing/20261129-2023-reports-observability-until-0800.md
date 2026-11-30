# 報表與可觀測性迭代（直到 2026-11-30 08:00 CST）

**截止時間：2026-11-30 08:00 CST** — 使用者 2026-11-29 20:23 CST 指示「持續優化到明天早上 8am」。
**起始時間：2026-11-29 20:23 CST。**

**收尾（2026-11-30 10:38 CST）：** 使用者授權合併回主線並部署 lab。R144–R202 已由 merge commit `129e039` 併入 `iterate/uptime-20261122`；合併前以 `git merge-tree --write-tree` 乾跑無衝突，他人 WIP（`pages/settings/security.vue`、`tests/security-settings-contrast.integration.test.ts`）未動。

## 範圍與邊界

- 工作目錄：`/home/mark/.local/share/opencode/worktree/c3c48f/uptime-reports-ux`（branch `iterate/uptime-reports-ux`，由 main HEAD `1df4737` 切出）。
- 範圍：報表與可觀測性（pages/reports.vue 及相關元件／API），不碰主線 session 正在做的通知／狀態頁檔案。
- 工作流程：每輪先用 Kimi K3（若 credits 不足則用免費模型替代並如實記錄）只讀規劃，再由 Hy4 實作。
- 交付：只在此 worktree commit；未經使用者授權不合併主線、不部署。
- 驗證：typecheck／unit／build／針對性 browser 整合；共用 Postgres 連線滿載時如實記錄阻塞。

## 迭代紀錄

`R<n> ✅/❌ 標題 — plan／commit／驗證證據`

R202 ✅ 鑽取沿用報表時段 — commit `b349941`：
- 規劃：Kimi K3.1 Pro；詳情回應圖原本固定 24h，鑽取後應沿用報表時段（含 1y）。
- `pages/reports.vue` 連結加 period；`pages/monitors/[id]/index.vue` 白名單初始化圖表時段並補 1y；`server/api/v1/monitors/[id]/ping-series.get.ts` 補 1y、維持 60 桶。
- browser 驗證 1y 鑽取／返回 query、非法值回 24h、ping-series 請求帶 period=1y。
- 驗證：unit 369/369、typecheck 0、build 成功、31 個 browser 測試 31/31。
- 部署：無（隔離 worktree）。

R201 ✅ 依 stale 修正最後檢查色階 — commit `62ee79a`：
- 規劃：Kimi K3.1 Pro；原本以時間門檻猜新鮮度，會誤紅長間隔、漏紅 stale。
- `utils/report-freshness.ts` 接收 viewStatus：stale 紅、有效檢查綠、paused/pending 灰，保留時間文字；順手修正 31–59 分顯示 0h ago 的文字；`pages/reports.vue` 傳入 row.viewStatus。
- browser 以 hourly 40 分鐘綠、default 40 分鐘 stale 紅驗證。
- 驗證：unit 369/369、typecheck 0、build 成功、31 個 browser 測試 31/31。
- 部署：無（隔離 worktree）。

R200 ✅ 鑽取返回原報表 — commit `42a76b9`：
- 規劃：Kimi K3.1 Pro；詳情頁只回 Dashboard，返回原篩選／頁碼可加速 triage。
- `pages/reports.vue` 監測連結帶 `from=目前 fullPath`；`pages/monitors/[id]/index.vue` 用白名單驗證 only `/reports` 內部路徑，否則回 Dashboard；兩 locale 補 2 個 key。
- browser 驗證 q／period／dir 往返與外部 from 被拒；NuxtLink href 為已解析的 `/reports?...`，調整斷言。
- 驗證：unit 368/368、typecheck 0、build 成功、31 個 browser 測試 31/31。
- 部署：無（隔離 worktree）。

R199 ✅ 焦點篩選摘要同步 — commit `3a2e915`：
- 規劃：Kimi K3.1 Pro；focus 已套用表格／CSV，但主摘要與 n/total 仍含被排除列。
- `pages/reports.vue` 讓 summary 與顯示筆數改用 focusedRows；trend／狀態與焦點 chip 仍保留 focus 前計數以便切換。
- browser 驗證 Below／Paused 下摘要、筆數、表格與 CSV 同集合，All 還原。
- 驗證：unit 368/368、typecheck 0、build 成功、31 個 browser 測試 31/31。
- 部署：無（隔離 worktree）。

R198 ✅ UTC 熱圖補齊 DST 缺日 — commit `1b17053`：
- 規劃：Kimi K3.1 Pro；本地／UTC 混算會在 DST 漏事故日、多帶舊日。
- `components/monitor/UptimeHistory.vue` 的 calendarDays 改用 Date.UTC／getUTC* 與固定 86400000 步進；browser 以 America/Los_Angeles＋固定 2026-01-01T00:00Z 驗證 90 日唯一、含 2025-11-02、不含 2025-10-03、點日查同 UTC 日。
- 驗證：unit 368/368、typecheck 0、build 成功、31 個 browser 測試 31/31。
- 部署：無（隔離 worktree）。

R197 ✅ 修正跨時區最後檢查誤判 — commit `8ac678a`：
- 規劃：Kimi K3.1 Pro；原本截掉 ISO 的 Z，UTC+8 會把 1 分鐘前檢查誤判為 8 小時前並標紅。
- `pages/reports.vue` 保留完整 checkedAt ISO，讓相對時間／排序／tooltip／CSV 用同一時刻；browser 改用 Asia/Taipei context 驗證新資料仍綠、舊資料 4h ago、CSV／tooltip 含 Z。
- 驗證：unit 368/368、typecheck 0、build 成功、30 個 browser 測試 30/30。
- 部署：無（隔離 worktree）。

R196 ✅ 群組報表排序、分頁與 CSV 同序 — commit `b0c1586`：
- 規劃：Kimi K3.1 Pro；表格按群組、分頁與 CSV 各走不同序列，匯出可能與畫面相反。
- `pages/reports.vue` 讓 groupedRows 逐組依 sort/dir 排序後攤平為 allDisplayRows，分頁切片與 CSV 共用；移除冗餘 sortedRows，保留小計／折疊／跨頁全量匯出。
- browser 建立兩個群組（其中一組含好／壞兩台），驗證表格、排序反轉與 CSV 同序。
- 驗證：unit 368/368、typecheck 0、build 成功、30 個 browser 測試 30/30。
- 部署：無（隔離 worktree）。

R195 ✅ 修正 Limit 下拉選後跳回 200 — commit `3af2419`：
- 規劃：Kimi K3.1 Pro；R173 已記錄 URL 同步後選項還原，讓使用者無法依截斷警示提高 Limit。
- `pages/reports.vue` Limit 改用 :model-value + 數字型 selectLimit handler；201 筆案例改由 UI 選 500，驗證選後與 reload 仍為 500、無截斷警示、摘要／CSV 含 201 筆。
- 驗證：unit 368/368、typecheck 0、build 成功、29 個 browser 測試 29/29。
- 部署：無（隔離 worktree）。

R194 ✅ 載入失敗不再顯示假空態 — commit `8aaca3d`：
- 規劃：Kimi K3.1 Pro；條件切換失敗清空 rows 後會落入「無符合篩選」空態，誤導使用者清條件而非 Retry。
- `pages/reports.vue` 篩選空態分支加 `!error` 守衛；真正無監測／搜尋無結果與 Refresh 失敗保留快照的行為不變。
- browser 案例驗證失敗時兩種空態皆不出現、僅 alert／Retry，Retry 後表格恢復；搜尋空態回歸。
- 驗證：unit 368/368、typecheck 0、build 成功、29 個 browser 測試 29/29。
- 部署：無（隔離 worktree）。

R193 ✅ Pending 報表篩選 — commit `dec7c10`：
- 規劃：Kimi K3.1 Pro；找出尚未首檢的監測，避免漏檢。
- `utils/report-sort.ts`／`report-view-state.ts` 加入 pending 型別、計數與 URL 白名單；`pages/reports.vue` 加 Pending chip。
- browser 以固定 DTO 建立 pending 監測，驗證 chip／表格／CSV／reload；201 筆案例改 inactive 避免 worker 即時心跳干擾排序。
- 驗證：unit 368/368、typecheck 0、build 成功、29 個 browser 測試 29/29。
- 部署：無（隔離 worktree）。

R192 ✅ 熱圖鑽取防止跨日舊回應覆蓋 — commit `615de93`：
- 規劃：Kimi K3.1 Pro；快速點 A→B 日時，A 的慢回應可能覆蓋 dayBeats，造成標題 B 顯示 A 心跳。
- `pages/monitors/[id]/index.vue` 的 onDaySelected 加 request id＋AbortController，換日／關閉／unmount 作廢舊請求，僅最新回應寫入資料／錯誤／loading。
- browser 測試延遲今日、接著點昨日，驗證晚到回應不覆蓋、關閉後不回填。
- 驗證：unit 368/368、typecheck 0、build 成功、29 個 browser 測試 29/29。
- 部署：無（隔離 worktree）。

R191 ✅ 無資料顯示未知 — commit `2148fdf`：
- 規劃：Kimi K3.1 Pro；無心跳列不應顯示停機 0／檢查 0／覆蓋率 0%，避免誤以為正常。
- `utils/report-sort.ts` 放寬數值欄型別為 nullable；`pages/reports.vue` 在 uptimeValue 為 null 時把 downtime／checks／coverage 設 null 並顯示 —，CSV 同步；排序沿用 null 雙向置底。
- browser 驗證無資料列三欄皆 —、CSV 亦為 —；unit 補三欄雙向置底。
- 驗證：unit 368/368、typecheck 0、build 成功、28 個 browser 測試 28/28。
- 部署：無（隔離 worktree）。

R190 ✅ 無資料排除 SLA 違規 — commit `2ee0328`：
- 規劃：Kimi K3.1 Pro；null 不應造成假未達標／透支，未知改由低覆蓋焦點查找。
- `utils/report-sort.ts` 的 below99／overBudget 改為只收有限數值，摘要 belowTarget 同步用 Number.isFinite；unit 補 NaN／null，browser 驗焦點計數與摘要一致、透支空態、低覆蓋仍可達。
- 驗證：unit 367/367、typecheck 0、build 成功、28 個 browser 測試 28/28。
- 部署：無（隔離 worktree）。

R189 ✅ 比較 Δ 顯示基準 — commit `9d833aa`：
- 規劃：Kimi K3.1 Pro；Δ 無原值難判嚴重度，補比較期基準值，無 API／DB。
- `pages/reports.vue` 讓 uptime Δ 與 response Δ 以小字顯示 `vs <比較期數值>`，title 標註比較時段；缺值顯示 —，CSV 不變。
- browser 驗證 uptime 基準 100.00%、response 基準 100ms、tooltip 時段與缺值 —。
- 驗證：unit 366/366、typecheck 0、build 成功、28 個 browser 測試 28/28。
- 部署：無（隔離 worktree）。

R188 ✅ 比較模式新增可排序回應時間 Δ — commit `c1d490e`：
- 規劃：Kimi K3.1 Pro；100% UP 仍可能變慢，比較模式重用 avgPing 計算 Δ，無 API／DB 異動。
- `pages/reports.vue` 映射 compareAvgPing／pingDelta，新增 compare-only 可排序 Response change 欄（正值紅／負值綠／無資料 —）並同步 CSV；sort/columns/view-state 白名單與唯一比較欄保底同步；兩 locale 補 1 key。
- browser 驗證 Δ -45ms、排序置底、reload 與 CSV；race 測試改 active:false 避免整合 worker 即時心跳干擾。
- 驗證：unit 366/366、typecheck 0、build 成功、28 個 browser 測試 28/28。
- 部署：無（隔離 worktree）。

R187 ✅ 無資料排序固定置底 — commit `1da1fa1`：
- 規劃：Kimi K3.1 Pro；降冪時無心跳列會誤居首位，改為 null 恆置底（雙 null 按名稱），移除 avgPing 特例。
- `utils/report-sort.ts` 與 unit/browser 預期同步；browser 驗證無回應時間列在升降冪及 CSV 皆置底。
- 驗證時共用 Postgres port-forward 斷線（ECONNREFUSED），重新建立本機 kubectl port-forward 後全綠。
- 驗證：unit 365/365、typecheck 0、build 成功、27 個 browser 測試 27/27。
- 部署：無（隔離 worktree）。

R186 ✅ 報表新增平均回應時間 — commit `54d6054`：
- 規劃：Kimi K3.1 Pro；100% UP 仍可能很慢，重用 rollup 的 avgPing 無新查詢即可排序找高延遲。
- `server/api/v1/monitors/uptime-batch.get.ts` details 加 avgPing（rollup 只計 UP ping）；`pages/reports.vue` 加可排序／可切換／CSV 的 Avg response 欄（分數型顯示 /100、無樣本 —）；sort/columns/view-state 白名單同步，未知值排序置底；兩 locale 補 1 key。
- browser 測試驗證平均值 30ms（排除 DOWN ping 999）、排序、reload、CSV；既有欄數斷言 11→12。
- 驗證：unit 364/364、typecheck 0、build 成功、27 個 browser 測試 27/27。
- 部署：無（隔離 worktree）。

R185 ✅ 達 Limit 時明示資料遭截斷 — commit `9a6cec1`：
- 規劃：Kimi K3.1 Pro；預設僅載 200 筆，摘要／搜尋／CSV 易被誤認全量。
- `pages/reports.vue` 以最後一頁 monitors 的 page.hasMore 判定 truncated，與 rows 同批寫入、條件切換清空；顯示警示說明僅含已載入資料；兩 locale 補 1 個帶 count 的 key。
- browser 201 筆案例驗證 default 200 有警示、500 無警示且第 201 筆／CSV 完整。
- 驗證：unit 363/363、typecheck 0、build 成功、26 個 browser 測試 26/26。
- 部署：無（隔離 worktree）。

R184 ✅ 一鍵複製目前報表視圖 — commit `f2c2923`：
- 規劃：Kimi K3.1 Pro；值班交接免手抄網址，完整保留時段／篩選／比較／欄位／排序／頁碼。
- `pages/reports.vue` 抽出 currentReportQuery 供 URL watcher 與 Copy link 共用，router.resolve 產生絕對連結；成功 role=status、失敗 role=alert；兩 locale 補 3 個 key。
- 完整回歸時 drilldown 測試因整合 worker 即時產生額外心跳而失敗，改為比對特定 fixture 列而非假設單列。
- 驗證：unit 363/363、typecheck 0、build 成功、26 個 browser 測試 26/26。
- 部署：無（隔離 worktree）。

R183 ✅ 關閉唯一比較欄後不再空白 — commit `b35cab0`：
- 規劃：Kimi K3.1 Pro；只選 compare 再關閉比較（或 `?cols=compare`）會零欄、CSV 空白。
- `utils/report-columns.ts` 加 normalizeReportColumns，僅在 compare 停用且無其他欄時回退 `['name']`；`pages/reports.vue` 於 toggleColumn／normalizeComparison 套用；unit＋browser 補驗證。
- 第一次 unit 預期同時有 uptime 時移除 compare，與「只處理無效視圖」的設計不符，修正預期。
- 驗證：unit 363/363、typecheck 0、build 成功、24 個 browser 測試 24/24。
- 部署：無（隔離 worktree）。

R182 ✅ 條件切換失敗不錯標舊快照 — commit `9e47cad`：
- 規劃：Kimi K3.1 Pro；舊條件失敗後仍以新條件標籤呈現舊數值，可能誤判或誤匯 CSV。
- `pages/reports.vue` 在 period／compare／limit／group 變更時先清空 rows 與 lastUpdatedAt；失敗且無資料時只顯示錯誤與 Retry（不出現空態或舊表），CSV 隨空資料停用；手動 Refresh 失敗保留既有快照。
- browser race 測試加入 30d 失敗攔截，驗證舊列／時間消失、CSV 停用、Retry 恢復與 Refresh 失敗保留。
- 驗證：unit 362/362、typecheck 0、build 成功、23 個 browser 測試 23/23。
- 部署：無（隔離 worktree）。

R181 ✅ 錯誤預算色階正規化 — commit `969f929`：
- 規劃：Kimi K3.1 Pro；原本固定 288 分黃燈門檻，24h／99% 與 30d／99.9% 即使預算滿額也誤示黃燈。
- `utils/report-sort.ts` 的 errorBudgetTone 接收 period／target，改為剩餘低於總預算 20% 才黃；`pages/reports.vue` 傳入目前時段／SLA；unit 補滿額／臨界案例，browser 驗證滿額在短窗與嚴格目標下皆綠。
- 第一次 browser 因色類在內層 span 而非 td 失敗，改定位 span 後通過。
- 驗證：unit 362/362、typecheck 0、build 成功、23 個 browser 測試 23/23。
- 部署：無（隔離 worktree）。

R180 ✅ 固定報表表頭與 Monitor 欄 — commit `c43aa46`：
- 規劃：Kimi K3.1 Pro；100 列寬表捲動後仍能辨識欄位與監測，不動 API／CSV。
- `pages/reports.vue` 表格容器改為可鍵盤捲動的具名 region、限高 70vh；scoped CSS 讓表頭吸頂、Monitor 欄吸左（排除群組 colspan）；browser 測試驗桌面/390px 下 sticky、橫捲釘住與分頁無回歸。
- 驗證：unit 361/361、typecheck 0、build 成功、23 個 browser 測試 23/23。
- 部署：無（隔離 worktree）。

R179 ✅ 比較狀態正規化 — commit `da84b42`：
- 規劃：Kimi K3.1 Pro；同時段自我比較會產生假 Δ=0，關閉比較後 Declining／Improving 焦點會變成隱形空篩選。
- `pages/reports.vue` 新增 normalizeComparison，由初始化／selectPeriod／selectCompare 同批更新；Compare 下拉改 handler；URL watcher 加 immediate 以清掉初始化前的無效 query。
- browser 測試涵蓋無效 URL、關閉比較、切到同時段、reload 與表格恢復。
- 驗證：unit 361/361、typecheck 0、build 成功、23 個 browser 測試 23/23。
- 部署：無（隔離 worktree）。

R178 ✅ 分頁網址可還原 — commit `bfb7dcf`：
- 規劃：Kimi K3.1 Pro；第 2／3 頁重新整理或分享後會回第 1 頁，改為把頁碼寫入 URL。
- `utils/report-view-state.ts` 加 page 狀態（正整數、上限 1000、序列化非預設、清除舊 query）；`pages/reports.vue` 以 URL 初始化 reportPage、納入同步與 Reset；unit／browser 補驗證。
- 第一次 unit 因 99999 被夾到 1000 而非拒絕，改為直接忽略超出範圍值。
- 驗證：unit 361/361、typecheck 0、build 成功、22 個 browser 測試 22/22。
- 部署：無（隔離 worktree）。

R177 ✅ 報表手動更新與快照時間 — commit `86b5fd9`：
- 規劃：Kimi K3.1 Pro；值班者不能只看進頁時的資料，新增 Refresh 與 UTC 最後更新時間。
- `pages/reports.vue` 新增 Refresh 鈕（載入中停用）與 lastUpdatedAt；僅最新且成功的請求寫入，取消／失敗不改；兩 locale 補 1 個 key。
- 第一次因 lastUpdatedAt 的 v-if 接上既有 v-else-if／v-else 鏈，導致表格完全不渲染；移到鏈外後修正。browser 測試以新增心跳後點 Refresh 驗證資料與時間更新、條件保留。
- 驗證：unit 360/360、typecheck 0、build 成功、22 個 browser 測試 22/22。
- 部署：無（隔離 worktree）。

R176 ✅ 大報表前端分頁（每頁 100）— commit `35255aa`：
- 規劃：Kimi K3.1 Pro；1000 筆仍全量渲染，改為每頁 100 筆降低 DOM 負擔，CSV 不受影響。
- `pages/reports.vue` 重用 `CommonPagination`，以排序後的完整結果切頁；群組標頭保留全量小計但只渲染本頁列；條件／排序變動重置頁碼、頁數縮減時夾住；CSV 仍匯出全部篩選列。
- browser 測試擴充 201 筆案例：首頁 100、第 2 頁 100、第 3 頁 1、搜尋重置頁碼、CSV 仍 202 行。
- 驗證：unit 360/360、typecheck 0、build 成功、22 個 browser 測試 22/22。
- 部署：無（隔離 worktree）。

R175 ✅ SLA 切換即時重算預算 — commit `f2fd3a1`：
- 規劃：Kimi K3.1 Pro；原本預算只在 load 算，改目標後色階更新但預算欄／透支焦點／CSV 留舊值。
- `pages/reports.vue` 新增 budgetedRows computed，按目前 period／slaTarget 重算 errorBudgetMinutes 並餵 searchedRows；load 不再固定寫入預算，無新請求；browser 測試驗切換後預算與 CSV 同步。
- 驗證：unit 360/360、typecheck 0、build 成功、22 個 browser 測試 22/22。
- 部署：無（隔離 worktree）。

R174 ✅ 大報表載入保護 — commit `10f6989`：
- 規劃：Kimi K3.1 Pro；避免盲等與舊回應覆蓋新條件，讓表格／CSV 對應同一快照。
- `pages/reports.vue` 的 `load()` 快照 period／compare／limit／group／sla，request id + AbortController 只讓最新請求寫入；分批進度（monitors／uptime／compare）與取消／重試按鈕，離頁中止；兩 locale 補 2 個 key。
- browser 測試以延遲 30d uptime 回應驗證 24h 不被覆蓋，並驗取消／重試與進度。
- 驗證：unit 360/360、typecheck 0、build 成功、22 個 browser 測試 22/22。
- 部署：無（隔離 worktree）。

R173 ✅ 修復大報表游標載入 — commit `474d0f1`：
- 規劃：Kimi K3.1 Pro；Limit 500／1000 會被 API 單頁上限 200 拒絕，需逐頁 cursor 才能讓摘要／搜尋／CSV 涵蓋完整範圍。
- `pages/reports.vue` 的 `load()` 改為每頁 `min(200, 剩餘)` 並帶 `cursor`／`groupId` 逐頁抓取、依 id 去重，直到 limit 或無下一頁；既有 100 筆 uptime 批次不變。
- browser 測試建立 201 筆監測，以 `?limit=500` 驗證無 400、表格／摘要／CSV 皆含 201 筆與最後一筆（下拉列在 URL replace 後會回到預設，為既有行為，故走 URL state）。
- 驗證：unit 360/360、typecheck 0、build 成功、21 個 browser 測試 21/21。
- 部署：無（隔離 worktree）。

R172 ✅ 修正當日心跳欄位錯置 — commit `06cd42d`：
- 規劃：Kimi K3.1 Pro；原本 Status 欄顯示 msg、Message 欄顯示 checkCode，改為 UTC／Status／Ping／Message／Check code 五欄各歸其位。
- `pages/monitors/[id]/index.vue` 重用 `getStatusText`／`getStatusBadgeClass` 顯示真實狀態徽章；drilldown browser 測試逐格斷言 DOWN／Check failed／5ms／CONNECTION_REFUSED 與五欄標頭。
- 驗證：unit 360/360、typecheck 0、build 成功、20 個 browser 測試 20/20。
- 部署：無（隔離 worktree）。

R171 ✅ 報表空結果一鍵復原 — commit `1ef196a`：
- 規劃：Kimi K3.1 Pro；空態的「清除焦點」只清 status／focus，搜尋無匹配時按了仍空，改為一鍵清 q／status／focus，保留時段、群組、SLA、比較與欄位。
- `pages/reports.vue` 新增 `clearEmptyFilters()`（含清 debounce timer），空態按鈕改用既有 `Reset filters` 文案；順手修 `utils/report-view-state.ts` 的 `serializeReportView`：先移除 base query 中的報表鍵，避免已清空的 `q` 留在 URL。
- browser 測試改以 `.last()` 定位空態按鈕（getByText 的 parent 會含 7 個按鈕）；unit 補 stale query 移除驗證。
- 驗證：unit 360/360、typecheck 0、build 成功、20 個 browser 測試 20/20。
- 部署：無（隔離 worktree）。

R170 ✅ 心跳 50 格覆蓋率提示 — commit `275dcc3`：
- 規劃：Kimi K3.1 Pro（配額恢復）；避免 1 筆 UP 就把 100% uptime 誤當完整可用性。
- `pages/monitors/[id]/index.vue` 重用 heartbeatWindow 的 empty/total 新增 coverage computed；摘要列顯示 `Coverage: n% (observed/50)` 與 `Unknown: 空槽數`；沿用既有翻譯鍵，無新 util／API／DB。
- browser 測試沿用既有 5 筆心跳 fixture，加驗 10% (5/50) 與未知 45。
- 驗證：unit 360/360、typecheck 0、build 成功、20 個 browser 測試 20/20。
- 部署：無（隔離 worktree）。

R169 ✅ 比較結果可直接篩選（Declining／Improving）— commit `590c72e`：
- 規劃：免費模型替代（Kimi 仍受限）；比較 Δ 只能看數字，新增可點焦點形成 triage 閉環。
- `utils/report-sort.ts` 加 declining／improving 焦點與計數；view-state 白名單同步；`pages/reports.vue` 僅 compare≠none 時顯示兩 chip，摘要 Improving／Declining 徽章改為可點；unit／browser 測試各補一組。
- 第一次 browser 因站台預設 locale 為 zh-TW（改為雙語 regex）與 URL 更新非同步（加 waitForURL）修正。
- 驗證：unit 360/360、typecheck 0、build 成功、20 個 browser 測試 20/20。
- 部署：無（隔離 worktree）。

R168 ✅ 心跳節奏與延遲警示 — commit `70e389d`：
- 規劃：免費模型替代（Kimi 仍受限）；純前端重用已載入心跳＋interval，無 API／DB。
- 新增 `utils/heartbeat-cadence.ts`（中位數實際間隔、距今、>2×interval delayed、SSR 固定輸出）；詳情頁摘要列加 3 個 chip 與紅色延遲 badge，30s 更新；兩 locale 補 4 個 key。
- 第一次 unit 因中位數未排序 gaps 與預期值錯誤修正；browser 與回歸全綠。
- 驗證：unit 358/358、typecheck 0、build 成功、19 個 browser 測試 19/19。
- 部署：無（隔離 worktree）。

R167 ✅ 報表欄位自選（Column visibility）— commit `ba3391f`：
- 規劃：免費模型替代（Kimi 仍受限）；純前端、無 API／DB。
- 新增 `utils/report-columns.ts`（白名單／去重／保底 1 欄）；view-state 加 `cols`；`pages/reports.vue` 動態渲染 th/td、Columns 勾選、colspan 改可見欄數、CSV 只輸出可見欄；兩 locale 補 2 個 key。
- 第一次 typecheck 因 initialView 使用前宣告與 columnDefs 联合型別缺可選 sort 修正；既有 reports-browser 排序按鈕索引因欄順序變動改回 nth(2)。
- 驗證：unit 356/356、typecheck 0、build 成功、18 個 browser 測試 18/18。
- 部署：無（隔離 worktree）。

R166 ✅ SLA 錯誤預算透支預警 — commit `7bb607d`：
- 規劃：免費模型替代（Kimi 仍受限）；把 uptime% 換算成剩餘錯誤預算，opt-in overBudget 焦點。
- `utils/report-sort.ts` 加 PERIOD_MINUTES／errorBudgetMinutes／tone／sort key／focus；view-state 白名單同步；`pages/reports.vue` 加可排序 Budget left 欄、chip、CSV；兩 locale 補 2 個 key。
- 第一次 unit/brower 因新 focus count、欄數 10→11 與 aria-sort 索引變動修正；完整 unit 曾有 visual-diff 截圖 flaky，重跑全綠。
- 驗證：unit 354/354、typecheck 0、build 成功、17 個 browser 測試 17/17。
- 部署：無（隔離 worktree）。

R165 ✅ 低覆蓋率預警焦點 — commit `1bf749b`：
- 規劃：免費模型替代（Kimi 仍受限）；opt-in chip，預設 all 不變。
- `utils/report-sort.ts` 加 `LOW_COVERAGE=95` 與 lowCoverage 焦點／計數；`utils/report-view-state.ts` 白名單同步；`pages/reports.vue` 加 chip；兩 locale 補 1 個 key。
- 第一次 typecheck 因 view-state 的 focus 白名單型別未含新值失敗；unit 因測試列 pre-existing 80% 覆蓋率修正預期。
- 驗證：unit 353/353、typecheck 0、build 成功、16 個 browser 測試 16/16。
- 部署：無（隔離 worktree）。

R164 ✅ SLA 目標連動 uptime 色階 — commit `ec5dd59`：
- 規劃：免費模型替代（Kimi 仍受限）；讓 99/99.9/95 目標與顏色一致，預設 99 不變。
- `utils/report-sort.ts` 抽 `uptimeTone`，`uptimeColorClass`／`uptimeBarClass` 加可選 target；`pages/reports.vue` 兩處傳 `slaTarget` 並加 tooltip；兩 locale 補 1 個 key。
- 第一次 unit 因預期 95 在 99.9 目標下為紅（實為橘）與未 import `uptimeBarClass` 失敗，修正後全綠。
- 驗證：unit 352/352、typecheck 0、build 成功、16 個 browser 測試 16/16。
- 部署：無（隔離 worktree）。

R163 ✅ 報表視圖寫入 URL（可分享）— commit `977b474`：
- 規劃：免費模型替代（Kimi 仍受限）；純前端，無 API／DB 異動。
- 新增 `utils/report-view-state.ts`（白名單 parse／省略預設 serialize）；`pages/reports.vue` 由 query 初始化、mount 後 watch 寫回（router.replace＋guard）、Reset filters 清空；兩 locale 補 1 個 key。
- 第一次 browser 測試用 `status=down` 把監測本身篩掉，改只用 sla／period query。
- 驗證：unit 351/351、typecheck 0、build 成功、16 個 browser 測試 16/16。
- 部署：無（隔離 worktree）。

R162 ✅ 當日心跳摘要與快速篩選 — commit `b318cd1`：
- 規劃：免費模型替代（Kimi 仍受限）；重用 `summarizeHeartbeatWindow`／`filterHeartbeatEvents`，無新 util／API／DB。
- 詳情頁當日鑽取面板加摘要 chips、狀態下拉、關鍵字搜尋、n/200、專用空狀態；換日／關閉時重置篩選；表格加 aria-label；既有 i18n key 足夠。
- 第一次 typecheck 因 `:key="beat.id"` unknown 改 `String(...)`；browser 測試因 zh-TW 空狀態與其他表格干擾，加雙語 regex 與 table aria-label。
- 驗證：unit 349/349、typecheck 0、build 成功、15 個 browser 測試 15/15。
- 部署：無（隔離 worktree）。

R161 ✅ SLA 目標可調 — commit `1a87ee6`：
- 規劃：免費模型替代（Kimi 仍受限）；把硬編碼 99 收斂為單一目標，預設 99 不變。
- `utils/report-sort.ts` 三函式加 `target` 參數；`pages/reports.vue` 加 SLA 下拉（99／99.9／95），chips、焦點、摘要徽章同步；兩 locale 補 2 個 key。
- 第一次 unit 因 test 未 import `reportFocusCounts`／`filterReportRows` 與期望值用 null 列計算失敗，修正 import 與預期值。
- 驗證：unit 349/349、typecheck 0、build 成功、15 個 browser 測試 15/15。
- 部署：無（隔離 worktree）。

R160 ✅ 報表最後檢查新鮮度欄 — commit `06c9e99`：
- 規劃：免費模型替代（Kimi 仍受限）；純前端重用 `lastCheckedAt`，無 API／DB 異動。
- 新增 `utils/report-freshness.ts`（<5m 綠／5–30m 黃／>30m 紅、30s 更新、SSR 用固定 UTC 字串）；`utils/report-sort.ts` 加 `lastCheckedAt` 排序；`pages/reports.vue` 加可排序欄、UTC tooltip 含 checkCode、CSV `Last checked`；兩 locale 補 1 個 key。
- 第一次 unit 期望 SSR fallback 空格改 T，util 改 replace；browser 測試 aria-sort 與欄數 9→10、排序按鈕索引 +1 後全綠。
- 驗證：unit 348/348、typecheck 0、build 成功、14 個 browser 測試 14/14。
- 部署：無（隔離 worktree）。

R159 ✅ 狀態篩選真正套用到表格與 CSV — commit `e7740d1`：
- 規劃：免費模型替代（Kimi 仍受限）；修正 R158 的 derived state 不一致。
- `pages/reports.vue`：`focusedRows` 改由 `statusFilteredRows` 導出，讓 group／sort／summary／trend／CSV 全部跟隨狀態 chips；空狀態改用既有 key；清焦点同時清狀態。
- 測試：R158 的弱斷點改以列數與 CSV 驗證；共用 runtime 下精確列數會因心跳快照浮動，改為有界範圍。
- 驗證：unit 346/346、typecheck 0、build 成功、14 個 browser 測試 14/14。
- 部署：無（隔離 worktree）。

R158 ✅ 報表目前狀態 triage — commit `5950809`：
- 規劃：免費模型替代（Kimi 仍受限）；重用 `monitorListDTO.viewStatus`／state，無新 API／DB。
- `utils/report-sort.ts` 加 status 篩選／計數／badge tone；`pages/reports.vue` 映射 viewStatus／lastCheckedAt／checkCode，加狀態 chips、目前狀態欄（UTC title）、CSV 欄位、群組 colspan；既有 focus／群組／搜尋／比較／摘要共用 statusFilteredRows；兩 locale 補 3 個 key。
- 第一次 browser 測試因 zh-TW 標籤、status 快照計數與排序欄數 8→9 失敗，改語言無關定位與預期欄數。
- 驗證：unit 346/346、typecheck 0、build 成功、14 個 browser 測試 14/14。
- 部署：無（隔離 worktree）。

R157 ✅ 心跳格單筆監察器 — commit `29a3c23`：
- 規劃：免費模型替代（Kimi 仍受限）；重用已載入 heartbeats，無 API／DB 異動。
- 新增 `utils/heartbeat-inspector.ts`；詳情頁 50 格改 `<button>`（保留 `.heartbeat-bar`／title、補 aria-label、ring 選中），點格顯示 UTC／狀態／ping／msg／checkCode／斷言標記與「在重要事件中顯示」（帶 checkCode 填入事件搜尋）；兩 locale 補 3 個 key。
- 第一次 browser 測試因心跳非同步載入抓到 "No data" 空格，改等待 `title^=20` 的有效格。
- 驗證：unit 344/344、typecheck 0、build 成功、12 個 browser 測試 12/12。
- 部署：無（隔離 worktree）。

R156 ✅ 報表搜尋即時化（本地篩選）— commit `281747f`：
- 規劃：免費模型替代（Kimi 仍受限）；移除每鍵 monitors＋uptime-batch 請求，改本地 AND 关键词篩選。
- 新增 `utils/report-search.ts`；`pages/reports.vue`：input 300ms debounce、`searchedRows` 置於 focus／分群／排序／摘要／CSV 之前、n/total 顯示、onUnmounted 清 timer；兩 locale 補 1 個 key。
- 第一次 12 個 browser 測試有 3 項因共用 runtime 503「Runtime not ready」失敗（非程式），重跑 12/12 全綠。
- 驗證：unit 342/342、typecheck 0、build 成功、12 個 browser 測試 12/12。
- 部署：無（隔離 worktree）。

R155 ✅ 報表焦點篩選 — commit `abc6240`：
- 規劃：免費模型替代（Kimi 仍受限）；純前端、零新 API／DB，與排序／分群／比較／CSV 疊加。
- `utils/report-sort.ts` 加 `filterReportRows`／`reportFocusCounts`；`pages/reports.vue` 加焦點 chips（aria-pressed、各類計數）、可點摘要徽章、單一 `focusedRows` 供分群／排序／CSV 共用、空結果清除焦點；兩 locale 補 3 個 key。
- 第一次 browser 測試非同步等待用全域 `waitForFunction` 超時，改為 scope 到列數輪詢，並移除 debug log。
- 驗證：unit 340/340、typecheck 0、build 成功、10 個 browser 測試 10/10。
- 部署：無（隔離 worktree）。

R154 ✅ 停機事件與 MTTR 摘要 — commit `148f700`：
- 規劃：免費模型替代（Kimi 仍受限）；純前端重用已載入 heartbeats，無 API／DB 異動。
- 新增 `utils/outage-episodes.ts`（連續 DOWN 合併、歷時、MTTR、最近 3 筆＋UTC 格式）與 unit；詳情頁心跳卡下加事件 badges／小表；事件表補 aria-label 避免與新表混淆；兩 locale 補 8 個 key。
- 第一次 unit 期望保留最新 checkCode，util 改為每次 DOWN 更新；整合測試因新表改變全域 table 計數，事件表加 aria-label 並限定 selector。
- 驗證：unit 338/338、typecheck 0、build 成功、9 個 browser 測試 9/9。
- 部署：無（隔離 worktree）。

R153 ✅ 回應時間分位數與離群標註 — commit `8e56ba4`：
- 規劃：免費模型替代（Kimi 仍受限）；純前端重用 ping-series，無 API／DB 異動。
- 新增 `utils/latency-percentiles.ts`（nearest-rank p50/p95/p99、min/max、slow/down 桶、總檢查數）；詳情頁圖卡加分布摘要 chips，離群點琥珀、DOWN 點紅；兩 locale 補 6 個 key。
- 第一次 unit 把 `ping:null` 轉成 0 納入分位，改明確排除 null/undefined；browser 測試因 zh-TW 標籤、ping-series 非同步、樣本不足使 p95=max 無離群點，改語言無關比對、waitFor 與 20 筆樣本。
- 驗證：unit 335/335、typecheck 0、build 成功、8 個 browser 測試 8/8。
- 部署：無（隔離 worktree）。

R152 ✅ 心跳列即時摘要 — commit `1900b35`：
- 規劃：免費模型替代（Kimi 仍受限）；純前端重用已載入 heartbeats，無新 API／DB。
- 新增 `utils/heartbeat-window-summary.ts` 與 unit；詳情頁心跳條下加 UP/DOWN/維護/uptime/連續正常/最長中斷/UTC 時段摘要；兩 locale 補 2 個 key。
- 第一次 unit 因尾端 padding null 中斷 streak、window 起訖反向失敗，改為略過尾端 null 並用 min/max 時間；完整 unit 曾有 visual-diff 截圖 flaky，重跑全綠。
- 驗證：unit 333/333、typecheck 0、build 成功、8 個 browser 測試 8/8。
- 部署：無（隔離 worktree）。

R151 ✅ 監測清單密度與最後檢查可讀性 — commit `be56c52`：
- 規劃：免費模型替代（Kimi 仍受限）；純前端＋localStorage，無 API／DB 異動。
- 新增 `utils/monitor-list-density.ts`（relativeAge／uptimeTone）；`pages/monitors/index.vue` 加 Compact/Comfortable 鈕（aria-label、持久化、onMounted 讀取避免 hydration）、緊湊模式隱 URL/型別、uptime 色階、最後檢查相對時間（30 秒更新、UTC title）與 checkCode；兩 locale 補 2 個 key。
- 第一次 browser 測試因 list DTO 的 heartbeats 來自 monitor_states 而非 heartbeats 表，改建立 MonitorState；reload 後 hydraulic 時序改 waitForFunction。
- 驗證：unit 331/331、typecheck 0、build 成功、7 個 browser 測試 7/7。
- 部署：無（隔離 worktree）。

R150 ✅ 報表依群組分群與小計 — commit `8cb4cd7`：
- 規劃：免費模型替代（Kimi 仍受限）；重用 `useMonitorGroups`、`/api/v1/monitors?groupId`，無新 API／DB。
- `utils/report-sort.ts` 加 `groupReportRows`；`pages/reports.vue` 加群組下拉（所有群組／未分組／各群）、可折疊群組標頭與小計（筆數／平均／總停機）、CSV Group 欄；兩 locale 補 1 個 key。
- 第一次 browser 測試用 `parent` 指派群組無效（改 `POST /api/v1/groups/move`），群組名從 `pathOf` 取不到（改從 `groupFlat` 查）；reports-browser 因新增群組列更新 selector 為 `tr.hover-row`。
- 驗證：unit 329/329、typecheck 0、build 成功、6 個相關 browser 測試全綠。
- 部署：無（隔離 worktree）。

R149 ✅ 報表雙時段比較（Compare with + Δ）— commit `671d18d`：
- 規劃：免費模型替代（Kimi 仍受限）；重用 `uptime-batch`，無新 API／DB。
- `utils/report-sort.ts` 新增 delta／trend／色階；`pages/reports.vue` 加 Compare with 下拉（排除當前時段）、並列第二時段 uptime、有號 Δ 可排序欄、改善/惡化摘要，CSV 啟用時增兩欄；兩 locale 補 6 個 key。
- 第一次 browser 測試因新增舊心跳使 below-99% 與 delta 數值改變（2、-33.33）、摘要標籤為 zh-TW，改為實際值與語言無關比對。
- 驗證：unit 328/328、typecheck 0、build 成功、5 個 browser 測試 5/5。
- 部署：無（隔離 worktree）。

R148 ✅ Dashboard 重要事件 triage — commit `1708795`：
- 規劃：免費模型替代（Kimi 仍受限）；重用 R147 的 `utils/heartbeat-events.ts`，零新 API／DB。
- `pages/dashboard/index.vue`：事件 `<details>` 加 Down／Maintenance／最近異常摘要、狀態下拉、關鍵字搜尋、n/25 計數、專用空狀態；表格改渲染篩選結果；兩 locale 補 1 個 key。
- 第一次 typecheck 因 `beat.monitorId` 為 unknown 失敗（改 `Number(...)`）；第一次 browser 測試因 zh-TW 標題 translated 且 details 預設收合失敗（改用 aria-label 定位並先點 summary）。
- 驗證：unit 326/326、typecheck 0、build 成功、5 個相關 browser 測試 5/5。
- 部署：無（隔離 worktree）。

R147 ✅ 重要事件搜尋與摘要 — commit `8635953`：
- 規劃：免費模型替代（Kimi 仍受限）；純前端、重用已載入心跳，無新 API。
- 新增 `utils/heartbeat-events.ts`（狀態/關鍵字篩選、DOWN/ maintenance/最近 DOWN 摘要，UTC 固定格式）；詳情頁事件面板加狀態下拉、關鍵字輸入、摘要 badge、專用空狀態與篩選後分頁；兩 locale 補 7 個 key。
- 第一次 typecheck 因 `time` 型別 `string|Date` 傳給 `formatDateTime(string)` 失敗，改為 `any`；第一次 browser 測試因 zh-TW 既有譯名（離線/維護）不符英文regex，改為語言無關的數字比對。
- 驗證：unit 326/326、typecheck 0、build 成功、4 個 browser 測試 4/4。
- 部署：無（隔離 worktree）。

R146 ✅ 熱圖點日鑽取心跳 — commit `1761717`：
- 規劃：免費模型替代（Kimi 仍受限），重用既有 `/heartbeats?from&to`，無新 API／DB。
- `UptimeHistory.vue`：每日格子改 button、emit `day-selected`、selectedDate ring、空白格不可點、Hydration-safe title；詳情頁以 UTC 當日區間取 200 筆心跳，DOWN 優先的表格、錯誤/空狀態、關閉鈕與上限註記；兩 locale 補 4 個 key。
- `tests/uptime-history-drilldown.integration.test.ts`：點當日格看到 Check failed／CONNECTION_REFUSED／09:00:00、選取樣式、關閉；第一次 typecheck 因 emit payload 型別缺少 optional uptime 失敗，改為選用後 0。
- 驗證：unit 324/324、typecheck 0、build 成功、3 個 browser 測試 3/3。
- 部署：無（隔離 worktree）。

R145 ✅ 監測詳情 90 天可用性熱圖 — commit `3f908d7`：
- 規劃：免費模型替代（Kimi 仍受限）；重用既有 `/uptime?history=true&historyDays=90` 與未使用的 `UptimeHistory.vue`。
- `pages/monitors/[id]/index.vue`：uptime fetch 改帶 history，映射每日 `{date,uptime,incidents}`；`components/monitor/UptimeHistory.vue`：色階對齊 R144（99/95/90）、日期 title 固定 `YYYY-MM-DD` 避免 hydration，窄螢可橫向捲動；`locales/*` 補 7/30/60/90 days。
- `tests/uptime-history-browser.integration.test.ts`：90 格、壞日紅色、Summary、無 pageerror。第一次因等待通用 `[title^=20]` 抓到額外元素、且用 hasText 比對 title 失敗，改 scope 到 `.uptime-history` 並用 title 選擇器後 1/1 pass。
- 驗證：typecheck 0、build 成功、新 browser 1/1。
- 部署：無（隔離 worktree）。

R144 ✅ 可用性報表可排序＋SLA 色階總覽 — commit `139c34f`：
- 規劃：Kimi K3 / K3.1 Pro 因 Models credits 不足無法啟動，`opencode-go/kimi-k3` 又遇 5 小時用量上限；改用免費 `opencode/hy4-flash-free` 子代理做唯讀規劃，仍維持「先規劃、後實作」。
- `utils/report-sort.ts`：pure 排序（null 視為最差）、總覽統計、與 `CommonUptime` 一致的色階函式；`pages/reports.vue` 讓欄頭可點排序（aria-sort）、uptime 顯示色階與細進度條、表上方總覽（筆數／平均／低於 99%／總停機分）、CSV 依畫面順序輸出；`locales/en.json`、`locales/zh-TW.json` 補 4 個 key。
- 驗證：排序 unit 4/4、typecheck 0、build 成功、reports browser 1/1（預設 worst-first、點欄頭反轉、總覽、CSV 順序一致）。
- 部署：無（隔離 worktree，未經授權不合併主線）。

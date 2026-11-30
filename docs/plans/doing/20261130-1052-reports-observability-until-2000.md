# 報表與可觀測性第二階段迭代（直到 2026-11-30 20:00 CST）

**截止時間：2026-11-30 20:00 CST** — 使用者 2026-11-30 10:4x 指示「持續優化迭代到晚上 8pm」。
**起始時間：2026-11-30 10:52 CST。**

## 邊界

- 工作目錄：`/home/mark/.local/share/opencode/worktree/c3c48f/uptime-reports-ux-2`（branch `iterate/uptime-reports-ux-2`，由 mainline `f4e97ec` 切出）。
- 第一階段 R144–R202 已由 merge `129e039`＋`f4e97ec` 合併並推送；lab rev831 Healthy/Synced，兩域 200，JS chunk 含全部變更。
- 主線有另一條 session 從 09:48 起持續迭代並部署（plan `20261130-0948-monitoring-ops-until-2000.md`）；不碰它正在改的檔案，共用工作樹不 stash／reset／clean／切分支。
- 每輪：Kimi K3.1 Pro 唯讀規劃 → Hy4 實作 → typecheck／unit／build／browser 整合 → commit → 紀錄 → 看時間。
- 部署：不自行與另一條 session 搶 chart；合併主線後由既有部署流程帶出。artifact 私用 `ARTIFACT_OUTPUT_DIR`。

## 迭代紀錄

R203 ✅ 熱圖單日心跳載入失敗可重試 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 鑽取失敗時在 alert 旁提供 Retry，以 selectedDay 重呼 onDaySelected，沿用 request id／AbortController。
- browser 攔截首次 500、重試成功，驗證錯誤消失、UTC 日期不變；換日／關閉的晚到回應回歸。
- 驗證：unit 383/383、typecheck 0、build 成功、32 個 browser 測試 32/32。
- 部署：隔離 worktree 未合併；由主線既有部署流程帶出。

R204 ✅ 空結果停用 CSV 匯出 — Kimi K3.1 Pro 規劃／Hy4 實作：
- exportCsv 早退與按鈕 disabled 統一改依 allDisplayRows.length，保留跨頁全量匯出。
- 並行 build 曾因共用 node_modules/.cache/nuxt 與主線 session 撞車，改為 worktree 私有 .cache；budget 測試配合空結果停用 CSV 先 Reset 再匯出。
- 驗證：unit 383/383、typecheck 0、build 成功、32 個 browser 測試 32/32。
- 部署：隔離 worktree 未合併。

R205 ✅ 空群組空態可復原 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 無列且 group≠all 時走篩選空態（附 Reset），Reset 只把 group 設回 all；真正無監測與錯誤態不變。
- browser 建立空群組驗證空態文案、Reset 後表格與 URL 清理。
- 驗證：unit 383/383、typecheck 0、build 成功、33 個 browser 測試 33/33。
- 部署：隔離 worktree 未合併。

R206 ✅ 關閉比較後重設隱形 Δ 排序 — Kimi K3.1 Pro 規劃／Hy4 實作：
- normalizeComparison 在無比較時把 uptimeDelta／compareUptimeValue／pingDelta 還原為 uptimeValue/asc；初次正規化移到 sort refs 初始化後避免 TDZ。
- browser 覆蓋互動關閉、無效分享 URL；驗證 sort/dir 清除、Uptime ascending、列與 CSV 回預設序。
- 驗證：unit 383/383、typecheck 0、build 成功、34 個 browser 測試 34/34。
- 部署：隔離 worktree 未合併。

R207 ✅ 單日心跳篩選空態一鍵復原 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 在 dayBeats 的無符合結果空態加入 Reset filters，呼叫 resetDayFilters()；UTC 日期與已載資料不變、不重新請求。
- browser 改由空態點 Reset，驗證 all／搜尋清空、原心跳列與筆數恢復。
- 驗證：unit 383/383、typecheck 0、build 成功、34 個 browser 測試 34/34。
- 部署：隔離 worktree 未合併。

R208 ✅ Dashboard 重要事件空態一鍵復原 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 僅在篩選後空態加入既有 Reset filters，resetEventFilters() 設 eventFilter=all／eventQuery=''；真正無事件空態、摘要與請求不變。
- browser 以 no-such-code 後點 Reset，驗證下拉／搜尋清空、3 列恢復。
- 驗證：unit 383/383、typecheck 0、build 成功、35 個 browser 測試 35/35。
- 部署：隔離 worktree 未合併。

R209 ✅ 詳情事件篩選空態一鍵復原 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 監測詳情重要事件的篩選空態加入 Reset filters，resetEventFilters() 設 all／清空搜尋；真正無事件空態與摘要不變。
- browser 點 Reset 後驗證兩欄清空、3 列恢復。
- 驗證：unit 383/383、typecheck 0、build 成功、35 個 browser 測試 35/35。
- 部署：隔離 worktree 未合併。

R210 ✅ 回應圖重試與競態修正 — Kimi K3.1 Pro 規劃／Hy4 實作：
- loadPingSeries 加 loading／error／seq＋AbortController，切時段與離頁作廢舊請求；alert＋Retry；chartPoints 只用 pingSeries，不再 fallback 心跳。
- browser 驗 7d 500→Retry 出圖、30d 慢回應→1y 不被覆蓋。
- 驗證：unit 383/383、typecheck 0、build 成功、36 個 browser 測試 36/36。
- 部署：隔離 worktree 未合併。

R211 ✅ Refresh 保留報表快照 — Kimi K3.1 Pro 規劃／Hy4 實作：
- loading 進度維持獨立 v-if；三個空態加 !loading，讓 Refresh 時續顯表格／摘要；條件切換仍清列。
- browser 延遲 uptime-batch，驗證 Refresh 中舊列／摘要／原時間與進度並存，完成後才更新時間。
- 驗證：unit 383/383、typecheck 0、build 成功、37 個 browser 測試 37/37。
- 部署：隔離 worktree 未合併。

R212 ✅ 舊心跳分頁失敗可見、可重試 — Kimi K3.1 Pro 規劃／Hy4 實作：
- loadMoreHistory 加 historyError，失敗顯示 alert＋Retry，成功才附加去重資料並更新 cursor；保留既有列與篩選。
- browser 攔截 cursor 首次 500，重試後驗證舊事件僅加入一次、alert 消失。
- 驗證：unit 383/383、typecheck 0、build 成功、38 個 browser 測試 38/38。
- 部署：隔離 worktree 未合併。

R213 ✅ 初始心跳失敗可重試 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 拆分 Promise.all 的心跳 loader，獨立 initialHistoryError；失敗保留詳情／熱圖，alert＋Retry，不造假空態；成功才寫 heartbeats/cursor。monitor 本體失敗仍導頁。
- browser 驗初始 500 不導頁、Retry 恢復心跳；舊分頁回歸。
- 驗證：unit 383/383、typecheck 0、build 成功、39 個 browser 測試 39/39。
- 部署：隔離 worktree 未合併。

R214 ✅ MTTR 排除進行中停機 — Kimi K3.1 Pro 規劃／Hy4 實作：
- episode 加 ongoing 標記（最新心跳仍 DOWN）；MTTR 只計已完成 episodes，UI 顯示 Ongoing 徽章；longest 維持原口徑。
- browser 比較加入進行中段前後的 MTTR；heartbeat window 測試配合非同步初始載入改為輪詢。
- 驗證：unit 384/384、typecheck 0、build 成功、40 個 browser 測試 40/40。
- 部署：隔離 worktree 未合併。

R215 ✅ 首載心跳不報假平安 — Kimi K3.1 Pro 規劃／Hy4 實作：
- loadInitialHeartbeats 加 initialHistoryLoading；停機卡／事件表在 loading 顯示 Loading…，error 只留 alert/Retry，成功才顯示資料或真空態。
- browser 驗慢載入／500 時無假空態，Retry 恢復；真正無資料仍正常。
- 驗證：unit 384/384、typecheck 0、build 成功、41 個 browser 測試 41/41。
- 部署：隔離 worktree 未合併。

R216 ✅ 熱圖失敗可重試 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 拆分 uptime 請求為 loadUptime()，獨立 uptimeLoading／uptimeError；失敗保留詳情不導頁、不假空態，alert＋Retry；monitor 本體失敗仍導頁。
- browser 驗 500→Retry 後 90 格恢復、URL 不變。
- 驗證：unit 384/384、typecheck 0、build 成功、42 個 browser 測試 42/42。
- 部署：隔離 worktree 未合併。

R217 ✅ 首載心跳未知不顯示零摘要 — Kimi K3.1 Pro 規劃／Hy4 實作：
- heartbeat window／event／outage 三組摘要加 loading/error 守衛，慢載與失敗時不顯示假 0；成功後恢復。
- browser 驗 slow／500 時三摘要不可見、無假 0，Retry 後恢復。
- 驗證：unit 384/384、typecheck 0、build 成功、42 個 browser 測試 42/42。
- 部署：隔離 worktree 未合併。

R218 ✅ Dashboard 事件失敗可重試 — Kimi K3.1 Pro 規劃／Hy4 實作：
- useFetch 取 pending/error；失敗面板外 alert＋Retry，初始無快照時不畫摘要／空態，背景刷新保留舊列。
- browser 攔截首載 500，驗證無假零／空態，Retry 後摘要恢復；既有 Reset 回歸。
- 驗證：unit 384/384、typecheck 0、build 成功、42 個 browser 測試 42/42。
- 部署：隔離 worktree 未合併。

R219 ✅ 詳情事件首載隱藏假 0 筆 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 事件工具列（狀態／搜尋／筆數）僅在心跳資料已知時顯示；Loading／alert＋Retry 不變，成功後恢復篩選與分頁。
- browser 擴充 slow／500→Retry 案例，驗證無工具列／假 0，成功後控制項與真實筆數恢復。
- 驗證：unit 384/384、typecheck 0、build 成功、42 個 browser 測試 42/42。
- 部署：隔離 worktree 未合併。

R220 ✅ Dashboard 清單失敗可重試、不報假零 — Kimi K3.1 Pro 規劃／Hy4 實作：
- alert 加 Retry（呼叫既有 refresh()）；首載 error 且無監測時隱藏 Quick Stats／總數／分頁／空態，有舊快照則保留。
- 新增 dashboard-retry browser 測試；空工作區案例因環境路由阻斷未納入，保留 True empty 行為未改。
- 驗證：unit 384/384、typecheck 0、build 成功、43 個 browser 測試 43/43。
- 部署：隔離 worktree 未合併。

R221 ✅ 心跳首載異常不再誤標 Pending — Kimi K3.1 Pro 規劃／Hy4 實作：
- 無快照時 loading 顯示 LOADING…、error 顯示 UNKNOWN，徽章與大字改中性色；PAUSED 優先，有快照／成功空資料仍是原狀態。
- browser 擴充 active 監測 slow／500→Retry，驗證無假 PENDING、失敗 UNKNOWN、重試後 DOWN。
- 驗證：unit 384/384、typecheck 0、build 成功、44 個 browser 測試 44/44。
- 部署：隔離 worktree 未合併。

R222 ✅ 檢視器以 ID 鎖定 — Kimi K3.1 Pro 規劃／Hy4 實作：
- selectedBeatId 取代索引，ring 與 inspector 依 beat.id 查找原筆；新增心跳後選框與事件搜尋不跳位。
- browser 選 DOWN 格後插入新心跳，驗證 ring 仍在原格、inspector／搜尋不變，同格可關閉。
- 驗證：unit 384/384、typecheck 0、build 成功、45 個 browser 測試 45/45。
- 部署：隔離 worktree 未合併。

R223 ✅ 無快照時隱藏報表假「0 / 0」 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 筆數 span 加 aria-label 且僅在有列時顯示；背景 Refresh 保留舊值。
- browser race 案例驗證首載／失敗時筆數不可見、Retry 後 1 / 1、Refresh 中保留、搜尋無結果仍 0 / 1。
- 驗證：unit 384/384、typecheck 0、build 成功、45 個 browser 測試 45/45。
- 部署：隔離 worktree 未合併。

R224 ✅ 停機事件 Checks 修正 — Kimi K3.1 Pro 規劃／Hy4 實作：
- outage episode 累計 DOWN checks，Checks 欄顯示次數，新增 Check code 欄；MTTR 不變。
- unit 驗分段／ongoing 次數，browser 驗兩段事故各 3／2 次與錯誤碼獨立欄。
- 驗證：unit 384/384、typecheck 0、build 成功、45 個 browser 測試 45/45。
- 部署：隔離 worktree 未合併。

R225 ✅ 統計卡鍵盤篩選 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 六張統計卡改為 button，補 aria-pressed 與 w-full text-left；沿用 filterByStatus 切換。
- 新增 dashboard-a11y browser 測試：Enter／Space 篩選、aria-pressed 與清單、再按還原。
- 驗證：unit 384/384、typecheck 0、build 成功、46 個 browser 測試 46/46。
- 部署：隔離 worktree 未合併。

R226 ✅ 熱圖選日可及性 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 日期鈕 aria-label 重用 getDayTitle() 並接續 View heartbeats／Selected，綁 aria-pressed；補 Selected 雙語 key。
- browser 以 Enter 開啟鑽取、驗證可及名稱含數值與 pressed=true，關閉面板後復原。
- 驗證：unit 384/384、typecheck 0、build 成功、47 個 browser 測試 47/47。
- 部署：隔離 worktree 未合併。

R227 ✅ 詳情回應圖時段同步 URL — Kimi K3.1 Pro 規劃／Hy4 實作：
- 新增 selectChartPeriod() 供四個時段鈕共用，router.replace 保留 from 等 query，24h 移除 period；沿用 chart watch 與競態保護。
- browser 驗 1y→7d 後 URL／reload／ping-series、from 保留，24h 清除 period，非法值回退。
- 驗證：unit 384/384、typecheck 0、build 成功、47 個 browser 測試 47/47。
- 部署：隔離 worktree 未合併。

R228 ✅ 熱圖選日可分享、重載復原 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 嚴格驗證 day=YYYY-MM-DD；選日／關閉 router.replace 寫入／移除 day，保留 from／period；首載自動鑽取有效日，非法日不請求。
- browser 驗 reload 還原心跳與選取態、關閉清 query、非法日無面板；競態／Retry／篩選回歸。
- 驗證：unit 384/384、typecheck 0、build 成功、48 個 browser 測試 48/48。
- 部署：隔離 worktree 未合併。

R229 ✅ 空白心跳格不再占用 Tab／讀屏 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 空格加 disabled／aria-hidden／tabindex=-1 與中性游標；有效格維持 ID 選取與 inspector。
- browser 驗 48 空格停用且隱藏、Shift+Tab 一步離開心跳列，inspector 回歸。
- 驗證：unit 384/384、typecheck 0、build 成功、49 個 browser 測試 49/49。
- 部署：隔離 worktree 未合併。

R230 ✅ 報表分頁可及性 — Kimi K3.1 Pro 規劃／Hy4 實作：
- Pagination 元件補雙語 aria-label：頁碼框與首／前／次／末頁鈕。
- browser 以 role/name 定位、Enter 換頁，驗頁碼、列數與邊界停用。
- 驗證：unit 384/384、typecheck 0、build 成功、49 個 browser 測試 49/49。
- 部署：隔離 worktree 未合併。

R231 ✅ 報表／詳情時段鈕補上選取態語義 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 兩處時段按鈕補 type="button" 與 aria-pressed，綁 period／chartPeriod。
- browser 驗預設僅一顆 pressed、Enter 切換後 states 互換、reload 還原，原 URL／API 斷言沿用。
- 驗證：unit 384/384、typecheck 0、build 成功、49 個 browser 測試 49/49。
- 部署：隔離 worktree 未合併。

R232 ✅ 比較欄選項隨模式顯示 — Kimi K3.1 Pro 規劃／Hy4 實作：
- Columns 選單僅在 comparePeriod≠none 顯示 Change／Response change；URL／CSV／正規化不變。
- browser 驗預設隱藏、選 24h 後可見並更新表頭／URL、切回 None 再隱藏，lone-compare 回歸。
- 驗證：unit 384/384、typecheck 0、build 成功、50 個 browser 測試 50/50。
- 部署：隔離 worktree 未合併。

R233 ✅ 群組報表一鍵全收合／全展開 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 表上方加雙語 Collapse/Expand all groups，依現有 groupedRows keys 重建／清空 collapsedGroups；群組鈕補 aria-expanded。
- browser 驗收合僅留摘要、展開還原、ARIA 狀態與排序／CSV 回歸。
- 驗證：unit 384/384、typecheck 0、build 成功、50 個 browser 測試 50/50。
- 部署：隔離 worktree 未合併。

R234 ✅ 熱圖方向鍵導覽 — Kimi K3.1 Pro 規劃／Hy4 實作：
- roving tabindex 留單一停點；←→ 移日、↑↓ 移週只移焦點，Enter 才鑽取；邊界 clamp。
- browser 驗四向、單停點、UTC 鑽取與回歸。初始 watch 曾在 calendarDays 定義前觸發 TDZ，已移至其後。
- 驗證：unit 384/384、typecheck 0、build 成功、51 個 browser 測試 51/51。
- 部署：隔離 worktree 未合併。

R235 ✅ 報表篩選結果即時播報 — Kimi K3.1 Pro 規劃／Hy4 實作：
- Report rows count 加 role=status／aria-live=polite／aria-atomic=true；沿用 debounce，不新增視覺元素。
- browser 驗 2/3、1/3、0/3、3/3 與無額外請求；Copy link 測試改為依文字定位 status，避免與筆數播報衝突。
- 驗證：unit 384/384、typecheck 0、build 成功、51 個 browser 測試 51/51。
- 部署：隔離 worktree 未合併。

R236 ✅ 心跳方向鍵導覽 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 以 ID 作 key、roving tabindex 留單停點；←→／Home／End 跳有效格，Enter／Space 開關 inspector，補 aria-pressed。
- browser 驗停點、四鍵與邊界、空格、開關與即時更新；首次模板改動未成功寫入，重建後補上。
- 驗證：unit 384/384、typecheck 0、build 成功、52 個 browser 測試 52/52。
- 部署：隔離 worktree 未合併。

R237 ✅ 熱圖鑽取 Esc 關閉與焦點復原 — Kimi K3.1 Pro 規劃／Hy4 實作：
- Close 鈕補 type／aria-label；selectedDay 時 document 攔截 Esc（SELECT 除外），closeDay 後聚焦原 UTC 日並維持單一 roving tab stop。
- browser 驗從搜尋欄／日期格按 Esc 與點 Close 皆關閉、query 清除、原日聚焦；分享／方向鍵／Retry 回歸。
- 驗證：unit 384/384、typecheck 0、build 成功、53 個 browser 測試 53/53。
- 部署：隔離 worktree 未合併。

R238 ✅ 報表換頁自動回到表格頂端 — Kimi K3.1 Pro 規劃／Hy4 實作：
- Report table viewport 加 ref，watch(reportPage) 於 nextTick 後設 scrollTop=0；保留橫向位置與 URL／CSV 行為。
- browser 201 筆案例：首頁捲到底→Next，驗證列數／目標列與 viewport 回頂。
- 驗證：unit 384/384、typecheck 0、build 成功、53 個 browser 測試 53/53。
- 部署：隔離 worktree 未合併。

R239 ✅ 換頁頁碼播報 — Kimi K3.1 Pro 規劃／Hy4 實作：
- pagination 旁加 sr-only role=status，播報目前／總頁數；共用元件／URL／CSV 不變。
- browser 201 筆案例驗按鈕／輸入／reload、列數、scrollTop=0 與頁碼播報。
- 驗證：unit 384/384、typecheck 0、build 成功、53 個 browser 測試 53/53。
- 部署：隔離 worktree 未合併。

R240 ✅ 心跳檢視器 Close／Esc — Kimi K3.1 Pro 規劃／Hy4 實作：
- inspector 加 Close 鈕；關閉清 selectedBeatId 並聚焦原格；Esc listener 以日詳情優先、SELECT 除外。
- 修正在 keydown 手動 toggle 與原生 click 雙觸發導致 Enter 失效，改由原生按鈕Activation處理。
- browser 驗 Close／Esc 關閉與焦點回復，日詳情 Esc 回歸。
- 驗證：unit 384/384、typecheck 0、build 成功、54 個 browser 測試 54/54。
- 部署：隔離 worktree 未合併。

R241 ✅ 重要事件補 Check code — Kimi K3.1 Pro 規劃／Hy4 實作：
- 重要事件表加 Check code 欄（無碼顯示 —），loading／empty colspan 改 5。
- browser 驗五欄、錯誤碼、無碼 —、Reset 恢復；舊分頁測試改查 Check code 欄避免重複計數。
- 驗證：unit 384/384、typecheck 0、build 成功、54 個 browser 測試 54/54。
- 部署：隔離 worktree 未合併。

R242 ✅ 熱圖摘要補上未知天數 — Kimi K3.1 Pro 規劃／Hy4 實作：
- summary 加 unknownDays，新增灰色 Unknown 第四卡；grid 改手機兩欄／桌面四欄。
- browser 驗 1 停機＋89 未知、四類總和 90 與點日回歸。
- 驗證：unit 384/384、typecheck 0、build 成功、54 個 browser 測試 54/54。
- 部署：隔離 worktree 未合併。

R243 ✅ 熱圖圖例補齊真實門檻 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 圖例改五色並標示 ≥99／95–99／90–95／<90／Unknown，重用既有翻譯，可換行。
- browser 驗五類圖例、90 格與摘要總和、390px 不溢出。
- 驗證：unit 384/384、typecheck 0、build 成功、54 個 browser 測試 54/54。
- 部署：隔離 worktree 未合併。

R244 ✅ CSV 鈕顯示匯出筆數 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 按鈕只在有快照時附加 allDisplayRows.length；失敗不顯示假 (0)。
- browser 201 筆案例驗 (201)、搜尋 (1)、清空/CSV 202 行與失敗無 (0)。
- 驗證：unit 384/384、typecheck 0、build 成功、54 個 browser 測試 54/54。
- 部署：隔離 worktree 未合併。

R245 ✅ 回應圖可展開明細表 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 圖下加預設收合 details，列 pingSeries 時間／狀態／回應／Checks；重用時區與 /100／ms。
- browser 以鍵盤展開，驗列數同圖點、500ms／DOWN／count，切時段同步。
- 驗證：unit 384/384、typecheck 0、build 成功、54 個 browser 測試 54/54。
- 部署：隔離 worktree 未合併。

R246 ✅ 回應明細補 Down 次數 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 回應明細表加 Down 欄（點.down），可辨同桶 UP＋DOWN 的嚴重度。
- browser 驗同桶 Checks=2／Down=1、鍵盤展開與 7d 切換。
- 驗證：unit 384/384、typecheck 0、build 成功、54 個 browser 測試 54/54（共用 DB 短暫超時，重跑全綠）。
- 部署：隔離 worktree 未合併。

R247 ✅ 回應桶部分停機標示 — Kimi K3.1 Pro 規劃／Hy4 實作：
- 明細 Status 依 down/count 顯示 Up／Down／Some downtime（琥珀），避免 1 DOWN＋多 UP 被標全停機。
- browser 驗混合桶標示、Checks=2／Down=1；fixture 改 inactive 避免 worker 干擾。
- 驗證：unit 384/384、typecheck 0、build 成功、54 個 browser 測試 54/54。
- 部署：隔離 worktree 未合併。

**收尾（2026-11-30 20:0x CST）：** 使用者授權合併回主線。R203–R247 由 merge `3806742` 併入 `iterate/uptime-20261122`；合併前 `git merge-tree --write-tree` 乾跑無衝突，他人 WIP（`pages/monitors/index.vue`、`tests/monitor-list-density-browser.integration.test.ts`、`utils/monitor-type-meta.ts`）未動。

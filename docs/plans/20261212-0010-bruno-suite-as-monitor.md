# Bruno 測試套件改成一種監控型別（`bruno-suite`）

- 日期：2026-12-12 00:10（規劃：Fable；只產出計劃書，未改任何程式碼）
- 分支：`iterate/uptime-20261122`
- 使用者原話：「幫我重構 Bruno suites (multi-step)。應該是一個 monitor 去 trigger，可能有多個 collection。我希望使用者新增編輯的體驗能夠有一致性，都透過 monitor type 去切。」
- 同方向的前一份：`docs/plans/20261211-1845-monitor-form-modular-security-types.md`（安全掃描併入型別切換、表單模組化；區塊介面 `props { modelValue, loading, mode, configuredFields }`＋`defineExpose({ validate, serialize })`）
- ⚠️ **本計劃有資料表異動**（見 §5）：`bruno_test_suites`、`bruno_test_runs` 各加欄位；最後階段刪 `bruno_test_suites` 兩個排程欄位。
- 併行注意：另一條工作線在 `uptime-form-p3-20261211` worktree 拆 `MonitorForm.vue`（含 `BrunoSection`）。本計劃的表單區塊是**新檔**，對 `MonitorForm.vue` 的修改壓在個位數行（§6 P1 標明），實作前先確認那條線是否已合併。

---

## 1. 現況分析（已查證）

### 1.1 名詞

目前程式裡一個 `BrunoTestSuite` ＝ **一個匯入的 collection**（`collectionId`＋`name`，最多 20 個步驟，步驟原文存在 `definition.steps[].source`）。所以使用者說的「一個 monitor 觸發多個 collection」＝ **一個 monitor 對 N 個 `BrunoTestSuite`**。下文「collection」與「suite 列」指同一件事。

### 1.2 套件的生命週期

| 階段 | 現況 | 檔案 |
| --- | --- | --- |
| 建立 | `/bruno-tests/new` 四種來源（.bru 檔、ZIP、貼上、匯入 JSON）→ `POST /api/v1/bruno/tests/preview`（解析＋回 HMAC digest，不對外連線）→ `POST /api/v1/bruno/tests`（驗 digest、存 `definition`、把套件專屬 secrets 封存到 `test_secrets`）。新 secrets 只有 owner 的 session 能給。 | `pages/bruno-tests/new.vue`、`server/api/v1/bruno/tests/{preview,index}.post.ts`、`server/services/bruno/test-definition.ts` |
| 編輯 | `PUT /api/v1/bruno/tests/:id`：改名、`failFast`、`timeoutSec`（30–180）、單步原文、擷取規則、排程（只收 0／300／900／3600 秒）。 | `server/api/v1/bruno/tests/[id].put.ts`、`server/utils/bruno-test-input.ts` |
| 排程 | **不是 worker**：Nitro plugin 每 30 秒在 **API pod** 呼叫 `pollBrunoTestSchedules()`，撈 `schedule_interval_sec > 0` 且到期的列（一次 50 筆、逐筆串行），跑完把 `next_run_at` 往後推。跨 pod 重複靠 `bruno_test_run_one_running` partial unique index 擋。 | `server/plugins/05-bruno-test-scheduler.ts`、`server/services/bruno/test-scheduler.ts` |
| 執行 | `runBrunoTestSuite()`：清逾時 run（10 分鐘）、刪 90 天前報告、建 `running` 列（撞 unique → 409）、依序跑步驟（單步 10 秒、整次 30–180 秒、`failFast` 預設開）、步驟間用 `vars:post-response` 白名單擷取值串接、每步跑斷言。用的是 **API 連線池 `prisma`**，沒有 `AbortSignal`。 | `server/services/bruno/test-runner.ts`、`test-variables.ts` |
| 容量 | `withTestRunCapacity()`：行程內記憶體計數，同一使用者同時 1 個、全站 2 個、每分鐘 10 個。排程與手動共用，滿了就**靜默跳過這一輪**。 | `server/services/bruno/test-guard.ts` |
| 結果 | `bruno_test_runs`（`status`＝pass／fail／error、`summary`）＋`bruno_test_steps`（每步 status、HTTP、耗時、斷言摘要、擷取變數**名稱**）。不存 response body；敏感路徑的 actual 值省略。可匯出 JSON／CSV／HTML、兩次報告逐步比較。 | `server/services/bruno/test-report.ts`、`server/api/v1/bruno/tests/[id]/runs/**` |
| 通知 | **沒有**。`docs/BRUNO_COMPATIBILITY.md` 明寫「不進排程、不算 availability、不發通知」。排程跑失敗只有打開頁面才看得到。 | — |

### 1.3 跟 monitor 的差異

| 能力 | 套件 | monitor |
| --- | --- | --- |
| 多步驟依序執行、步驟間變數擷取 | 有 | 沒有（`bruno` 型別只跑單一 .bru，不擷取） |
| 每步斷言＋逐步報告、匯出、兩次比較、單步重跑 | 有 | 只有單次 `assertionResults` |
| 套件專屬 secrets（不放進環境） | 有 | 沒有（只吃環境變數／secrets） |
| 心跳、UP／DOWN 狀態、uptime、SLO | 沒有 | 有（`commit-result.ts`） |
| 通知（狀態變化、重送、延遲） | 沒有 | 有（`notification_outbox`） |
| 維護時段、狀態頁、群組／標籤、組合監控的子項 | 沒有 | 有 |
| 排程在 worker（lease、續租、逾時中斷、重試、優雅關機） | 沒有（API pod 的 setInterval） | 有（`server/services/monitor/worker.ts`） |
| 暫停／恢復、立即檢查、複製、備份、monitoring-as-code | 沒有 | 有 |
| 檢查間隔 | 只有 5／15／60 分鐘 | 10 秒–1 天 |

結論：套件缺的全是 monitor 現成的東西；monitor 缺的（多步、擷取、逐步報告）已經寫在 runner 裡。把套件掛到 monitor 底下，兩邊都不必重寫。

### 1.4 既有 `bruno` 型別

單一 .bru request，原文存 `monitor.body`，`checkBruno()` 執行、不跑 scripts／tests／擷取。collection 匯入（`BrunoImport.vue`＋`bruno_sources`）會把 collection 的每個 request 各建一個 monitor，並建對應的監控群組。這條路不動。

---

## 2. 目標模型

### 2.1 新型別

| 項目 | 值 |
| --- | --- |
| type id | `bruno-suite` |
| 顯示名稱 | 英文 `Bruno suite (multi-step)`、繁中「Bruno 測試套件（多步）」 |
| 下拉分組 | `http`（緊接在 `bruno` 後面） |
| 預設間隔 | 900 秒；**最小 300 秒**（API 驗證；每次檢查最多打幾十個請求，不能沿用一般型別的 10 秒下限） |
| 預設重試 | 0（worker 的重試會把整組 collection 重跑一遍） |
| 心跳 | 每次檢查一筆：全部 collection 通過＝UP，任一失敗＝DOWN；`ping`＝總耗時（毫秒，不是分數型別）；`msg`＝摘要（§4.5） |
| 詳細報告 | 仍存 `bruno_test_runs`／`bruno_test_steps`，每個 collection 一筆 run，用 `monitor_run_id` 對回那次心跳 |

### 2.2 一個 monitor 觸發多個 collection

- **依序執行**（依 `position`）。不並行：結果可預期、對目標站壓力固定、變數範圍單純、整次預算好算。
- **變數不跨 collection**：擷取值只在單一 collection 內有效（沿用現況）。要串接就放同一個 collection。
- **失敗策略**兩層：
  - collection 內：沿用各自的 `failFast`（預設開）。
  - collection 之間：monitor 設定 `onFailure`，預設 `continue`（全部跑完，報告完整）；可選 `stop`（第一個失敗就停，剩下記為 skipped）。
- **上限**：一個 monitor 最多 5 個 collection（每個仍是 20 步上限）。

### 2.3 資料怎麼連：三個方案

| 方案 | 做法 | 優點 | 缺點 |
| --- | --- | --- | --- |
| A | 只在 `monitor.body` 存 `suiteIds`（組合監控就是這樣存子項） | 不動 schema | 沒有外鍵：刪 suite 會留孤兒 id；反查「這個 suite 被誰用」要掃 JSON；兩個 monitor 共用一個 suite 會撞「同時只能一個 run」的 unique index，造成假 DOWN |
| **B（推薦）** | `bruno_test_suites` 加 `monitor_id`（可為 NULL）＋`position` | 一個 collection 只屬於一個 monitor，沒有共用衝突；刪 monitor 連 collection 與報告一起刪（跟心跳一致）；checker 一句查詢拿到有序清單；`monitor_id IS NULL` 自然就是「還沒掛到監控的 collection」 | collection 不能共用（要共用就再匯入一次）；複製 monitor 時要另外處理 |
| C | 新關聯表 `monitor_bruno_suites(monitor_id, suite_id, position)` | 可共用、有外鍵 | 多一張表；共用又回到 unique index 衝突與「改一個 collection 影響兩個監控」；目前沒有共用的需求 |

**推薦 B**。`monitor.body` 只放執行設定與寫入時的順序：

```json
{ "version": 1, "suiteIds": [12, 7], "onFailure": "continue" }
```

- 寫入（POST／PUT monitor）時，伺服器在同一個 transaction 驗證 `suiteIds`（同 workspace＋environment、未被其他 monitor 掛載、1–5 個、不重複），把這些列的 `monitor_id`／`position` 設好，並把被移除的列設回 `monitor_id = NULL`（回到未掛載，不刪資料）。
- 執行時 checker **以資料表為準**（`WHERE monitor_id = ? ORDER BY position`），`body` 只讀 `onFailure`。`body` 的 `suiteIds` 只是表單來回用的鏡像。
- `monitor.body` 不含任何 secrets（只有 id），所以 `monitorEditorDTO` 可以把這個型別加進「editor 可讀 body」的清單。

### 2.4 既有排程欄位怎麼退場

1. P1–P2：`schedule_interval_sec`／`next_run_at` 與 `05-bruno-test-scheduler.ts` 照舊運作；但**已掛到 monitor 的 suite 不再被舊排程器撈**（查詢加 `monitorId: null`），PUT 對已掛載的 suite 拒絕設定 `scheduleIntervalSec`。
2. P3：啟動時回填（§5.3）把剩下的 suite 全部轉成 monitor，然後移除排程 plugin 與 `test-scheduler.ts`，API 不再接受 `scheduleIntervalSec`。
3. P4（至少隔一個版本）：migration 刪兩個欄位。

### 2.5 既有套件怎麼遷移（P3，預設建議）

| 既有 suite | 轉成 |
| --- | --- |
| 有排程（`schedule_interval_sec > 0`） | `bruno-suite` monitor：名稱＝suite 名稱、間隔＝原間隔、`active = true`、`userId = created_by`、重試 0 |
| 手動（沒有排程） | `bruno-suite` monitor：`active = false`（暫停）。暫停的 monitor 按「立即檢查」本來就會走一次性試跑（`check-now.post.ts` → `trialMonitor`），所以手動執行的用法還在，報告照存 |

轉完之後就沒有「不屬於任何 monitor 的套件」這個概念，只剩使用者把 collection 從 monitor 移除後留下的未掛載列（表單的「加入既有 collection」可以再選回來）。

⚠️ 行為改變：原本排程失敗不發通知；轉成 monitor 後，**工作區的預設通知頻道會開始收到 DOWN**。這是使用者要的方向，但要在更新說明寫清楚（見 §7 待決 Q3）。

---

## 3. UX

### 3.1 新增／編輯入口

- 新增：`/monitors/add?type=bruno-suite`；編輯：`/monitors/:id/edit`。型別下拉 `HTTP` 群組裡，`Bruno (.bru request)` 下面多一項「Bruno 測試套件（多步）」。
- `/monitors` 的「建立」選單加一項「Bruno 測試套件」→ `/monitors/add?type=bruno-suite`；「進階工具」裡的「Bruno suites (multi-step) → /bruno-tests」**移除**（P3）。

### 3.2 表單區塊 `BrunoSuiteSection.vue`

```
┌ Bruno 測試套件 ─────────────────────────────────────────┐
│ 依序執行下列 collection；任何一個失敗，這個監控就是 DOWN。      │
│                                                        │
│ 1 ⠿ Login flow        3 步驟 · 逾時 180 秒   [編輯步驟] [移除] │
│ 2 ⠿ Checkout          7 步驟 · 逾時 120 秒   [編輯步驟] [移除] │
│                                                        │
│ [＋ 匯入 collection]  [＋ 加入既有 collection ▾]             │
│                                                        │
│ collection 失敗時： (•) 繼續跑完其餘  ( ) 停止後面的          │
└────────────────────────────────────────────────────────┘
```

- **排序**：上下按鈕＋拖曳（鍵盤可操作；`data-testid="bruno-suite-row"`、`bruno-suite-move-up/down`）。
- **匯入 collection**：開對話框，內容就是現在 `/bruno-tests/new` 的四種來源＋預覽（把那頁的表單抽成 `components/bruno/SuiteImportPanel.vue` 共用）。按「建立」呼叫既有 `preview` → `POST /api/v1/bruno/tests`，成功後把新 suite 加到清單尾端。此時 suite 已存在但尚未掛載，等 monitor 存檔才掛上。
- **加入既有 collection**：下拉列出同環境、`monitor_id IS NULL` 的 suite。
- **編輯步驟**：P1 先開新分頁到 `/bruno-tests/:id`（那頁已經有共用的 `BrunoRequestEditor`、擷取規則、單步重跑）；P2 評估改成表單內的抽屜。
- **環境變數**：沿用 monitor 所在環境的 variables／secrets（表單上方既有的「環境變數」對話框可用）。
- **套件專屬 secrets**：在匯入對話框裡填（沿用現況：只有 owner 的 session 能給新值，寫入後不可讀回）。monitor 表單本身不經手 secrets。
- **不顯示**：URL、HTTP method、headers、認證、狀態碼等單一請求欄位（`showUrlField` 等集合本來就不含這個型別）。保留：名稱、間隔、重試、通知、標籤、群組、維護、描述。逾時欄位改標「整次檢查上限（秒）」，預設 110、上限 110（§4.3）。
- `validate()`：至少一個 collection、最多 5 個；`serialize(data)`：`data.body = JSON.stringify({ version: 1, suiteIds, onFailure })`。

### 3.3 `/bruno-tests` 的去留（推薦）

| 路徑 | P3 之後 |
| --- | --- |
| `/bruno-tests`（列表） | 轉址到 `/monitors?type=bruno-suite`（監控列表的型別篩選）。不再是獨立清單。 |
| `/bruno-tests/new` | 轉址到 `/monitors/add?type=bruno-suite` |
| `/bruno-tests/:id` | **保留**，定位改成「collection 的步驟編輯與報告」深層頁：頁首麵包屑改成回到所屬 monitor（未掛載時回監控列表），移除頁內的排程設定與刪除以外的重複入口。舊的報告分享連結（`?run=`）繼續有效。 |

理由：使用者要的是入口一致（都從 monitor 進），不是把逐步編輯器塞進已經兩千多行的表單。深層頁沒有選單入口，只從 monitor 的表單與詳情頁連過去。

### 3.4 監控詳情頁

`pages/monitors/[id]/index.vue` 對 `bruno-suite` 多一張卡片（新元件 `components/monitor/BrunoSuiteRuns.vue`）：

- 最新一次檢查：每個 collection 一列（狀態、通過／失敗／略過步數、耗時），展開看逐步結果（HTTP、耗時、斷言 n/m、擷取變數名稱、錯誤代碼）。逐步表格從 `pages/bruno-tests/[id].vue` 抽成 `components/bruno/RunReport.vue` 共用。
- 歷史：最近 20 次檢查，點一筆換成那次的報告；每筆有 JSON／CSV／HTML 下載（沿用既有匯出端點）。
- 心跳列（`UptimeHistory`）的訊息就是摘要；P2 讓 DOWN 的心跳可以點到對應報告（用 `run_id` 對 `monitor_run_id`）。
- 「編輯 collection」連到 `/bruno-tests/:id`。

資料來源：新端點 `GET /api/v1/monitors/:id/bruno-runs?limit=`（viewer 可讀；回傳依 `monitor_run_id` 分組的 run＋steps，格式沿用 `runReport()`）。

### 3.5 與單一 request 的 `bruno` 型別

**推薦並存，不合併。**

- 語意不同：`bruno` 是「一個請求＝一個監控」，回應時間有意義、可用回應時間門檻與延遲異常告警、collection 匯入會一次建很多個並對應群組；`bruno-suite` 是「一段流程＝一個監控」，`ping` 是整段耗時。
- 合併要搬 `bruno_sources`、匯出（`exporter.ts`、`collection-export.ts`）、群組同步（`groups.ts`）與 20 多個 bruno 測試，風險大、對使用者沒有新能力。
- 一致性靠命名與位置：下拉裡兩項相鄰——「Bruno 請求（單一 .bru）」「Bruno 測試套件（多步）」，說明文字互相指路（單一請求的說明加一句「要串多個請求請用 Bruno 測試套件」）。

---

## 4. 執行面

### 4.1 checker

新檔 `server/services/monitor/checkers/bruno-suite-checker.ts`，`checker.ts` 加 `case 'bruno-suite'`：

1. 解析 `monitor.body`（`shared/bruno-suite-monitor.ts` 的純函式 `parseBrunoSuiteConfig`，表單與伺服器共用）。
2. 用 `workerPrisma` 讀 `bruno_test_suites WHERE monitor_id = ? ORDER BY position`；0 筆 → `CONFIG_ERROR`。
3. 依序對每個 suite 呼叫重構後的 runner（§4.2），傳入剩餘預算、`signal`、`monitorRunId`（＝lease 的 `runId`；試跑時為 NULL）。
4. 彙總成 `CheckResult`：`status`、`ping`＝總耗時、`msg`（§4.5）、`code`＝`CHECK_OK`／`SUITE_FAILED`／`TIMEOUT`／`CONFIG_ERROR`。

### 4.2 重用 runner（要改的地方）

`runBrunoTestSuite()` 拆成兩層，手動 API 行為不變：

- `executeBrunoTestSuite(db, suite, options)`：核心。`options = { triggeredBy, trigger: 'manual'|'schedule'|'monitor', monitorId?, monitorRunId?, budgetMs?, signal?, onlyStepIndex? }`。不丟 h3 錯誤，回 `{ runId, status, summary, failedStep? }` 或 `{ busy: true }`。
- `runBrunoTestSuite(scope, suiteId, options)`：保留給 API，用 `prisma`、把 `busy` 轉成 409。

必改細節：

- **資料庫連線**：worker 路徑用 `workerPrisma`（連線池 3、`statement_timeout` 2 秒）。runner 現在一次 `createMany` 最多 20 列，沒問題；90 天清理的 `deleteMany` 可能超過 2 秒 → worker 路徑**不做清理**，清理留在手動路徑與 P3 的每日清理。
- **中斷**：每步的 `AbortSignal.timeout(remaining)` 改成 `AbortSignal.any([timeout, signal])`；被中斷時把 `running` 列收尾成 `error`（`summary.error = 'ABORTED'`），不要留到 10 分鐘後才被當成逾時清掉。
- **同時只能一個 run**：手動 run 正在跑時 monitor 剛好檢查到 → 最多等 3 次、每次 2 秒；還是忙就把這個 collection 記成 `SUITE_BUSY`。整次只有「忙」沒有真失敗時回 `status: 2`（PENDING），不要回 DOWN（實作時確認 `commit-result.ts` 對 status 2 不發通知）。
- **重試**：worker 的 `maxretries` 會在同一個 lease 內重跑 `checkMonitor`，同一個 `monitor_run_id` 會有多組 run 列；讀報告時取每個 suite 最新的一筆。

### 4.3 逾時與上限

| 項目 | 值 | 來源 |
| --- | --- | --- |
| worker 單次執行上限 | `WORKER_RUN_TIMEOUT_MS` 預設 120 秒（可調到 300 秒） | `runtime-config.ts` |
| `monitor.timeout` 上限 | 120 秒 | `monitor-input.ts` |
| suite 自己的 `timeoutSec` | 30–180 秒 | `bruno-test-input.ts` |
| **整次檢查預算** | `min(monitor.timeout, (WORKER_RUN_TIMEOUT_MS − 10 秒))`，此型別預設與上限 110 秒 | 新增 |
| 每個 collection 的預算 | `min(suite.timeoutSec, 整次剩餘)`；預算用完，後面的 collection 記 `TIMEOUT`，整次 DOWN | 新增 |
| 單步 | 10 秒（不變） | `test-runner.ts` |
| collection 數 | ≤ 5 | 新增 |
| 間隔 | ≥ 300 秒 | 新增（POST／PUT 驗證） |

現有 suite 上限是 180 秒，但 worker 預設 120 秒就會砍：**一個 monitor 掛多個長流程會跑不完**。表單在「各 collection 逾時總和 > 整次預算」時顯示提示（不擋存檔）。

### 4.4 併發與 worker 限制

- `withTestRunCapacity()` 是 API 行程內的計數器，**worker 路徑不用它**。改在 checker 模組放一個行程內的上限（預設同時 2 個 `bruno-suite` 檢查，環境變數 `BRUNO_SUITE_CONCURRENCY`，1–8）；超過就排隊等，等待時間算在整次預算內。
- worker 的同源上限（`WORKER_PER_ORIGIN`）靠 `monitor.url` 判斷；這個型別沒有 `url`，所以**不受同源上限保護**。靠「依序執行＋同時 2 個＋間隔 ≥ 300 秒」限制流量。
- 目的地檢查（內網／禁止位址）沿用 `executeHttpRequest` 的 guard，不需新增。
- 維護時段、暫停、lease 續租、優雅關機都由 worker 外層處理，checker 不必管。
- `GET /api/v1/nodes/runtime` 有一句寫死型別的統計 SQL（`'http','keyword','json-query','bruno','visual-diff'`），評估是否加入新型別。

### 4.5 通知與心跳訊息

`msg` 只放名稱與計數，不放回應內容、不放擷取值、不放完整網址（`commit-result.ts` 的 `msgSafe` 另外會去掉網址的 query）：

- UP：`2/2 collections passed · 10 steps · 4.2 s`
- DOWN：`1/2 collections failed · Checkout: step 3 "Create order" HTTP 500 (ASSERTIONS_FAILED)`（最多列 2 個失敗的 collection，總長 ≤ 240 字元，超過截斷）
- 逾時：`Check budget exceeded after 110 s · 1 collection not run`

通知內容走既有 `notification_outbox`（payload 帶 `name`／`status`／`ping`／`code`／`msg`），不需要新的事件類型。

---

## 5. ⚠️ 資料表異動

資料庫：PostgreSQL（Prisma）。全部是加欄位／加索引，P4 才有刪欄位。

### 5.1 P1 migration：`prisma/migrations/20261212010000_bruno_suite_monitor_link/migration.sql`

| 表 | 異動 | 說明 |
| --- | --- | --- |
| `bruno_test_suites` | `ADD COLUMN "monitor_id" INTEGER`（可為 NULL） | 所屬 monitor；NULL＝未掛載 |
| `bruno_test_suites` | `ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0` | 在 monitor 內的順序 |
| `bruno_test_suites` | 外鍵 `("monitor_id","workspace_id","environment_id") → monitors("id","workspace_id","environment_id") ON DELETE CASCADE` | 跟 `bruno_sources` 同一種複合外鍵寫法，順便保證同 workspace＋environment |
| `bruno_test_suites` | `CREATE INDEX "bruno_test_suite_monitor" ON ("monitor_id","position")` | checker 查詢 |
| `bruno_test_runs` | `ADD COLUMN "monitor_id" INTEGER`（可為 NULL，不加外鍵） | 詳情頁查詢用；列的生命週期跟著 suite 的 cascade |
| `bruno_test_runs` | `ADD COLUMN "monitor_run_id" UUID`（可為 NULL） | ＝那次檢查的 `heartbeats.run_id`；手動／試跑為 NULL |
| `bruno_test_runs` | `ADD COLUMN "trigger" VARCHAR(16) NOT NULL DEFAULT 'manual'` | `manual`／`schedule`／`monitor` |
| `bruno_test_runs` | `CREATE INDEX "bruno_test_run_monitor" ON ("monitor_id","started_at" DESC)` | 詳情頁歷史 |

- `prisma/schema.prisma`：`BrunoTestSuite` 加 `monitorId`、`position`、`monitor` 關聯；`Monitor` 加反向關聯 `brunoSuites BrunoTestSuite[]`；`BrunoTestRun` 加三個欄位。
- 鎖與重寫：可為 NULL 的新欄位與常數預設值在 PostgreSQL 只改 catalog，不重寫資料表。兩張表目前資料量小（每個 suite 90 天報告）。
- **回填**：不需要。既有列 `monitor_id = NULL`、`position = 0`、`trigger = 'manual'`（舊的排程 run 分不出來，一律當 `manual`，只影響報告上的標籤）。
- **回滾**：
  ```sql
  DROP INDEX "bruno_test_run_monitor";
  ALTER TABLE "bruno_test_runs" DROP COLUMN "trigger", DROP COLUMN "monitor_run_id", DROP COLUMN "monitor_id";
  DROP INDEX "bruno_test_suite_monitor";
  ALTER TABLE "bruno_test_suites" DROP CONSTRAINT "bruno_test_suites_monitor_fkey", DROP COLUMN "position", DROP COLUMN "monitor_id";
  ```
  回滾前先把 `type = 'bruno-suite'` 的 monitor 暫停或刪除（舊版 worker 不認得這個型別；`leases.ts` 的領取 SQL 以型別白名單過濾，不會領到，但列表會顯示「不支援」）。

### 5.2 P4 migration：`prisma/migrations/<日期>_bruno_suite_drop_schedule/migration.sql`

| 表 | 異動 |
| --- | --- |
| `bruno_test_suites` | `DROP COLUMN "schedule_interval_sec"`、`DROP COLUMN "next_run_at"` |

- 前置條件：P3 已上線至少一個版本，且 `SELECT count(*) FROM bruno_test_suites WHERE schedule_interval_sec > 0` 為 0。
- 回滾：加回兩個可為 NULL 的欄位（值救不回來；所以 P3 的回填要把原間隔寫進新 monitor 的 `interval`，那才是之後的真實來源）。

### 5.3 P3 資料回填（不是 SQL migration，是啟動時的一次性轉換）

monitor 列有 lease、`config_version`、加密欄位等初始化邏輯（`reserveMonitorId`、`initialMonitorSchedule`、`monitorDbInput`），用 SQL 手寫容易漏，所以仿照 `server/services/monitor/legacy-audit-types.ts` 的做法在啟動時跑：

- 新檔 `server/services/bruno/suite-monitor-backfill.ts`：對每個 `monitor_id IS NULL` 的 suite，在 transaction 內建一個 `bruno-suite` monitor（§2.5 的對照）、把 suite 掛上去、把 `schedule_interval_sec`／`next_run_at` 清成 NULL。
- 冪等：只處理 `monitor_id IS NULL` 的列；多個 pod 同時啟動用 `pg_advisory_xact_lock` 擋。
- 範圍限定：只轉 P3 上線當下已存在的 suite（用一個設定鍵記錄「已回填」），之後使用者從 monitor 移除的 collection 不會被再次自動建 monitor。
- 回滾：刪掉回填建立的 monitor 之前，要先把 suite 的 `monitor_id` 設回 NULL，否則 cascade 會連 collection 與報告一起刪。回填時把建立的 monitor id 記到 log 與設定鍵，供回滾使用。

---

## 6. 分階段

每階段都要過：`npm test`、`npm run typecheck`、`npx nuxi build`，再跑列出的整合測試（`node scripts/test-integration.mjs <檔>`）。

### P1 — 後端型別＋最小可用表單（Opus）

目標：能在 `/monitors/add?type=bruno-suite` 選既有 collection 建出監控，worker 排程執行、產生心跳與通知。匯入新 collection 暫時仍到 `/bruno-tests/new`。

型別登錄測試要求「可建立 ∪ 舊型別 ＝ runtime 支援」，所以型別一加進 `SCHEDULED` 就必須同時可建立、有下拉項目與圖示——後端與最小表單不能拆開交付。

受影響檔案：

| 檔案 | 動作 |
| --- | --- |
| `prisma/schema.prisma` | 改（§5.1） |
| `prisma/migrations/20261212010000_bruno_suite_monitor_link/migration.sql` | 新增 |
| `shared/monitor-types.ts` | `bruno-suite` 加進 `SCHEDULED_MONITOR_TYPES`、`CREATABLE_MONITOR_TYPES` |
| `shared/monitor-form-types.ts` | `MONITOR_FORM_TYPES` 加一項（group `http`、預設 900 秒） |
| `shared/bruno-suite-monitor.ts` | 新增：`parseBrunoSuiteConfig`、`buildBrunoSuiteBody`、`summarizeSuiteCheck`（組 `msg`）、常數（上限 5、最小間隔 300） |
| `utils/monitor-type-meta.ts` | 加 label／icon（注意：`utils/` 不可 import `shared/` 的值，見 1845 計劃書 I3-3） |
| `server/services/bruno/test-runner.ts` | 拆 `executeBrunoTestSuite`（§4.2） |
| `server/services/bruno/test-scheduler.ts` | 查詢加 `monitorId: null` |
| `server/services/monitor/checkers/bruno-suite-checker.ts` | 新增 |
| `server/services/monitor/checkers/index.ts`、`server/services/monitor/checker.ts` | 匯出＋`case 'bruno-suite'` |
| `server/utils/bruno-suite-input.ts` | 新增：`assertBrunoSuiteConfig(tx, body, scope, monitorId?)`、`syncBrunoSuiteLinks(tx, monitorId, suiteIds)`（仿 `composite-input.ts`） |
| `server/api/v1/monitors/index.post.ts`、`server/api/v1/monitors/[id].put.ts` | 型別為 `bruno-suite` 時驗證＋同步掛載、間隔 ≥ 300；型別改掉時解除掛載 |
| `server/api/v1/monitors/[id]/clone.post.ts` | 複製 `bruno-suite` 時 `suiteIds` 清空、`active = false`（不深拷 collection；見 §7 Q5） |
| `server/api/v1/bruno/tests/[id].put.ts` | 已掛載的 suite 拒絕 `scheduleIntervalSec`（409＋說明） |
| `server/api/v1/bruno/tests/index.get.ts`、`server/services/bruno/test-definition.ts`（`suiteDTO`） | 回傳 `monitorId`；列表支援 `?unattached=1` |
| `server/utils/monitor-secrets.ts` | `includeBody` 型別清單加 `bruno-suite` |
| `server/utils/monitor-trial.ts` | 試跑白名單加 `bruno-suite`（暫停時的「立即檢查」） |
| `server/utils/openapi.ts` | 型別列舉與說明 |
| `components/monitor/form/types/BrunoSuiteSection.vue` | 新增（P1 版：既有 collection 多選＋上下排序＋`onFailure`＋「匯入 collection」連到 `/bruno-tests/new`） |
| `components/monitor/form/registry.ts` | 登錄 `'bruno-suite': BrunoSuiteSection` |
| `components/monitor/MonitorForm.vue` | 預期 ≤ 10 行：型別說明文字、逾時欄位標籤與上限、此型別預設重試 0。**先確認 `uptime-form-p3-20261211` 是否已合併**，未合併就只改 registry 與新檔，這幾行留到合併後 |
| `pages/monitors/index.vue` | 建立選單加一項 |
| `locales/en.json`、`locales/zh-TW.json` | 新字串（加鍵前先確認鍵不存在） |

測試：

| 檔案 | 內容 |
| --- | --- |
| 新增 `tests/bruno-suite-monitor.test.ts` | `parseBrunoSuiteConfig`（壞 JSON、重複 id、超過 5 個、`onFailure` 預設）；`summarizeSuiteCheck`（全過／一個失敗／逾時／只有 busy；長度 ≤ 240；不含 query string） |
| 新增 `tests/bruno-suite-checker.test.ts` | 注入假的 runner 與 suite 清單：依 `position` 順序、`continue` 與 `stop`、預算用完記 TIMEOUT、busy → status 2、0 個 collection → CONFIG_ERROR |
| 新增 `tests/bruno-suite-monitor.integration.test.ts` | 建兩個 suite → `POST /monitors`（`bruno-suite`）→ 等一次排程 → 有心跳（UP、`ping` > 0）、兩筆 run 的 `monitor_run_id` ＝心跳的 `run_id`、`trigger = 'monitor'`；讓第二個 suite 斷言失敗 → DOWN＋outbox 有一筆通知；suite 已掛載再掛到別的 monitor → 400；間隔 60 → 400；刪 monitor → suite 與 run 一起消失；PUT 移除一個 suite → 該列 `monitor_id` 回 NULL；viewer 不能建 |
| 修改 `tests/monitor-type-registry.test.ts` | 只需確認通過（新型別在三處都有） |
| 修改 `tests/monitor-form-types.test.ts` | 新型別的 labelKey 在 `en.json` |
| 修改 `tests/bruno-tests.integration.test.ts` | 加一例：已掛載的 suite 設排程 → 409；其餘既有案例必須原樣通過（手動 run、單步重跑、409 併發） |
| 必跑 | `bruno-tests.integration`、`bruno.integration`、`bruno-create.integration`、`monitor-advanced-form.integration`、`dropdown-consistency-browser.integration`、`zh-tw-pages-browser.integration`、`rest-contract.integration` |

驗收：

1. `/monitors/add?type=bruno-suite` 選兩個 collection、存檔，5 分鐘內監控詳情出現心跳，訊息是摘要。
2. 把其中一個 collection 改成必敗，下一次檢查 DOWN，通知頻道收到一則，內容含失敗的 collection 與步驟名稱。
3. `/bruno-tests` 既有功能（手動執行、報告、匯出、未掛載 suite 的排程）行為不變。
4. 暫停這個監控後按「立即檢查」能跑完並留下報告。

### P2 — 表單內匯入＋詳情頁報告（Opus 做 API 與抽元件；Sonnet 可做 i18n 與樣式收尾）

| 檔案 | 動作 |
| --- | --- |
| `components/bruno/SuiteImportPanel.vue` | 新增：從 `pages/bruno-tests/new.vue` 抽出四種來源＋預覽＋建立（`data-testid` 原樣搬） |
| `pages/bruno-tests/new.vue` | 改用上面的元件（行為不變） |
| `components/monitor/form/types/BrunoSuiteSection.vue` | 「匯入 collection」改成對話框；加拖曳排序；逾時總和提示 |
| `components/bruno/RunReport.vue` | 新增：從 `pages/bruno-tests/[id].vue` 抽出逐步報告表格 |
| `pages/bruno-tests/[id].vue` | 改用 `RunReport`；頁首顯示所屬 monitor 連結 |
| `components/monitor/BrunoSuiteRuns.vue` | 新增（§3.4） |
| `pages/monitors/[id]/index.vue` | `monitor.type === 'bruno-suite'` 時顯示卡片 |
| `server/api/v1/monitors/[id]/bruno-runs.get.ts` | 新增 |
| `server/utils/openapi.ts`、`locales/*.json` | 補 |

測試：新增 `tests/bruno-suite-form-browser.integration.test.ts`（在表單內匯入兩個 collection、調順序、存檔、編輯頁順序還原、移除一個再存）；新增 `tests/bruno-suite-detail-browser.integration.test.ts`（詳情頁看到每個 collection 的逐步結果、切換歷史、下載連結可用）；`tests/bruno-suite-monitor.integration.test.ts` 加 `bruno-runs` 端點的權限與分組；必跑 `bruno-tests.integration`、`bruno-test-form.test`、`bruno-test-report.test`、`form-labels-a11y`。

驗收：全程不離開 `/monitors/*` 就能匯入、建立、看報告；`/bruno-tests/new` 與 `/bruno-tests/:id` 外觀與行為不變。

### P3 — `/bruno-tests` 退場＋既有套件遷移（Opus）

| 檔案 | 動作 |
| --- | --- |
| `server/services/bruno/suite-monitor-backfill.ts` | 新增（§5.3） |
| `server/plugins/00-database.ts` 或新 plugin | 啟動時呼叫回填（仿 `legacy-audit-types.ts` 的掛法） |
| `server/plugins/05-bruno-test-scheduler.ts`、`server/services/bruno/test-scheduler.ts` | 刪除 |
| `server/utils/bruno-test-input.ts`、`server/api/v1/bruno/tests/[id].put.ts`、`suiteDTO` | 移除 `scheduleIntervalSec` |
| `pages/bruno-tests/index.vue` | 改成轉址到 `/monitors?type=bruno-suite` |
| `pages/bruno-tests/new.vue` | 改成轉址到 `/monitors/add?type=bruno-suite` |
| `pages/bruno-tests/[id].vue` | 移除排程區塊；麵包屑回所屬 monitor |
| `pages/monitors/index.vue` | 移除進階工具的「Bruno suites (multi-step)」 |
| `layouts/default.vue` | `legacyMonitorPaths` 保留 `/bruno-tests`（深層頁仍要讓「監控」亮燈） |
| `composables/useBrunoTestExample.ts` | 「試用範例」改成建出 collection 後導到 `/monitors/add?type=bruno-suite`（或移除，見 §7 Q6） |
| `server/utils/backup.ts`、`server/services/monitoring-as-code.ts` | 決定並實作 `bruno-suite` 的匯出入（見 §7 Q4；預設：備份包含 collection，monitoring-as-code 先標示不支援此型別並回明確訊息） |
| `docs/BRUNO_COMPATIBILITY.md` | 改寫「Bruno 整合測試」一節 |

測試：新增 `tests/bruno-suite-backfill.integration.test.ts`（有排程 → active monitor、間隔相同；手動 → paused；跑兩次結果相同；回填後舊排程欄位為 NULL）；修改 `tests/bruno-tests.integration.test.ts`（刪掉排程案例，改成斷言 `scheduleIntervalSec` 被拒）；修改 `tests/zh-tw-pages-browser.integration.test.ts`、`tests/audit-security-navigation.integration.test.ts`、`tests/zh-tw-tour.integration.test.ts`（`/bruno-tests` 相關斷言改成轉址後的頁面）；`tests/rest-contract.integration.test.ts`。

驗收：升級後原本有排程的套件照原間隔繼續跑，而且有心跳；選單裡沒有獨立的 Bruno 測試入口；舊書籤 `/bruno-tests` 會到監控列表；舊報告連結仍可開。

### P4 — 清理（Sonnet）

| 檔案 | 動作 |
| --- | --- |
| `prisma/schema.prisma`、`prisma/migrations/<日期>_bruno_suite_drop_schedule/migration.sql` | 刪兩個排程欄位（§5.2） |
| `server/services/bruno/test-guard.ts` | 檢查是否只剩手動路徑使用，註解更新 |
| `locales/*.json` | 移除不再使用的 `bt*` 排程字串 |
| `package.json` | `test:bruno`／`test:bruno:integration` 腳本加入新測試檔 |

測試：全套 unit＋`npm run test:bruno:integration`。驗收：migration 在有資料的副本上可套用、可回滾。

### 模型分工摘要

| 階段 | 模型 | 理由 |
| --- | --- | --- |
| P1 | Opus | runner 重構、transaction 內的掛載同步、worker 逾時互動 |
| P2 | Opus（抽元件＋API）＋Sonnet（i18n、樣式、testid 對照） | 抽元件是機械性搬移，但詳情頁資料分組要小心 |
| P3 | Opus | 資料回填與行為改變（通知） |
| P4 | Sonnet | 刪欄位與字串清理 |

---

## 7. 風險與待決問題

### 風險

| 風險 | 對策 |
| --- | --- |
| worker 120 秒上限比 suite 的 180 秒短，多個 collection 跑不完會變成 DOWN | 整次預算 110 秒、表單提示、訊息明講「預算用完」而不是泛稱失敗（§4.3） |
| 手動 run 與排程檢查撞 unique index → 假 DOWN | 等待重試＋`SUITE_BUSY` 回 PENDING（§4.2） |
| 遷移後預設通知頻道開始收到告警 | 更新說明寫明；回填 log 列出建立的 monitor；Q3 |
| `workerPrisma` 的 2 秒 statement timeout | worker 路徑不做 90 天清理；寫入只有一個小 transaction |
| 與 `MonitorForm.vue` 拆分工作線衝突 | 新區塊是新檔＋registry 一行；`MonitorForm.vue` 的幾行等那條線合併後再改 |
| 複製 monitor 會帶著別人的 `suiteIds` | P1 就處理 `clone.post.ts`（清空並暫停） |
| 這個型別沒有 `url`，不受同源併發上限保護 | 依序執行＋同時 2 個＋間隔 ≥ 300 秒（§4.4） |
| 往 locale 加鍵覆蓋到同名舊鍵 | 加之前先查鍵不存在；新鍵用完整句子當鍵（沿用專案慣例） |
| 刪 monitor 連 collection 與報告一起刪，使用者可能沒預期 | 刪除確認文字對此型別多一句說明；Q2 |

### 待決問題（都有預設，P1 不必等回覆）

| # | 問題 | 預設建議 | 影響階段 |
| --- | --- | --- | --- |
| Q1 | collection 之間失敗時的預設：全部跑完還是遇錯即停？ | 全部跑完（`continue`），表單可改 | P1（之後改預設只動一個常數） |
| Q2 | 刪除 monitor 時，底下的 collection 要一起刪，還是留成未掛載？ | 一起刪（跟心跳、報告一致） | P1（改成保留要換外鍵行為，需在 P1 前定案；未回覆就照預設） |
| Q3 | 遷移後，原本有排程的套件建成「啟用」的 monitor（會開始發通知）還是「暫停」讓使用者自己開？ | 啟用，照原間隔 | P3 |
| Q4 | 備份／monitoring-as-code 要不要包含 collection 內容（含步驟原文，可能有寫死的憑證）？ | 備份包含（跟現有 `bruno` 型別的 body 同等級處理）；monitoring-as-code 先不支援此型別 | P3 |
| Q5 | 複製 `bruno-suite` monitor 時要不要連 collection 一起複製？ | 先不複製（複本是空的、暫停，進表單自己選） | P1 |
| Q6 | 「試用範例」按鈕要保留嗎？ | 保留，搬到表單區塊的空狀態（「用範例 collection 試試」） | P2／P3 |
| Q7 | `/bruno-tests/:id` 深層頁長期要不要併進表單（抽屜式逐步編輯）？ | 先保留深層頁；等表單拆分完成後再評估 | P2 之後 |
| Q8 | 單一請求的 `bruno` 型別要不要併進新型別？ | 不併，兩項並存、相鄰、互相指路（§3.5） | 無 |
| Q9 | 一個 monitor 的 collection 上限 5 個、最小間隔 5 分鐘是否合適？ | 照此值；都是 `shared/bruno-suite-monitor.ts` 的常數 | P1 |

---

## P1 驗證紀錄（2026-12-11，Opus 實作；worktree `uptime-bruno-suite-20261212`，分支 `iterate/bruno-suite-monitor-20261212`）

### 結果

| 項目 | 結果 |
| --- | --- |
| `npm test` | 698／698 通過（新增 `bruno-suite-monitor.test.ts` 6 例、`bruno-suite-checker.test.ts` 8 例、`monitor-form-types.test.ts` +1 例） |
| `npm run typecheck` | 0 錯 |
| `npx nuxi build` | 通過 |
| 整合（獨立測試資料庫，harness 套 migration） | 17 檔 78 例：77 過、1 個 scale 例照慣例略過；`scheduler.integration` 的「crash after actual HTTP…」在 17 檔一起跑時逾時一次，單獨重跑 13／13 通過（port-forward 中途斷線過一次，重連後重跑） |
| 新增整合 | `bruno-suite-monitor.integration.test.ts`（API 全流程：權限、間隔、跨 workspace、重複掛載 400、UP 心跳＋兩筆 run 的 `monitor_run_id`＝心跳 `run_id`、DOWN＋outbox `detail` 含 collection 與步驟、移除回未掛載、複製、暫停後立即檢查、改型別解除掛載、刪監控 cascade）；`bruno-suite-form-browser.integration.test.ts`（表單：空清單擋下、加入兩個、上移、stop、建立、編輯頁順序還原；P2 會擴充這支） |
| 修改整合 | `bruno-tests.integration.test.ts` +1 例：已掛載 suite 設排程 409、送回 0 仍可存、手動 run `trigger=manual` |
| migration 回滾 | 在獨立 `uptime_test_rollback_*` 資料庫：套全部 migration → 跑 §5.1 回滾 SQL（4 欄消失）→ 重新套用（4 欄回來）→ 刪庫。未碰 `uptime_kuma` |

### 與計劃不同處

1. **心跳 msg 原本不存 checker 文字**（`commit-result.ts` 一律寫固定的 Up／Check failed；通知 `detail` 只給 `AUDIT_`／`FLOW_`）。要達成 §2.1／§4.5 與驗收 2，改了 `commit-result.ts` 兩處：檢查碼 `SUITE_*` 時心跳 msg 存摘要（`msgSafe` 去網址 query、≤240 字）、通知 `detail` 也收 `SUITE_*`。
2. **檢查碼**改用 `SUITE_PASSED`／`SUITE_FAILED`／`SUITE_TIMEOUT`／`SUITE_BUSY`（＋`CONFIG_ERROR`），不用計劃寫的 `CHECK_OK`／`TIMEOUT`——UP 也要帶摘要，且要跟一般逾時區分。四個碼加進 `utils/check-codes.ts`＋兩份 locale。
3. **已掛載 suite 的排程**：只拒絕「設成新的非 0 值」（409）；送回既有值或 0 放行，因為 `/bruno-tests/:id` 存檔一律帶 `scheduleIntervalSec`。
4. **runner 行為修正**：`failFast=false` 時失敗步驟原本不會讓整次變 fail（overall 停在 pass），現在會；讀設定／環境丟例外時把 running 列收尾成 error（原本會卡 10 分鐘）。
5. **額外要同步的地方**：`deploy/helm/uptime-api/templates/autoscaling.yaml` 的 `$scheduledTypes`（`helm-autoscaling.test.ts` 要求與 `SCHEDULED_MONITOR_TYPES` 一致）、`tests/monitor-score.test.ts` 的型別數 16→17。
6. **MonitorForm.vue** 只改 3 行（無進階 JSON 的區塊也呼叫 `serialize`、此型別逾時預設 110 的兩處）；計劃列的「型別說明文字」「逾時欄位改標整次檢查上限」沒做，說明放在區塊內，留到表單拆分合併後。
7. **POST** 沒給 `interval`／`timeout` 時此型別預設 900／110（schema 的通用預設 60 會撞間隔下限）。

### 沒做／留給後續

- `GET /api/v1/nodes/runtime` 的佇列統計 SQL 本來就只列 5 種型別（既有漂移），沒有加。
- 備份還原／monitoring-as-code 建出的 `bruno-suite` 不會建立掛載（checker 會回 CONFIG_ERROR）——P3。
- 未在 lab／正式部署驗證；migration 由部署腳本套用。

## P2 驗證紀錄（2026-12-12，Opus 實作；worktree `uptime-bruno-p2-20261212`，分支 `iterate/bruno-suite-p2-20261212`，commit `1b80572`）

| 項目 | 結果 |
| --- | --- |
| `npm test` | 711／711 通過 |
| `npm run typecheck` | 0 錯 |
| `npx nuxi build` | 通過 |
| 整合（獨立測試資料庫） | bruno 相關 10 檔 32 例全過；`monitor-detail-layout-browser`、`monitor-form-sections-browser`、`mcp`、`scheduler`、`zh-tw-pages-browser`、`audit-security-navigation`、`rest-contract`、`form-labels-a11y`、`dropdown-consistency-browser`、`monitoring-as-code-secrets` 42 例全過 |
| 新增整合 | `bruno-suite-form-browser` 第二例（對話框「匯入 JSON」匯入兩個 collection、存檔前未掛載、逾時總和提示、拖曳排序、把手方向鍵排序＋焦點跟隨、手機寬度無橫向捲動、建立、編輯頁還原、移除一個再存→回未掛載）；`bruno-suite-detail-browser`（空狀態、區塊在「報告與發現」且排在趨勢前、兩次檢查的歷史切換、失敗的 collection 預設展開逐步結果、JSON／CSV／HTML 下載 200 且不含回應值、深層頁連回監控）；`bruno-suite-monitor` 加報告端點（viewer 可讀、依 `monitor_run_id` 分組與順序、分頁游標、跨 workspace 404、參數 400、試跑自成一組、不含擷取值） |
| 截圖 | `.data/validation-logs/bruno-suite-{form,detail}-{desktop,mobile}.png`（已逐張看過；手機版修過 collection 標題列重疊、表單列名稱被截短） |

### 與計劃不同處

1. **報告端點不是新路由**：多一支路由會讓 Nitro typed routes 觸發 TS2589（實測：加 `bruno-runs.get.ts` 後 `useAppearanceSettings.ts`／`aliyun-sms.ts` 報錯，移走即恢復；repo 內已有三處同樣的註記）。改成 `GET /api/v1/monitors/:id/audit-reports?kind=bruno&limit=1–20&before=<cursor>`，邏輯在 `server/services/bruno/monitor-runs.ts`；openapi 記在 audit-reports。
2. **試跑分組**：暫停時「立即檢查」的 run 沒有 `monitor_run_id`，以「相鄰、collection 不重複、5 分鐘內」併成一組，標「試跑」。
3. **「心跳可點到對應報告」沒做**：心跳 API（`heartbeatSummary`）不回 `run_id`，要改公開 API 形狀，留待後續。
4. 表單內「用範例 collection 試試」放在空狀態（§7 Q6），呼叫既有 preview＋建立。
5. 「編輯步驟」仍開新分頁到 `/bruno-tests/:id`（Q7 抽屜式未做）。

## P3 驗證紀錄（2026-12-12，同上 worktree，commit `ed4b7b9`）

| 項目 | 結果 |
| --- | --- |
| `npm test` | 711／711 通過 |
| `npm run typecheck` | 0 錯 |
| `npx nuxi build` | 通過 |
| 整合 | 三批 26 檔：bruno 10 檔 32 例全過；共用 10 檔 50 例 49 過、1 個 scale 例照慣例略過；`monitoring-as-code-secrets／stepper`、`workspace`（備份）、`site-compare-scheduling`、`monitor-advanced-form`、`zh-tw-tour` 15 例 14 過、`zh-tw-tour` 照慣例略過（需 `ZH_TOUR=1`） |
| 新增整合 | `bruno-suite-backfill`：中途失敗整批回滾（無新監控、無設定鍵、舊排程欄位不變、只記 log）；正常回填（有排程→啟用＋原間隔、手動→暫停 900 秒、60 秒拉到 300、建立者不在 workspace→owner、預設通知頻道、`next_check_at` 已排、body 鏡像、設定鍵記監控 id、舊排程欄位 NULL、已掛載的不動）；再跑 `already-done` 且移除後的 collection 不再自動建監控；三個並行呼叫只有一個 `done` |
| 修改整合 | `bruno-tests`（排程案例改成 `scheduleIntervalSec` 一律 400）、`bruno-suite-monitor`（排程 400；備份帶 collection 且字面值換佔位變數、還原成暫停無 collection；監控即程式碼匯出略過、plan 400、apply 不能改寫同名 bruno-suite 監控）、`site-compare-scheduling`、`monitor-advanced-form`（單一 bruno 說明改成按鈕切到套件型別）、`zh-tw-pages-browser`（`/bruno-tests`→`/zh-TW/monitors?type=bruno-suite`、新增表單套件區塊繁中）、`bruno-suite-detail-browser`（麵包屑回監控） |
| 資料庫 | 未對 lab／正式 `uptime_kuma` 下任何 SQL；schema 不變（`schedule_interval_sec`／`next_run_at` 保留，P4 才刪） |

### 回填邏輯（`server/services/bruno/suite-monitor-backfill.ts`，`runtime.ts` 啟動時呼叫）

- 對象：`monitor_id IS NULL` 的套件；只跑一次（設定鍵 `bruno_suite_monitor_backfill` 存在就跳過，內容記建立的 `{suiteId, monitorId, active, interval}` 與略過的套件）。
- 對照：`schedule_interval_sec > 0` → 啟用、間隔＝原值（< 300 拉到 300）；否則暫停、900 秒。逾時 110、重試 0；擁有者＝`created_by`（不在 workspace 改第一個 owner，都沒有就略過並記在設定鍵）；掛上 workspace 的預設且啟用的通知頻道。
- 冪等與併發：單一交易內 `pg_try_advisory_xact_lock(1420261212, 1)`，拿不到鎖回 `locked`。
- 失敗：交易整批回滾、不寫設定鍵（下次啟動重試）、`console.error` 一行，不丟出、不影響啟動。用 API 的 `prisma`（不是 2 秒 statement timeout 的 `workerPrisma`），交易上限 120 秒。

### 與計劃不同處

1. **備份**：計劃寫「備份包含（跟現有 bruno 型別的 body 同等級處理）」，但現有備份對所有型別都**不含 body**。折衷：每個 bruno-suite 監控帶 `brunoSuite: { onFailure, collections: [{ name, collectionId, failFast, timeoutSec, placeholders, files }] }`，`files` 經 `redactBrunoSource`（與單一 .bru 下載同一套）把字面值換成 `{{step_N_*}}`，不含套件 secrets 與報告；還原時建立暫停、沒有 collection 的監控，結果回 `brunoCollections.skipped` 與提示，collection 用表單的「匯入 JSON」從備份檔貼回去後補佔位值。若要「還原即可執行」需要帶原文，請使用者決定。
2. **監控即程式碼**：除了計畫／套用回 400，匯出也略過此型別（否則匯出再套用會被自己的驗證擋），並擋下「文件用同名改寫既有 bruno-suite 監控」。
3. `/monitors` 原本不讀網址的 `?type=`；加了 `useMonitorPage({ type })` 初值，讓轉址過來就帶篩選（在第一次請求前設定）。
4. `PUT /api/v1/bruno/tests/:id` 帶 `scheduleIntervalSec`（含 0）一律 400 並說明改到監控設定；P1 的 409 規則移除。
5. 單一 `bruno` 型別說明原本連到 `/bruno-tests`，改成在表單內切換到 `bruno-suite` 型別的按鈕。
6. 刪除 bruno-suite 監控的確認視窗多一句「底下的 collection 與報告會一起刪」（風險表 Q2 對策）。

### 沒做／留給後續

- P4：刪 `schedule_interval_sec`、`next_run_at` 欄位與不再使用的 `bt*` 排程字串（另行告知使用者）。
- 心跳點到對應報告（見 P2 第 3 點）；`/bruno-tests/:id` 改成表單內抽屜（Q7）。
- 未在 lab／正式部署驗證回填；部署後看啟動 log 的 `[Runtime] Converted N Bruno test suite(s)…` 一行與設定鍵內容。

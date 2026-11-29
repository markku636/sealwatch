# SealWatch 五大功能驗收摘要（2026-11-29 14:30 CST）

截止：2026-11-29 20:00 CST。以下功能均已上線，正式站 `uptime.226network.com` / `uptime.markkulab.net` 皆可操作。
最新部署：rev710 Healthy/Synced（API / worker / fixture 全 Healthy）；unit 314/314、typecheck 0。

## 1. Bruno Tests（Postman Collection Runner 對標）

- 貼上 / 檔案 / ZIP 建立 collection，preview 宣告式萃取規則，create & run，列表一鍵 Run。
- 報告：逐步時間軸、狀態色階、耗時條、**Extracted 變數名（永不顯示值）**、Copy summary / Copy link（`?run=<id>` deep-link）。
- **單步隔離重跑**（`POST /api/v1/bruno/tests/{id}/run-step`），保留原 step index，標記 `scope=step`。
- **任選 baseline 比較**兩次執行：狀態回退/修復、HTTP 變化、耗時 delta。
- 新測試表單：必填提示、重複路徑/空檔偵測、逐檔 preview、Clear；列表 skeleton、retryable error。
- 安全：只在 session editor 可建立；容量守衛（同使用者單一 run、全站 2 個、每分鐘 10 個）；報告去敏感。
- 驗證：unit 6/6、integration 5/5、正式站建立→執行→報告→CSV/HTML 下載→清理測試資料。

## 2. Browser Flows（Playwright Trace Viewer 對標）

- 四種宣告式範本（Smoke / Login / Cart & checkout / Search）、Load sample、逐步驗證（與 save-time 規則共用）、n/20 上限。
- 結果：sticky 摘要、逐步 timeline（before/action/after 語意、狀態、耗時、白話失敗原因）、失敗截圖、config version。
- **兩次 trace 比較**：Older / Newer 下拉、整體 PASS/FAIL、regression/fixed 計數、逐步 Δ ms（≥5ms）。
- **線上錄制**（R55）：按 Record online 輸入公開 http(s) 目標，server 端受控 Playwright 啟動工作階段並回傳即時截圖；點圖可選 Click／Fill／Assert visible 自動產生安全 selector 與宣告式 steps，另有 Go to URL、step 列表、「Use these steps」直接帶回編輯器。上限 2 session／60 actions／20 steps／5 分鐘 TTL，目標 URL 走 `assertPublicUrl`，不接受使用者 JS／正則。
- 結果計數 + **Copy summary**、列表搜尋（名稱/#id/狀態）、Results 按鈕 viewer 也可見（ evidence 仍由 server 依角色過濾）。
- 安全：`{{variable}}` URL 在 worker 解析後仍由 `assertPublicUrl` 做 SSRF 檢查；非 http(s) 與 malformed template 拒絕。
- 驗證：unit 25/25、正式站建立 10 秒週期 flow → flow-fail + flow-trace 兩筆 → 比較顯示 FAIL→PASS/1 fixed → 清理。

## 3. Bulk website audit（Semrush / Lighthouse CI 對標）

- 20 URL 批次、URL 驗證/去重/上限提示、worst-first 排序、best/slowest/input、URL 搜尋、等級與「only with findings」篩選。
- Findings 依 severity → category 分群、Expandable evidence、reference 連結、Copy finding / Copy report / Copy all。
- **Schedule monitor**（單列）/ **Schedule all (n)**，以既有 site-audit checker、5 分鐘間隔、minScore 60 建立監控。
- **Re-check this URL** 就地更新（新 endpoint `/api/v1/site-audit/recheck`），與單筆 audit 共用容量守衛（10/min、同時 3）；失敗 Try again 會重試該筆。
- CSV 滙出保留原欄位並補 fail/warn 與 reference；手機版 ≥32px 點擊區、篩選 full width。
- 驗證：unit 19/19、integration 5/5、正式站批次→排程→心跳→重查→清理測試監控。

## 4. As Code（Terraform Cloud / Pulumi 對標）

- JSON/YAML 範本、Upload/Format/Copy、Direct YAML 貼上（前端用既有 `yaml` 轉 JSON，後端協定不變）、行號/欄位驗證提示。
- Plan diff：create/update/unchanged/not-in-document 計數、依 monitor 分組、Before/After JSON、Copy plan。
- **reviewedSnapshot**：預覽後改文件即作廢 plan，阻止以舊 diff apply；Gilbert 式確認語。
- Apply 結果摘要 + 受影響 monitor 連結；`unmanaged` 只顯示不刪除；重複名稱在 preview 即攔下。
- **Ctrl/Cmd + Enter** 觸發 preview。
- 驗證：unit 6/6、正式站 Load current → 修改 → Preview（1 create / 33 unmanaged）→ Apply → 清理。

## 5. Security Scan（Nessus / OWASP ZAP / Snyk 對標）

- 被動/主動（verified ownership）模式、個人模式預設 passive 且 active_light 停用；公司模式需驗證 token。
- 報告：圓形風險儀表板、嚴重度分佈、findings 分群（severity/category/source/CWE/refs/fix）、Next steps、Copy summary、JSON/CSV。
- 規則庫：8 則策展規則（**NVD / OWASP / CISA KEV / GitHub Advisory**，每則有 sourceUrl）、版本/來源/**最後同步時間**顯示；搜尋/篩選/排序、批量啟停、CRUD、JSON 匯入匯出。
- **規則試算**：`POST /api/v1/security-rules/test` 本機比對（不發 request、不寫入），與掃描引擎共用 `matchRuleSignature`；不執行規則提供的正則。
- **開源資安資料庫即時整合**：「Open-source database update」可選 CISA KEV／OSV／NVD API 2.0／GitHub Advisory／OWASP Top 10，按更新鍵由 server 抓取（20 秒 timeout、12MB 上限、6 小時快取、每源最多 60 條、失敗逐源隔離）；個人免金鑰可用；付費 NVD API key／GitHub token 可選，加密存放、只寫不讀回，更新時自動帶入；上次同步時間與來源顯示在規則庫。正式站五源實测各 60 筆成功。
- 批次結果 worst-first、狀態/搜尋篩選、逐列與全部排程（每小時）；**Scan history** 兩筆比較（分數/risk/findings/新增或已解決）+ Copy/CSV。
- **與 Site Audit 互通**：批次結果可一鍵帶 URL 到 Bulk website audit，反之亦可。
- 驗證：unit 30/30、security-rules integration 2/2、個人/公司模式與來源顯示皆實測。

## 共同紀律與已知限制

- 五個功能原由子代理隔離檔案開發，主代理統一 review → build → typecheck → unit → 目標整合 → commit → 部署 → 瀏覽器驗收。
- 不新增 DB migration、不新增 secret、不對外發新請求（規則更新讀本機 catalog）、不放寬 SSRF / 角色邊界。
- 完整整合受其他 session 並行測試干擾，最近結果 122/124（1 skipped）；兩項失敗單獨重跑皆通過。
- 其他 session 的通知端點（`notifications/health`、`outbox` 搜尋）也隨共用工作樹 artifact 一併上線並驗證 200。

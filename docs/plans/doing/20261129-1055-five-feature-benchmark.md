# 五大功能市售對標與驗收標準（2026-11-29 10:55 CST）

目的：讓五個平行子代理的產出有共同驗收依據。截止 2026-11-29 20:00 CST。

## 對標來源（實際查閱）

- **Bruno Tests**：Postman Collection Runner / Newman — 順序執行、環境變數串接、每步 test 摘要、HTML 報告、可重跑、CI 配置。
- **Browser Flows**：Playwright Trace Viewer / Playwright Cloud — 動作時間軸、每一步 before/action/after 快照、失敗截圖、console/network、可分享 URL。
- **Bulk website audit**：Siteimprove / Semrush / Lighthouse CI — 批量 URL、依嚴重度排序、可篩選等級、CSV/報告匯出、問題分群。
- **As Code**：Terraform Cloud / Pulumi — plan diff（新增/變更/刪除）、確認語意、設定範本、匯出版本化。
- **Security Scan**：Nessus / OpenVAS / Snyk / OWASP ZAP —  findings 分群、CVSS/severity 排序、來源可追溯、下一步建議、批量風險排序。

## 共同差距（不是要做到全部，但要在 UI 上明顯改善）

1. **結果可讀性**：多數頁面目前是「一張表 + 原始 JSON」，缺少依嚴重度／狀態分群、摺疊明細、摘要數字與視覺層級。
2. **空狀態與錯誤狀態**：缺少「範例／下一步」引導；錯誤訊息偏工程用語。
3. **批量操作**：缺少排序、篩選、搜尋、一鍵複製摘要、worst-first 排序。
4. **來源可追溯**：Security Scan 已做 rule source；其他功能的 finding/evidence 也應清楚標示來源。
5. **就地再執行／比較**：Postman 可 rerun、Playwright 可看 trace；我們至少要做到「從結果回到 step / 重新執行」的入口。

## 每功能驗收要點

| 功能 | 必須保留 | 這輪至少改善 |
| --- | --- | --- |
| Bruno Tests | 貼上/檔案/ZIP、preview、create&run、列表 Run、JSON/CSV/HTML、萃取規則、排程 | 報告逐步時間軸／藍參與變數名、空狀態與表單驗證、重跑單步或比較兩次執行（可行時） |
| Browser Flows | 宣告式步驟、排程、trace 證據 | 步驟編輯與範本、結果逐步明細與錯誤、列表搜尋／狀態 |
| Bulk website audit | 20 URL 批次、CSV、bounded probes | URL 驗證與去重、worst-first 排序、等級篩選、findings 分群 |
| As Code | plan/apply/export、安全確認 | diff 分群與計數、範本與驗證提示、結果摘要 |
| Security Scan | 被動/主動、規則 CRUD/來源、個人/公司模式 | findings 分群與來源、規則搜尋/篩选/批量、批量結果 worst-first |

## 子代理產出驗收（陸續更新）

- **Browser Flows** ✅ 25/25 unit：新增四種宣告式範本、步驟逐項驗證（與 save-time 規則共用）、結果 time-line＋失敗截圖面板、列表搜尋／狀態；`{{variable}}` URL 在 worker 解析後仍走 SSRF 檢查，安全邊界未變。
- **As Code** ✅ 6/6 unit：plan diff 分群／Before-After JSON／Copy plan、Gilbert 式確認＋reviewedSnapshot 防止舊 diff apply、JSON/YAML 範本與行號錯誤提示、duplicate 在 preview 即攔下；`unmanaged` 僅顯示不刪除。

### 全部五個子代理完成（commit `3a18e3a`，rev656 Healthy/Synced）

- **Bruno Tests**：單步重跑端點、报告的 Extracted／Copy summary／run deep-link、表單驗證與檔案預覽、列表 skeleton；unit 307/307、bruno integration 4/4。
- **Browser Flows**：四種範本、步驟驗證共用規則、結果 time-line 與失敗截圖、列表搜尋／狀態；unit 25/25。
- **Bulk website audit**：URL 驗證去重、worst-first 排序、等級／結果篩选、findings 分群與 CSV 擴充；unit 19/19。
- **As Code**：plan diff 分群／Before-After JSON、reviewedSnapshot 防護、YAML 貼上與行號錯誤、重複名稱提前攔下；unit 6/6。
- **Security Scan**：風險儀表板／嚴重度分群／來源與建議、rule 搜尋篩選與批量啟停、表單與批次驗證；unit 30/30、security-rules integration 2/2。
- 統一驗證：build OK、typecheck 0、unit 307/307；完整整合兩輪因併發逾時／他項失敗，五功能目標整合皆綠。

### Artifact 一致性修復（rev662）

- 併行 build 讓先前 artifact 的 `.output/server/chunks/build/*.mjs` 與 `server.mjs` 不一致，
  造成 `/bruno-tests`、`/monitoring-as-code` 505/500（`ERR_MODULE_NOT_FOUND`）。
- 處理：agents 全數結束後重新單一 build→封裝 `c3de2b61…`→清掉失敗 loader 留下的空 release 目錄→
  artifact attempt 1→4 才成功（兩次 integrity mismatch/incomplete release）→app stage。
- 驗證：rev662 Healthy/Synced，API/worker/fixture 全 Healthy，五個頁面 `/bruno-tests`、`/monitoring-as-code`、
  `/browser-flows`、`/site-audit`、`/security-scan` 皆 200。

### 排程入口補齊（commit `23cc6f3`，rev668 Healthy/Synced）

- 三個排程型別（Browser flow／Website audit／Security scan）原本只能靠 API 建立，監控表單沒有入口。
- 加入下拉選項 + JSON 設定區塊（Load example 範本、JSON root 驗證、URL 自動合併進 body）。
- 驗證：選 site-audit → Load example 得 `{"minScore":60}` → 填名稱/URL → Create Monitor 成功（id 83）→
  `scheduleSupported=true`、`runtimeStatus=scheduled`、30 秒內產生 1 筆心跳 → 清理測試監控。兩域 /login 皆 200。

## 紀律

- 五個子代理各只改自己的檔案；共用檔（openapi、main.css、layouts、locales、prisma）由主代理統一動。
- 子代理不 commit、不 push、不部署、不跑 build；主代理逐一 review diff、跑 unit/typecheck/integration、commit、部署。
- 不新增 migration、不新增 secret、不對外發新請求、不放寬安全邊界。

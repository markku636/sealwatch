# SealWatch 持續迭代（直到 2026-11-29 20:00 CST）

**截止時間：2026-11-29 20:00 CST（週日晚間 8 點）** — 使用者「持續優化到晚上8pm」，起始 11:03 CST。
延續前一份 `20261128-2145-overnight-iteration.md`（R157–R172）；本檔從 **R173** 起算。

## 範圍與邊界

- 目標：`uptime-iter-20261122`（SealWatch），線上 `uptime.markkulab.net`／`uptime.226network.com`。
- 交付：沿用授權，每輪 commit + GitOps 部署（loader → migration → app，完成後驗兩域）。
- 禁區：共用工作樹有另一條 session 大量 WIP（ Bruno／browser-flow／site-audit／as-code／security-scan 的約 30 個檔），
  不 stash／reset／clean／切分支、不 commit 別人的檔、不碰共用 chart 除非必要；
  artifact 打包會帶到 WIP，部署前須確認 build／typecheck／unit 通過。
- 並行部署曾覆寫 chart values；部署前後都核對 `artifactSha` 與 release 狀態。

## 差距清單（非重疊區域：通知／告警營運）

| # | 差距 | 狀態 |
| --- | --- | --- |
| C1 | 通知 delivery log 缺少搜尋／事件篩選／摘要數字與更清楚的空狀態 | ✅ R173 |
| C2 | 失敗告警缺少「重試投遞」操作（需 bounded、僅 dead、管理員） | ✅ R174 |
| C3 | 通知通道缺少「全部測試」／健康摘要 | ✅ R175 |
| C4 | 收尾：文件／驗證／artifact 清理 | ⬜ |

## 迭代紀錄

格式：`R<n> ✅/❌ 標題 — commit／映像／驗證證據`

R173 🔵 Delivery log 可讀性 — 程式完成，待部署。
- `GET /api/v1/notifications/outbox` 新增 `search`（監控／通道名稱，大小寫不敏感）、`eventType`
  篩選與 `summary`（各狀態計數）；分頁游標維持不變。
- Settings › Notifications 加搜尋框／事件下拉／摘要 badges／引導式空狀態。
- unit 307/307、typecheck 0、build 成功（第一次與另一條 session 並行 build 撞 cache，重跑通過）。

- 整合測試抓到另一條 session 刻意允許建立 email 頻道（`5995516`）後，
  `resource-secrets.integration.test.ts` 仍預期 400；更新為預期建立成功並刪除測試頻道（非放寬功能）。
- 11:40 之後完整整合測試受並行 session 影響：Postgres `pg_stat_activity` 54/60 connections，
  `prisma migrate deploy` 回 `too many clients already`，cluster-socket 測試 hook 失敗。
  不干擾別人的行程；最近一次乾淨全量結果仍為 120 pass / 0 fail / 1 skip（07:58）。
  待並行測試結束後於 14:00 檢查點重跑。

R176 🔵 通道投遞健康 — 程式完成，待部署。
- `GET /api/v1/notifications/health`：每通道最近一次投遞狀態／錯誤碼與 24h 成功失敗計數（不回 payload）。
  Settings › Notifications 的 Channel health 區塊顯示表格；OpenAPI 補端點。
- unit 312/312、typecheck 0、build 成功。

## 檢查點 14:02 CST

- `deploy_get_status`: revision **701**, health **Healthy**, sync **Synced**；兩域 `/login` 皆 200。
- `git status --short` 為空；unit **312 pass / 0 fail**、typecheck 0。
- 完整整合在並行測試負載下 119 pass / 4 fail（cluster-socket／retention／scheduler）；
  `profile.integration.test.ts` 單獨重跑 2/2 通過，屬並行 DB 與排程抖動，不干擾別人行程。
- 最近一次乾淨全量：120 pass / 0 fail / 1 skip（07:58）。

R177 ✅ Delivery log CSV 匯出 — commit `ee31421` 後；部署 rev708。線上實測回 175 列、CSV header 正確、無 payload。
- `GET /api/v1/notifications/outbox/export`：最多 500 筆、沿用 status／search 篩選、
  CSV 公式注入防護、不回 payload／整合 URL；後台加 Export CSV 按鈕；OpenAPI 補端點。
- unit 314/314、typecheck 0、build 成功。

## 檢查點 17:02 CST

- `deploy_get_status`: revision **713**, health **Healthy**, sync **Synced**；兩域 `/login` 皆 200。
- `git status --short` 無輸出；unit **314 pass / 0 fail**、typecheck 0。
- 完整整合測試 **124 pass / 0 fail / 1 skip**（全綠）。

R178 ✅ 通道靜音開關 — commit `ca66898` 後；部署 rev716，Healthy/Synced，兩域 200。
- `/api/v1/notifications/health` 回傳 `active` 且包含已停用通道；Channel health 表加 Mute／Enable
  按鈕，走既有 `PUT /api/v1/notifications/{id}`（只改 active），完成後重載通道與健康狀態。
- unit 314/314、typecheck 0、build 成功。

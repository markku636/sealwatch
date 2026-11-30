# 安全加固與全站驗收（直到 2026-11-29 20:00 CST）

**截止：2026-11-29 20:00 CST**（使用者 11:01 更新「持續優化到晚上8pm」）。起始 11:01 CST。

## 邊界

- 另一條 session 正在同一 repo 做五功能 benchmark／通知 UX（R125–R127 寫在 `20261129-1101-until-2000.md`）。
  本檔是我的獨立紀錄；不改它的計劃檔、不碰它正在改的檔案。
- artifact 一律用乾净 worktree（`git worktree add --detach ... <commit>` + hardlink node_modules/.playwright）
  打包，避免把別人的 WIP／未套用 migration 一起上線。

## 迭代紀錄

R125 ✅ CSP nonce 化與全站 smoke — commits `91ea950`／`139d644`／`980eb6b`／`4650bd2`。
- `server/middleware/10-security-headers.ts`：每請求產生 nonce，`script-src` 去掉 `unsafe-inline`。
- `server/plugins/10-csp-nonce.ts`：Nitro `render:response` hook 把 nonce 補到所有 SSR `<script>`，
  包含 Nuxt payload（這些 script 在 `render:html` 之後才加入，故用 response hook）。
  同時從 `response.headers` 移除 `x-powered-by`。
- `tests/csp-nonce.test.ts` 2 項（nonce 注入／header 移除與 no-op）。
- 隔離 DB 本機實測：4/4 script 有 nonce、console 無 CSP violation、建立帳號後 dashboard 與 Vue 互動正常。
- 全站 10 頁 smoke 抓到 `/api-docs` 的 Swagger UI 從 unpkg 載入被擋 → 只對 `https://unpkg.com`
  加 script/style/font 白名單；修後 console 0 錯誤。
- 部署：乾净 worktree artifact 逐步上線 rev650／658／664／666，最終 Healthy/Synced、兩域 200。
- 線上驗證：`/login` CSP 有 nonce、無 `unsafe-inline`、無 `x-powered-by`；
  `/security-scan` 自掃本站 **0 findings**（指紋 Nuxt/React）。
- 驗證：unit 310/310、`tsc --noEmit` 0、`npm run build` exit 0。

## 已知／待處理

- Integration 121 pass / 1 fail / 1 skip：唯一失敗為通知建立驗證（平行 session 的 notifications 領域，
  其 R125 已讓 email 可建立，舊測試仍預期 400）；未代改。
- 平行 session 部署頻繁，chart 可能被覆蓋；我的部署都在其空檔完成並立即驗證 revision/healthy。

R126 ✅ 弱點回報指引（security.txt） — commit `e465308`。
- 新增 `SECURITY.md`（回報管道、支援範圍、內建安全邊界）與 `server/routes/.well-known/security.txt.get.ts`
  （RFC 9116：Contact／Expires／Preferred-Languages／Canonical／Policy）。
- unit 310/310、tsc 0、build 0。乾净 worktree artifact `4129c414…` → loader `10cd12a` → app `83a804b`
  （**rev670** Healthy/Synced，兩域 200）；線上 `GET /.well-known/security.txt` 回完整欄位。

R127 ✅ CSP 純函式重構 — commit `227e0c2`。
- `server/utils/security-headers.ts` 抽出 `buildCsp(nonce)`／`needsFrameGuard(path)`；middleware 改呼叫，
  `tests/security-headers.test.ts` 2 項。行為不變（modifier 已由其他 session 的 rev671 build 帶上線）。
- 線上最終檢查：CSP 有 nonce、無 unsafe-inline、無 x-powered-by、security.txt 200、兩域 200。

## 整合測試干擾釐清（12:29）

- 12:00 啟動的完整整合測試被背景終止（exit 143），留下 3 項 assertion 失敗：
  1 項 browser waitForFunction timeout，2 項 `FATAL: sorry, too many clients already`。
- 查到 11:58–11:59 我這輪留下了 3 個孤兒 test 行程（加上其他 session worktree 的整合測試），
  DB 連線數曾達 42。已只清掉我自己的 3 個 PID；其他 session 的行程未動。
- 判定為併發資源爭用，不是功能 regression（同一批 assertion 測試先前通過）。

R128 ✅ Swagger UI 本地化 — commit `1228df2`。
- `public/vendor/swagger-ui/` 放進 swagger-ui-dist@5.11.0 的 CSS/JS（附 SHA-256 紀錄），
  `pages/api-docs.vue` 改載本地路徑；CSP 拿掉 unpkg 的 script/style/font 例外。
- unit 312/312、tsc 0、build 0、security-headers/csp-nonce 4/4。
- 部署：乾净 worktree artifact `27933c49…` → loader `ff581ff` → app `45f7fa2`（**rev683** Healthy/Synced）。
- 線上驗證：`/api-docs` 用本地 bundle 渲染 88 個操作、console 0 錯誤；CSP 已無任何外部網域例外。

## 整合測試最終狀態（13:15）

- 清掉 10 個過去整合測試留下的孤立 app server（DB 連線 35 → 3），隔離重跑 assertion 測試 **3/3 通過**。
- 主tree 因平行 session 的 WIP 讓 `.output` 落後原始碼，直接跑整合會出現大量 500；
  改在乾净 worktree（HEAD `9ee43da`）build 後跑，結果 **121 pass / 1 fail / 1 skip**。
- 唯一失敗 `resource-secrets.integration.test.ts`：email notification 的 test-by-id 期待 `CONNECTION_FAILED`，
  實際回别的 code；屬平行 session 的 notifications 領域，未代改。

## 13:40 全站 smoke（rev695）

- 11 頁逐頁載入（dashboard／monitors／bruno-tests／browser-flows／site-audit／security-scan／
  monitoring-as-code／status-pages／settings／api-docs／reports）皆成功，console 0 錯誤。
- 無 CSP violation；Swagger UI 本地資源仍正常。

## R129 手機版與最終整合（17:40）

- Haiku 子代理實測四頁 390px：`/security-scan`、`/browser-flows`、`/bruno-tests`、`/site-audit`
  全部 scrollWidth = innerWidth = 390，無頁面層級溢出；表格本來就包在 `overflow-x-auto`。
- `resource-secrets.integration.test.ts` 已通過（4/4）。
- 乾净 worktree（HEAD `cb2120c`）build 後完整整合：**127 pass / 0 fail / 1 skip**。

## R130 目前 node 刪除守護（18:30）

- Haiku 子代理因 OpenCode Go 5 小時用量上限中止，改由 Kimi 自行實作。
- `server/api/v1/nodes/[id].delete.ts`：改用共用 prisma，且在刪除前比對 `getCurrentNodeId()`，
  目前 node 回 400「Cannot delete the current node」；新增 `tests/nodes.integration.test.ts`（1/1 通過）。
- 驗證：unit 320/320、tsc 0、build 0；整合測試 1/1。
- 部署：乾净 worktree artifact `228cae79…` → loader `4d84b79` → app `8e6cde2`（**rev742** Healthy/Synced，兩域 200）。

## 20:00 收尾（19:45 CST 唯讀驗證）

- Deploy（`deploy_get_status`）：revision **751**、health **Healthy**、sync **Synced**，
  lastDeployedAt `2026-11-29T18:45:11+08:00`。
- 兩域 `/login`：`https://uptime.markkulab.net/login` **200**、`https://uptime.226network.com/login` **200**。
- CSP：`script-src 'self' 'unsafe-eval' 'nonce-…' blob:` — **有 nonce**、**無 unsafe-inline**、**無外部網域例外**；
  `x-powered-by` **不存在**（curl 該 header 無輸出）。
- `GET /.well-known/security.txt`：**200**。
- 以上全數符合預期；未改任何應用程式碼、未部署、未動他人 WIP。

## 20:30 夜間回歸（20:00–08:00 round 1）

- 本站自掃：`100/100 · A`、**0 findings**（HTTP 200、指紋 Nuxt/React、DNS_MAIL_SKIPPED 正常）。
- 乾净 worktree（HEAD `57d7381`）build + 完整整合：**128 pass / 1 fail / 1 skip**。
  唯一失敗 `scheduler` 的「500 local monitors」在隔離重跑 **13/13 通過**，判定為全量跑時的時序波動，非 regression。

## 08:00 收尾（2026-11-30 07:45 CST 唯讀驗證）

- Deploy（`deploy_get_status`）：revision **814**、health **Healthy**、sync **Synced**，
  lastDeployedAt `2026-11-30T06:26:29+08:00`。
- 兩域 `/login`：`https://uptime.markkulab.net/login` **200**、`https://uptime.226network.com/login` **200**。
- CSP：`script-src 'self' 'unsafe-eval' 'nonce-…' blob:` — **有 nonce**、**無 unsafe-inline**、**無外部網域例外**；
  `x-powered-by` **不存在**（curl 無該 header 輸出）。
- `GET /.well-known/security.txt`：**200**。
- 全程唯讀，未改應用程式碼、未部署、未動他人 WIP；只 commit 本紀錄檔。

## 2026-11-30 09:55 驗證碼不快取

- `server/api/v1/security-scan/verify-token.get.ts` 回 `Cache-Control: no-store`（commit `4262ca1`）。
- unit 333/333、tsc 0、build 0；乾净 worktree artifact `f8f76af1…` → loader `96fcad6` → app `eb55c29`
  （**rev818** Healthy/Synced，兩域 200）。
- 線上以登入 session 實測該端點：HTTP 200、`cache-control: no-store`。

## 2026-11-30 10:00 完整回歸

- 乾净 worktree（HEAD `811b703`）build + 完整整合：**144 pass / 0 fail / 1 skip**，全綠。
- MCP 端點權限複審：`delivery_log`／`delivery_health` 都有 `requireAdmin()`，
  且 adminSession 只在 platformAdmin + session auth 時成立；API key 不可，無越權疑慮。

## 2026-11-30 批次排序選項（10:15）

- Haiku 子代理把 worst-first checkbox 換成 site-wide native select，新增「Input order」；
  我修正回預設 `worst` 並保留原本「error 列在前、再依分數升序」的行為（commit `dab30d4`）。
- unit 334/334、tsc 0、build 0；乾净 worktree artifact `7b04a22f…` → loader `2c4c5a8` → app `092ddaa`
  （**rev823** Healthy/Synced，兩域 200）。
- 線上跑 2 筆 batch 後實測 select：`["Input order","Worst first"]`、預設值 `worst`。

## 2026-11-30 批次 Copy summary（10:20）

- Haiku 子代理在 `pages/security-scan/index.vue` 加入批次結果 Copy summary（commit `74cc876`），
  複製目前篩選＋排序後列的摘要與 totals；使用獨立 `batchCopyState`。
- unit 334/334、tsc 0、build 0；乾净 worktree artifact `a634ec7b…` → loader `78b72f3` → app `16d0ec2`
  （**rev827** Healthy/Synced，兩域 200）。
- 線上跑 2 筆 batch 後實測：Copy summary 按鈕出現、可點擊、點擊後顯示 `Copied!`。

## 2026-11-30 10:20 整合回歸

- 乾净 worktree（HEAD `e3112bb`）build + 完整整合：**144 pass / 0 fail / 1 skip**，全綠。

## 2026-12-01 00:00 補跑 MCP 整合案例（截止 08:00）

- 其他 session 的 PG port-forward 改到 55465；用 `TEST_PG_ADMIN_URL=...55465` 跑 `tests/mcp.integration.test.ts`。
- 初次 13/14，`heartbeat history can page backwards` 因 fixture 是 inactive monitor、沒有心跳而失敗。
  在該 test 內自建 3 筆心跳（commit `...`）後 **14/14 通過**。
- typecheck 0、build 0；此前置缺口（R203–R206 未重跑）已補上。

# SealWatch 持續迭代（直到 2026-11-30 20:00 CST）

**截止時間：2026-11-30 20:00 CST（週一晚間 8 點）** — 使用者 2026-11-30 09:4x 指示「持續優化迭代到晚上8pm」。起始 09:48 CST。
延續 `20261129-1735-kimi-plan-hy4-implement.md`（R179–R186）；本檔從 **R198** 起算（R187–R197 由其他 session 的 MCP／通知 UX 工作使用）。

## 工作流程

- **Kimi K3（`opencode-go/kimi-k3`）** 唯讀規劃每輪：候選取捨、精確檔案、SQL／API 設計、測試、風險。
- **Hy4** 依 plan 實作：typecheck／unit／build／integration、commit、GitOps loader→migration→app、瀏覽器或 curl 線上驗證、寫紀錄。
- Kimi 若達 5 小時用量上限，由 Hy4 自行規劃並在紀錄中如實註明。
- 只 commit 自己改的檔；共用工作樹有其他 session WIP（MCP 工具、security-scan、notification UX worktree）時不碰、不 stash／reset／clean。

## 範圍與禁區

- 目標：`uptime-iter-20261122`，線上 `uptime.markkulab.net`／`uptime.226network.com`。
- 優先：告警正確性、可觀測性、報表／文件契約一致性；避免再動 delivery log UI（R173–R186 已密集修改）。
- 禁碰：其他 session 正改的 `docs/plans/doing/20261130-0530-mcp-search-until-1600.md`、
  `server/api/v1/security-scan/verify-token.get.ts`、MCP 工具／整合測試、五個功能頁
  （browser-flows／bruno-tests／monitoring-as-code／security-scan／site-audit）、`prisma/schema.prisma` 除非必要。
- 部署前後核對 `artifactSha` 與 release 狀態；artifact 用 `ARTIFACT_OUTPUT_DIR=/tmp/opencode/uptime-artifacts`。

## 目前狀態（09:47 CST）

- rev816、Healthy／Synced，兩域 200；tree 有別人的 WIP 2 個檔（不碰）。
- 最近驗證：typecheck 0、unit 333/333（其他 session）、完整整合 134 pass / 0 fail / 1 skip。

## 迭代紀錄

R198 ✅ 修正 still-down dedupe 跨 incident 誤抑制 — Kimi K3 規劃／Hy4 實作；部署 rev821，Healthy/Synced，兩域 200。
- **Kimi plan** 選定 A：resend dedupe key 沒帶 incident identity，前一次 DOWN 的提醒會抑制後一次的同一 bucket；
  候選 B（maintenance 取消延遲 DOWN）／C（文件澄清 0 值）留待後續。
- 先補 `tests/resend-alert.test.ts`  regression（共享 dedupe Set、同 incident 去重、新 incident 不受抑制），
  舊 code 確認紅燈；再於 `commit-result.ts` 把 `previous.statusChangedAt` 加入 resend hash。
- 相關 unit 12/12、unit 334/334、typecheck 0、build 成功、outbox integration 3/3。
- `docs/REST_API.md` 補 incident 語意（statusChangedAt 定義 incident，UP 後再 DOWN 是新序列）。
- 風險：部署時正在 DOWN 的 monitor 可能多一次 STILL_DOWN（新 hash namespace 不看舊 key）；無 migration，
  revert 三檔即可，不清 dedupe／outbox。

## 檢查點 12:02 CST

- `deploy_get_status`: revision **841**, health **Healthy**, sync **Synced**；兩域 `/login` 皆 200；`artifactSha=a8860849…`。
- `git status --short` 只有另一條 session 的 site-audit WIP（`pages/site-audit/index.vue`、
  `tests/site-audit-combined-export.integration.test.ts`），未碰。
- unit **334 pass / 0 fail**、typecheck **0 error**；outbox integration 3/3（R198 相關）。
- 完整整合測試目前被 `127.0.0.1:55464` 的 kubectl port-forward 反覆 `lost connection to pod` 擋住，
  多次以 setsid 重建仍於約 2 分鐘內斷線；不干擾別人的連線。最近乾淨全量：**134 pass / 0 fail / 1 skip**。
- Kimi K3 已委派 R201 規劃，回來後由 Hy4 落地。

R201 ✅ TLS webhook 使用 durable eventType — Kimi K3 規劃／Hy4 實作；部署 rev846，Healthy/Synced，兩域 200。
- Kimi plan 選定 A：TLS 到期通知的 durable `eventType='tls-expiry'` 正確，但 payload 沒有 eventType，
  dispatcher 只讀 `payload.eventType` → fallback `status`，webhook consumer 收到錯誤的事件種類。
- `outbox.ts` claim RETURNING 補 `o.event_type AS "eventType"`；`dispatcher.ts` 改用 `row.eventType`（單一事实來源，
  連舊 pending rows 也一併修正）。`tests/outbox.integration.test.ts` 加 legacy TLS payload 的 webhook 回歸。
- 紅燈確認：暫時還原舊 dispatcher 後 integration 1 fail（webhook eventType 錯）；恢復後 4/4 綠。
- unit 390/390、typecheck 0、build 成功；單檔 integration 4/4；workspace 單檔 10/10
  （全量一次 fetch failed／CONTROL_CONNECT_TIMEOUT 抖動，重跑該檔全綠）。
- 無 migration、無 UI、無 secret／新 label；回滾只需還原三檔。
- 線上驗證：不製造正式 TLS 告警；release rev846 Healthy/Synced、兩域 200，行為由 webhook loopback integration 證明。

## 檢查點 15:00 CST

- `deploy_get_status`: revision **852**, health **Healthy**, sync **Synced**；兩域 `/login` 皆 200；`artifactSha=85ff4be5…`。
- `git status --short` 無輸出；unit **390 pass / 0 fail**、typecheck **0 error**；outbox integration 4/4。
- 完整整合 181 pass / 2 fail / 1 skip：① 另一條 session 的 MCP backward pagination 新案例（R203）
  單檔重跑仍 1 fail，屬其工作範圍，本輪不碰；② workspace 公開狀態頁 fetch failed，單檔重跑 10/10 全綠（抖動）。
- 近期其他 session 已部署 MCP／SDK smoke／backward pagination 至 rev852，服務本身健康。
- Kimi K3 已委派 R204 規劃，回來後由 Hy4 落地。

R204 ✅ 維護時取消延遲 DOWN 告警 — Kimi K3 規劃／Hy4 實作；部署 rev855，Healthy/Synced，兩域 200。
- Kimi plan 選定 A：`commit-result.ts` 舊版只在 recovery（status 1）取消尚未到期的延遲 DOWN，
  進入 maintenance（status 3）時舊延遲通知仍可能在維護中送出（R198 保留的候選）。
- 先補 `tests/alert-delay.test.ts` maintenance regression 並確認舊 code 紅燈；
  再將取消條件改為 `changed&&[1,3].includes(result.status)`，保留原本的 payload／nextAttemptAt 精準 predicate。
- `tests/outbox.integration.test.ts` 補真 PostgreSQL 案例：UP baseline → 延遲 DOWN → maintenance heartbeat →
  該 row 被刪除且無新狀態通知。`docs/REST_API.md` 補「下一次 maintenance heartbeat 才生效、已投遞不可召回」。
- unit 392/392、typecheck 0、build 成功；outbox integration 5/5、maintenance integration 全綠。
- 無 migration／UI／新 API；已到期、processing 或已投遞通知不受影響；离开维护后仍 DOWN 会有新状态转换。
- 線上驗證：不在正式站製造 DOWN／維護告警；以 release rev855 Healthy/Synced 與兩域 200 收尾。

## 檢查點 18:00 CST

- `deploy_get_status`: revision **861**, health **Healthy**, sync **Synced**；兩域 `/login` 皆 200；`artifactSha=3c5ed922…`。
- `git status --short` 只有另一條 session 的 settings WIP（`pages/settings.vue`、`pages/settings/mcp.vue`），未碰。
- unit **392 pass / 0 fail**、typecheck **0 error**；outbox integration 5/5、maintenance 2/2（R204 相關）。
- 18:00 全量整合仍在背景執行；近期其他 session 部署 MCP settings 頁等至 rev861，服務健康。

R208 ✅ 暫停 monitor 時取消延遲 DOWN — Kimi K3 規劃／Hy4 實作（R207 已被其他 session 使用）；部署 rev866，Healthy/Synced，兩域 200。
- Kimi plan 選定 A：`fenceMonitorData()` 的 active→false 共用邊界沒有清理 outbox，
  delay 中的 DOWN 在暫停後仍會被 claim 送出（dispatcher 只檢查 channel active）。
- 先在 `tests/outbox.integration.test.ts` 加真 PG 案例（future status 0 應刪、已到期 status 與 future tls 應留），
  暫時還原 source  rebuild 後確認行為性紅燈；再於 `monitor-mutation.ts` 加同 R204 的精準 deleteMany。
- `docs/REST_API.md` 補 pause 取消語意。unit 392/392、typecheck 0、build 成功；
  outbox 6/6、scheduler 13/13（首次分別遇到 transaction timeout／fixture timeout，重跑全綠）。
- 無 migration／UI／API 變更；只處理 active→false 且未到期、未完成、payload.status=0 的 status row。
- 線上驗證：不在正式站暫停真 monitor 或製造告警；release rev866 Healthy/Synced、兩域 200。

## 18:25 全量整合補充

- 18:00 背景全量整合（107 fail／82 pass）無效：我在它執行期間多次 `npm run build` 置換 `.output`，
  造成大量 browser `locator.waitFor: Timeout 30000ms`；不代表程式退化。
- 18:25 不重建、乾淨重跑：**185 pass / 2 fail / 1 skip**。兩筆與 15:00 相同：
  ① 其他 session 的 MCP backward pagination 新案例（非本流程範圍，未碰）；
  ② workspace 公開狀態頁 `fetch failed`，單檔重跑 **10/10 全綠**（抖動）。
- 本流程相關單檔全綠：outbox 6/6、scheduler 13/13、maintenance 2/2。


## 最終收尾（2026-11-30 19:45 CST，截止 20:00）

- `deploy_get_status`: revision **866**, health **Healthy**, sync **Synced**, lastDeployedAt 18:20:58；
  `artifactSha=9326e4a7…`（與本流程 R208 打包 SHA 一致）。
- 兩域 `/login`：markkulab **200**／226network **200**。
- `git status --short` 無輸出（乾淨）；typecheck **0 error**；unit **392 pass / 0 fail**。
- 最近乾淨全量整合（18:25，執行期間未 rebuild）：**185 pass / 2 fail / 1 skip**；
  兩筆失敗皆非本流程：其他 session 的 MCP backward pagination 案例、workspace 公開狀態頁 fetch failed（單檔 10/10 全綠）。
- 本流程相關單檔全綠：outbox **6/6**、scheduler **13/13**、maintenance **2/2**。

### 本流程交付（R198 → R208，因並行 session 偶有編號重複，以內容／revision 為準）

| 輪次 | 交付 | 代表 commit | revision |
|---|---|---|---|
| R198 | `STILL_DOWN` dedupe key 帶入 incident 開始時間，避免前一次 DOWN 抑制後一次 | `32ef96a` | rev821 |
| R201 | TLS 到期 webhook 改讀 durable outbox `eventType`（含舊 pending rows） | `009795a` | rev846 |
| R204 | 進入維護時取消尚未到期的延遲 DOWN 告警 | `c4fe2bd` | rev855 |
| R208 | 暫停 active monitor 時取消尚未到期的延遲 DOWN 告警 | `5edf4ef` | rev866 |

四輪皆為**告警正確性**修復，無 migration、無 UI／API shape 變更、無 secret 或高基數 label 輸出。

### 模型協作

- **Kimi K3（`opencode-go/kimi-k3`）** 每輪唯讀規劃：候選取捨、精確檔案與 predicate、紅綠測試設計、風險／權限／回滾邊界；
  明確提醒「改 server service 後先 build 再跑 integration」「JSON 為 `{ok,data}`」「metrics 是 text」。
- **Hy4** 負責全部實作：先補 regression 確認紅燈（R198／R201／R204／R208 皆有 behavioral red 證據），再修 source、
  typecheck／unit／build／integration、只 add 自己的檔案、GitOps loader→migration→app 部署、兩域線上驗證並寫紀錄。

### 已知限制

- 取消延遲告警只作用於**尚未到期（nextAttemptAt > now）且未完成**的 status DOWN row；已到期／processing／已投遞無法召回。
- 維護與暫停的取消生效點是下一次 maintenance heartbeat／fenceMonitorData commit，不是操作瞬間。
- 線上不製造真 DOWN／TLS／暫停事件；行為正確性由 disposable PostgreSQL 與 loopback webhook 驗證。
- 全量整合中兩筆非本流程失敗仍待其他 session 處理；DB port-forward（55464）常斷，改用既有穩定 55465。
- 停在乾淨、已上線狀態，不再部署。

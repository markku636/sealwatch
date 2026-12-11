# Uptime（SealWatch）監控頁面優化＋資安檢查 —— 調查與迭代計畫

- 建立：2026-12-11 04:15（規劃者：Fable；實作：Opus 子代理，每項約 1 小時含測試）
- 狀態：🟡 待使用者確認
- 使用者需求：「API 監控平台（uptime）的監控頁面也幫我優化，含有資安檢查」＋補充「**Uptime security 目前看不到報告**」（列為第一優先）
- 調查方式：全程唯讀（git／檔案／對線上網站做匿名 GET）。**沒有登入線上網站**（正式站登入要使用者本人輸驗證碼，本 session 也連不到 v-terminal MCP），所以「使用者在畫面上看到什麼」只能由線上 build 版本＋該版本的程式碼推論，第 3 節會標明哪些是證據、哪些要 Opus 在第一步親自驗。

---

## 0. 一頁結論

| 問題 | 結論 |
| --- | --- |
| 線上跑的是哪個版本 | build `51c53d40`（build 時間 **2026-12-06 11:32:51 CST**）＝ `origin/iterate/uptime-20261122` 的 tip `2bac8e9`（或其前一個 commit `0ef3381`；兩者差異只有下拉樣式／登入頁語言選單，與安全功能無關）。artifact `4a317719…`，Helm values `restartToken: i18n-4a317719-1155`。 |
| 最新最完整的程式碼 | 本機 `iterate/uptime-20261122`（worktree `/home/mark/projects/uptime-iter-20261122`，HEAD `8dd138b`，2026-12-08 08:56 CST）。比 origin 多 **130 個未推送 commit**，整個安全掃描第二波（TLS 深度檢查、發現生命週期、報告差異、分享、SARIF、Website Security audit 合併類型、憑證總覽頁…）全部在這 130 個裡。 |
| 為什麼看不到報告（主因） | **這 130 個 commit 沒有上線**：12-08 04:42 的部署（來源 commit `50f9fed`，artifact `79d0b716…`）卡在 Stage B loader 逾時，deploy repo 的 `values-lab.yaml` 停在半套用狀態（loader 開著、`sourceUrl` 指向早已關閉的短命檔案伺服器、`application.artifactSha` 仍是舊的 `4a317719`）。腳本後來修好（`24990a5`）但沒再部署。線上仍是 12-06 的版本：沒有側欄入口、報告只在 3 層深的頁面、即時掃描不留歷史、監控詳情只有分數與「下載 JSON」。 |
| 建議實作位置 | 從 `iterate/uptime-20261122` 開新分支＋新 worktree（指令見第 5 節），完成後 ff 合回 `iterate/uptime-20261122` → push → 合 `main` → 用 `scripts/deploy-lab.mjs` 部署。**不要**在 `codex/api-monitoring-platform-20261114`（落後 main 984 個 commit）或任何 `iterate/uptime-*-ux` 分支（全部已合進 main）動工。 |
| 清單 | I1 修「看不到報告」（部署閘門＋入口＋歷史選擇器＋保存可觀測＋保留策略）→ I2 安全總覽頁 → I3 監控詳情／列表的安全呈現 → I4 被動檢查補強（HTTP→HTTPS、HSTS 細項、CORS、COOP、弱金鑰…）→ I5 排程掃描的敏感路徑探測（已驗證擁有權才做）→ I6 憑證到期與 TLS 一致化。全部**不動 DB schema**。 |

---

## 1. 現況：分支、worktree、線上版本

### 1.1 分支關係（`git -C /home/mark/projects/uptime-kuma-nuxt-20261114`，最後 fetch 2026-12-09 09:52）

| 分支 | HEAD | 與 `main` 關係 | 說明 |
| --- | --- | --- | --- |
| `main` ＝ `origin/main` | `c2e107a`（12-02 09:22） | — | 「Merge remote-tracking branch 'origin/iterate/uptime-20261122'」。worktree：`~/.local/share/opencode/worktree/c3c48f/uptime-merge-lab` |
| `origin/iterate/uptime-20261122` | `2bac8e9`（12-06 11:35） | 領先 main 57 | **線上版本**（見 1.3） |
| `iterate/uptime-20261122`（本機） | `8dd138b`（12-08 08:56） | 領先 main 187；領先 origin 同名分支 **130** | 最完整；worktree `/home/mark/projects/uptime-iter-20261122`；工作樹乾淨（只有 3 個未追蹤檔 `.d1-hashes.txt`、`.d1.tgz`、`.iter.bundle`） |
| `iterate/uptime-notifications-ux` | `9abdc13` | 落後 main 462、領先 0 | 已全部合進 main，可刪 |
| `iterate/uptime-reports-ux`／`-2`／`-3` | `a190138`／`1395f9d`／`d4f89d1` | 落後 main 239／104／47、領先 0 | 已全部合進 main，可刪 |
| `codex/api-monitoring-platform-20261114` | `852fee4`（11-15） | **落後 main 984**、領先 0 | 主 clone 目前 checkout 的分支；是 11-14～15 的初版。11-22 計畫書判定「線上是這條」早已過時 |

所有分支都是線性包含關係：`codex ⊂ main ⊂ origin/iterate ⊂ 本機 iterate`。沒有需要解衝突的分岔。

### 1.2 部署方式（deploy repo `vibe-coding-terminal/data/repos/46332a0d-…/uptime-api-demo-20261114/uptime-api`）

- Helm chart `uptime-api`，`application.mode: artifact`：不是 image tag，而是把 `.output`＋`node_modules` 打包成 tgz（`scripts/package-runtime-artifact.mjs`），由 loader Job 放進 local-path PVC，Pod 以 `releases/<sha256>` subPath 掛載。**對回 commit 要靠打包時的 `runtime-manifest.json.sourceCommit`**，chart 本身沒有 commit 資訊。
- `values-lab.yaml`（最後一次 commit `3735f6f0`，2026-12-08 04:43:39）目前狀態：

  ```yaml
  artifact.sha256: 79d0b7165b12…      # 12-08 想部署的新 artifact（commit 50f9fed）
  artifact.sourceUrl: http://192.168.50.57:37841/…tgz   # 短命檔案伺服器，早已關閉
  artifact.load.enabled: true / attempt: 2              # loader 還開著（已失敗兩次）
  application.artifactSha: 4a3177195366…                # 實際在跑的仍是舊 artifact
  application.restartToken: i18n-4a317719-1155          # 不是 deploy-lab.mjs 的格式（<commit>-<stamp>），是手動 MCP 寫的
  ```

- 線上網域：`https://uptime.226network.com`、`https://uptime.markkulab.net`（`scripts/deploy-lab.mjs:29`）。
- 兩份 chart 不同步：repo 內 `deploy/helm/uptime-api/templates` 多了 `autoscaling.yaml`、`db-budget.yaml`（12-06 新增），deploy repo 的 chart 多 `artifact-prune.yaml`。`deploy-lab.mjs` 只改 deploy repo 的 `values-lab.yaml`，不同步 templates —— 這次不處理，但 Opus 要知道線上用的是 deploy repo 那份。

### 1.3 線上到底是哪個 commit（證據）

1. `curl https://uptime.226network.com/_nuxt/builds/latest.json` → `{"id":"51c53d40-c7ab-4ba7-b8ef-f1b381e75883","timestamp":1796527971498}` → **2026-12-06 11:32:51 CST**。
2. `iterate/uptime-20261122` 在那個時段的 commit：`26a753a`（10:59）、`9717847`（11:12）、`0ef3381`（11:15）、**`2bac8e9`（11:35）**。build 於 11:32 結束，只可能是 `0ef3381`（乾淨）或正在做 `2bac8e9` 的工作樹；`2bac8e9` 只改 `AppSelect` 樣式、登入頁語言選單、`monitors/add` i18n，**與安全功能無關**。
3. 本機所有打包紀錄（`uptime-iter-20261122/.data/artifacts*/artifact.json`）都不是 `4a317719`，最接近的是 `artifacts-elk`（commit `26a753a`＋dirty，11:11 CST）。4a317719 是在另一個乾淨 worktree 打包的（R125 以後的慣例），無法再精確到 commit，但功能面等同 `2bac8e9`。
4. 線上 `/.well-known/security.txt` 回 200（R126，11-29 的 commit 在 main 裡）→ 與上述一致。

結論：**線上＝`origin/iterate/uptime-20261122`（`2bac8e9`）的功能集**；12-06 18:40 CST 之後的 130 個 commit 都沒上線。

### 1.4 12-08 部署為什麼沒成功（證據）

- `uptime-iter-20261122/.data/artifacts/artifact.json`：`sourceCommit: 50f9fed…`、`sha256: 79d0b7165b12…`、`createdAt: 2026-12-07T20:43:01Z`（＝12-08 04:43 CST）。
- `docs/plans/doing/20261206-1735-optimize-refactor-k8s-autoscaling.md:972-973`：「部署 第一次（使用者 04:42 在主機執行）❌ 停在 Stage B：loader 連得到檔案伺服器但讀回應逾時（兩次 BackoffLimitExceeded）。原因：腳本用 execFileSync／spawnSync 等同步…舊版本未受影響（application.artifactSha 沒改，rev 981）」。
- 修正 commit `24990a5`（12-08 05:24 CST）之後只有本機演練（同檔 :1004），沒有再對 lab 部署。
- 同檔 :961：「部署 ❌ 卡住：v-terminal AI 工程師被管理者停用…這個 session 連不到 v-terminal MCP」—— 部署只能在 v-terminal 主機（本機）用 `node scripts/deploy-lab.mjs` 跑。

---

## 2. 現有的安全功能盤點（HEAD `8dd138b`）

| 層 | 內容 | 位置 |
| --- | --- | --- |
| 頁面 | `/security-scan`（即時掃描、批次、排程、掃描歷史比較、規則庫、偵測模板、列印／PDF、分享）；`/site-audit`（健檢／安全／合併三個 tab）；`/monitors/certificates`（憑證總覽）；`/share/[token]`（唯讀分享） | `pages/security-scan/index.vue`（1758 行）、`pages/site-audit/index.vue`、`pages/monitors/certificates.vue` |
| 監控類型 | `website-security-audit`（12-08 起合併 `site-audit`＋`security-scan`；舊型別啟動時自動轉換）；心跳 `ping` 存 0–100 分；兩半報告分別存 | `server/services/monitor/checkers/website-security-audit-checker.ts`、`security-scan-checker.ts`、`server/services/monitor/legacy-audit-types.ts`、`shared/monitor-types.ts` |
| 報告儲存 | 排程掃描的去敏感報告寫進既有 `visual_check_artifacts`（`viewportLabel='security-report'`，每監控最多 20 份）；發現生命週期寫 `security_finding_states` | `security-scan-checker.ts:70-90`、`server/services/security-scan/finding-lifecycle.ts` |
| API | `GET /api/v1/monitors/{id}/security-reports`、`GET/PATCH …/security-findings`、`POST /api/v1/security-scan`（editor，5 次/分、全域 2 並行）、`/security-scan/batch`、`/security-scan/verify-token`、`/security-rules/*`、`/security-templates/*`、`/shares`、`/monitors/certificates`、`/settings/tls-expiry` | `server/api/v1/…` |
| 引擎 | `server/services/security-scan/scan.ts`（37 KB）＋ `tls-probe.ts`／`tls-grade.ts`／`csp.ts`／`dns.ts`／`mixed-content.ts`／`crawl.ts`／`surface.ts`／`templates.ts`／`verify.ts`／`feeds.ts` | — |
| 資料表 | 既有：`security_rules`、`security_finding_states`、`security_templates`、`shared_snapshots`、`visual_check_artifacts`、`Setting(securityScan.verifyTokens)`。線上**尚未套用**的 migration（都在 130 個未上線 commit 裡）：`20261207020000_heartbeat_trace`、`…030000_security_finding_states`、`…040000_shared_snapshots`、`…050000_security_templates`、`…060000_schema_cleanup`（**會 DROP** `maintenances.timezone_option／timezone_offset` 兩個沒人讀寫的欄位、刪孤兒 shared_snapshots）、`20261208010000_monitor_slo`、`…020000_latency_anomaly_alert` | `prisma/migrations/` |
| 測試 | 263 個測試檔（120 個 integration）；安全相關 `tests/security-*.test.ts` 約 30 個；瀏覽器整合用 Playwright（`tests/helpers/http.ts`） | `scripts/test-unit.mjs`、`scripts/test-integration.mjs <files>` |
| 文件 | `docs/SECURITY_SCAN.md`（已描述合併類型、生命週期、模板、分享、API） | — |

### 2.1 既有檢查規則 vs 使用者要求的項目

| 使用者要的 | 現況 | 缺口 |
| --- | --- | --- |
| TLS 憑證到期 | ✅ 三處：HTTP 監控 `tlsInfo`＋`cert-expiry-notification.ts`（7／14／21 天通知）、`/monitors/certificates` 總覽（含 `settings/tls-expiry` 門檻）、安全掃描 `tls` 類別（過期／即將過期） | 三處門檻各自為政（I6） |
| 憑證鏈完整性 | ✅ `tls-probe.ts` 回 `chain.authorized/error/depth`；`tls-grade.ts:63-69` 已有 `tls.chain.incomplete`（medium）、`tls.chain.untrusted`（high） | 無 |
| TLS 版本 | ✅ `tls.protocol.legacy`（TLS 1.0／1.1）、`tls-grade.ts`（1.3／1.2、弱套件、forward secrecy、RSA < 2048 → `tls.key.small`） | 無 |
| HSTS／CSP／X-Frame-Options／X-Content-Type-Options／Referrer-Policy | ✅ `headers.*`（缺標頭、`headers.hsts.short`、CSP 品質 7 條）、Permissions-Policy | HSTS `includeSubDomains`／`preload` 未單獨評估（I4，info／low） |
| HTTP→HTTPS 轉址 | ⚠️ 只有反向的 `redirect.downgrade`（https→http，high）與「目標是 http」的建議（`scan.ts:417`）。**掃 https 目標時不會另外探 `http://host/` 是否 301 到 https** | I4 新增 `redirect.http_not_upgraded`（一個額外 GET、`redirect: manual`） |
| Cookie Secure／HttpOnly | ✅ `cookies.attributes`（缺 Secure 且 https → high）、`cookies.samesite_none_without_secure` | 無 |
| 敏感路徑暴露（`/.git/config`、`/.env`…） | ⚠️ 有，但只在 **`active_light`**（需先用 DNS TXT 或 well-known 檔證明擁有權，90 天有效），HEAD、6 條固定路徑、不看內容；**排程掃描永遠是 passive**，所以 WSA 監控永遠不會跑這項 | I5：排程掃描在「該 host 已驗證擁有權」時允許（仍 HEAD、固定清單、每次 ≤6 次） |
| 其他已有 | DNS SPF／DMARC／CAA／MTA-STS／TLS-RPT、mixed content、跨網域 script 缺 SRI、`Server`／`X-Powered-By` 版本揭露、弱點庫（CISA KEV 優先）、表單密碼走 http、攻擊面摘要、OWASP Top 10 對照、SARIF／CSV／JSON | — |

> 市售產品對照（只拿來核對項目，不抄文案）：UptimeRobot／Better Uptime 的 SSL 監控＝憑證到期＋鏈；SecurityHeaders.com＝六個標頭評分；Mozilla Observatory＝標頭＋cookie＋重新導向＋SRI；SSL Labs＝協定／套件／鏈／金鑰。本專案除 HTTP→HTTPS 轉址與 HSTS 細項外都已覆蓋，**所以 I4 很小，重點是把已經有的東西「看得到」（I1–I3）**。

---

## 3. 第一優先：「Uptime security 目前看不到報告」根因分析

> 判讀前提：線上＝`2bac8e9` 功能集（第 1.3 節）。以下 R1 是主因且有部署證據；R2–R5 是程式碼層面會造成或加重「看不到」的因素，HEAD 仍存在，I1 一併修。**R-live** 需要 Opus 登入線上親自確認使用者走的是哪一條路。

### R1（主因）130 個 commit 沒上線 —— 使用者看到的是 12-06 的舊畫面

- 證據：第 1.3／1.4 節。
- 線上版本（`2bac8e9`）的安全報告長這樣：
  - **沒有側欄入口**：`layouts/default.vue@2bac8e9:280` 把 `/security-scan`、`/site-audit` 列為 `legacyMonitorPaths`（只讓「監控」側欄項亮起，不提供連結）。唯一入口是 監控 → 「Advanced tools」→ 文字連結 **「Bulk audit / Security / single Compare」**（`pages/monitors/index.vue@2bac8e9:128`）→ `/site-audit` → 上方 tab「Security scan」。三層深、文案把三件事塞在一個連結，一般人找不到。HEAD 仍然如此（`layouts/default.vue:262`、`pages/monitors/index.vue:137-140`）。
  - **即時掃描不留歷史**：`docs/SECURITY_SCAN.md`「on-demand 掃描不會寫入歷史」。在 `/security-scan` 按「Scan」看得到報告，離開頁面就沒了；要有歷史必須按「Schedule」建排程監控。歷史區塊的空狀態文案是「No scheduled security-scan monitors yet. Run a scan above and use “Schedule” to start recording history.」—— 使用者若沒排程，整個歷史區塊就是空的。
  - **監控詳情只有分數**：`pages/monitors/[id]/index.vue@2bac8e9:214-240`「Security scan reports」面板每份報告只顯示分數／等級／風險／發現數＋「Download JSON」，**沒有列出任何一條發現的標題、嚴重度、修正建議**。要看內容得下載 JSON 或回 `/security-scan` 的歷史比較。HEAD 多了「與上一份比較」的差異行（:271-287）和生命週期元件，但單一報告的發現清單仍然沒有 inline 呈現。
  - 線上 `/security-scan` 頁還有一個已知 bug：`pages/security-scan/index.vue@2bac8e9:558` 用 `useNuxtApp().$t`（執行時不存在），規則開關／更新資料庫／匯入成功後的訊息會丟 TypeError（HEAD 已在 `74fe7d2` 修掉）。不影響報告渲染，但會讓規則管理區看起來「按了沒反應」。

### R2（HEAD 仍在）歷史選擇器拿不到全部監控

- `pages/security-scan/index.vue:939-942`：`$fetch('/api/v1/monitors')` 不帶 `type`、不帶 `limit`、不翻頁，再在前端 `filter(type === 'security-scan' || 'website-security-audit')`。列表 API 預設 `limit=100`（`server/utils/monitor-query.ts:6`，上限 200，cursor 分頁）。**工作區超過 100 個監控時，id 排在後面的安全監控不會出現在歷史選擇器**。
- 同一處沒有排除 `security.enabled === false`（只做網站健檢）的 WSA 監控，選到它會看到「No reports recorded for this monitor yet.」。

### R3（HEAD 仍在）報告保存失敗完全不可見

- `security-scan-checker.ts:132-136`：`saveReport` 與 `syncFindings` 都是 `try { … } catch { /* 不影響判定 */ }`，沒有 log、心跳訊息也不帶。若 worker 寫不進去（JSON 太大、權限、**部署後 migration 沒跑導致 `security_finding_states` 不存在**），畫面只會一直是「No reports yet.」。
- 部署 HEAD 時尤其要注意：`deploy-lab.mjs` 的 Stage C 會跑 migration，但若有人用其他方式只換 artifact，`syncFindings` 會每次靜默失敗。

### R4（HEAD 仍在）保留策略會把報告跟心跳一起刪

- `server/jobs/clear-old-data.ts:63`：`visualCheckArtifact.deleteMany({ checkedAt < cutoff })` 不看 `viewportLabel`，所有報告（security／audit／compare）都跟心跳一樣受 `keepDataPeriodDays`（預設 180）管。文件承諾的「最近 20 份」是另一個上限。線上設定值需確認；若有人調短（例如 7 天），每日一次的掃描就只剩 7 份，每月一次的掃描會**一份都不剩**。

### R5（設計）報告散在三個地方，沒有一個「安全」總覽

- 每個 WSA 監控的報告在自己的詳情頁；跨監控比較只能在 `/security-scan` 下拉一個一個選；`/reports`（可用性報表）只把安全監控的 ping 顯示成「/100」（`pages/reports.vue:28`）；dashboard 只有憑證到期卡（`pages/dashboard/index.vue:60-64`，且這張卡也還沒上線）。沒有任何一頁能回答「我所有網站現在的安全等級是什麼、哪些有新的高風險發現」。

### 已排除的假設

- 權限：`security-reports.get.ts` 只要登入且監控屬於目前 workspace／environment；viewer 拿到的 monitor DTO 沒有 `body`（`[id].get.ts:55-56`），但 `wsaConfig` 會退成 `{}`，面板仍顯示 → 不是 viewer 看不到。
- API 回空：儲存／讀取都用同一個 `viewportLabel: 'security-report'`（checker :72／:80／:87 與 API :22），字串一致。
- 部署的 image 沒包含：線上確實不含 130 個 commit（R1），但 `2bac8e9` 本身**有** `/security-scan` 頁與報告 API（`git cat-file -e 2bac8e9:pages/security-scan/index.vue` ✓），所以不是「功能完全不存在」，是「舊版且難找」。

### R-live（Opus 第一步要做的驗證，不能跳過）

1. 登入 `https://uptime.226network.com`（請使用者本人輸驗證碼，或依 `.claude/skills/backoffice-login-test.md` 的既有流程），截圖：側欄、`/monitors`、`/site-audit` 的 tab、`/security-scan` 的歷史區塊、任一 `security-scan` 監控的詳情頁。
2. 以 `GET /api/v1/monitors?type=security-scan&limit=200` 數有幾個排程安全監控；對每個打 `GET /api/v1/monitors/{id}/security-reports?limit=1` 看有沒有報告。**沒有排程監控**→ 使用者卡在 R1 的「即時掃描不留歷史」；**有監控但 0 份報告**→ 查 worker log（`SCAN_ERROR`？）與 R3／R4；**有報告但使用者說看不到**→ R1 的入口／呈現問題。
3. 讀 `GET /api/v1/settings` 裡的 `keepDataPeriodDays`（R4）。
4. 把結論寫回本檔「驗證紀錄」。

---

## 4. 監控頁面現況與 UX 問題（HEAD）

### 4.1 現有功能

| 頁 | 檔 | 有什麼 |
| --- | --- | --- |
| 儀表板 `/dashboard` | `pages/dashboard/index.vue`（719 行） | Quick Stats 六格、憑證到期卡、搜尋／狀態／類型／群組篩選、分頁、格狀／列表切換、重要事件、快速新增（一個網址） |
| 監控列表 `/monitors` | `pages/monitors/index.vue`（257 行） | 密度切換、憑證／群組／匯入匯出按鈕、「建立監控」四個捷徑、「Advanced tools」三個文字連結、搜尋／狀態／類型篩選、批次暫停／恢復／刪除、本頁排序、分頁、每列：狀態點、名稱、類型圖示、徽章、目標、24h 可用率、回應時間、最後檢查、檢查碼 |
| 監控詳情 `/monitors/[id]` | `pages/monitors/[id]/index.vue`（**1872 行單檔**） | 標題＋10 個動作（Edit／Pause／Check now／Clone／Group／Badge／Investigate／Export CSV／Export .bru／Delete）、標籤、組合監控子狀態、視覺比對／流程證據、**Website audit reports 面板**、**Security scan reports 面板**（含生命週期元件、與上一份差異、下載 JSON）、心跳列、中斷事件、**WSA 兩半分數卡**、SLO 卡、統計格、90 天熱圖、回應時間圖、TLS 憑證區、重要事件表、調查對話框 |
| 憑證總覽 `/monitors/certificates` | `pages/monitors/certificates.vue` | 到期日排序、篩選 all／soon／expired（未上線） |

### 4.2 明顯的 UX 問題（都有檔案位置，供 I2／I3 直接修）

1. **安全沒有入口**（R1）：側欄沒有「安全」；`/security-scan`、`/site-audit` 是 legacy path（`layouts/default.vue:262`）。
2. **列表把分數標成毫秒**：`pages/monitors/index.vue:115` 對所有類型都顯示 `Response: {value}ms`；WSA／site-audit／site-compare 的 ping 是 0–100 分，會顯示「Response: 85ms」。dashboard 有判斷（`:173-174`、`:243`），列表沒有。列表也沒有等級（A–F）／風險徽章。
3. **詳情頁資訊層次顛倒**：「Security scan reports」清單在 :245（心跳列之前），而「整體分數卡」在 :397（心跳列與中斷事件之後）——先看到 20 份報告的流水帳，再看到總分。整頁單欄堆疊、沒有分頁籤或錨點，安全監控的詳情要滾很久。
4. **詳情頁看不到發現內容**：每份報告只有分數／等級／風險／發現數／差異行／「Download JSON」（:258-300）；發現標題、嚴重度、位置、修正建議只能下載 JSON 或去 `/security-scan` 歷史比較看。
5. **「Advanced tools」文案**：「Bulk audit / Security / single Compare」一個連結三個概念（`pages/monitors/index.vue:140`）。
6. **列表上方太擠**：5 個頁首按鈕＋4 個「建立監控」按鈕＋3 個進階連結，再加搜尋列與批次列，第一屏幾乎沒有監控本身（手機更明顯）。
7. **i18n 殘留**：詳情頁部分畫面字串仍寫死中文（計畫書 `20261206-1735…:565`），英文介面也顯示中文。
8. **WSA 分數卡對 viewer 不準**：viewer 的 DTO 沒有 `body`，`wsaConfig` 退成 `{}`，兩半都顯示為啟用，實際可能只開了一半（`[id].get.ts:55-56`、`[id]/index.vue:1018-1023`）。

---

## 5. 實作分支、worktree 與合回／部署路徑

### 5.1 在哪裡做

- **來源分支**：`iterate/uptime-20261122`（本機，`8dd138b`）。
- **建議**：另開 worktree＋分支，不直接在 `uptime-iter-20261122` 上改（那個 worktree 是部署用的，`deploy-lab.mjs` 要求工作樹乾淨、而且 `.output`／`.data/artifacts` 都在那裡）。指令（**不要現在執行**，Opus 開工時由使用者或 Opus 執行）：

  ```bash
  git -C /home/mark/projects/uptime-kuma-nuxt-20261114 worktree add \
    /home/mark/projects/uptime-security-20261211 \
    -b iterate/uptime-security-20261211 iterate/uptime-20261122
  cd /home/mark/projects/uptime-security-20261211 && npm ci && npx prisma generate
  ```

  > `npm ci` 前先確認 `node_modules` 不是 symlink（`ls -ld node_modules`）；integration 測試需要本機 PostgreSQL（`TEST_PG_ADMIN_URL`，預設 `postgresql://postgres@127.0.0.1:55464/postgres`）與一次 `nuxt build`（harness 跑 `.output/server/index.mjs`）。

- **不要**在 `codex/api-monitoring-platform-20261114`（主 clone 目前的分支，落後 984 個 commit）改程式；本計畫檔放在那裡只是因為使用者指定路徑。合回時把 `docs/plans/` 一起帶到實作分支。

### 5.2 怎麼合回會被部署的那條線

```
iterate/uptime-security-20261211 ──(ff / merge)──▶ iterate/uptime-20261122 ──push──▶ origin/iterate/uptime-20261122
                                                           │
                                                           └──(merge，照 c2e107a 的慣例)──▶ main ──push──▶ origin/main
部署：在 /home/mark/projects/uptime-iter-20261122（iterate/uptime-20261122，乾淨）執行 node scripts/deploy-lab.mjs
```

- 每個迭代結束：`git -C <worktree> rebase iterate/uptime-20261122`（或 merge）→ 跑 unit＋typecheck＋相關 integration → `git -C /home/mark/projects/uptime-iter-20261122 merge --ff-only iterate/uptime-security-20261211` → push（**push 需使用者同意**；130 個未推 commit 會一起上去）。
- 部署（I1 的驗收前提）：`node scripts/deploy-lab.mjs`（走 v-terminal MCP 寫 deploy repo values → loader → migration → rollout → 兩網域 200 → 比對線上 build ID）。需要 v-terminal MCP token（本 session 的 MCP 連線是 401，Opus 開工前要先確認 `scripts/console-e2e/mcp-call.mjs` 能打通）。
- 部署前要處理的既有狀態：`values-lab.yaml` 的 `artifact.load.enabled: true`＋過期 `sourceUrl`。`deploy-lab.mjs` 會覆寫 `sourceUrl`、`attempt` 遞增（→3），所以不必手動清；但叢集裡失敗的 Job `uptime-artifact-79d0b7165b12-2` 會留著，驗收時不要把它誤判成這次的失敗。
- 部署風險：7 個 migration（含 `schema_cleanup` 會 DROP 兩個無人使用欄位、刪孤兒分享）；啟動時 `migrateLegacyAuditMonitors` 會把所有 `security-scan`／`site-audit` 監控轉成 `website-security-audit` 並遞增 `configVersion`（進行中的檢查作廢，排程時間不變）。這些是既有決策（計畫書 :949「可異動既有資料」），這裡只是提醒要在部署紀錄寫明。

---

## 6. 迭代清單（每項 Opus 約 1 小時含測試；順序即優先）

共同規則：繁中文案走 `locales/zh-TW.json`＋`locales/en.json`（**新增鍵前先確認鍵不存在**，同名鍵會靜默覆蓋別處文案）；新檢查規則只做被動（GET／HEAD／TLS 握手）、只對使用者自己設定的監控目標；所有 HTTP 仍走 `strictPrivate` 守衛；每項結束跑 `npm test`、`npm run typecheck`、相關 `node scripts/test-integration.mjs tests/<檔>`，並在本檔「驗證紀錄」留結果。

### I1 修「看不到報告」：部署閘門＋入口＋歷史選擇器＋保存可觀測＋保留策略

- **目標**：使用者登入後兩下點擊內看到安全報告；排程報告不會無聲消失；把 130 個 commit 部署上線。
- **程式改動**
  1. 側欄加「安全」（`layouts/default.vue`：桌機側欄＋手機選單各一個 `NuxtLink`，先指向 `/security-scan`，I2 完成後改指 `/security`）；`legacyMonitorPaths` 移除 `/security-scan`、`/site-audit`，讓新側欄項正確亮起。
  2. `pages/monitors/index.vue:137-140`：「Advanced tools」拆成三個連結：「批次網站健檢」→ `/site-audit`、「安全掃描」→ `/security-scan`、「兩站比較」→ `/site-audit?mode=compare`（沿用該頁既有 query）。
  3. `pages/security-scan/index.vue:939-950` `loadHistoryMonitors`：改打 `/api/v1/monitors?type=website-security-audit&limit=200` 並沿 `page.nextCursor` 翻完；再合併 `type=security-scan`（部署後理論上為 0，但保留）；排除 `security.enabled === false` 的監控（需要 `body` → 只有 editor 拿得到；viewer 退回不排除）；空狀態文案改成「還沒有排程的安全掃描監控。先掃一次，再按「排程」開始記錄歷史。」並附「建立 Website Security audit 監控」連結 `/monitors/add?type=website-security-audit`。
  4. `security-scan-checker.ts:132-136`：catch 裡 `console.warn('[security-scan] report save failed', { monitorId, error })`／`'[security-scan] finding sync failed'`，並在回傳 `msg` 尾端加 `· report not saved`／`· findings not synced`（`site-audit-checker.ts` 同樣的 try/catch 一併處理）。
  5. `server/jobs/clear-old-data.ts:63`：`deleteMany` 加 `viewportLabel: { notIn: ['security-report', 'audit-report', 'compare-report'] }`，報告只受各 checker 的 20 份上限管；註解寫明原因。
- **受影響檔案**：`layouts/default.vue`、`pages/monitors/index.vue`、`pages/security-scan/index.vue`、`server/services/monitor/checkers/security-scan-checker.ts`、`server/services/monitor/checkers/site-audit-checker.ts`、`server/jobs/clear-old-data.ts`、`locales/zh-TW.json`、`locales/en.json`、`docs/SECURITY_SCAN.md`（更新入口與保留說明）、新測試 `tests/security-report-retention.test.ts`、擴充 `tests/audit-security-navigation.integration.test.ts`、`tests/security-scan-checker.test.ts`。
- **驗收**
  - unit：清理 job 用假 prisma 驗證 `deleteMany` 條件含 `notIn` 三個 label；checker 注入會丟錯的 `saveReport`，斷言 `msg` 含 `report not saved` 且 console.warn 被叫到。
  - integration（瀏覽器）：建 150 個 http 監控＋1 個 WSA 監控（id 最大）＋用 `prisma.visualCheckArtifact.create` 塞兩份 `security-report`；開 `/security-scan`，歷史下拉包含該監控、歷史表有兩列；側欄「安全」可點且 `aria-current`；`/monitors` 有三個獨立連結。
  - 部署：`node scripts/deploy-lab.mjs` 成功（線上 build ID＝本次），`/_nuxt/builds/latest.json` 時間戳大於 12-08；R-live 四步重跑一次並截圖；worker log 沒有 `report save failed`。
- **風險**：push 會把 130 個 commit 公開到 GitHub（使用者同意後才做）；部署含 7 個 migration 與舊型別轉換（第 5.2 節）；`type=` 查詢多打一次 API（可接受）。
- **DB schema**：無。

### I2 安全總覽頁 `/security`

- **目標**：一頁回答「所有網站現在的安全等級、哪些有未處理／新增的高風險發現、上次掃描時間」，並從 dashboard 帶一張安全卡。
- **程式改動**
  1. 新 API `GET /api/v1/security/overview`（`server/api/v1/security/overview.get.ts`）：一條 SQL（`DISTINCT ON (monitor_id)` 取每個 WSA 監控最新 `security-report`）＋ `security_finding_states` 依監控彙總 open 數（依嚴重度）與最近 7 天新出現數；回 `{ monitors: [{ id, name, url(host only), grade, score, riskLevel, findingCount, openBySeverity, newLast7d, lastScanAt, minScore, status }], totals: { byGrade, monitors, openHigh } }`，限 workspace／environment，上限 500。純讀，沿用 `redactSecurityReport` 的去敏感欄位。
  2. 新頁 `pages/security/index.vue`：等級分佈條、表格（可依等級／風險／名稱排序、篩選「只看有未處理 high 以上」）、每列連到 `/monitors/{id}#security`、按鈕「立即掃描」（沿用 `/security-scan`）。空狀態引導建立 WSA 監控。
  3. 側欄「安全」改指 `/security`；`/security-scan` 頁頂加「← 安全總覽」。
  4. `pages/dashboard/index.vue`：憑證到期卡旁加「安全狀態」卡（等級分佈＋未處理 high 數＋連到 `/security`）。
  5. MCP：既有唯讀工具 `list_security_findings` 不動；可選加 `get_security_overview`（同一個 util）。
- **受影響檔案**：新 `server/api/v1/security/overview.get.ts`、新 `server/utils/security-overview.ts`、新 `pages/security/index.vue`、`layouts/default.vue`、`pages/dashboard/index.vue`、`pages/security-scan/index.vue`（返回連結）、`locales/*.json`、`docs/REST_API.md`、OpenAPI（`server/api/swagger-json.get.ts` 或對應 schema 檔）、新 `tests/security-overview.test.ts`（純函式彙總）、新 `tests/security-overview.integration.test.ts`。
- **驗收**：integration 建 3 個 WSA 監控（A／C／F 三份報告＋對應 finding states），總覽表三列、等級分佈 1/1/1、「只看未處理 high」只剩一列；跨 workspace 看不到；viewer 可讀；dashboard 卡數字一致；手機 390px 不裁切。
- **風險**：彙總查詢在 2000 個監控時的成本（用 `DISTINCT ON`＋索引 `(monitor_id, checked_at desc)` 既有）；`url` 去敏感只留 host。
- **DB schema**：無。

### I3 監控詳情與列表的安全呈現

- **目標**：在監控詳情頁直接讀到發現內容；列表／dashboard 對分數型監控顯示分數與等級而不是毫秒。
- **程式改動**
  1. 新元件 `components/monitor/SecurityReportFindings.vue`：吃一份去敏感報告，列出發現（嚴重度徽章、標題、位置、修正建議可展開、CWE／參考連結），嚴重度排序、可篩選；文字用 `shared/security-finding-text.ts` 既有的在地化。
  2. `pages/monitors/[id]/index.vue`：最新一份報告展開 `SecurityReportFindings`（較舊只留分數＋差異，沿用健檢面板的做法 :230-231）；把 WSA 分數卡（:397-417）移到報告面板之前；報告面板加 `id="security"` 錨點（I2 連過來）；面板標題加「在安全掃描頁開啟歷史」連結 `/security-scan?monitorId={id}`（`/security-scan` 讀 query 預選）。viewer 的 `wsaConfig` 退回時改用 `monitor.type` 推斷，不假設兩半都啟用。
  3. `pages/monitors/index.vue:115`：抽 `utils/monitor-list-density.ts`（既有）或新 `utils/monitor-score.ts` 的 `pingLabel(monitor)`：`SCORE_MONITOR_TYPES`（`shared/monitor-types.ts:26`）顯示「分數：85/100」，其他顯示毫秒；dashboard 三處重複判斷（:173、:174、:243）與 `pages/reports.vue:28` 改用同一個 helper。列表加等級徽章（取自最新心跳 `msg` 的 `(A)` 太脆弱 → 改由列表 API 的 `monitorListDTO` 多回 `latestScore/grade`？**不**：避免動 DTO，先只用 ping 顯示分數，等級留在詳情與 `/security`）。
  4. 把詳情頁殘留的中文寫死字串改成 i18n 鍵（只處理安全／健檢面板範圍，不擴散）。
- **受影響檔案**：新 `components/monitor/SecurityReportFindings.vue`、`pages/monitors/[id]/index.vue`、`pages/monitors/index.vue`、`pages/dashboard/index.vue`、`pages/reports.vue`、`pages/security-scan/index.vue`（讀 `monitorId` query）、新 `utils/monitor-score.ts`、`locales/*.json`、新 `tests/monitor-score.test.ts`、擴充 `tests/website-security-audit-browser.integration.test.ts`。
- **驗收**：unit：`pingLabel` 對 16 種型別的輸出；integration：WSA 監控塞一份含 3 個 finding 的報告 → 詳情頁出現 3 列發現、可展開建議、分數卡在報告面板之上、`#security` 可捲到；列表該監控顯示「分數」不顯示「ms」；英文介面無中文殘留（面板範圍）。
- **風險**：詳情頁 1872 行單檔再長；建議新元件抽出、不重排其他區塊。
- **DB schema**：無。

### I4 被動檢查補強

- **目標**：補齊使用者點名但現在沒有的被動檢查；新規則預設嚴重度低，不讓既有監控突然 DOWN。
- **新規則**（全部在 `server/services/security-scan/scan.ts` 既有 headers／redirect／tls 分支內，型別在 `shared/types/security-scan.ts`；不新增類別）
  | rule | 嚴重度 | 做法（被動） |
  | --- | --- | --- |
  | `redirect.http_not_upgraded` | medium | 目標是 https 時，另對 `http://host/`（同 path）送一次 GET、`redirect: manual`、同一套 SSRF 守衛；非 301/302/307/308 到 https 同 host → 報；回 2xx → 另標 `redirect.http_served_in_clear`（high） |
  | `headers.hsts.no_subdomains`／`headers.hsts.not_preload_ready` | low／info | 解析既有 HSTS 字串 |
  | `headers.cors.permissive` | medium | 回應 `Access-Control-Allow-Origin: *` 且 `Access-Control-Allow-Credentials: true`，或 ACAO 反射任意 origin（只看既有回應標頭，不送 Origin 探測） |
  | `headers.coop.missing`／`headers.corp.missing` | info | 缺 `Cross-Origin-Opener-Policy`／`Cross-Origin-Resource-Policy` |
  | `headers.xss_protection.legacy` | info | 存在已廢棄的 `X-XSS-Protection` |
  | `tls.cert.sha1_signature` | high | `tls-probe.ts` 回傳 `cert.signatureAlgorithm`（Node `getPeerCertificate(true)` 無直接欄位 → 用 `X509Certificate` 解析 `raw`）；`tls-grade.ts` 加 finding |
  | `tls.cert.expiring` 分級 | 沿用 | 到期 ≤7 天 critical、≤14 high、≤30 medium（對齊 `cert-expiry-notification.ts` 的 7／14／21 與 `settings/tls-expiry`，I6 統一） |
- **受影響檔案**：`server/services/security-scan/scan.ts`、`tls-probe.ts`、`tls-grade.ts`、`shared/types/security-scan.ts`、`shared/security-finding-text.ts`（在地化）、`docs/SECURITY_SCAN.md`（規則表）、`tests/security-scan.test.ts`、`tests/security-headers.test.ts`、`tests/tls-grade.test.ts`、新 `tests/security-redirect-upgrade.test.ts`（本機 http 伺服器：301→https／200 明文／連不上三種）。
- **驗收**：unit 全綠；對本機假伺服器掃描時多出對應 finding；既有測試中「分數不變」的斷言若因新 info 規則破掉，只能調測試夾具、不能改分數權重；排程掃描對外多送 1 個請求（寫進文件「每次掃描請求數」）。
- **風險**：`redirect.http_not_upgraded` 是 medium（扣 6 分），可能讓 `minScore` 剛好及格的監控轉 DOWN → 上線說明寫明、提供 `ignoreRules` 範例；對 http 連線逾時要短（3 秒）。
- **DB schema**：無。

### I5 排程掃描的敏感路徑探測（已驗證擁有權才做）

- **目標**：使用者自己的網站能在排程中檢查 `/.env`、`/.git/config` 等 6 條固定路徑是否公開，而不必每天手動跑 active_light。
- **設計**（沿用既有機制、不新增主動行為）
  1. WSA 設定 `security.exposure: { enabled: boolean, maxProbes: 0–6 }`（`securityScanConfigSchema` 加選填欄位；表單在 `components/monitor/MonitorForm.vue` 的 WSA 區塊加勾選與說明）。
  2. 排程掃描時，若 `exposure.enabled`：用 `verify.ts` 既有的 `verifyOwnershipFor` 以**儲存的 token**（`Setting securityScan.verifyTokens`，同 workspace＋host）做 DNS TXT 或 well-known 驗證；通過才把 profile 升成 `active_light`（只開 `exposure` 類別、模板不跑），失敗則維持 passive 並在報告 `warnings` 加 `OWNERSHIP_UNVERIFIED`、心跳 `msg` 提示「擁有權未驗證，略過路徑探測」。
  3. 守門：仍是 HEAD、固定 allowlist、不看內容；每個監控每 24 小時最多跑一次探測（用最新 `security-report` 的 `limits.probedAt` 判斷），避免 5 分鐘一次的監控對自家站狂敲。
  4. `/security-scan` 的「排程」按鈕在 active_light 且已驗證時，預設帶上 `exposure.enabled: true`。
- **受影響檔案**：`server/services/monitor/checkers/security-scan-checker.ts`、`server/services/security-scan/scan.ts`（profile 決定處）、`server/services/security-scan/verify.ts`（新增「用儲存 token 驗證」的入口，不收使用者輸入）、`components/monitor/MonitorForm.vue`、`pages/security-scan/index.vue`、`shared/types/security-scan.ts`、`docs/SECURITY_SCAN.md`（更新「排程永遠被動」那段）、`tests/security-scan-checker.test.ts`、`tests/security-auth-scan.test.ts`、新 `tests/security-exposure-scheduled.test.ts`（假 verify：通過／不通過／24h 內已跑）。
- **驗收**：unit：三種情境的 profile 與 warnings；已驗證時 `exposure` finding 進報告且 `limits.probes ≤ maxProbes`；未驗證時沒有任何 HEAD 送出（用假 fetcher 計數）。integration：WSA 表單勾選後 body 正確、詳情頁顯示警告。
- **風險**：政策面 —— 這是對使用者自己已驗證擁有權的網站做 6 次 HEAD，仍屬「一般 GET／HEAD」範圍，但**必須**在表單文案寫明；token 90 天到期後會自動降回 passive（要在詳情頁提示「擁有權驗證已到期」）。
- **DB schema**：無（沿用 `Setting`）。

### I6 憑證到期與 TLS 一致化

- **目標**：三套憑證到期邏輯（HTTP 監控通知、憑證總覽頁、安全掃描 finding）用同一個門檻；WSA 監控也進憑證總覽。
- **程式改動**
  1. `server/utils/tls-expiry-settings.ts` 的 `parseTlsExpiryDays` 成為唯一門檻來源：`cert-expiry-notification.ts` 的 `DEFAULT_NOTIFY_DAYS` 改讀它；`tls-grade.ts`／`scan.ts` 的 `tls.cert.expiring` 分級對齊；`shared/certificate-overview.ts` 的 `soon` 判斷對齊。
  2. 安全掃描報告的 `tls` 摘要（`SecurityTlsSummary`，`74fe7d2` 已有）在排程存檔時同步寫回 `monitor.tlsInfo`（WSA 監控目前 `tlsInfo` 為空 → 不會出現在 `/monitors/certificates`）；`certificateOverview` 因此自動納入 WSA 監控。
  3. `/monitors/certificates` 每列加「TLS 等級」（有安全報告時）與「安全報告」連結；`settings/tls-expiry` 頁說明文字更新。
  4. 到期通知：WSA 監控沿用 `checkCertExpiryNotifications`（在 `commit-result.ts` 既有呼叫點判斷有 `tlsInfo` 即送）。
- **受影響檔案**：`server/utils/tls-expiry-settings.ts`、`server/services/monitor/cert-expiry-notification.ts`、`server/services/security-scan/tls-grade.ts`、`server/services/monitor/checkers/security-scan-checker.ts`、`shared/certificate-overview.ts`、`pages/monitors/certificates.vue`、`pages/settings/security.vue`（若門檻設定在此）、`locales/*.json`、`tests/certificate-overview.test.ts`（若無則新增）、`tests/tls-grade.test.ts`、`tests/cert-expiry-notification.test.ts`。
- **驗收**：unit：門檻改 30 天時三處同時改變；integration：WSA 監控掃完後出現在 `/monitors/certificates`，等級欄有值；`settings/tls-expiry` PUT 後總覽的 `soon` 計數變化。
- **風險**：`monitor.tlsInfo` 是加密／JSON 欄位，寫入要沿用 `hydrateMonitor`／`monitorSecretUpdate` 的路徑（參考 12-08 `150d691` 修過的「加密欄位明文寫入」問題）；舊 `security-scan` 型別心跳不受影響。
- **DB schema**：無。

### 不在這次範圍（記下來，待使用者決定）

- 主動式掃描（注入、模糊測試、port scan）：明確不做。
- 多地點檢查（D1／D2）：需新表與排程改造，見 `20261206-1735…` 計畫書末段。
- 列表 DTO 多回最新分數／等級：要動 `monitorListDTO` 與快取，I3 先不做。
- deploy repo 與 repo 內 chart templates 同步（autoscaling／db-budget）：另開 Spec。

---

## 7. 驗證方式（給 Opus）

| 層 | 指令／方法 |
| --- | --- |
| 單元 | `npm test`（`scripts/test-unit.mjs`，node:test＋tsx，**不做型別檢查**）→ 另跑 `npm run typecheck` |
| 整合 | `npm run build` 一次 → `node scripts/test-integration.mjs tests/<a>.integration.test.ts tests/<b>…`（harness 自建隔離 DB、起 `.output/server/index.mjs`、Playwright Chromium） |
| 畫面 | 整合測試內截圖到 `docs/screenshots/`；手機 390px 與桌機各一張；亮暗色都看 |
| 部署 | `node scripts/deploy-lab.mjs`（先 `--dry-run`）；成功判準＝線上 `/_nuxt/builds/latest.json` 的 id 等於本次 `.output/public/_nuxt/builds/latest.json` |
| 線上 | R-live 四步；用 REST（`x-workspace-id`／`x-environment-id` 標頭，見 `scripts/verify-deployed-rest.mjs`）而不是直接進 DB |

## 8. 待使用者決定

1. 同意 push `iterate/uptime-20261122` 的 130 個 commit 到 GitHub，並以 `deploy-lab.mjs` 部署 lab（含 7 個 migration、舊型別轉換）？—— I1 的前提。
2. I4 的 `redirect.http_not_upgraded` 設 medium（可能讓分數剛好及格的監控轉 DOWN）還是 low？
3. I5 的排程路徑探測預設關、由使用者在每個監控勾選（建議），還是已驗證擁有權就預設開？
4. 側欄「安全」要放在「監控」下面還是「報表」旁邊？（I1 先放監控群組之後）

## 9. 驗證紀錄

### 2026-12-11 I1–I3（Opus 子代理；分支 `iterate/uptime-security-20261211`，從 `66aa718` 開出；worktree `/home/mark/projects/uptime-security-20261211`）

| 項 | commit | unit（`npm test`） | `npm run typecheck` | 整合測試（隔離 PG＋`nuxi build`） |
| --- | --- | --- | --- | --- |
| I1 | `4073a76` | 635/635 | ✅ | `audit-security-navigation` 2/2 |
| I2 | `0dc03c7` | 641/641 | ✅ | `security-overview` 1/1、`audit-security-navigation` 2/2 |
| I3 | （本 commit） | 643/643 | ✅ | `website-security-audit-browser` 2/2、`report-diff-browser`、`security-overview`、`audit-security-navigation`、`dashboard-filters-browser`、`monitor-list-density-browser`、`certificate-overview` 全過；`zh-tw-pages-browser` 只因環境缺 `@iconify-json/*`（worktree 的 node_modules 副本沒有這三個套件，所有圖示含既有的都載入失敗）而在最後的圖示斷言失敗，頁面文字斷言全過 |

與計畫的差異（都已寫進程式註解／文件）：

- I1-2「兩站比較」：`/site-audit` 沒有 `mode` query，改用錨點 `/site-audit#site-compare`（在 `SiteCompare.vue` 根節點加 `id`）。
- I1-1 側欄「安全」放在「群組」之後；`/site-audit`、`/security-scan`、`/security` 都亮「安全」，「監控」不再亮。側欄判斷改用去掉語系前綴的路徑。
- I1-3 歷史下拉抽成 `utils/security-history-monitors.ts`（依型別、沿 `nextCursor` 翻頁，每型別最多 50 頁；editor 逐一讀設定排除 `security.enabled === false`，併發 4）。
- I1-4 `site-audit-checker.ts` 的 site-compare 保存失敗也一併記 log＋訊息註明。
- I2-1 **API 路徑改為 `GET /api/v1/monitors/summary?view=security`**：另開 `server/api/v1/security/overview.get.ts` 會讓 Nitro typed routes 推導觸發 TS2589（報在無關的 `$fetch` 呼叫上，typecheck 紅），沿用專案既有做法併進既有路由。最新報告用 `LATERAL … LIMIT 1`（同一索引）而非 `DISTINCT ON`。彙總純函式放 `shared/security-overview.ts`（頁面與 dashboard 共用型別），`totals` 另加 `scanned`、`monitorsWithOpenHigh`、`newLast7d`、`truncated`。MCP 的 `get_security_overview`（可選）沒做。
- I2-2 手機版 `/security` 改卡片清單（表格欄位多，窄螢幕會被裁切）。
- I3-3 `pingLabel`／`pingUnit` 放 `shared/monitor-score.ts`（放 `utils/` 並 import `shared/` 的值，`nuxi build` 會解析失敗）。dashboard、報表原本的型別清單漏了 `site-compare`，改用 `isScoreMonitorType` 後一併修正。
- I3-4 安全／健檢面板沒有寫死的中文字串；英文介面殘留是嚴重度／風險原樣顯示（`high`、`critical`），改成 i18n（`report-diff-browser` 的斷言隨之改成 `High → Critical`）。
- I3-2 viewer：拿不到設定時以「有沒有報告」推斷哪一半有開，沒有報告的那一半顯示「尚無報告」而不是「未包含」、不顯示空面板、不顯示門檻。

未做：部署、push、R-live（需要使用者登入正式站）——留給主 session。

### 2026-12-11 部署、I4–I6、建立監控回饋修正（主 session）

| 項 | commit | 驗證 |
| --- | --- | --- |
| 部署 I1–I3 | `66aa718`→`de76918` | `deploy-lab.mjs` 兩個網域、build id 都對；第一次部署圖示全不見：deploy worktree 的 node_modules（11-30）缺 `@iconify-json/heroicons／lucide／simple-icons` → `npm ci`（再 `git restore yarn.lock`）後重部署恢復 |
| I4 被動檢查擴充（Sonnet 子代理） | `f2f652f`、`3e68238`，合併 `de76918` | 新規則：HTTP 未升級／明文服務、HSTS 缺 includeSubDomains／未達 preload、CORS 過寬、COOP／CORP 缺、舊 X-XSS-Protection、SHA-1 簽章；unit 全過 |
| I6 憑證門檻一致化 | `8583c42` | 門檻來自 tls-expiry 設定（預設 7/14/21）；WSA 監控寫 `tlsInfo` 並出現在 `/monitors/certificates`；整合 `certificate-overview` 2/2 |
| I5 排程路徑探測 | `504dd7d`，合併 `1ae6ccc`（解 `security-scan-checker.ts` 衝突，兩邊都留） | 預設關、需已驗證擁有權、24 小時最多 6 個 HEAD；整合 `security-exposure-scheduled` 1/1 |
| 建立沒反應 | `0c4ae7d` | 根因：Nuxt UI 通知的定位 class 沒產生（`main.css` 沒 `@import "@nuxt/ui"`），全站 toast 都跑到頁面最底下看不到；加 `@source inline(...)`＋不透明底色；名稱空白時欄位提示並捲動聚焦；整合 `monitor-create-feedback-browser` 通過；lab 已部署 |
| I5／I6 整合測試補跑 | 本 commit | 第一次失敗兩處都是測試假設：等級欄 innerText 沒空白（`BSecurity`）、編輯存檔回 `/monitors` 不是詳情頁；修測試後 3/3 |

最終：unit 672/672、typecheck ✅。行為變化（要讓使用者知道）：預設門檻下憑證剩 22–30 天不再扣分、「即將到期」從 30 天縮成 21 天；I4 新規則會讓部分監控少幾分。

MCP `get_security_overview` 補做（下一個 commit）：沿用 `server/utils/security-overview.ts`，`onlyAttention` 篩低於門檻／未處理高風險／down；`mcp.integration` 20/20。

chart 對齊：deploy repo `41097f59` 補上 `autoscaling.yaml`、`db-budget.yaml`、`application.yaml` 的 autoscaling 判斷與 values（lab 值 `helm template` 前後逐字相同）；repo 補回 deploy repo 才有的 `artifact-prune.yaml`。兩份 chart 只剩 `values-lab.yaml`（由 `deploy-lab.mjs` 寫）不同。

仍未做：R-live（登入後實際畫面，需使用者）、`main` 合併。

## 10. AI 協作紀錄

- 目標確認：使用者要「監控頁面優化＋資安檢查」，補充「security 看不到報告」為第一優先。
- 關鍵發現：線上是 12-06 11:32 的 build（`origin/iterate` tip），12-08 部署卡在 loader；安全功能第二波 130 個 commit 全在本機未推送。
- 決策：✅ 不重做引擎，先把已有的東西部署並做出入口／總覽；✅ 新檢查只做被動；✅ 全部迭代不動 schema；❌ 不在 codex 分支或已合併的 ux 分支動工。
- 未能驗證：線上登入後的實際畫面（需使用者輸驗證碼）—— 列為 I1 第一步 R-live。

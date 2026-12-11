# Security scan（網站弱點／滲透檢查）

SealWatch 的 bounded 網站弱點檢查。設計參考 [`markku636/ai-security-monitor`](https://github.com/markku636/ai-security-monitor) 的
website scan（兩層 profile、擁有權驗證、統一 finding 格式），並重用本專案 site-audit 的 SSRF-strict HTTP 執行器。

> **授權**：只掃你擁有、或已取得書面授權的網站。對別人的系統做主動探測可能違法。
> 被動模式也會對目標送出 HTTP 請求；active_light 會另外要求你先證明擁有權。

## 排程：Website Security audit 監控

排程掃描不再是獨立的監控類型：2026-12-08 起 Website audit 與 Security scan 合併成 **Website Security audit**
（`website-security-audit`）。設定是 `{ url?, audit: {...}, security: {...} }`，`security` 收原本的
`minScore`、`categories`、`failOn`、`ignoreRules`、`alertOnNew`、`crawl`；任一半可設 `enabled: false`。
兩半都達標才 UP，心跳記較低的分數；兩份報告分別保存在監控詳情頁的「Website audit reports」與「Security scan reports」。
排程預設是被動掃描。舊的 `security-scan` 監控在啟動時自動轉換，行為不變。

**排程的敏感路徑探測（選填，預設關）**：在監控的安全掃描設定勾選「檢查敏感路徑是否公開」（`security.exposure: { enabled: true, maxProbes?: 0–6 }`，
預設 6）。每次排程時：

1. 距離上次探測（最新一份有 `limits.probedAt` 的報告）不到 24 小時 → 不送探測，沿用上次的 exposure 發現（報告 `warnings` 記
   `EXPOSURE_CARRIED`），避免發現在兩次探測之間被當成「已解決」。
2. 否則用 **已儲存** 的驗證碼（`Setting securityScan.verifyTokens`，同 workspace＋host 最新的一組；不收任何使用者輸入）確認擁有權：
   沒有驗證碼或已超過 90 天 → 不送任何請求，記 `OWNERSHIP_UNVERIFIED`／`OWNERSHIP_EXPIRED`；否則先查 DNS TXT，不符再讀一次驗證檔（GET）。
3. 驗證通過才以 `active_light` 掃描，只跑 exposure 的 HEAD 探測（固定清單、不看內容、`strictPrivate` 守衛），**不跑偵測模板**；
   報告記 `limits.probedAt`。驗證不通過時維持被動，心跳訊息加註 `ownership not verified, path probes skipped`
   （到期為 `ownership verification expired, …`），監控詳情頁的報告面板也會提示。

在 `/security-scan` 以 Active light 掃描且驗證通過後按「排程」，建立的監控會預設開啟這個選項（探測數沿用頁面上的上限）。
排程掃描拿到的伺服器憑證會寫進監控的憑證快取（`monitors.tls_info`，與 HTTP 監控同一條寫入路徑），所以 Website Security audit
監控也會出現在 `/monitors/certificates`（附最新報告的 TLS 等級），勾選「憑證到期通知」時沿用 HTTP 監控的到期通知。

## 兩種掃描層級

| Profile | 需要做什麼 | 會檢查什麼 |
| --- | --- | --- |
| `passive`（預設） | 登入並有 editor 權限 | 與一般瀏覽器相近的少數請求：HTTP／重新導向、TLS 憑證狀態、security headers、cookie 屬性、DNS SPF／DMARC、技術指纹與舊版特徵 |
| `active_light` | 先取得驗證碼並放到 DNS TXT 或 `/.well-known/sealscan-verify.txt` | 上述全部，再加上 6 條固定路徑的 **HEAD** 探測（`/.env`、`.git/config`、`.DS_Store`、`/server-status`、`/actuator/env`、`/phpinfo.php`） |

不做注入、模糊測試、暴力破解或 DoS；不執行遠端程式碼；不把目標資料送給第三方。

## 證明擁有權

1. 在 `/security-scan` 選擇 **Active light**，按 **Get verification code**。
2. 選一種方式放置驗證碼（有效 90 天，重新取得會輪替舊碼）：
   - **DNS TXT**：`_sealscan-verify.<host>` 的值設為 `sealscan-verify=<token>`。
   - **驗證檔**：`https://<host>/.well-known/sealscan-verify.txt` 的內容為 `<token>`（可含結尾換行）。
3. 選對應方式、貼上 token，再執行掃描。

驗證碼存在既有 `Setting` 表（`securityScan.verifyTokens`），不需要資料庫 migration；只比對完全相等的 token，且綁定 workspace 與 host。
伺服器端如果驗證失敗，引擎會自動把 `active_light` 降級成 `passive`，並在報告的 `warnings` 註記 `OWNERSHIP_UNVERIFIED`。

## 檢查項目

| 類別 | 規則範例 | 嚴重度 |
| --- | --- | --- |
| `headers` | 缺少 CSP／X-Frame-Options（有 CSP `frame-ancestors` 就不報）／X-Content-Type-Options／Referrer-Policy／Permissions-Policy、HSTS max-age 過短；HSTS 細項（`headers.hsts.no_subdomains` low：沒有 `includeSubDomains`；`headers.hsts.not_preload_ready` info：不符 preload 條件）；`headers.cors.permissive` medium（`Access-Control-Allow-Origin` 為 `*` 或 `null` 且 `Allow-Credentials: true`，只看既有回應、不送 Origin 探測，所以抓不到「反射任意 Origin」）；`headers.coop.missing`／`headers.corp.missing` info；`headers.xss_protection.legacy` info（值不是 `0` 才報）；CSP 品質（參考 Google CSP Evaluator：`unsafe-inline`〔有 nonce／hash 不報〕、`unsafe-eval`、過寬來源、JSONP 跳板主機、`object-src`、`base-uri`、只有 Report-Only）；跨網域 `<script>` 缺 Subresource Integrity | info–medium |
| `cookies` | 工作階段 cookie 缺少 Secure／HttpOnly／SameSite | medium–high |
| `tls` | 憑證過期（critical）／即將過期（依「TLS 憑證到期通知」的門檻天數分級：≤ 第一個 critical、≤ 第二個 high、≤ 最大的 medium；預設 7／14／21 天，與到期通知、憑證總覽同一組設定）、SAN 不含該 host、仍接受 TLS 1.0／1.1（只做 handshake，釘 IP 避免 rebinding）；`tls.cert.sha1_signature` high（伺服器憑證以 SHA-1／MD5 簽章，從 DER 讀簽章 OID） | high–critical |
| `dns` | 有 MX 但未發布 SPF／DMARC（沒有 MX 的網站不誤報）、SPF `+all`／沒有 all／多筆 SPF、DMARC `p=none`；有 MX 但沒有 MTA-STS（`_mta-sts` TXT，RFC 8461）或 TLS-RPT（`_smtp._tls` TXT，RFC 8460）；CAA（沿父網域往上查，RFC 8659） | info–high |
| `fingerprint` | `Server`／`X-Powered-By` 等版本揭露、舊版 jQuery（CVE-2020-11022／11023） | info–high |
| `redirect` | HTTPS 降級至 HTTP、過長的重新導向鏈；`redirect.http_not_upgraded` low（同 host 的 `http://` 沒有以 301／302／307／308 轉到 https）；`redirect.http_served_in_clear` medium（`http://` 直接回 2xx 明文） | info–high |
| `exposure` | 固定路徑回 200 且非 HTML（active_light 限定） | high |

每筆 finding 的格式仿 OCSF：`rule`、`key`（去重用）、`severity`、`title`、`detail`、`recommendation`、
`location`、`evidence`、`cwe`、`refs`、`tags`。分數從 100 扣分（info 0／low 2／medium 6／high 14／critical 30），
grade A–F，並回傳最高嚴重度 `riskLevel`。

## 每次掃描的請求數

被動掃描對目標網站送出的請求（不含 DNS 查詢與 TLS handshake）：

| 請求 | 數量 | 備註 |
| --- | --- | --- |
| 首頁 GET（最多跟 2 跳轉址） | 1–3 | 既有 |
| `http://` 升級探測 | **1** | 目標是 https 且為預設埠時才送；GET、`redirect: manual`（不跟轉址）、`strictPrivate` 守衛、逾時 3 秒、不帶登入標頭；連不上或回 5xx 只在報告 `warnings` 記 `HTTP_UPGRADE_PROBE_FAILED`，不產生 finding；`categories.redirect` 關閉時不送 |
| 同網域爬蟲 | 0（預設）；開啟時最多 `maxPages` | 見下節 |
| 敏感路徑 HEAD 探測 | 0（passive）；active_light 最多 6；排程開啟路徑探測時每 24 小時最多 6（`maxProbes`） | 見上文；排程驗證擁有權時另有 0–1 個驗證檔 GET（只在有未過期的已存驗證碼、且 DNS TXT 不符時） |

TLS 另有數個只做 handshake 的探測（不是 HTTP 請求）。

## 同網域爬蟲（選填）

`crawl: { maxPages }`（手動 2–25 頁、排程 2–10 頁）：從首頁 BFS，只爬同 origin、只 GET、深度 2、併發 2、
總時間 30 秒，遵守 robots.txt，略過登出／刪除類連結與非 HTML 資源。每頁跑被動的標頭、Cookie、mixed content、
表單規則；同一規則跨頁合併成一筆，evidence 帶受影響頁數。

## 攻擊面摘要

報告的 `surface` 只用已抓到的頁面、CSP 與憑證 SAN（不多送請求）：同站其他主機、只出現在憑證裡的名稱
（常是被遺忘的子網域）、第三方網域與用途（script／樣式表／iframe／表單／CSP）、表單入口點（方法、送往哪裡、
是否含密碼或檔案上傳）、跨網域 script 數與缺 SRI 的清單。

## 登入後掃描

`auth: { header: 'cookie' | 'authorization', secret: '<環境機密名稱>' }`：伺服器從目前環境解出機密，瀏覽器只送名稱。
登入標頭**每一跳都重新判斷**，只附加在與目標同 origin 的請求（子網域、http 降級、轉址到別站都不帶）；爬蟲與主動
探測沿用同一套規則。報告只標 `authenticated: true`，不含憑證。請用低權限的測試帳號。

## 發現生命週期與分流

排程掃描每次都和 `security_finding_states` 對帳：新出現建檔、仍在就更新最後出現與次數、消失標記已解決、
解決後又出現算重新開啟（每個監控最多追蹤 500 筆）。編輯者可把單一發現標成「接受風險」或「誤報」
（必填說明、可設到期、最長一年）：分流只讓 `failOn` 閘門與 `alertOnNew` 跳過那一筆，不改分數。

- `GET /api/v1/monitors/{id}/security-findings?state=open|resolved|triaged|all`（含平均修復時間）
- `PATCH /api/v1/monitors/{id}/security-findings/{findingId}` `{ "triage": "accepted", "note": "…", "expiresAt": "…" }`
- MCP 唯讀工具 `list_security_findings`、`get_security_overview`（總覽）

## 偵測模板（Nuclei 相容的安全子集）

在掃描頁「偵測模板」匯入 Nuclei 格式的 YAML（`POST /api/v1/security-templates`，同 `id` 再匯入是更新）。只接受：

- `http`（或 `requests`）1–2 個請求，`method` 只能 GET／HEAD，`path` 只能是 `{{BaseURL}}` 或 `{{RootURL}}` 後接固定路徑（1–3 條）；
- `matchers`：`status`、`word`、`regex`（`part` 為 body／header／all，`condition` and／or，`negative`、`case-insensitive`），`matchers-condition` and／or；
- regex 最長 200 字，拒絕巢狀量詞、反向參照與 lookaround（JS 沒有 RE2 的線性時間保證）。

其他功能（payload／fuzz、raw request、body、headers、DSL、非 HTTP 協定、其他主機）匯入時直接回 400 並說明原因。
「加入內建入門模板」（`POST /api/v1/security-templates`，body `{"starter": true}`）會加入 8 個與固定路徑探測不重複、且都比對回應內容的模板：
.svn/entries、wp-config 備份、.htpasswd、編輯器 SFTP 設定、寬鬆的 crossdomain.xml、ELMAH 錯誤記錄、公開的 OpenAPI 文件（info）、沒有 security.txt（info）。
模板只在**已驗證擁有權的 active_light** 掃描執行，與固定路徑探測同屬 `exposure` 類別；每次掃描最多 50 個啟用中的模板、
30 個請求，比對成功就產生 `template.<id>` 發現（同一模板只報一次）。排程掃描一律被動，不執行模板。

## 列印與 PDF

報告上方的「列印／PDF」只印報告本身：隱藏側欄、工作區列、掃描表單與按鈕，並展開所有發現區塊；在瀏覽器列印對話框選「另存為 PDF」即可得到給主管或稽核的 PDF，印完自動復原畫面。另可下載 JSON、CSV 與 SARIF。

## 開工單

每個發現都有「複製成 issue」（Markdown：嚴重度、類別、CWE、位置、說明、修正建議、證據、參考連結）與「開 issue」。
在發現清單上方設定 GitHub 或 GitLab（含自架）專案的 https 網址後，「開 issue」會打開該專案預填好標題與內容的新 issue 頁，
由使用者自己確認送出 —— SealWatch 不保存任何 token，專案網址只存在這個瀏覽器（localStorage）。

## 分享

報告可建立唯讀分享連結（`POST /api/v1/shares`，`kind: "security-scan"`，1／7／30／90 天、可撤銷）。
公開頁 `/share/{token}` 不需登入；快照內網址去掉 query／hash。

## 安全護欄

- 所有 HTTP 請求都經過 `strictPrivate` guard；DNS 解析與實際連線都擋 loopback／RFC1918／link-local／雲端 metadata，
  也擋 DNS rebinding（兩次解析都檢查）。
- 內建版本目錄只收錄能從公開文件查到、且可從被動指紋可靠判定的舊版本；其餘只陳述「看到什麼」，不憑空給 CVE。
- 主動探測只用固定 allowlist 的 6 條路徑、HEAD、次數可調（0–6），不看回應內容、不跟大量重新導向。
- 單次報告最多 100 筆 finding；API 限制每使用者 5 次/分、全域 2 個並行。
- on-demand 掃描不會寫入歷史；點報告上的 **Schedule hourly** 會建立 `security-scan` monitor（每小時）。
  排程一律用被動檢查（背景沒有即得擁有權驗證），分數進心跳、低於 `minScore`（預設 60）發 DOWN 通知；
  最近 20 份去敏感報告可由 `GET /api/v1/monitors/{id}/security-reports` 取得，監控詳情頁也有面板與 JSON 下載。
- 報告保留：排程報告（`security-report`／`audit-report`／`compare-report`）**不受** `keepDataPeriodDays` 清理，
  只受每個監控「最多 20 份」的上限管；心跳與視覺比對截圖仍依保留天數清掉（`server/jobs/clear-old-data.ts`）。
- 報告寫不進去（例如部署後 migration 沒跑）不影響判定，但 worker 會記 `[security-scan] report save failed`／
  `[security-scan] finding sync failed`，心跳訊息尾端也會帶 `· report not saved`／`· findings not synced`。

## 入口

- 側欄「安全」→ `/security` 安全總覽：所有開了安全掃描的監控的最新等級、未處理發現（依嚴重度）、最近 7 天新發現、上次掃描；
  可依等級／風險／名稱排序、只看有未處理 high 以上的監控，每列連到監控詳情的 `#security`。資料來自 `GET /api/v1/monitors/summary?view=security`。
  dashboard 有「安全狀態」卡（等級分佈＋未處理 high 以上數）。`/security`、`/security-scan`、`/site-audit` 都歸在側欄「安全」。
- `/security-scan`（即時掃描、批次、掃描歷史比較）頁頂有「← 安全總覽」。
- 監控詳情：分數卡（兩半各自最新分數）在報告清單之前；「Security scan reports」面板（錨點 `#security`）的最新一份報告直接列出發現
  （嚴重度由高到低、可依嚴重度篩選、展開看說明／修正建議／CWE／參考連結），較舊的只留分數與差異；標題旁「在安全掃描頁看歷史」
  連到 `/security-scan?monitorId={id}#scan-history`（預選該監控）。viewer 拿不到設定，不假設兩半都啟用：以有無報告推斷、不顯示門檻。
- 列表／dashboard／報表的分數型監控（網站安全健檢、兩站比較）顯示「分數：85/100」而不是毫秒（`shared/monitor-score.ts`）。
- 監控列表的「進階工具」有三個獨立連結：批次網站健檢（`/site-audit`）、安全掃描（`/security-scan`）、兩站比較（`/site-audit#site-compare`）。
- 掃描歷史的監控下拉依型別查詢並翻完全部頁（不受列表 API 預設 100 筆限制）；editor 會排除沒開安全掃描的 Website Security audit 監控。

## API

```sh
# 取得驗證碼（editor）
curl -b cookies.txt 'https://uptime.markkulab.net/api/v1/security-scan/verify-token?url=https%3A%2F%2Fexample.com'

# 被動掃描
curl -b cookies.txt -H 'Content-Type: application/json' \
  -d '{"url":"https://example.com"}' \
  https://uptime.markkulab.net/api/v1/security-scan

# 主動輕量掃描（需先放好驗證碼）
curl -b cookies.txt -H 'Content-Type: application/json' \
  -d '{"url":"https://example.com","profile":"active_light","verify":{"method":"dns-txt","token":"sealscan-…"},"maxProbes":3}' \
  https://uptime.markkulab.net/api/v1/security-scan
```

批次掃多站（1–20 筆，併發上限 3、保留順序、單筆失敗隔離，一律被動）：

```sh
curl -b cookies.txt -H 'Content-Type: application/json' \
  -d '{"urls":["https://example.com","https://example.org"]}' \
  https://uptime.markkulab.net/api/v1/security-scan/batch
```

完整欄位見 `/api/swagger-json` 的 `SecurityScanRequest`、`/v1/security-scan`、`/v1/security-scan/batch` 與
`/v1/security-scan/verify-token`。頁面也有 Batch scan 輸入框與 CSV 下載（公式注入防護）。

## 限制

這是一套**輕量、可自動化、可重複**的檢查，不是完整滲透測試：偵測模板只支援 Nuclei 的安全子集（沒有大型內建模板庫）、沒有port scan、
登入後掃描只支援帶一個 Cookie 或 Authorization 標頭（不會自動登入），也不保證涵蓋所有 CVE。需要正式弱掃報告時，仍應使用專業工具與人工驗證。

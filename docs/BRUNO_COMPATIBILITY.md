# Bruno declarative subset

使用官方 `@usebruno/lang@0.41.0`，不執行 Bruno runner、CLI、JavaScript 或外部檔案。接受帶相對路徑的 .bru manifest；UI 可選 collection 資料夾、一或多個 .bru、ZIP（瀏覽器端解壓，伺服器仍只收 files[]）、貼上單一 request，或本平台匯出的 manifest JSON。OpenCollection YAML 尚未支援（第 2 期）。

2026-11-15 起（[深度整合 Spec](specs/2026-11-15-bruno-deep-integration.md) 第 1 期）：folder 對應工作區群組、script/tests 改為「匯入但標示」、匯出改為 Bruno 可直接開啟的 .bru／ZIP。

| 功能 | 本輪行為 |
| --- | --- |
| HTTP | GET/HEAD/POST/PUT/PATCH/DELETE/OPTIONS；每個 request 僅一個 HTTP block |
| headers/query | enabled entries；同層重複拒絕；內層覆蓋外層；query 以 URLSearchParams 正確編碼 |
| body | none / json / text / `form-url-encoded`（`name: value` 每行，送出時 URL-encoded）；JSON 在靜態展開後驗證 |
| auth | none/inherit/basic/bearer；request > folder > collection；明確none不啟用閒置credentials |
| variables | request > inner folder > source/target environment > collection；disabled忽略；循環/缺值拒絕 |
| secrets | source env secret placeholders需填值或重用target；owner才可改target；secret依賴不能降成普通variables |
| target values | 既有target值與顯式secret輸入是opaque literal，內含`{{...}}`不會再次當程式或變數解析 |
| assertions | res.status/res.responseTime/res.text/res.body property/index/res.headers property；eq/ne/neq/gt/gte/lt/lte/in/notIn/matches/notMatches/startsWith/endsWith/length/between/exists/notExists/isNull/isNotNull/isEmpty/isNotEmpty/isJson/isNumber/isString/isBoolean/isArray/isDefined/isUndefined/isTruthy/isFalsy；最多 50 條；expected 用 JSON literal；matches 用線性時間安全比對子集（無群組/alternation/backref/lookaround/{}） |
| scripts/tests | `script:pre-request`、`script:post-response`、`tests`、`vars:post-response` 可匯入但**永不執行**；非空內容記在 `bruno_sources.ignored_blocks`，監測頁顯示「Not executed」。collection/folder 層的 script 會標到其下所有 request。依賴 script 產生的變數仍會因缺變數而被擋 |
| settings | `settings { encodeUrl: true }`（Bruno 預設）靜默略過；其他設定值會被標示為 settings 未套用 |
| folders | 每個有 request 的資料夾（含祖先）成為群組；名稱取 folder.bru `meta.name`，否則資料夾名；`seq` 成為排序。collection 根依「Place in group」：新群組（bruno.json name）、不分組、或指定既有群組 |
| query | request 有 `params:query` 時以它為準並移除 URL 上的 query（Bruno 會兩邊都寫，舊版會重複送出） |
| path params | `params:path` 的 `:name` token 在送出前代入值；名稱必須符合 `^[A-Za-z_][A-Za-z0-9_]*$` 且出現在 URL |
| unsupported | app、extends、typed annotations、OAuth/digest/NTLM/mTLS、multipart/files/XML/GraphQL/gRPC/WebSocket、自訂methods/未知semantic欄位；script/tests 永不執行 |
| metadata | `docs {}` 可在编辑器的 Docs 分頁讀寫並保留原文；bruno.json僅name/version/type/ignore，其他行為設定拒絕 |
| limits | 4000 requests/4500 files/20MiB source/128KiB每檔；10秒parse budget，檔間yield，最多2份解析且同user1份 |

preview不寫DB、不發網路、不回URL/headers/body/secret值；只顯示mapping、method、rule數及明確errors。commit重解析原檔，HMAC綁user/workspace/environment、manifest、environment狀態與source monitor configVersion，鎖列重查後原子寫入。create拒已存在identity；skip保留原項目；replace只改同source identity並暫停。source identity包含workspace、target environment、collectionId、source environment與path；不以顯示名稱覆寫。

source environment變更與監測寫入同一transaction。Monitor request配置與secret vars均AES-GCM；owner session才能改target environment，editor可重用已配置的target值。所有匯入監測預設paused，沒有匯入即執行或自動外部請求。

**Bruno 匯出（2026-11-15）**：`GET /api/v1/bruno/download`，限 owner session。`ids=單一` 下載 .bru；多個 ids、`groupId`（含子群組）或 `all=1` 下載 ZIP（最多 1000 筆）。依 Bruno 慣例：request 內容照存放值輸出（保留 `{{變數}}`），群組成為資料夾（folder.bru 帶名稱與 seq），環境變數寫值、環境 secret 只寫名稱；request 內的明文憑證（bearer token、basic 密碼、Authorization/Cookie/X-Api-Key 等 header）改成新的 secret 變數並列入環境檔。間隔／timeout 等平台設定寫在 `docs` 區塊。非 HTTP 類型或 Bruno 表達不了的監測會略過，ZIP 旁附 `<名稱>-skipped.json`。由 `server/services/bruno/collection-export.ts` 使用官方 `jsonToBruV2`／`envJsonToBruV2`／`jsonToCollectionBru` 產生。

**Redacted manifest（原有）**：匯出限owner、最多20 monitors與200 secret placeholders，給工作區外的人用。僅支援能表示成該子集的HTTP設定；timeout必須30秒、redirect10、TLS verify開啟、無proxy/upsideDown；any多rule、多個legacy status ranges等拒絕。URL/body/auth/query與header values用secret placeholders，原值不下載；header名稱及assertion定義會包含。原先被basic auth覆蓋的Authorization header不另匯出。schedule/通知/tag等association不在.bru表示範圍。匯出manifest需重新填secret值才能匯入；不是保密備份還原格式。

錯誤只回path/field/safe code，官方parser可能附原行的exception不出API與log。單次超過budget回明確錯誤；4000筆本機fixture匯入已另記錄實測，不代表任意複雜度輸入皆在10秒完成。


## Bruno 風格編輯器（2026-11-26）

`/monitors/{id}/edit` 選擇 Bruno monitor 後，**預設進入 UI editor**（可隨時切回 `Raw (.bru)`）：

| 分頁 | 內容 |
| --- | --- |
| Params | query/path 類型切換、增刪列、Bulk Edit（`name: value` 每行，`~` 代表停用；無效列會提示行號） |
| Body | none / json / text / form-url-encoded |
| Headers / Auth / Vars | 表頭與 basic/bearer 憑證（預設遮罩）、pre-request vars（可 Bulk Edit）、環境變數清單（可篩選、超過 50 筆會提示）與插入 |
| Script / Tests / Settings | 可直接編輯保留的 block；worker 永不執行，存檔原樣保留 |
| Assert | Expr / Operator / Value / Description，完整安全 operator 下拉 |
| Docs | `docs {}` block 可讀寫 |

- 切換順序為 `UI editor | Raw (.bru)`；工具列顯示目前使用的環境名稱，parse/stringify 時顯示 `Converting…`。
- `{{` 在任何欄位會彈出環境變數自動完成；secret 只顯示 `••••••`；Vars 分頁可篩選變數名稱。
- 任何監測的編輯頁都有 「Environment variables」 卡片可直接開啟環境變數對話框；對話框可一鍵 Copy token、以未存檔草稿即時 Preview、Reset changes，並可帶環境 id 深連結到 Settings → Workspaces。
- Settings → Workspaces 的環境變數editor同樣有 Copy token、草稿 Preview、Reset changes、非法名稱提示與 N/200 計數；兩處都提示存檔會重新排程該環境的所有監測。
- Auth 的 Password / Token 預設遮罩，勾選 `Show credentials` 才會顯示明文。
- Bulk Edit 遇到不合格式的列會在畫面列出行號，不會靜默丟棄。
- Assert 分頁的 Value  placeholder 會隨 operator 變化（如 `between` → `200 299`），並有 Quick add 一鍵加入現成斷言。
- URL 不是 http(s) 時即時提示並擋下 Send（`{{變數}}` 開頭的 URL 仍可送）；JSON body 即時驗證且允許 `{{變數}}`；同名且啟用的 params/headers/vars 會出現重複警告。
- 空白請求在 UI 填完 URL 就能 Send（不必先切 Raw）；Ctrl/⌘+Enter 立即 Send；分頁可用 ← / → 切換。
- 結果面板顯示 status / elapsed / Headers / Body / Assertions（含 actual 與「N passed / M failed」摘要）。
- Raw 模式可 Copy / Download `.bru`，或 Reset 回到已儲存版本。
- Bruno monitor 可用於單檔與 ZIP 匯出，以及 redacted manifest；字面值會轉成 secret placeholder。
- 既有 `.bru` 原文只對互動式 editor+ session 可讀；API key 維持 write-only。

## Bruno 測試套件監控（`bruno-suite`，2026-12-12 起）

多步的 Bruno collection 改成**一種監控型別**「Bruno 測試套件（多步）」：新增在 `/monitors/add?type=bruno-suite`，
編輯在監控表單，報告在監控內頁的「報告與發現」。計劃書：`docs/plans/20261212-0010-bruno-suite-as-monitor.md`。

- 一個監控依序跑 1–5 個 collection（每個最多 20 步）；全部通過＝UP，任一失敗＝DOWN，發通知、算可用率，
  維護時段、暫停、立即檢查、狀態頁都跟其他監控一樣。collection 之間失敗時可選「繼續跑完」（預設）或「停止後面的」。
- 檢查間隔最少 300 秒；整次檢查預算 110 秒（每個 collection 再受自己的逾時限制），用完的 collection 記為逾時。
- 心跳訊息只有 collection／步驟名稱與計數（例如 `1/2 collections failed · Checkout: step 3 "Create order" HTTP 500`），不含回應內容。
- 每次檢查每個 collection 一份逐步報告，可在監控內頁切換最近的檢查並下載 JSON／CSV／HTML。
- 一個 collection 只屬於一個監控；**刪除監控會連同底下的 collection 與報告一起刪**。要保留就先從監控移除（移除的 collection 會變成「未掛載」，可再加到別的監控）。
- 匯入 collection 在監控表單的對話框內完成（.bru 檔、ZIP、貼上單一請求、匯入 JSON）；套件專屬 secrets 只能由 owner 在匯入時給，寫入後不可讀回。
- `/bruno-tests` 與 `/bruno-tests/new` 轉到監控；`/bruno-tests/:id` 保留為 collection 的步驟編輯、單步重跑與報告頁（麵包屑回所屬監控），舊的報告連結（`?run=`）仍可開。
- **升級時的自動轉換**：啟動時把還沒掛到監控的舊套件一次轉成 `bruno-suite` 監控——原本有排程的建成啟用的監控並沿用原間隔
  （不足 300 秒拉到 300），手動的建成暫停的監控；監控擁有者是套件建立者，並掛上工作區的預設通知頻道。
  ⚠️ 原本排程失敗不發通知，轉換後**預設通知頻道會開始收到 DOWN**。轉換只做一次（設定鍵 `bruno_suite_monitor_backfill`，記錄建立的監控 id）。
- 套件不再有自己的排程：`PUT /api/v1/bruno/tests/:id` 帶 `scheduleIntervalSec` 會回 400，間隔改在監控上設定。
- 備份會帶上 collection（請求裡的字面值全換成 `{{佔位變數}}`，不含 secrets 與報告），還原成暫停、沒有 collection 的監控，
  collection 從備份檔重新匯入；監控即程式碼不支援這個型別（匯出略過，計畫／套用會回明確的錯誤）。
- 單一請求的 `bruno` 型別不變：一個 `.bru` 就是一個監控，不跑 scripts／tests、不擷取變數。

## Bruno 整合測試（2026-11-28；已併入上面的 `bruno-suite` 監控）

下面是 collection 執行本身的規則，監控與 `/bruno-tests/:id` 的手動執行共用。

多支 `.bru` 依序執行、逐筆報告；重用同一套 parser、HTTP 安全 guard 與 assertion 引擎。

- **`vars:post-response` 在此模式下會被執行，但只支援宣告式白名單**：`res.status`、
  `res.responseTime`、`res.headers.<name>`、`res.body[.<JSON path>]`；其他 JS／函式形式會在
  preview 回 `UNSUPPORTED_EXTRACTION` 並拒絕建立。一般的 Bruno monitor 仍然永遠不執行它。
- 萃取值只存在該次 run 的記憶體，可覆蓋到後續 step 的 URL／body／header／query／basic auth；
  不寫回環境、不進報告，也不會出現在 JSON／CSV 下載。
- 限制：20 steps、單步 10 秒、整次 180 秒、單一萃取值 4096 bytes、同時一個 suite 只能有一個 run
  （DB partial unique index；第二個請求回 409）。
- 報告只保存 status／HTTP status／耗時／assertion 摘要／萃取變數**名稱**，不保存 response body；
  assertion actual 值對含 token／secret／password／authorization／cookie／key 的路徑一律省略。

~~選用排程（2026-11-28）~~：2026-12-12 移除（API pod 的輪詢排程器已刪），排程改由 `bruno-suite` 監控的 worker 負責。
手動 run 仍有容量限制（同一使用者同時 1 個、全站 2 個、每分鐘 10 個）。

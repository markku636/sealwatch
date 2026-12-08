# SealWatch 優化／重構計劃 ＋ K8s Auto Scaling ＋ Datadog 對標 ＋ 安全掃描、網站比較、狀態頁升級

> 建立：2026-12-06 17:35｜最後更新：2026-12-06 18:00｜狀態：🔵 計劃已定，待開工
> 接續 `20261128-1512-continuous-until-0800.md`（OpenCode 停在 R238，prod rev978→980）。
> 本檔是計劃：每個 Phase 動工前補 Spec，驗收用 Playwright＋兩域 11/11。
> 決策表、Datadog、安全掃描、網站比較、狀態頁清單另有試算表版：<https://claude.ai/artifact/5EMY6oUd5vsBrTGnLCgCAH>

---

## 目錄

1. 現況摘要
2. 決策
3. 查證結果
4. 競品參考
5. Datadog 可抄功能盤點
   - 5.1 安全掃描優化盤點
   - 5.2 網站比較優化盤點
   - 5.3 狀態頁與全站下拉選單盤點
6. 分工原則（Opus／Sonnet 子代理）
7. Phases P0–P9
8. 順序與里程碑
9. 資料表異動
10. 風險
11. AI 協作紀錄

---

## 1. 現況摘要

| 面向 | 現況 | 問題 |
| --- | --- | --- |
| 架構 | Nuxt 4 + Prisma + PG16；`APP_ROLE=api\|worker`；PG `FOR UPDATE SKIP LOCKED` 佇列＋lease/fencing；API 用 PG LISTEN/NOTIFY 推 WebSocket | 架構本身已適合水平擴展 ✅ |
| 部署 | Helm `application.mode=artifact`：release 放在 local-path PVC，Pod 以 subPath 掛載 | RWO local-path 讓 Pod 只能跑在 PVC 那台 node，無法跨 node 擴展；R236 空 release 目錄造成全站 500 |
| 副本數 | api 2、worker 2，固定 | 無 HPA／KEDA |
| DB 連線 | 每 API ≈10、每 worker ≈9；2+2 ≈ 38 條 | 擴到 api 4＋worker 8 ≈ 112 條，超過 PG 預設 `max_connections=100` |
| 背景工作 | retention／rollup／cleanup 已用 advisory lock；`server/jobs/index.ts` 舊 croner 無呼叫點 | 舊 croner 是死碼 |
| 新增監控型別 | R238 加 `elk` 要改 7 處（checker、switch、supportedTypes、leases.ts SQL、META、MonitorForm、add.vue） | 型別沒有單一註冊點 |
| 排程型別 | 只有 HTTP／keyword／JSON（＋elk、site-audit、browser flow、push）有可取消的排程 adapter | TCP／DNS／gRPC 等舊型別標 unsupported |
| i18n | 73 語、en 1465 keys、zh-TW 0 缺；其餘語系各缺 150–203 key（≈14k）；很多內頁硬編碼英文 | 硬編碼英文永遠不會被翻譯；沒有 CI 閘門 |
| 下拉選單 | R234 改 `max-h-96`；OpenCode 量測 rev980 無裁切 | 使用者仍看到被切；OpenCode 讀不到截圖 |
| 根目錄 | 7 份 `*_PLAN.md`、`temp_response.html`、`check-db.js` 等 | 舊遷移文件混在根目錄 |

---

## 2. 決策

使用者 2026-12-06 17:40：「up to you，給我最好的選項參考市售軟體」。

| 問題 | 決定 | 參考的市售做法 | 階段 |
| --- | --- | --- | --- |
| worker 分組要加 DB 欄位？ | ✅ 加 `monitors.pool TEXT NOT NULL DEFAULT 'http'`＋索引 `(pool, next_run_at)`；只加不改，舊版程式忽略此欄 | Datadog／Checkly／Grafana 把「在哪裡跑」做成檢查的屬性（private location／probe）；之後 `region` 走同一機制 | P2 |
| 擴展器 | ✅ worker 用 **KEDA**（PostgreSQL trigger 讀佇列深度）；api 用原生 **HPA**（CPU／記憶體）。叢集沒裝 KEDA 就透過 v-terminal `/deploy` 以 GitOps 安裝 | Airflow、GitLab Runner 等佇列型工作的標準做法 | P2 |
| ELK 監控哪個元件 | ✅ 三個都支援，做成範本：Elasticsearch `/_cluster/health`（預設）、Kibana `/api/status`、Logstash `:9600/_node/stats`；型別仍是 `elk` | Datadog／Better Stack 的整合範本 | P0 |
| DB 連線 | ✅ 先調 PG `max_connections` 到 200，Helm render 時算預算、超過就 fail；超過 api 4／worker 8 才上 PgBouncer | 目前規模不需一步到位上連線池 | P1 |

---

## 3. 查證結果（2026-12-06 17:45，device shell 實查）

| 項目 | 結果 | 後續 |
| --- | --- | --- |
| 背景清理工作 | retention／rollup／clear-history／cleanup 已用 `pg_try_advisory_xact_lock`，多個 Pod 只會有一個在跑 | P1 只補測試確認 |
| 舊 croner 排程 | `initBackgroundJobs` 全 repo 沒有呼叫點 | P4 清除死碼 |
| 叢集是否已裝 KEDA | shell 讀不到 v-terminal MCP 金鑰，未查到 | P2 第一步查 |

---

## 4. 競品參考

| 競品 | 值得學的 | 對應到本計劃 |
| --- | --- | --- |
| Uptime Kuma 2.x | 2.0 加 MariaDB、rootless image；仍是單機 | 我們的差異化＝真正可水平擴展 |
| Checkly | Monitoring-as-Code、Playwright check、多地點 | 已有 MaC／browser flows；缺私有 probe／多地點 → P5 |
| Better Stack | 監控＋事件＋on-call／升級一體 | Backlog：on-call 輪值、升級規則 |
| OneUptime | 開源、可自架完整套件 | 自架市場直接對手；Helm chart 品質要追上 |
| Grafana Synthetic | private probes、k6 腳本 | worker pool＋region 的設計參考 |
| Gatus | YAML 宣告式、極輕量 | 型別註冊表重構後，一個檔定義一個型別 |
| **Datadog** | 見第 5 節 | P5、P6 |

---

## 5. Datadog 可抄功能盤點
   - 5.1 安全掃描優化盤點
   - 5.2 網站比較優化盤點
   - 5.3 狀態頁與全站下拉選單盤點

依「對 SealWatch 使用者價值 ÷ 工作量」排序。現況欄標「待查證」者是推論，動工前先確認。

| # | 功能 | Datadog 怎麼做 | SealWatch 現況 | 建議做法 | 優先 | 工作量 | 階段 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| D1 | 私有地點／多地點檢查 | 測試可從官方各地節點或自架在防火牆內的私有地點跑 | 只有單一叢集；已決定加 `pool` 欄位 | worker 加 `region` 標籤；新增 probe 模式：遠端 worker 只對外連 API、用 API key 領工作，不直連 DB | P0 | 大 | P2→P5 |
| D2 | N 個地點中 K 個失敗才告警 | 可設「任 2 個地點連續失敗 3 分鐘才通知」 | 單地點＋重試次數 | 告警條件加 K-of-M＋持續時間，降低誤報 | P1 | 中 | P5 |
| D3 | 排程化的多步驟 API 測試 | Multistep API test 串接多個請求，每步可擷取變數給下一步，並可排程 | Bruno multi-API suite 能串步驟、擷取變數，但只能手動跑，不進可用率與通知 | suite 可設成排程 monitor，失敗走既有通知；變數擷取沿用白名單 | P1 | 中 | P5 |
| D4 | 網路層檢查型別 | HTTP、SSL、DNS、WebSocket、TCP、UDP、ICMP、gRPC | 排程只支援 HTTP 系列＋elk、site-audit、browser flow、push | 補可取消、有資源上限的 TCP、DNS、TLS 憑證、gRPC、WebSocket adapter；走型別註冊表 | P1 | 中 | P4→P5 |
| D5 | 請求時間分段 | DNS／連線／TLS／首位元組時間分段，幫助找根因 | 只記總回應時間（待查證） | HTTP checker 記錄各階段時間，詳情頁畫瀑布圖 | P1 | 小 | P5 |
| D6 | SLO 與錯誤預算告警 | SLO 告警監看錯誤預算與燃燒速率 | 有可用率報表，無 SLO 物件 | monitor／群組可設 SLO（如 99.9%／30 天），顯示剩餘預算，燃燒過快就通知 | P1 | 中 | P5 |
| D7 | CI/CD 部署閘門 | 可從 pipeline 觸發測試，依結果擋部署 | 有 REST API＋MCP，沒有批次觸發與退出碼 | 批次 test-run API＋CLI＋GitLab CI 範本，失敗回非 0；接 v-terminal GitOps 部署前檢查 | P1 | 中 | P5 |
| D8 | 組合監控 | 用 `A && B` 把多個監控合成一個告警 | 無 | 新增 `composite` 型別，只讀其他 monitor 狀態；可抑制子監控的通知 | P2 | 中 | P6 |
| D9 | 異常偵測 | 依歷史趨勢與週期判斷異常，而非固定門檻 | 只有固定門檻斷言 | 用每小時 rollup 算「同一週內同時段」基準，回應時間偏離就告警 | P2 | 中 | P6 |
| D10 | APM trace 串接 | 對受測服務加追蹤 header，失敗結果可直接連到後端 trace | 無 | 檢查請求帶 W3C `traceparent`；詳情頁依設定的 Tempo／Jaeger 網址範本直接連過去 | P2 | 小 | P6 |
| D11 | 瀏覽器流程錄製 | Chrome 擴充套件免寫程式錄製瀏覽器測試步驟 | 宣告式步驟編輯器，手動加步驟 | 匯入 Playwright codegen 錄出的腳本，轉成白名單步驟（不執行任意 JS） | P2 | 中 | P6 |
| D12 | AI 自動調查根因 | 自動關聯測試結果、trace、log、基礎設施資料並給出根因假設 | 已有 Investigate 證據包＋唯讀 MCP | 失敗時用證據包＋MCP 產生 AI 摘要（可能原因、下一步），掛在事件上 | P2 | 小 | P6 |
| D13 | 自動修正定位器 | UI 變了會自動更新瀏覽器測試步驟 | 無 | 先做：定位失敗時試 role／text 備援定位並標「已改用備援」，不自動改設定 | P3 | 大 | Backlog |

**不抄的**：Datadog 的 RUM、log 管理、基礎設施指標屬全端觀測平台範圍，與 SealWatch 定位（自架合成監控）不符；需要時用 D10 串到既有工具即可。

---

## 5.1 安全掃描（Security scan）優化盤點

現況（`docs/SECURITY_SCAN.md`）：passive 檢查 headers／cookie／TLS 憑證／DNS SPF·DMARC／指紋；`active_light` 在證明擁有權後做 6 條固定路徑 HEAD 探測；不做注入、模糊測試、port scan、登入後掃描。文件自己也寫「不是完整滲透測試」。

參考：OWASP ZAP baseline（爬站＋被動掃描，可對 production 跑；full scan 會送真 payload，只適合 staging）、Nuclei（YAML 模板、依標籤／嚴重度選、CI 依嚴重度擋）、Detectify（EASM，持續探索攻擊面）、Intruder／Pentest-Tools（大量漏洞定義、偵察工具、弱點分流）、Qualys SSL Labs（TLS 評分）。

| # | 功能 | 市售參考 | SealWatch 現況 | 建議做法 | 優先 | 工作量 |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | 同網域被動爬蟲 | ZAP baseline：先爬站再對每個請求做被動檢查 | 只檢查輸入的單一 URL | 同源、有頁數與時間上限的爬蟲（SPA 用 Playwright），每頁跑既有被動規則 | P0 | 中 |
| S2 | 發現項生命週期與基準線 | ZAP baseline ratchet：既有問題不擋 PR，只擋新的 | 每次掃描獨立，無法標記已修、誤報、接受風險 | finding 用 key 去重，狀態：新／未修／已修／誤報／接受風險；報告顯示和上次的差異 | P0 | 中 |
| S3 | 弱點庫比對 | Intruder、Pentest-Tools 以大量漏洞定義比對 | 掃描與 `/settings/vulnerability-db` 各自獨立；版本目錄是手動小清單 | 指紋（產品＋版本）對 OSV／NVD／CISA KEV 自動比對，KEV 收錄者優先標示 | P1 | 中 |
| S4 | TLS 深度檢查 | SSL Labs 式評分 | 只看憑證效期、SAN、是否接受 TLS 1.0／1.1 | 加密套件列舉、弱套件、憑證鏈完整性、OCSP stapling、HSTS preload 資格，給 A+–F | P1 | 中 |
| S5 | 攻擊面探索 | Detectify EASM：持續探索子網域與資產 | 只掃使用者輸入的 URL | 對已驗證擁有的網域，用憑證透明度紀錄與 DNS 找子網域，每天重跑，新資產自動加入清單 | P1 | 大 |
| S6 | 模板式檢查 | Nuclei 模板、依嚴重度選擇 | 6 條固定路徑 HEAD 探測 | 支援 Nuclei 相容的安全子集（只 HTTP、只比對回應、不送攻擊 payload），只對已驗證擁有者開放 | P1 | 大 |
| S7 | CI 閘門與輸出格式 | ZAP 規則檔決定 FAIL／WARN；Nuclei 依嚴重度擋 | 有批次 API，沒有退出碼與標準格式 | CLI＋GitLab CI 範本；只在出現「新的」high 以上時失敗；輸出 SARIF 與 GitLab security report | P1 | 中 |
| S8 | 登入後掃描 | ZAP 支援表單、JSON、OAuth、Bearer token 登入後掃描 | 只能掃公開頁面 | 重用 workspace secrets 與 browser flow 登入步驟取得 session，再跑被動規則 | P2 | 中 |
| S9 | 主動掃描（受限） | ZAP full scan 送真 payload，只建議對 staging 跑 | 不做注入、模糊測試 | 新增 `active_standard`：限已驗證網域＋明確勾選＋速率上限；探測反射型 XSS 標記、錯誤型 SQL 注入、開放轉址；預設關閉 | P2 | 大 |
| S10 | 報告與合規對照 | 商用掃描器的 PDF 與 OWASP／CWE 對照 | JSON 與 CSV 下載 | 主管摘要 PDF、OWASP Top 10 2021／CWE 對照、分數趨勢圖 | P2 | 中 |
| S11 | 新弱點通知與開單 | Intruder、Detectify 新發現即通知、整合工單 | 排程掃描只在分數低於門檻時發 DOWN | 新 high／critical 單獨通知；一鍵開 GitLab／Jira issue | P2 | 小 |

**不做的**：掃整個網段的 port、暴力破解、DoS、對未驗證擁有權的目標做任何主動探測。S5／S6／S9 一律以既有擁有權驗證為前提。

## 5.2 網站比較（Compare）優化盤點

現況（`pages/site-audit/index.vue`）：只能比 A、B 兩站，內容是 site-audit 同一組檢查並排、標出不同列，可複製與下載 CSV。沒有效能、截圖、技術堆疊、歷史。

參考：WebPageTest（2 個以上網站比較、filmstrip、同步播放載入影片）、GTmetrix（Compare 頁含 filmstrip、Web Vitals）、DebugBear（並排 filmstrip／影片、和競品持續做基準比較）、sitespeed.io（Page X-ray：內容、阻塞渲染、第一方／第三方）、SecurityHeaders／Mozilla Observatory、BuiltWith／Wappalyzer。

| # | 功能 | 市售參考 | SealWatch 現況 | 建議做法 | 優先 | 工作量 |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | 多站比較 | WebPageTest、DebugBear 可同時比較 2 個以上網站 | 只能比 A、B 兩站 | 2–5 站；可指定「我的網站」為基準，每列標出最佳與落後者 | P0 | 小 |
| C2 | 效能與 Core Web Vitals | WebPageTest、GTmetrix 的 LCP、CLS、INP 等指標，多次執行取中位數 | 只有健檢分數，沒有載入效能 | Playwright 量 TTFB、FCP、LCP、CLS、TBT、頁面大小、請求數；跑 3 次取中位數；桌機／手機 | P0 | 中 |
| C3 | 安全比較 | SecurityHeaders、Mozilla Observatory 給各站安全等級 | 健檢內的 security headers 一項 | 併入 security scan 分數、等級、各類別 finding 數 | P0 | 小 |
| C4 | 截圖與 filmstrip | GTmetrix、DebugBear 並排 filmstrip 與影片 | 沒有截圖 | 並排桌機／手機首屏截圖＋每 0.5 秒 filmstrip；影片列為後續 | P1 | 中 |
| C5 | Waterfall 與資源組成 | sitespeed.io Page X-ray | 沒有 | 每站 waterfall；依類型與第一方／第三方分列大小與數量 | P1 | 中 |
| C6 | SEO 與內容比較 | SEO 稽核工具 | 只比 title 等少數 metadata | 加 OG、JSON-LD、robots、sitemap、hreflang、canonical、H1、壞連結數 | P1 | 小 |
| C7 | 技術堆疊比較 | BuiltWith、Wappalyzer | security scan 有指紋，比較頁沒用 | 並排列出 CMS、框架、CDN、分析工具、伺服器 | P1 | 小 |
| C8 | 競品基準排程 | DebugBear 持續和競品做基準比較 | 比較結果不存 | 一組比較存成「競品基準」，每天自動跑；趨勢圖；競品超越時通知 | P1 | 中 |
| C9 | 同站前後比較 | WebPageTest 比較同一網站兩次測試 | 沒有 | 同一網站兩份歷史報告比較；可接 CI，部署前後自動比 | P1 | 小 |
| C10 | 可用率比較 | 監控平台的狀態頁與報表 | 比較頁沒用到既有監控資料 | 若各站已有 monitor，並排顯示 30 天可用率與平均回應時間 | P2 | 小 |
| C11 | 分享與匯出 | GTmetrix、WebPageTest 報告可分享 | 複製文字與 CSV | 唯讀分享連結（可設到期）、PDF 匯出 | P2 | 小 |

C2／C4／C5 要用 Playwright，跑在 P2 的 `worker-browser` pool，不佔一般 worker。

---

## 5.3 狀態頁（Status page）與全站下拉選單盤點

使用者 2026-12-06 17:51 截圖（`/status/test-s-1-20-…` 編輯模式）與 17:52「下拉選單全站一致，目前每個都不一樣」。

**截圖看到的問題**
- 「Add a monitor」彈出清單只有約 380px 寬、沒對齊整條輸入框。
- 背後的「Powered by SealWatch」文字蓋在清單上（彈出層沒在最上層／背景不透明度不足）。
- 選項只有名稱，看不出狀態、類型、是否已加入；一次只能加一個。
- 側欄欄位間距擠（Slug 輸入框下直接接 Title 標籤）。

**程式碼現況（device shell 實查）**
- 全站下拉至少 6 種做法並存：原生 `<select>`（2 處）、`AppNativeSelect`、`CommonAppSelect`（約 10 處）、Nuxt UI `USelect`（約 35 處）、`USelectMenu`（7 處）、`datalist`（2 處），另有自製 `LanguageSelector`、`NodeSelector`。`UDropdownMenu`（14 處）是動作選單，另一類，不併入。
- 狀態頁分頁：`perPage` 設定（預設 5）；公開頁一次只向 API 取一個群組；編輯模式改載入全部、不分頁（`pages/status/[slug]/index.vue`）。

參考：UptimeRobot（加監控時可「加入全部」或依標籤一次加入；可依狀態排序；公開頁依群組顯示、群組可摺疊並有狀態指示；精簡版面；公告更新依週／月分頁）。

| # | 功能 | 參考 | 現況 | 建議做法 | 優先 | 工作量 |
| --- | --- | --- | --- | --- | --- | --- |
| U1 | 全站下拉選單統一 | 市售產品全站同一套選單元件 | 6 種以上做法並存 | 收斂成一個 `AppSelect`，模式：單選／可搜尋／多選；統一寬度對齊、彈出層（portal＋z-index）、手機版、深淺色、鍵盤操作；ESLint 禁止頁面直接用其他選單 | P0 | 中 |
| U2 | 監控選擇器修正 | — | 彈出層窄、沒對齊、被頁尾文字蓋住 | 彈出層與輸入框同寬、放最上層、不透明背景（由 U1 一併解決） | P0 | 小 |
| U3 | 選項帶狀態與類型 | UptimeRobot 加監控時可依狀態排序 | 選項只有名稱 | 狀態圓點、類型（HTTP、Push…）、群組／標籤；已加入的灰掉並標「已加入」 | P0 | 小 |
| U4 | 批次加入 | UptimeRobot「加入全部」、依標籤一次加入 | 一次只能加一個 | 多選勾選、「全選搜尋結果」、依標籤／群組加入、加入全部 | P0 | 中 |
| U5 | 選擇器篩選與大量資料 | UptimeRobot 依狀態排序 | 一次載入全部、無篩選 | 依狀態、類型、標籤篩選；虛擬捲動；超過 500 筆改伺服器端搜尋 | P1 | 中 |
| U6 | 已選監控管理 | UptimeRobot 群組可拖曳排序、改名 | 待查證 | 拖曳排序、跨群組移動、批次移除、對外顯示名稱 | P1 | 中 |
| U7 | 公開頁分頁重做 | UptimeRobot 公開頁依群組顯示 | 一次只取一個群組；編輯不分頁 | 群組可摺疊、群組內分頁或「顯示更多」；每頁 10／25／50；網址帶 `?page=`；頁首整體狀態用全部監控計算，不只當頁 | P0 | 中 |
| U8 | 公開頁搜尋與篩選 | — | 沒有 | 訪客可搜尋監控名稱、只看異常 | P1 | 小 |
| U9 | 群組健康狀態 | UptimeRobot 群組有狀態指示、記住摺疊 | 群組標題無彙總 | 群組標題顯示彙總狀態與異常數；摺疊狀態存在瀏覽器 | P1 | 小 |
| U10 | 版面密度 | UptimeRobot 精簡版面 | 只有一種 | 標準／精簡兩種 | P2 | 小 |
| U11 | 編輯時預覽分頁 | — | 編輯模式看不到分頁效果 | 編輯側欄加「預覽公開頁」切換 | P2 | 小 |
| U12 | 事件歷史分頁 | UptimeRobot 公告依週／月分頁 | 待查證 | 事件歷史依月分頁 | P2 | 小 |

---

## 6. 分工原則（Opus 主導，Sonnet 子代理做機械性工作）

| 工作 | 誰做 | 為何 |
| --- | --- | --- |
| 翻譯缺 key（每語系一個子代理批次） | Sonnet 子代理 | 機械、可平行；輸出標 `machine` 來源 |
| 硬編碼英文 → `$t()`（每頁一個子代理） | Sonnet 子代理 | 規則明確：抽字串、加 en key、補 zh-TW |
| 全站下拉選單裁切量測腳本 | Sonnet 子代理 | Playwright 腳本，純量測 |
| 根目錄文件歸檔、README 連結修正 | Sonnet 子代理 | 純搬移 |
| ELK 範本、D5 時間分段、D10 traceparent | Sonnet 子代理（我審） | 範圍小、規則明確 |
| K8s autoscaling、DB 連線預算、probe 模式 | Opus | 牽涉正確性與上線風險 |
| 型別註冊表、SLO、組合監控、K-of-M 告警 | Opus | 跨 server/client 的結構與告警語意 |
| 部署、GitOps values、驗收 | Opus，走 v-terminal | 依 dogfood 規則 |

子代理規則：一個子代理只改被指派的檔案；不 commit；回報「改了哪些檔＋測試結果」，由 Opus 整合、跑 typecheck／unit／build 後才 commit。

---

## 7. Phases

### P0 — 先止血（接 OpenCode 未完成項）

1. **下拉選單**：已併入 P9（全站統一＋狀態頁）。P0 先做 P9 的第一批：U1 統一元件、U2 監控選擇器修正。子代理寫 `scripts/audit-dropdowns.mjs`，登入後走遍所有 pages，在 390／768／1440 寬度量每個下拉的 trigger 與 popup 是否被裁切、被蓋住、沒對齊，輸出頁面＋欄位＋截圖。驗收：腳本 0 筆問題，且頁面只剩 `AppSelect` 一種。
2. **常用內頁多語系**：`/monitors/add`、`/monitors/[id]`、`/settings/*`、`/settings/vulnerability-db`、ELK 表單標籤。
3. **ELK 範本**：表單加 Elasticsearch／Kibana／Logstash 三個預設範本（只預填 URL＋斷言）。
4. **CISA KEV／EUVD 授權**：維持 needs review，不動。

### P1 — K8s Auto Scaling 前置

1. **部署改 image mode**：`application.mode=image`，CI 產 immutable image 推 Harbor；停用 local-path artifact PVC。`/tmp/opencode/uptime-values-gen.py` 移進 repo `scripts/`。
2. **單例工作測試**：advisory lock 已有，補「3 個 process 同時觸發只跑一份」的測試。
3. **DB 連線預算**：PG `max_connections` 200；Helm render 時 `api.max×10 + worker.max×9 + 保留 ≤ maxConnections`，超過 `fail`。
4. **metrics**：`/api/metrics` 輸出 Prometheus 格式：`sealwatch_due_now`、`sealwatch_oldest_due_seconds`、`sealwatch_worker_inflight`、`sealwatch_worker_capacity`、`sealwatch_ws_connections`。

### P2 — Auto Scaling 本體

| 角色 | 擴展器 | 指標 | 預設範圍 |
| --- | --- | --- | --- |
| api | HPA（autoscaling/v2） | CPU 70%＋memory 80% | min 2／max 4 |
| worker（http） | KEDA postgresql trigger | `ceil((due_now + inflight) / (WORKER_CONCURRENCY × 0.7))` | min 2／max 6 |
| worker-browser（Playwright） | KEDA，同上但只算 browser-flow／visual-diff | 每 pod 並行 2–4 | min 1／max 3 |

- 第一步：查叢集有無 KEDA；沒有就走 `/deploy` GitOps 安裝。
- worker minReplicas 不可為 0。
- 縮容：沿用 SIGTERM→停止 claim→drain；`scaleDown.stabilizationWindowSeconds: 300`、一次最多縮 1 個。terminationGrace 45s > WORKER_DRAIN_MS 15s 已滿足。
- API 縮容會斷 WebSocket：client 已有重連＋HTTP 補讀。
- 佇列 claim 加 `pool` 條件（`http`／`browser`）；需 expand migration（見第 9 節）。
- `autoscaling.enabled=true` 時 Deployment 不 render `replicas`，避免 GitOps 與 HPA 互搶。
- 地端 RKE2 無 node autoscaler：加 ResourceQuota，UI 顯示「已達上限仍積壓」。
- UI：Settings → Cluster Nodes 加「Autoscaling」區；MCP 加唯讀 `get_autoscaling_status`。

**驗收（lab 先，再 prod）**：500 → 1500 個指向內部 echo server 的 HTTP monitor（間隔 20s）；擴容觸發 < 60s；`oldest_due_seconds` 擴容後 2 分鐘內 < 1 個 interval；縮容期間 0 筆 lease 遺失、0 筆重複 DOWN 通知；rollout 期間同時擴縮各一次。

### P3 — i18n 完整化

1. ESLint `@intlify/vue-i18n/no-raw-text` 對 `pages/`、`components/` 開 warn，清完改 error；`scripts/check-i18n.mjs` 進 CI。
2. 硬編碼抽取：約 8–10 個子代理分頁處理；不 wrap 型別 enum／測試依賴字串（R233 保留清單照舊）。
3. 翻譯缺 key 第一批：zh-CN、ja、ko、de-DE、fr-FR、es-ES、pt-BR、vi、th、id；每檔附 `_meta.source = "machine (Claude Sonnet), needs review"`；其餘 62 語維持 fallback en。
4. 不動 `detectBrowserLanguage`（R235 已證會打掛兩域）。

### P4 — 重構

1. **監控型別註冊表**：`shared/monitor-types/<type>.ts` 單檔宣告 meta、表單區塊、可否排程、pool、checker；server switch、`supportedScheduledTypes`、`leases.ts` SQL 白名單、MonitorForm、add.vue 全部從註冊表生成。驗收：新增假型別只動 1 個檔＋測試。
2. **MonitorForm 拆分**：依註冊表的表單區塊拆子元件。
3. **清死碼**：`server/jobs/index.ts` 舊 croner；`assignedNode`、OpenResty 路由、`reconcile-monitors`（確認已被 PG 佇列取代後）。
4. **根目錄整理**（子代理）：遷移 `*_PLAN.md`、`temp_response.html`、`check-db.js` 等移 `docs/archive/`，修 README 連結。

### P5 — Datadog 對標第一批（P0／P1 項）

| 項目 | 內容 | 驗收 |
| --- | --- | --- |
| D1 多地點／probe | worker 加 `region`；probe 模式只對外連 API（mTLS 或 API key），用 HTTP long-poll 領工作，回報結果走同一 fencing 驗證 | 一台外部 VM 跑 probe，與叢集 worker 同時檢查同一 monitor，兩地結果分開記錄 |
| D2 K-of-M 告警 | 告警條件 `{failedLocations: K, ofLocations: M, forSeconds}` | 單地點失敗不通知；K 個地點持續失敗才通知 |
| D3 排程 suite | Bruno suite 可設 interval；失敗寫 heartbeat＋通知 | suite 失敗產生 DOWN 與通知，成功恢復 UP |
| D4 網路層型別 | TCP、DNS、TLS 憑證、gRPC、WebSocket adapter（可取消、有上限） | 每型別 unit test：成功、逾時、連不上都不假 UP |
| D5 時間分段 | HTTP checker 記 dns／connect／tls／ttfb／download | 詳情頁瀑布圖；欄位進心跳 |
| D6 SLO | SLO 物件、剩餘預算、燃燒速率告警（1h／6h 雙視窗） | 人為造成失敗，預算下降與告警符合計算 |
| D7 CI 閘門 | `POST /api/v1/test-runs`（批次）＋`sealwatch-ci` CLI＋GitLab CI 範本 | pipeline 中失敗回非 0、擋住部署 |

⚠️ D1、D2、D6 可能需要新資料表（`probes`、`slos`），動工前另寫 Spec 並告知。

### P6 — Datadog 對標第二批（P2 項）

| 項目 | 內容 |
| --- | --- |
| D8 組合監控 | `composite` 型別，布林式引用其他 monitor；可抑制子監控通知 |
| D9 異常偵測 | 以 hourly rollup 建「週內同時段」基準，偏離 N 個標準差告警 |
| D10 trace 串接 | 檢查請求帶 W3C `traceparent`；設定頁填 trace 網址範本 |
| D11 錄製匯入 | 匯入 Playwright codegen 腳本，轉成白名單步驟，不支援的動作明確拒絕 |
| D12 AI 調查 | 失敗事件附 AI 摘要（證據包＋MCP），標明為推測 |

### P7 — 安全掃描升級（見 5.1）

- **第一批（P0）**：S1 同網域爬蟲、S2 finding 生命週期與基準線。
- **第二批（P1）**：S3 弱點庫比對、S4 TLS 深度、S7 CI 閘門（SARIF／GitLab security report）、S5 攻擊面探索、S6 Nuclei 安全子集。
- **第三批（P2）**：S8 登入後掃描、S10 報告、S11 通知開單、S9 受限主動掃描（最後做，預設關閉）。
- 護欄沿用並加強：所有主動行為要擁有權驗證；每個 host 速率上限；稽核紀錄每次掃描的發起人、profile、目標；S9 只在使用者明確勾選且網域已驗證時可用。
- 驗收：對自建的刻意含弱點測試站（lab 內，如 OWASP Juice Shop）跑 S1／S2／S6／S9，比對預期 finding；對正式站只跑 passive，確認請求數與速率在上限內。

### P8 — 網站比較升級（見 5.2）

- **第一批（P0）**：C1 多站、C2 效能與 Core Web Vitals、C3 安全比較。
- **第二批（P1）**：C4 截圖與 filmstrip、C5 waterfall、C6 SEO、C7 技術堆疊、C9 同站前後比較、C8 競品基準排程。
- **第三批（P2）**：C10 可用率比較、C11 分享與 PDF。
- 頁面改版：比較頁從 site-audit 拆出成 `/compare`；上方是各站分數卡（效能、安全、SEO、可用率），下方分頁：效能／畫面／資源／安全／SEO／技術。
- 驗收：5 站比較在 60 秒內完成（效能跑在 `worker-browser`）；同一站跑 3 次的 LCP 中位數變動 < 15%；390px 寬度可讀。

### P9 — 全站下拉選單統一＋狀態頁（見 5.3）

- **第一批（P0，與 P0 一起做）**：U1 `AppSelect` 統一元件、U2 監控選擇器修正、U3 選項帶狀態、U4 批次加入、U7 公開頁分頁重做。
- **第二批（P1）**：U5 篩選與虛擬捲動、U6 已選監控管理、U8 公開頁搜尋、U9 群組健康狀態。
- **第三批（P2）**：U10 版面密度、U11 編輯預覽、U12 事件歷史分頁。
- U1 做法：先做元件與 Storybook 式範例頁（`/dev/components`，只限管理員），再由 Sonnet 子代理逐頁替換（每個子代理一批頁面），最後 ESLint 規則擋住直接使用 `USelect`／`USelectMenu`／原生 `select`。
- 驗收：下拉掃描腳本 0 筆；狀態頁 200 個監控時，選擇器開啟 < 200ms、可一次加 50 個；公開頁 `?page=2` 重新整理後仍停在第 2 頁；整體狀態在第 1 頁就反映第 3 頁的 DOWN。

Backlog：D13 自動修正定位器、on-call 輪值與升級、事件 timeline、RUM。

---

## 8. 順序與里程碑

| 順序 | 內容 | 前置 | 需使用者決定 |
| --- | --- | --- | --- |
| 1 | P0 下拉量測＋常用內頁 i18n＋ELK 範本 | — | 測試帳號或 API key（掃描腳本要登入） |
| 2 | P1 image mode＋連線預算＋metrics | — | PG `max_connections` 調整需重啟 PG |
| 3 | P2 HPA＋KEDA＋worker pool | P1；確認 KEDA | 已核准 `monitors.pool` |
| 4 | P3 i18n 閘門＋批次翻譯 | 可與 2、3 平行 | — |
| 5 | P4 型別註冊表、拆表單、清死碼 | P2 的 pool 欄位 | — |
| 6 | P5 Datadog 第一批 | P2（D1）、P4（D4） | ⚠️ `probes`、`slos` 新資料表 |
| 7 | P6 Datadog 第二批 | P5 | — |
| 8 | P7 安全掃描升級 | 第一批可與 P2 平行；S1、S6 需要 P2 的 `worker-browser` | ⚠️ `security_findings` 新資料表；S9 開放與否 |
| 9 | P8 網站比較升級 | C2、C4、C5 需要 P2 的 `worker-browser` | ⚠️ `compare_benchmarks`、`compare_runs` 新資料表 |
| 1（並行） | P9 第一批：下拉統一＋狀態頁分頁 | — | — |
| 10 | P9 第二、三批 | P9 第一批 | — |

---

## 9. 資料表異動

⚠️ 本計劃有資料庫異動（PostgreSQL，Prisma migration，expand-only）。

| 階段 | 表 | 變更 | 狀態 |
| --- | --- | --- | --- |
| P2 | `monitors` | 加 `pool TEXT NOT NULL DEFAULT 'http'`、索引 `(pool, next_run_at)` | 已核准 |
| P5 | `monitors` | 加 `region TEXT NULL`（或併入 pool 設計） | 待 Spec |
| P5 | `probes`（新） | probe 身分、region、最後心跳、金鑰雜湊 | 待 Spec |
| P5 | `slos`（新） | 目標、視窗、對象（monitor／群組） | 待 Spec |
| P5 | `heartbeats` | 加時間分段欄位（dns／connect／tls／ttfb） | 待 Spec |
| P6 | `heartbeats`、`monitor_states` | 加 `trace_id CHAR(32) NULL`（D10：排程檢查的 trace id 可在心跳列表點開；目前只在試跑結果顯示） | 待核准 |
| P7 | `security_findings`（新） | finding key、host、規則、嚴重度、狀態（新／未修／已修／誤報／接受風險）、首次／最後出現、備註 | 待 Spec |
| P7 | `security_assets`（新） | 攻擊面探索找到的子網域與服務、來源、最後確認時間 | 待 Spec |
| P8 | `compare_benchmarks`（新） | 一組比較的網站清單、基準站、排程 | 待 Spec |
| P8 | `compare_runs`（新） | 每次比較結果（指標 JSON、截圖存放位置） | 待 Spec |

Migration 原則：只加不刪、預設值讓舊版程式不受影響；遵守 `KUBERNETES_DEPLOYMENT.md` 的「一次 migration Job，再啟動 replicas」。

---

## 10. 風險

- image mode 切換是部署方式大改：lab 完整 rollout＋rollback 演練後才上 prod。
- KEDA 直連 PG：唯讀角色、只開 `monitors` SELECT，查詢加 `statement_timeout`。
- probe 模式等於對外開放領工作的 API：需要獨立金鑰、速率限制、只能領指派給該 region 的工作。
- 機器翻譯品質：明確標記來源，不宣稱人工審校。
- 共用工作樹：不 stash／reset，只 add 自己改的檔。

---

## 11. AI 協作紀錄

- **目標確認**：使用者要「參考競品的優化／重構計劃」、接續 OpenCode 未完成項、支援 K8s auto scaling、盤點 Datadog 可抄功能，並參考市售軟體升級安全掃描與網站比較（目前「太陽春」）。
- **關鍵問答**：使用者授權「up to you，給我最好的選項參考市售軟體」→ 四項決策見第 2 節。簡單工作可開 Sonnet 子代理。
- **決策記錄**：
  - ✅ KEDA（佇列深度）而非純 CPU HPA：worker 負載由排隊數決定，不由 CPU 決定。
  - ✅ image mode 取代 local-path artifact：唯一能跨 node 擴展的做法，也消除 R236 類事故。
  - ✅ Datadog 只抄合成監控相關功能，不抄 RUM／log／基礎設施。
  - ✅ 安全掃描以 ZAP baseline＋Nuclei 安全子集為主線，主動注入探測（S9）最後做、預設關閉、限已驗證網域。
  - ✅ 網站比較從 site-audit 拆成獨立 `/compare`，以效能（Core Web Vitals）為核心，參考 WebPageTest／GTmetrix／DebugBear。
  - ✅ 下拉選單收斂成單一 `AppSelect`，以 ESLint 規則防止再分歧；狀態頁參考 UptimeRobot 的批次加入、群組顯示與分頁。
  - ❌ 一開始就上 PgBouncer：目前規模不需要，且 LISTEN 不能走 transaction pooling。
- **產出摘要**：本計劃檔；試算表版決策與 Datadog 清單。

---

## 夜間迭代紀錄（2026-12-06 17:53 起，至 2026-12-07 08:00）

使用者 17:53：「依據計劃，持續實作優化迭代直到明天早上 8am」。
做法：本機（device）改檔；型別檢查／單元／build／整合（含 Playwright）在雲端工作區跑（device VM 只有 2 CPU、4 GB、背景程序每次指令結束即被終止，`nuxt typecheck` 跑不完）。雲端工作區用本機的 Prisma 引擎檔、本地 PostgreSQL 16。
不部署、不 push、不新增資料表（device shell 沒有 v-terminal 權限；新表待 Spec）。

格式：`N<n> ✅/❌ 標題 — commit／驗證`

N1 ✅ 全站下拉統一（P9-U1/U2）＋狀態頁選擇器（U3/U4/U5）＋公開頁分頁網址（U7）— `5bbd612`
  - 根因 1：`AppSelect` 沒有 `inheritAttrs:false`，呼叫端的 `ui`／`class` 被 Vue 再套一次到 USelectMenu、蓋掉合併後的 ui —— 元件自己的樣式從未生效。
  - 根因 2：`assets/css/main.css` 只有 `@import "tailwindcss"`、沒有 `@import "@nuxt/ui"`，Nuxt UI 主題 class（`bg-default`、`w-(--reka-…)`、`ring-accented`）沒有被產生 → 彈出層背景透明（截圖中頁尾「Powered by」透出來）、寬度沒對齊、觸發框退回 currentColor 黑框。
  - 修法：AppSelect 用自己的 `.app-select-trigger／.app-select-content` CSS（沿用全站 `--bg-secondary／--border-color／--text-primary`）保證同寬（combobox 寬度變數）、不透明、z-index 1000、無黑框；30 個檔 47 處 `USelect` 改 `CommonAppSelect`（Sonnet 子代理）。
  - 狀態頁編輯器：狀態圓點＋類型、多選、依標籤加入、全部加入；`/api/v1/monitors` 依 cursor 取完（舊版只取第一頁 100 筆，第 101 個以後選不到）。
  - 公開頁：`?group=&page=` 重新整理後保留；顯示「6–10 / 12」。
  - 驗證：typecheck 0；unit 442/443（唯一失敗 EPSS 需外網，基準即失敗）；build 乾淨；整合 `status-page-*` 3/3；新增瀏覽器整合測試 1/1（105 個監控：彈出層 964px＝觸發框 964px、左緣對齊、背景 rgb(255,255,255)、選項上無他物覆蓋、選到 M-104、全部加入 92、所有觸發框外觀一致、無 pageerror）。
  - ⚠️ 待使用者決定：是否在 main.css 加 `@import "@nuxt/ui"`。這是 Nuxt UI v4 的正規設定，會讓全站其他 Nuxt UI 元件（按鈕、modal、badge 等）一起套上主題樣式，可能一次改變很多畫面；夜間不做。
N2 ✅ i18n：監控詳情、設定一般／弱點資料庫、狀態頁側欄 — `3601ae2`
  - 約 450 處硬編碼改 `$t()`、新增約 180 key（zh-TW 0 缺、0 空）；被瀏覽器測試比對的 aria-label 與弱點庫標題維持英文；`(useI18n as any)()` 避免 TS2589。
N3 ✅ 全站下拉外觀一致＋瀏覽器稽核 — `4bcee7f`
  - 新增瀏覽器整合測試：淺色／深色各走 17 頁，量每個單行下拉（原生 select 與 AppSelect）的高度、圓角、框線、字級、背景；有任何一個不同就失敗。
  - 抓到 3 個不一致（secrets／workspaces 的 `.field` 把 select 改成 8px 圓角、透明底、36px），修正後 54/54 兩種主題全部一致。
  - 決策：保留兩個元件、一套外觀 —— `AppSelect`（可搜尋／多選／豐富選項）與 `AppNativeSelect`（簡單清單，保留原生鍵盤與手機體驗；19 個測試檔用 Playwright `selectOption`，只對原生 select 有效）。限制：原生 select 展開後的清單由作業系統畫，外觀無法與 AppSelect 彈出層完全一樣。
N4 ✅ 網站比較升級第一批（P8-C1／C3／C7）— `95292c3`
  - 取代原本只能比 A／B 兩站的健檢表：2–5 站、可指定基準站（我的網站）、可增刪；每站同時跑網站健檢＋被動安全掃描（併發 2，沿用既有速率限制），單站失敗只標在該站卡片。
  - 分數卡（健檢、安全、領先項數）；對照表分「總覽／健檢項目／各類安全發現／技術」，每列最佳綠、落後紅，和基準不同的格子加琥珀點；複製與 CSV（防公式注入）；批次結果可「設為比較基準／加入比較」；新增 30 個 i18n key（含 zh-TW）。
  - 抓到並修正：表格斑馬紋蓋掉最佳／落後底色；未載入完成時填入的網址遺失（測試等 hydration）；失敗的站不算「與基準不同」。
  - 驗證：typecheck 0；unit 448/449（EPSS 需外網）；build 乾淨；瀏覽器整合（攔截 API 回固定報告）連跑 3 次通過；截圖人工檢查版面。
N5 ✅ 安全掃描 TLS 深度檢查（P7-S4）＋修兩頁壞掉的 t() — `74fe7d2`
  - 探測（只握手、釘 public IP）：預設協商的協定／套件、TLS 1.3、憑證鏈（信任、完整、深度、金鑰類型與長度）、TLS 1.2 是否接受非前向保密（RSA 金鑰交換）與 3DES 套件；本機 OpenSSL 不支援的套件記為「未知」，不當成通過。
  - 評分（參考 SSL Labs 上限制）：過期／主機名不符／不被信任→F；舊版 TLS 或弱套件→C；鏈不完整、RSA<2048、無前向保密→B；A+ 需 TLS 1.3＋HSTS ≥ 半年。新增 finding：`tls.chain.incomplete/untrusted`、`tls.key.small`、`tls.cipher.weak`、`tls.cipher.no-forward-secrecy`、`tls.protocol.no-tls13`。
  - 報告加 `tls` 摘要（選填欄位，無 schema 變更）；安全掃描頁新增 TLS 卡；網站比較加「TLS grade」列。
  - 順手修到的既有 bug：`/security-scan` 與 `/settings/mcp` 的 `t()` 用 `useNuxtApp().$t`（執行時不存在）—— 規則開關、更新資料庫、更新內建規則、匯入成功後，以及 MCP 頁的所有提示都會丟 TypeError；改用 `useI18n`。
  - 驗證：typecheck 0；unit 454/455（EPSS 需外網）；build 乾淨；TLS 單元測試含對本機自簽 TLS server 的真實握手（量到 TLSv1.3、RSA 2048、自簽→F）；瀏覽器整合：TLS 卡內容與「更新內建規則」訊息正確、無 pageerror。
N6 ✅ 弱點資料庫比對（P7-S3）＋CISA KEV 優先 — `48bb1e8`
  - 抓到的既有缺口：手動掃描與批次掃描**完全沒有**把工作區弱點資料庫傳給掃描引擎（只有排程掃描有，而且只讀前 100 筆，比對時又再切 100）。三條路徑改用同一個讀取函式（上限 2000、讀不到時退回空陣列不影響掃描）。
  - KEV：規則來源是 CISA KEV，或其他來源的規則提到 KEV 規則列出的同一個 CVE → 標 `known-exploited`、嚴重度至少 high、同級排最前；報告與「Next steps」顯示「Known exploited」標記。
  - 驗證：typecheck 0；unit 458/459（EPSS 需外網）；build 乾淨；安全相關整合 13/14（唯一失敗是 Iconify 圖示需外網、與本改動無關）；瀏覽器檢查 KEV 標記。
N7 ✅ 網站比較 SEO 區塊（P8-C6）— `17b4508`
  - 網站健檢報告加選填 `seo` 摘要（只解析已抓到的 HTML，不多送請求、無 schema 變更）：標題／描述長度、canonical、Open Graph、Twitter card、JSON-LD 類型（含 @graph）、H1 數、hreflang、缺 alt 的圖片、robots noindex／nofollow；正則有長度上限、只看前 256 KB。
  - 比較表新增 SEO 區塊並排名：標題 30–60 字、描述 70–160 字、有 canonical、可索引、OG 0–3、結構化資料、恰好一個 H1、缺 alt 較少者勝。robots.txt／sitemap 需另送請求，暫不做。
  - 驗證：typecheck 0；unit 461/462（EPSS 需外網）；build 乾淨；site-audit 整合 1/1；網站比較瀏覽器測試含 SEO 區塊通過。
N8 ✅ 同站前後比較（P8-C9）— `dcd977d`
  - 盤點既有：安全掃描頁已能手選兩份報告比分數；監控詳情只有分數 ▲▼。補上「變了什麼」：監控詳情的每份報告與上一份比較 —— 健檢列出變差／改善的檢查項目（skip 不計）；安全掃描列出新增、已修好、更嚴重、較不嚴重的發現（以規則＋位置辨識、依嚴重度排序）。
  - 去敏感：健檢報告的 SEO canonical 網址也去掉 query／fragment。
  - 驗證：typecheck 0；unit 463/464（EPSS 需外網）；build 乾淨；瀏覽器整合（每種監控寫入兩份報告）通過。
N9 ✅ 監控型別註冊表第一步（P4）— `1b827d5`
  - `shared/monitor-types.ts` 成為型別清單唯一來源（SCHEDULED／PUSH／CREATABLE／RUNTIME_SUPPORTED）；runtime-config、worker 認領 SQL 白名單（改為 `Prisma.join` 參數）、MonitorForm、`/monitors/add` 都改讀它（頁面用 `#shared` 別名，相對路徑在 SSR bundle 會解析失敗）。
  - 新增一致性測試：每個排程／push 型別在 checker 有 case、每個可建立型別有名稱與圖示、認領 SQL 用共用清單、server／頁面／元件不再抄整份清單。新增型別從原本 7 處降為 3 處（清單、checker case、META）。
  - 行為不變：排程整合測試 20/20（真 PostgreSQL）、表單 a11y 整合 1/1、unit 468/469（EPSS 需外網）、build 乾淨。
  - 下一步（未做）：表單區塊與 checker 也由註冊表宣告，做到「一型別一檔」。

N10 ✅ 狀態頁群組健康摘要（P9-U9）— `eece0d7`
  - `server/utils/group-health.ts` 把群組內啟用中監控的最新狀態彙總成 down > maintenance > pending > up，並回報各狀態數量；公開 API 的 `groupTabs` 多帶 `status`／`down`／`maintenance`。
  - 公開狀態頁群組分頁旁顯示「2 個離線」「1 個維護中」徽章（兩者可同時出現），參考 UptimeRobot 群組標題的異常計數。
  - 驗證：unit 470/471（EPSS 需外網）、typecheck、build 乾淨；瀏覽器整合（真 PostgreSQL）：API 群組 2 down＋1 maintenance、Web 群組無徽章，並重跑 picker 整合 1/1。
  - 已知、未改：頁首「Up now／Down now」摘要卡讀心跳而不是 monitor_states，剛寫入狀態、還沒有心跳的監控會顯示 0 —— 下一輪看是否改讀狀態。

N11 ✅ 狀態頁監控選擇器大量資料（P9-U5）— `a7ba91d`
  - 可選監控超過 50 個時開啟 Nuxt UI `virtualize`，只渲染可見列（93 個候選實測渲染 < 60 列；上千個也不會一次塞進 DOM）。
  - AppSelect 改由 viewport 捲動、搜尋框固定在上方；Nuxt UI 在 content 與 viewport 之間有一層 FocusScope div，要把它設成 flex column，虛擬捲動才有有界的捲動容器（之前整個 popup 捲動，virtualizer 量到的高度是全部列）。
  - 驗證：unit 470/471（EPSS 需外網）、typecheck、build；瀏覽器整合：picker 1/1、全站下拉一致性 1/1（AppSelect 樣式改了，重跑確認沒走樣）。

N12 ✅ 狀態頁頁首摘要卡改讀 monitor_states — `0368069`
  - 舊版 Monitors／Up now／Down now 只數「本頁」監控的最後一筆心跳：分頁時只算到 5 個，有狀態沒心跳的監控算 0。
  - 群組分頁多帶 `up`／`pending`；`utils/status-page-summary.ts` 加總整個狀態頁，回應沒有群組數量時才退回本頁心跳。
  - 驗證：unit 472/473（EPSS 需外網）、typecheck、build；瀏覽器整合 3/3（群組健康＋摘要卡 5／2／2、picker、uptime）。
  - 未改：頂部「Partial System Outage」橫幅仍用本頁心跳判斷（`overallStatus`），API 另有 `config.overallStatus`；下一輪評估是否統一。

N13 ✅ P1 擴縮訊號：排程佇列深度指標 — `48b68f5`
  - `/api/metrics`、`/api/v1/metrics` 新增 `sealwatch_due_now`（到期且未被租用）、`sealwatch_oldest_due_seconds`（最久等待秒數）、`sealwatch_inflight`（有效租約中的檢查）。條件與 worker 認領 SQL 一致（啟用、`SCHEDULED_MONITOR_TYPES`、已到期、無有效租約），也遵守 workspace／environment 範圍。
  - 不輸出 worker capacity：`WORKER_CONCURRENCY` 是各 worker 程序的設定，API 程序看不到；KEDA 的每 pod 目標值改由 Helm values 帶入（P2 實作時用 `sealwatch_due_now / workerConcurrency`）。
  - 驗證：unit 473/474（EPSS 需外網）、typecheck、build；真 PostgreSQL 整合 3/3（交易內建立 7 種監控：到期 2、租約過期 1 → due 3；有效租約 1 → inflight 1；未來、停用、push 不計；最久等待 ≈ 90 秒）。

N14 ✅ P2 Helm 自動擴縮範本（預設關閉）— `df3aeea`
  - 橫幅項目查證後不用改：`overallStatusType` 早已優先用 API 的 `config.overallStatus`（整頁 monitor_states），本頁心跳只是舊回應的退路；N10 截圖的「Partial System Outage」就是伺服器算的。
  - `templates/autoscaling.yaml`：worker 用 KEDA ScaledObject，預設 postgresql trigger 查到期未租的排程檢查（與認領 SQL、`sealwatch_due_now` 同條件），每副本目標＝`WORKER_CONCURRENCY`；可改 prometheus trigger 讀 `sum(sealwatch_due_now)`；另加 CPU trigger 避免佇列空時把還在跑的 worker 縮掉。api 用 autoscaling/v2 CPU HPA。開啟的角色 Deployment 不寫 `replicas`。
  - 防漂移：單元測試比對 chart 型別清單＝`SCHEDULED_MONITOR_TYPES`、條件＝`leases.ts`；真 PostgreSQL 整合測試在同一筆交易資料上跑 KEDA 查詢，結果必須等於 `sealwatch_due_now`（3）。
  - 這個環境沒有 helm（get.helm.sh、proxy.golang.org 都被擋），改用 Go 標準庫 text/template 寫離線渲染器檢查：預設、全開、prometheus、兩種錯誤設定、values-lab 都渲染成功並驗證輸出。**開啟前仍要用真的 `helm template` 跑一次**（已寫進 deploy/README.md）。
  - 驗證：unit 476/477（EPSS 需外網）、typecheck；整合 3/3。

N15 ✅ 公開狀態頁「只看異常」（P9-U8）— `ef7ee4b`
  - API `?problems=1` 只回啟用中且不是 UP 的監控（離線、維護中、等待／尚無狀態），分類與群組健康徽章相同；群組分頁數量跟著篩選，另帶 `total` 保留整頁監控數。
  - 搜尋框旁加「只看異常」切換，寫進網址 `?problems=1`，重新整理與分享連結都會還原；目前群組沒有異常時顯示「目前沒有異常」。
  - 摘要卡維持整頁數字，而且目前群組篩選後是空的也照樣顯示（原本跟著本頁列表消失）。
  - 驗證：unit 478/479（EPSS 需外網）、typecheck、build；瀏覽器整合 4/4（只看異常：切換、網址、重新整理、切群組只列 3 個異常、空狀態；picker、uptime、noindex 迴歸）。
  - 觀察到、未改：摘要卡數字在截圖中顏色很淡（N10 起就是），下一輪查是否是對比度問題。

N16 ✅ 狀態頁重新載入不再整頁卸載；摘要卡數字加粗 — `06844cb`
  - 查淡色數字時找到更大的問題：公開狀態頁每次重新載入資料（切群組、換頁、搜尋、只看異常）都把整頁換成全頁轉圈 → 搜尋框每打一個字就失焦、捲動跳回頂端、摘要卡重播淡入。改為只在第一次載入顯示轉圈，之後保留頁面並設 `aria-busy`。
  - 淡色本身：實測最終對比正常（light `rgb(15,23,42)` on 白、dark `rgb(229,231,235)` on `rgb(7,10,16)`），截圖時正在 0.5 秒 count-up 動畫中。但 `.stat-value` 沒有字級字重（16px 一般字，跟標籤一樣），改 1.5rem 粗體、等寬數字；`prefers-reduced-motion` 時關動畫。儀表板同步受益，監控詳情頁原本就有 text-2xl。
  - 驗證：unit 478/479、typecheck、build；瀏覽器整合 6/6（新增：搜尋打字保持焦點、內容節點不被換掉；狀態頁 picker／uptime／noindex／maintenance、全站下拉一致性迴歸）。

N17 ✅ 版面密度＋記住摺疊（P9-U10、U9 收尾）— `7233299`
  - 公開狀態頁加「精簡版面」切換：列距縮小、名稱字小一號、隱藏 URL、心跳條改 small。
  - 群組摺疊狀態依狀態頁記在瀏覽器（U9 原計畫的「摺疊狀態存瀏覽器」）。
  - 兩者都是訪客個人偏好，存 localStorage（`utils/status-page-prefs.ts`）；讀寫都包 try/catch，無痕、停用儲存、配額滿都退回預設；掛載後才讀，SSR 與 hydration 一律從展開／標準開始。
  - 驗證：unit 481/482（EPSS 需外網）、typecheck、build；瀏覽器整合 3/3（密度與摺疊切換後重新整理仍保留；picker、maintenance 迴歸）。

N18 ✅ 公開狀態頁繁中化 — `241f374`
  - 訪客看到的英文全部改走 `$t`：整體橫幅（所有系統正常運作／部分系統中斷…）、摘要卡、搜尋、分頁按鈕提示、密碼頁、事件歷史、訂閱表單、空狀態、頁尾、編輯切換；script 內字串用 `useI18n` 的 `t`。新增 37 組 en／zh-TW 鍵。
  - 既有 zh-TW「Powered by」＝「威力本源」（上游直譯）改為「技術支援」。
  - 驗證：unit 481/482、typecheck、build；瀏覽器整合：`/zh-TW/status/<slug>` 顯示中文橫幅、摘要卡、篩選、頁尾，且這些字串沒有殘留英文；picker、maintenance、noindex 迴歸通過。
  - **既有失敗（不是今晚造成）**：`typecheck-slice-1` 的「group drag reorder」瀏覽器檢查點失敗。在今晚第一個改動之前的 `2bac8e9` 另建工作副本建置重跑，同樣失敗，所以是先前就存在（拖曳在 headless 下或程式本身）；已記下，待查。

N19 ✅ 狀態頁拖曳把手在圖示載不到時仍可用 — `c734572`
  - N18 記下的既有失敗查到根因：群組與監控的拖曳把手只是 UIcon span，大小來自執行時向 Iconify 取得的圖示 CSS；取不到（離線、內網、CSP 擋）時 span 是 0×0，編輯器完全不能拖曳排序。沙箱沒有外網所以 `typecheck-slice-1` 的「group drag reorder」一直失敗（今晚之前的 `2bac8e9` 也一樣）。
  - 把手改成固定 1.25rem 方塊；檢查點第一次嘗試就成功。
  - 驗證：unit 481/482、build；整合 typecheck-slice-1 3/3、群組健康＋picker 2/2。
  - 延伸風險（未改）：全站其他「只有圖示」的按鈕在離線環境同樣會變 0×0；若部署環境擋 Iconify，應改用 @nuxt/icon 的 serverBundle／clientBundle 把用到的圖示打包進來（需確認 nuxt.config 與部署環境，列為後續）。

N20 ✅ 事件歷史依月分頁（P9-U12）— `4bbe5ce`；圖示打包待確認
  - 圖示離線打包（N19 延伸）：專案沒有安裝任何 `@iconify-json/*`，全站 98 個圖示 334 處幾乎都是 heroicons。要讓圖示不依賴 Iconify API，需新增 `@iconify-json/heroicons`（＋少量 simple-icons）並在 nuxt.config 開 `icon.clientBundle.scan`／`serverBundle: 'local'`。**新增套件需你確認，沒有裝。**
  - 事件歷史：原本公開頁只列最近 20 則「釘選」事件，取消釘選（已解決）的事件從歷史消失。新增 `GET /api/v1/status-pages/:slug/incidents/history?month=YYYY-MM`：該月（UTC）全部事件（最多 100）、有事件的月份與數量（近 36 個月）、前後一個有事件的月份；預設最近有事件的月份；可見性規則與狀態頁相同（未發佈 404、密碼 401），已加入 auth／workspace middleware 的公開 GET 白名單。
  - 頁面：月份前後切換（略過空月）、依語系顯示月份、網址 `?incidents=YYYY-MM` 可分享、空月提示、頂部那則釘選事件不重複。順手補上訂閱說明與事件「建立於／更新於」的繁中。
  - 驗證：unit 484/485、typecheck、build；整合 7/7（新事件歷史瀏覽器測試：API 分頁、跳過空月、非法月份退回、未發佈 404、前後切換、zh-TW 分享連結；群組健康、typecheck-slice-1、maintenance、incident-updates 迴歸）。
  - 待改進：事件建立時間的相對時間（"a few seconds ago"）仍是 dayjs 英文；月份以 UTC 切，狀態頁若要用自己的時區需另議。

N21 ✅ 安全掃描 CI 閘門與 SARIF（P7-S7）— `c4df783`
  - `shared/security-gate.ts`：`evaluateGate`（某嚴重度以上就擋、可忽略已接受風險的規則）、`evaluateBatchGate`（每站最高風險；掃描失敗預設算不通過）、`toSarif`（SARIF 2.1.0：規則去重、等級對應、GitHub code scanning 的 security-severity、CWE 標籤、URL 位置、穩定指紋）。
  - 單次 API 新增選填 `failOn`／`ignoreRules`／`format=sarif`；批次 API 新增 `failOn`／`failOnError`，回 `data.gate`。不帶新欄位時回應形狀完全不變。
  - 掃描頁在 JSON／CSV 旁加「SARIF」下載。
  - CI 用法：`curl … -d '{"url":"https://…","failOn":"high"}' | jq -e '.data.gate.passed'`；或 `format=sarif` 存檔後用 `github/codeql-action/upload-sarif` 上傳。
  - 驗證：unit 487/488、typecheck、build；瀏覽器整合：下載並解析 SARIF；真 API：非法 failOn 回 400、批次對被擋的私有目標 gate 不通過、`failOnError:false` 通過、不帶 failOn 時沒有 gate。單次掃描的 gate 因沙箱擋私有網段，只驗到參數與共用函式，沒有端到端掃描。
  - U11（編輯時預覽分頁）延後：價值低於其他項目。

N22 ✅ 網站比較：技術逐項並排、SEO 補 lang／viewport／favicon（P8-C7、C6）— `2d24e51`
  - 技術區：每項偵測到的技術一列（不分大小寫合併），標「shared／unique／n/m」，每站 ✓／✗，沒掃到的站 —；共同的排前面、最多 40 列；不算勝負。參考 Wappalyzer／BuiltWith 的並排比較。
  - SEO：N7 已涵蓋標題、描述、canonical、robots、OG、Twitter card、JSON-LD、H1、hreflang、圖片 alt；這次補 `html lang`、行動版 viewport、favicon。欄位是選填，舊報告顯示 — 且不排名。
  - 驗證：unit 489/490、typecheck、build；瀏覽器整合 2/2（比較頁、合併匯出），截圖確認技術列（Nuxt／Next.js／React 各為 unique）。
  - 仍未做（需外部請求或新表）：robots.txt／sitemap 檢查（會多送請求，需另議）、C8 競品排程與 C11 分享連結（需新資料表）。

N23 ✅ 安全掃描 OWASP Top 10 2021 對照（P7-S10）— `4ba302a`
  - `shared/owasp-top10.ts`：依 OWASP 官方各類別的 CWE 清單對照（本專案規則會出的 CWE＋常見的）；對不到時依發現類別推定，並在所有輸出標明「推定」。例：CWE-327 → A02、CWE-295 → A07（官方清單如此，不是 A02）、CWE-22 → A01、CWE-1104 → A06、缺 CSP（CWE-693，不在官方清單）→ A05 推定。
  - 報告加 OWASP Top 10 表：10 類全列、各類發現數與最高嚴重度，只有推定的類別加 *；發現 CSV 加 `owasp_2021` 欄；SARIF 規則加 `owasp-top10-2021/aNN`（推定為 `aNN-inferred`）標籤。
  - 驗證：unit 492/493、typecheck、build；瀏覽器整合：報告表（A01 1 high、A02 1 medium、其他 —），SARIF 標籤。
  - 注意：已知弱點（CVE）若帶 CWE（如路徑穿越 CWE-22）會依 CWE 落在 A01，而不是 A06「過時元件」；這是「CWE 優先」規則的結果，報告用途可接受，若要改成弱點庫來源一律 A06 需另議。

S1 同網域被動爬蟲 — 設計（未實作，待確認）
  - 目標：像 ZAP baseline 先爬站再被動檢查，涵蓋首頁以外的頁面（登入頁、表單頁的 cookie／header／mixed content）。
  - 範圍：只爬與起始網址同一 origin；只 GET；預設 10 頁、上限 25；深度 2；每頁 256 KB；整體逾時 30 秒；併發 2；每頁沿用既有 `assertPublicDestination`（SSRF 防護）與重新導向限制。
  - 禮貌：先抓 `/robots.txt`，遵守 `Disallow`（User-agent `*` 與 `SealWatch`）；不跟 `rel=nofollow`；略過登出、刪除類路徑（`/logout`、`?action=delete` 等關鍵字黑名單）與非 HTML 資源。
  - 檢查：每頁跑現有的 headers／cookies／mixed content（新增）規則；發現帶 `location.url`；同規則跨頁去重成一筆並列出受影響頁數（前 10 個網址）。
  - 介面：掃描請求加 `crawl: { maxPages }`（選填，預設關）；報告加 `pages: [{url,status,findings}]`；`limits` 加 `pagesCrawled`。排程掃描預設不爬。
  - 為什麼先停：這會讓掃描對目標網站送出多倍請求，屬於「對外行為」變更，預設值與上限需要你確認；不需新增資料表。

N24 ✅ Mixed content 檢查 — `f2ff9a8`；請求時間分段（D5）— `abbc405`
  - Mixed content：https 頁面以 http:// 載入 script／iframe／stylesheet／object／form action → high（`tls.mixed_content.active`）；圖片／影音 → low（`tls.mixed_content.passive`）。只解析已抓的 HTML、略過註解與一般連結；CSP 有 upgrade-insecure-requests 時不報。CWE-319 → OWASP A02。
  - 時間分段：`executeHttpRequest` 多回選填 `timing`（dns／connect／tls／ttfb／download 毫秒；keep-alive 重用連線時 connect、tls 為 null），既有欄位不變。健檢報告帶最後一跳的 timing（舊報告沒有）；批次列加 `ttfbMs`（顯示在耗時下方、匯出 CSV）；比較頁加「首位元組時間／DNS／TCP 連線／TLS 交握」列（低者佳，沒有資料顯示 —）。
  - 注意：timing 也會出現在一般 HTTP 監控的 checker 回傳值裡，但目前沒有寫進心跳（需要新欄位，未做）；若要在監控詳情顯示分段，需先確認心跳資料表變更。
  - 驗證：unit 496/497、typecheck、build；整合 17/17（scheduler、site-compare 排程與瀏覽器、安全掃描瀏覽器、runtime 迴歸）；本機 HTTP 伺服器實測 ttfb 含伺服器等待時間。

N25 ✅ 全面迴歸（87 個整合測試檔、233 個測試）— `7d404e3`、`5312e63`
  - 第一次全跑：226 通過、7 失敗。逐一單獨重跑並與今晚之前的 `2bac8e9`（另建工作副本建置）比對：
    - 全站下拉一致性、可用率報表依狀態分流、狀態頁群組健康：單獨跑都通過 → 整批並行負載下的時序不穩，非今晚改壞。
    - 熱圖鍵盤操作 2 個（uptime-history-drilldown）：`2bac8e9` 通過、現在失敗 → **今晚造成**。原因：N1 把範圍選單換成 AppSelect，它的觸發鈕（tabindex=0，本來就該在 tab 順序）落在同一個容器裡，測試的選擇器數到 2 個。測試本意是「日期格只有一個 tab stop」，日期格是唯一帶 aria-pressed 的按鈕，改選擇器後通過。功能本身沒壞。
    - Bruno 編輯器 2 個：`2bac8e9` 也失敗 → 既有。根因同 N19：只有圖示的「關閉」按鈕在圖示 CSS 載不到時是 0×0。改為全站保底：`.iconify` 最小 0.75rem（全站最小的 w-3 圖示），正常載入時不會撐大任何圖示。修好後通過。
  - 修正後重跑：Bruno、熱圖、下拉一致性、typecheck-slice-1 共 19/19 通過。
  - 圖示保底只是讓按鈕「點得到」；離線時仍看不到圖形。徹底解法仍是 N20 提的打包 `@iconify-json/heroicons`（待你確認）。

N26 ✅ 組合監控型別（D8）— `0e54ad4`，不需資料表變更
  - 既有的 `group` 型別只是空殼（checkGroup 永遠回 PENDING、childrenIds 沒有 API 讀寫），所以另立排程型別 `composite`，設定存在既有的 `body` 欄位（JSON）。
  - 規則：全部正常／至少一個正常／至少 N 個正常；最多 50 個子監控，限同一 workspace＋environment、只看啟用中的、不含其他組合監控（不會互相參照成迴圈）。維護中、等待中不計；維護中會降低「至少 N 個」的門檻；沒有可判斷的子監控時是 PENDING。不對外送任何請求。
  - API 建立／更新時檢查設定、子監控必須屬於同一 workspace（否則 404）、不能包含自己；表單有監控選擇器（超過 50 個虛擬捲動）、規則、N；編輯時還原。
  - 驗證：unit 500/501、typecheck、build；整合 20/20（新：API 驗證、worker 依子監控狀態判 DOWN／UP、表單建立與編輯還原；回歸：監控列表、斷言表單、下拉一致性、排程、指標）。Helm KEDA 查詢的型別清單同步加入 composite（測試會比對）。
  - 限制：心跳和所有 checker 一樣只存固定訊息＋檢查碼 `COMPOSITE_RULE_FAILED`，「哪幾個子監控離線」只在 checker 訊息裡、不落地；要在詳情頁顯示需另議（例如存在 assertionResults 類的欄位）。
  - 觀察：AppSelect 多選選單開著時按 Escape 沒有關閉（焦點不在選單內），外部點一下才會關；測試改用點外部。之後查是否為 Nuxt UI 多選的焦點問題。

N27 ✅ Escape 又能關閉下拉選單與對話框 — `f9a6467`
  - 根因：全域快捷鍵（`composables/useKeyboardShortcuts.ts`）攔下每一個 Escape，先 `preventDefault` 再把焦點移走。reka-ui 的 DismissableLayer 只在事件沒被 preventDefault 時才關閉，所以全站的 AppSelect（以及其他浮層）按 Escape 只會失焦、選單留著。
  - 修正：Escape 發生在下拉、對話框、listbox、menu 裡，或有任何浮層開著時，全域處理器不動它。實測：按 Escape 選單關閉、焦點回到觸發鈕。
  - 驗證：unit 500/501、typecheck、build；整合 22/22（組合監控表單新增 Escape＋焦點斷言；心跳檢視器、picker、熱圖、Bruno 這些有用 Escape 的測試都通過）。

N28 ✅ 狀態頁編輯器跨群組搬移監控（P9-U6）— `c639d24`
  - 拖曳本來就設了跨群組（group="monitors"），但**空群組只顯示「No Monitors」文字、沒有放置區**，新建的群組拖不進任何監控。現在每個群組都渲染可拖放的清單（最小高度＋「把監控拖到這裡」提示）。
  - 每列加「移到…」下拉（每列有自己的無障礙名稱），鍵盤與觸控使用者不用拖曳也能搬；兩個群組都標記為未儲存。
  - 驗證：unit 500/501、build；整合 5/5（新：用「移到…」搬到空群組→儲存→API 回傳在新群組；群組拖曳排序、picker、群組健康迴歸）。

N29 ✅ 組合監控詳情頁顯示子監控即時狀態 — `c1e58b7`
  - 心跳只存檢查碼，看不出是哪個子監控造成 DOWN。新增 `GET /api/v1/monitors/:id/composite`（登入、同 workspace／environment）：用與 checker 相同的範圍規則即時計算，回傳規則、結果與每個子監控（名稱、目前狀態、是否計入；已暫停／刪除／不在此環境的標示出來）。不落地。
  - 詳情頁加「組合的監控」卡：狀態點、連到子監控、維護中／等待中標「不計入」，每次收到新心跳自動重讀。
  - 驗證：unit 500/501、build；瀏覽器整合（API 內容、他人 workspace 404、非組合監控 400、頁面卡片）。

設計（未實作，需資料表變更、待確認）：心跳存請求時間分段（D5 延伸）
  - 需求：N24 已讓 checker 回傳 dns／connect／tls／ttfb／download，但心跳只存總時間 `ping`，詳情頁無法畫分段圖、也無法對 TTFB 告警。
  - 方案 A（建議）：`heartbeats` 加一個可為 NULL 的 `timing jsonb`（只有 HTTP 類型、且有值時寫），`heartbeat_hourly` 不動。保留天數與原始心跳相同（預設 48 小時），容量增加約每筆 60–80 bytes。
  - 方案 B：另開 `heartbeat_timing(heartbeat_id, dns, connect, tls, ttfb, download)` 窄表，查詢需 join。
  - 介面：詳情頁回應時間圖可切換「總時間／分段堆疊」；告警條件加 TTFB 門檻（沿用 responseTimeThreshold 機制）。
  - ⚠️ 本項有資料庫異動（heartbeats 表），依規定需你確認後才做。

N30 ✅ 相對時間跟語系 — `a29022b`；狀態頁編輯器／事件編輯器／監控詳情頁繁中化 — `79926bc`
  - 相對時間：dayjs `fromNow` 除非改全域 locale 否則固定英文。新增 `utils/relative-time.ts`（`Intl.RelativeTimeFormat`＋目前語系，不必載語系檔；未知語系退回英文），事件橫幅與事件編輯器改用。
  - 翻譯（依計畫交給 Sonnet 子代理做字串包裝，我審查並跑完整驗證）：監控詳情頁、狀態頁編輯器（側欄、群組、監控選擇器、Logo 上傳）、事件編輯器／對話框，新增 80 組 en／zh-TW 鍵；英文鍵＝原文，英文畫面不變。事件編輯器的選項陣列改 computed 才會跟語系；詳情頁「捲到重要事件表」的選擇器改用 t() 組 aria-label，翻譯後仍找得到。
  - 驗證：unit 502/503、typecheck、build；**完整整合 232/235**，3 個失敗（下拉一致性、MTTR 進行中事件、群組健康）單獨重跑皆通過 → 並行負載下的時序不穩。
  - 未翻：詳情頁仍有一些寫死的**中文**字串（視覺比對面板等，英文介面也會顯示中文），以及資料值／品牌／單位；要不要改成鍵值待決定。

N31 ✅ 英文介面不再出現寫死的中文 — `6a6b173`；狀態頁群組順序固定 — `b1df18b`
  - 監控詳情頁（兩站比較、瀏覽器流程、視覺比對證據、健檢／掃描試跑與報告差異）與監控表單（視覺比對設定、進階設定範例、驗證錯誤）有直接寫中文的畫面字串，英文介面也顯示中文。改為英文鍵、zh-TW 對應原中文（中文介面不變），53 鍵；清單分隔符也是鍵（英文 ", "、中文「、」）。由 Sonnet 子代理包裝字串，我審查。
  - 群組順序：原本只依 weight 排序，同 weight（例如 API 建立時都用預設值）的群組每次回傳順序可能不同，第一個分頁會變——這正是「群組健康」測試在全量跑時偶發失敗的原因。改為 weight、再依 id 排序（公開頁、編輯器、狀態頁 GET）；測試改成明確點選要測的群組。
  - 驗證：unit 502/503、typecheck、build；完整整合 234/235（唯一失敗即上述，修正後連跑 2 次通過）；狀態頁相關 12/12。

N32 ✅ 排除 3 個全量跑才失敗的測試競態 — `88f7463`；**完整整合 235/235 全綠**
  - 下拉一致性：換主題會觸發顏色 transition，固定等 300ms 在負載高時量到過渡中的顏色。改為等所有 CSS transition 結束。
  - MTTR 進行中事件：重新載入後等的是「沒有停機事件」消失——載入中那一刻也成立，於是在 MTTR 出現前就讀文字。改為等進行中標記與 MTTR 畫出來。
  - 可用率報表依狀態分流：測試對「啟用中」的監控直接寫 monitor_states，同時 worker 也在檢查同一批監控 → PostgreSQL deadlock（40P01），也可能覆蓋測試狀態。改為先停用建立、寫好狀態、再啟用並把下次檢查排到明天。
  - 三者都是測試問題（產品程式沒有錯），都改成確定的等待條件，沒有加長 timeout。
  - 驗證：這 3 個測試連跑 2 次 4/4；**完整 87 檔 235 個整合測試全部通過**（今晚第一次全綠）。

N33 ✅ 排程安全掃描的嚴重度門檻與已接受風險（P7-S2／S7）— `5a2718b`
  - 原本排程掃描監控只看分數（minScore）。設定 JSON 新增選填 `failOn`（某嚴重度以上就 DOWN，檢查碼 `SCAN_BLOCKING_FINDINGS`，與手動掃描 CI 閘門共用 `evaluateGate`）與 `ignoreRules`（已接受風險、不擋，類似 ZAP baseline 規則檔；訊息的「top」會跳過它們）。minScore 仍同時生效；不設 failOn 時行為不變。表單範例與說明更新。
  - 驗證：unit 503/504（新增：擋下、接受、門檻高於發現、未設 failOn、分數門檻仍生效、非法值為 CONFIG_ERROR）、typecheck、build；整合 4/4（進階表單、報告差異、稽核導覽、安全掃描頁）。沙箱擋私有網段，排程掃描的端到端只能用假掃描器在單元測試驗證。

N34 ✅ 排程安全掃描「新的嚴重發現」提醒（P7-S11）— `35f7a01`
  - 選填 `alertOnNew`：出現上一份報告沒有的 high／critical 發現（或既有發現升級到 high／critical）就 DOWN，檢查碼 `SCAN_NEW_SEVERE`，即使分數仍過門檻；訊息列出第一個新發現。先讀上一份再保存這一份；第一份只當基準；已接受的風險（ignoreRules）不提醒。預設關閉，既有監控行為不變。沿用報告差異畫面的 `diffFindings`。
  - 驗證：unit 504/505（新發現、已知、第一份、預設關閉、已接受、升級、先讀後存）、typecheck、build；整合 2/2。

N35 ✅ 檢查碼的白話說明 — `f2ec981`
  - 心跳只存固定訊息＋檢查碼（刻意不存 checker 自由文字以免外洩），使用者只看得到 `SCAN_NEW_SEVERE`、`COMPOSITE_RULE_FAILED` 之類的碼。新增 `utils/check-codes.ts`（碼→簡短說明，en／zh-TW）與 `CommonCheckCode` 元件：表格裡顯示碼＋滑過提示說明，心跳檢視器與調查面板直接顯示說明。用在監控列表、心跳表、停機事件、調查面板。
  - 單元測試會掃描所有 checker 能回傳的檢查碼，缺說明或缺 zh-TW 就失敗——之後新增的碼不會沒有說明就上線。
  - 驗證：unit 506/507、typecheck、build；整合 24/24（組合監控新增「碼的提示說明」斷言；心跳事件、檢視器、視窗摘要、監控列表、停機事件、熱圖、報表新鮮度、儀表板迴歸）。
  - U11（編輯時預覽公開頁）仍延後：價值低於其他項目。

N36 ✅ CI/CD 部署閘門（D7，參考 Datadog Synthetics CI、Checkly `checkly test`）
  - `POST /api/v1/ci/gate`（session 或 write 範圍 API key；read key 403）：body 帶 `monitorIds`（≤50）或 `tag`（名稱，二擇一），選填 `timeoutSeconds`（1–120，預設 60）、`allowMaintenance`。沿用 check-now 機制（把 `nextCheckAt` 拉到現在讓 worker 撿走；有租約的不重排），不新增資料表。
  - 「新結果」用 `monitor_states.revision` 變大判斷，不比時間——worker 與 API 可在不同主機、時鐘有差（第一版用「開始時間減一秒」，整合測試抓到上一輪結果被誤當新結果）。
  - 回 `{passed, failed, durationMs, results:[{id,name,outcome,status,checkCode,checkedAt,passed}]}`；outcome 為 up／down／pending／maintenance／timeout／paused，只有 up（或允許時的 maintenance）算通過。push 型不由排程器檢查 → 400。
  - 流水線用法：`curl -fsS -X POST $SEALWATCH/api/v1/ci/gate -H "x-api-key: $KEY" -H 'content-type: application/json' -d '{"tag":"release-gate","timeoutSeconds":90}' | jq -e .passed`（`jq -e` 在 false 時回非 0，擋下部署）。CLI 包裝與 GitLab CI 範本留待之後。
  - 驗證：unit 508/509（請求驗證、通過規則）、typecheck、build；整合 2/2（閘門：read key 403、400／404、全正常通過且是新結果、子監控離線→DOWN＋檢查碼、暫停算未通過、push 400；組合監控迴歸）。

N37 ✅ CI 閘門 CLI＋流水線範本（D7 後續）
  - `scripts/sealwatch-ci.mjs`：零依賴（Node 18+ 內建 fetch），`--url`／`SEALWATCH_URL`、`--tag` 或 `--monitor`（可重複或逗號分隔）、`--timeout`、`--allow-maintenance`、`--workspace`／`--environment`；key 讀 `SEALWATCH_API_KEY`（不收命令列參數，避免進 shell history／CI log）。印出 RESULT／ID／MONITOR／OUTCOME／CHECK CODE 表與一行結論；退出碼 0 通過、1 未通過、2 參數／API／網路錯誤（CI 可用 allow_failure exit_codes 區分）。
  - `deploy/ci/gitlab-ci-gate.yml`、`deploy/ci/github-actions-gate.yml`，`deploy/README.md` 加段落。
  - 驗證：unit 510/511（參數驗證、送出的 URL／header／body、通過 0、未通過 1 與表格格式、403／502／連線失敗／用法錯誤 2）、typecheck；整合 1/1（真伺服器上 CLI 對離線組合監控回 1、印出 FAIL 行）。

N38 ✅ W3C trace 串接（D10，參考 Datadog Synthetics ↔ APM）
  - `shared/trace-context.ts`：產生 `traceparent`（00-<32hex>-<16hex>-01，全 0 的 id 重抽）、解析、網址範本驗證（必須 http(s) 且含 `{traceId}`，擋 `javascript:`）。
  - HTTP／keyword／json-query 檢查在設定開啟時帶 `traceparent`；監控上自訂的 traceparent 一律保留並回報它的 trace id。結果帶 `traceId`（失敗、逾時也帶，最需要查 trace 的就是失敗）；試跑結果多 `traceUrl`，表單顯示可點的 Trace ID。
  - 設定：一般設定新增「HTTP 檢查時送出 W3C traceparent 標頭」與「Trace 網址範本」，存在既有 setting 表（`tracePropagation`、`traceUrlTemplate`），預設關閉；只限平台管理員（`/api/settings/*` 本來就只限平台管理員，handler 再檢查一次）。checker 端快取 15 秒，讀失敗視為關閉。
  - 沒有新增欄位：排程檢查的 trace id 目前不保存（心跳只存檢查碼）；「心跳／狀態存 trace_id」列入第 9 節待核准。
  - 驗證：unit 513/514（格式、全 0 重抽、不覆寫、可關閉、範本驗證）、typecheck、build；整合 4/4（非管理員 403、錯誤範本 400、開啟後目標收到 traceparent 且結果 traceId 一致、traceUrl 組出、自訂 header 保留、關閉後不送；設定頁 hydration、表單標籤、下拉一致性迴歸）。

N39 ✅ TCP 連接埠監控（D4 第一個網路層型別，參考 UptimeRobot Port、Datadog TCP test）
  - 既有的 `tcp` 型別原本只是舊 checker（不檢查目的地、不可取消、存自由文字訊息），沒有排程。新 `checkers/tcp-checker.ts`：與 HTTP checker 共用 `resolveDestination`（metadata 主機、`HTTP_ALLOWED_HOSTS`、私有網段＋`HTTP_ALLOW_PRIVATE`），先解析並驗證全部位址再連「已驗證的 IP」（防 DNS rebinding）；可取消、逾時上限 120 秒、不送任何資料。
  - 檢查碼：`CHECK_OK`、`TCP_REFUSED`、`TCP_UNREACHABLE`、`DNS_ERROR`、`DESTINATION_DENIED`、`TIMEOUT`、`CONFIG_ERROR`；反轉模式下開著的埠回 `PORT_OPEN`（用來監控「應該關閉的埠」）。說明加進 check-codes（en＋zh-TW）。
  - `tcp` 加入 SCHEDULED／CREATABLE、helm KEDA 型別清單、試跑白名單；建立時必填主機與連接埠；表單 TCP 區塊有說明與「測試連線」，結果顯示碼與說明。沒有新增欄位（沿用 hostname／port）。
  - 驗證：unit 517/518（目標驗證、開／關／反轉、禁止位址、strictPrivate、取消、DNS 失敗、錯誤碼對應）、typecheck、build；整合 6/6（新：必填驗證、試跑 UP／DESTINATION_DENIED、排程 UP、關掉伺服器後立即檢查變 TCP_REFUSED、表單測試連線；迴歸：監控 secrets、組合監控、下拉一致性、metrics／KEDA 查詢、CI 閘門）。
  - 下一步候選：DNS（解析記錄比對）、TLS 憑證到期型別——HTTP 監控已有 `tlsExpiryDays` 到期提醒，獨立 TLS 型別優先度降低。

N40 ✅ DNS 監控（D4 第二個，參考 Datadog DNS test、UptimeRobot DNS）
  - 舊 `checkDns` 其實不會用自訂 resolver（`setServers` 後仍呼叫全域 `dns.promises`）、不可取消、訊息含查到的記錄。新 `checkers/dns-checker.ts`：`node:dns/promises` 的 `Resolver`（逾時、tries 1、取消時 `resolver.cancel()`），resolver 只接受 IP＋連接埠，並套用與 HTTP 相同的禁止位址規則（metadata、link-local、`0.0.0.0`；`strictPrivate` 時連私有網段也擋）；留空用系統 resolver。
  - 型別 A／AAAA／CNAME／MX／TXT／NS／CAA／SRV／SOA／PTR；選填預期值（沿用 `expectedValue` 欄位）：逗號分隔，每個值都要等於某筆記錄或其中一欄（MX 主機等），不分大小寫、忽略結尾的點——不做子字串比對（舊版 `includes` 會讓 `1.2.3.4` 符合 `11.2.3.45`）。
  - 碼：`CHECK_OK`、`DNS_NO_RECORDS`（NXDOMAIN／無資料）、`DNS_MISMATCH`、`DNS_ERROR`（SERVFAIL 等）、`TIMEOUT`、`DESTINATION_DENIED`、`CONFIG_ERROR`；反轉模式下記錄存在回 `DNS_RESOLVED`。check-codes 說明 en＋zh-TW。
  - `dns` 加入 SCHEDULED／CREATABLE、helm 清單、試跑；表單修正編輯時 resolver／型別／連接埠沒回填的舊 bug（讀錯欄位名），加「預期值」與「測試查詢」。沒有新增欄位。
  - 測試：`tests/helpers/dns-server.ts` 是極簡 UDP DNS 伺服器（A／TXT／MX、NXDOMAIN、SERVFAIL、不回應）。unit 520/521；整合 5/5（DNS：必填、試跑 OK／TXT／不符／禁止 resolver／設定錯誤、排程 UP、編輯頁回填與測試查詢顯示 DNS_MISMATCH；迴歸：TCP、監控 secrets、下拉一致性、metrics／KEDA）。
  - 觀察：長間隔（3600 秒）的新監控首次檢查會被錯開到之後，整合測試改用立即檢查。

N41 ✅ 全套整合回歸＋詳情頁目標顯示
  - 全套整合（含 CI 閘門、trace、TCP、DNS）：第一次 237/239。兩個失敗都是新測試本身：DNS 那個是全套跑時我同時改了測試但沒重建（非真失敗）；TCP 那個是全套跑時新監控首次檢查被錯開、佇列也忙，20 秒內沒有結果——改成建立後立即檢查。修正並重建後再跑全套 **239/239**。
  - 監控詳情頁的目標：新 `utils/monitor-target.ts`。TCP 顯示 `主機:連接埠`（IPv6 加中括號）；DNS 顯示 `名稱 (型別) @ resolver:連接埠`（之前把 resolver 的連接埠接在查詢名稱後面，看起來像 `example.com:53`，是錯的）。只對 http(s) 網址產生連結並加 `rel="noopener noreferrer"`（之前任何字串都會變成連結）。
  - 監控列表沒有顯示目標：列表 API 本來就不回傳 url／hostname（`monitorMetadataSelect`），維持不變。
  - 驗證：unit 521/522、typecheck、build；整合全套 239/239。

N42 ✅ TLS 憑證總覽頁（參考 UptimeRobot SSL monitoring、Datadog SSL test）
  - 盤點：HTTP 檢查本來就把憑證寫進 `monitors.tls_info`（`completion.ts` → `projectTLSCache`），也已有 `GET /api/v1/monitors/certificates` 與儀表板卡片；但它用快取當下的 `daysRemaining`（會過時），而「主機」取自監控 URL——URL 是加密的請求設定，伺服器這裡讀到的是密文，所以主機欄一直是空的。
  - `shared/certificate-overview.ts`：剩餘天數用 `validTo` 對現在重算；主機改取自憑證本身（第一個 SAN，否則 CN），不解密 URL；標記過期、自簽（subject＝issuer）、不受信任、資料可能過時（設定改過或超過檢查視窗沒更新）；篩選全部／30 天內／已過期、排序、計數、顏色分級（已過期或 <14 天 danger、≤30 天 warning）。
  - API 加 `filter`、`limit` 上限 500、回 `counts`；只查 `tls_info` 非空的監控；不回整個快取（指紋、序號等）。仍限目前 workspace／environment。
  - 新頁面 `/monitors/certificates`：篩選按鈕帶數量、狀態寫進網址（重新整理保留）、表格（監控、主機、CN、簽發者、到期日、剩餘天數＋自簽／不受信任／可能過時標記），列連到監控頁；監控列表頂部加「憑證」按鈕，儀表板卡片加「查看全部」。en＋zh-TW。沒有新增欄位。
  - 驗證：unit 523/524、typecheck、build；整合 5/5（新：排序、計數、篩選、400、不回原始快取、天數重算、跨 workspace 看不到、頁面篩選與重新整理；迴歸：稽核導覽、儀表板重試、下拉一致性、心跳事件）。

N43 ✅ 延遲對比平常（D9 異常偵測第一步，唯讀、不告警）
  - 盤點：沒有 hourly rollup 表；心跳有 `(monitor_id, time)` 索引，SQL 聚合即可。
  - `GET /api/v1/monitors/:id/latency-baseline`（viewer、限 scope）：最近 1 小時 UP 心跳的延遲中位數，對照過去 7 天（不含最近 1 小時）相同 UTC 時段（最近一小時跨越的 1–2 個小時）的中位數與 MAD；`percentile_cont` 在 PostgreSQL 算完，基準最多 20,000 筆、最近最多 5,000 筆，不把心跳搬進 Node。
  - `shared/latency-baseline.ts`：robust z ＝ (最近 − 基準) ÷ (1.4826 × MAD)，MAD 下限取 1 ms 或基準的 5%（延遲完全穩定時 MAD 為 0）；偏高＝z ≥ 3 **且** 至少 1.5 倍（只看 z 會在很穩定的服務上對幾 ms 大驚小怪）；基準 <20 或最近 <3 筆為資料不足；變快不算異常。
  - 監控頁延遲圖下方一行「延遲對比平常：正常（105 ms，平常 100 ms）／比平常高（4.2 倍…）／資料還不夠」；分數型監控（稽核、掃描、比較）不顯示。en＋zh-TW。
  - 時段用 UTC：沒有 workspace 時區設定（只有全域顯示時區），之後若要依當地時段可再調整。告警（通知）留待決定——要不要、門檻、是否每監控可關，屬產品決策。
  - 驗證：unit 526/527、typecheck、build；整合 5/5（新：同時段基準只算 UP、別時段的慢資料不算、normal→elevated、資料不足、跨 workspace 404、監控頁顯示；迴歸：心跳事件、停機事件、可用率歷史兩個）。

N44 ✅ MCP 加三個唯讀工具＋核心抽共用
  - SealWatch 自己的 MCP（`/api/v1/mcp`）新增 `list_certificates`（filter all／soon／expired）、`get_latency_baseline`、`get_composite_children`，描述寫明何時用；都綁呼叫者的 workspace／environment，read 範圍的 key 可用。
  - 核心從 REST route 抽到 `server/utils/`（`certificate-overview.ts`、`latency-baseline.ts`、`composite-children.ts`、`ci-gate.ts`），REST 與 MCP 共用同一份程式，route 只剩驗證與權限。
  - **沒有加 `run_ci_gate`**：既有測試明訂「MCP 每個工具都是唯讀」（`readOnlyHint: true`），這是刻意的設計邊界；閘門會觸發真實的對外檢查，屬寫入動作。要不要讓 MCP 有第一個寫入工具（需 editor＋write key）留給你決定——核心已抽好，加上去只要一個工具定義。
  - 驗證：unit 526/527、typecheck、build；整合 20/20（MCP 全部：工具清單 19 個且全唯讀、憑證只看得到自己的且不含指紋、天數重算、延遲基準資料不足、別人的監控回錯誤、非組合監控回錯誤；迴歸：CI 閘門、憑證頁、延遲基準、組合監控）。

N45 ✅ 新增監控表單與儀表板憑證卡 i18n（Sonnet 子代理做機械替換）
  - Sonnet 子代理把 `MonitorForm.vue` 模板裡約 100 個硬編碼英文（區塊標題、欄位標籤、說明、按鈕、試跑結果）包成 `$t`，儀表板憑證卡 5 處；en＋zh-TW 各新增約 110 個 key、重用 47 個既有 key。沒動 script、placeholder、aria-label、id、testid；含 `{{變數}}`、`<code>`、`&` 的段落刻意保留英文（vue-i18n 會把大括號當插值）。
  - 我審 diff 後改了一處：子代理把「N 個通道需要設定」拆成三段字串拼接（中文會出現「3 個通知管道需要 設定後才能…」），改成單一句含 `{count}`，單數另一個 key。
  - 全套整合：241/242。唯一失敗是既有的 `report-freshness-browser` 競態（監控建立為啟用，worker 搶先寫入狀態，測試再寫就撞唯一鍵）——與 N32 修 report-status 同一種，改成先暫停、寫狀態、再啟用並把下次檢查排到明天；單獨重跑通過。
  - 驗證：unit 526/527、typecheck、build；整合全套 241/242 → 修正後該測試與 resource-browser（依賴「channels need configuration」文字）通過。

N46 ✅ zh-TW 畫面檢查＋補漏
  - 新增 `tests/zh-tw-pages-browser.integration.test.ts`：以 `/zh-TW/...` 走過今晚動過的頁（新增監控 HTTP／TCP／DNS、監控詳情、編輯、憑證頁、儀表板、一般設定），斷言中文標籤出現、指定英文不出現，截圖存 `.data/validation-logs/zh/`。之後有人改回硬編碼英文會被擋下。
  - 補翻：送出鈕「建立監控／儲存監控」（來自 `submitLabel` prop，子代理沒碰到 script 端，改成 `$t(submitLabel)`）、「在網址、標頭與內容中使用 {{variableName}}…」（含大括號，用 `<i18n-t>` 插槽保留 `{{variableName}}` 原樣）、編輯頁標題與返回鈕；憑證頁的返回鈕改用「返回監控列表」。
  - 觀察（未改）：`Monitors` 這個 key 的 zh-TW 是「監控數」，側欄導覽也共用它，所以側欄顯示「監控數」；但報表摘要（「1 監控數」）也用同一個 key、測試依賴它。要分開需在側欄改用獨立 key，屬小改但動導覽，留給你看是否要改。
  - U11（狀態頁編輯時預覽）：盤點後發現編輯頁已有「Preview」按鈕開新分頁、公開頁 API 對登入者會帶 session，計劃中的項目其實已存在，標為完成、不另做。
  - 驗證：unit 526/527、typecheck、build；整合 4/4（zh-TW 頁面、憑證、DNS、表單標籤 a11y）。

N47 ✅ 監控列表顯示 TCP／DNS 目標
  - 確認 hostname、port、dnsRecordType、dnsResolver 不在 `sensitiveMonitorFields`（url 在、維持不回）。列表 DTO 只對 `tcp`、`dns` 加 `target`（與詳情頁同一個 `utils/monitor-target.ts` 格式），不把原始欄位加進 DTO；列表頁在名稱下方顯示（精簡模式隱藏）。MCP `search_monitors` 共用 DTO，同樣只多 `target`。
  - 驗證：整合（列表 API 與頁面看得到 `db.internal:5432`、`example.com (MX) @ 1.1.1.1`；HTTP 監控沒有 target，回應中找不到 URL 或其 token；MCP 全部通過）。

N48 ✅ 今晚最後一次完整驗證
  - unit 526/527（唯一失敗是需要外網的 EPSS 測試，沙箱無法連線，與今晚改動無關）、typecheck、build；**整合全套 244/244**。

N49 ✅ 單例背景工作測試（P1.2，Auto Scaling 前置）
  - 盤點：單例工作都用交易層級的 advisory lock（`pg_try_advisory_xact_lock(1420261114, k)`）：`cleanupRuntime`（k=4，outbox／dedupe／過期 worker 紀錄清理）、`rollupBatch`、`retainHistory`、清除歷史（k=5）。交易結束自動釋放，pod 被砍也不會留下鎖。
  - 新 `tests/singleton-jobs.integration.test.ts`：3 個獨立 PrismaClient（各自連線池，模擬 3 個 replica）同時搶鎖，k=4、k=5 都只有 1 個拿到，結束後可再取得；一個 replica 持有鎖時，另一個 replica 的 `cleanupRuntime` 不刪任何東西（過期 worker 紀錄仍在）、`rollupBatch` 與 `retainHistory` 直接回「沒做事」，鎖釋放後清理才生效。測試伺服器自己的背景工作偶爾也會拿到鎖，第一個測試遇到「三個都沒拿到」會稍等重試。
  - 沒有改產品程式碼：沒發現問題。
  - 驗證：整合 2/2、typecheck。

N50 ✅ DB 連線預算檢查（P1.3，Auto Scaling 前置）
  - 新 `deploy/helm/uptime-api/templates/db-budget.yaml`（不產生資源，只做渲染時檢查）：最壞情況連線數＝API 副本 ×（`DB_POOL_SIZE`＋1 條 state-bridge LISTEN）＋ worker 副本 ×（`DB_POOL_SIZE`＋`WORKER_DB_POOL_SIZE`）＋ `database.reservedConnections`；開了 autoscaling 的角色用 `maxReplicas`，否則用 `replicas`。超過 `database.maxConnections`（新 values，預設 200；0 關閉）就 `fail`，訊息列出算式。
  - 依程式實況算：API 預設 pool 6（`server/utils/prisma.ts`）、worker pool 3（`worker-prisma.ts`），state-bridge 只在非 worker 角色（`runtime.ts`）。預設開啟 autoscaling 時 6×7＋10×9＋10＝142 ≤ 200。原計劃寫的 `api.max×10 + worker.max×9` 與程式不符，以程式為準。
  - 驗證：離線 text/template 渲染（補了 `add`／`mul`／`ternary` 與字串轉 int）：預設通過、上限通過、worker 30 → 322 失敗且訊息正確、剛好 322 通過／321 失敗、0 關閉、`DB_POOL_SIZE: "10"` 字串設定有算進去、application 關閉時不檢查；既有 autoscaling 檢查全過。repo 內 `tests/helm-autoscaling.test.ts` 新增：模板的 pool 預設值與 server 程式一致、state-bridge 角色一致。unit 527/528。仍未用真的 `helm` 跑過（沙箱無法下載）。

N51 ✅ MCP `get_autoscaling_status`（P2 的 MCP 項，唯讀、平台管理員限定）
  - 佇列 SQL 從 `metrics-exporter.ts` 抽成 `server/utils/scheduler-queue.ts`（`/api/metrics` 與 MCP 共用，條件與 worker 認領／KEDA 一致）。
  - 工具回：最近 2 分鐘有心跳的 api／worker 實例數與排空中數、總容量（未排空 worker 的 concurrency 總和）、執行中、使用率、佇列（due、oldestDueSeconds、inflight）、各 worker 摘要（id 只給前 8 碼）。只讀資料庫，不查 Kubernetes。API key 與非管理員回錯誤。
  - 驗證：unit 527/528、typecheck、build；整合 20/20（MCP 全部含新測試、metrics／KEDA 查詢迴歸）。

N52 ✅ 網站健檢優化：分類分數＋問題清單＋怎麼修（使用者 05:37 要求，參考 Lighthouse、Semrush／Ahrefs Site Audit、GTmetrix、SEOptimer）
  - 對標：Lighthouse 用四大分類各自給分；Semrush／Ahrefs 把問題分成 Errors／Warnings／Notices 並附「為什麼、怎麼修」；GTmetrix 看 TTFB 與頁面大小；SEOptimer 列 on-page 建議。原本 SealWatch 只有 7 個檢查（HTTP、TLS、DNS、安全標頭、metadata、連結、關鍵字）與一個總分。
  - 新 `shared/audit-insights.ts`（純函式）：用健檢已經抓到的那一頁產生問題清單，**不多送任何請求**。
    - 效能：TTFB（>600 ms 警告、>1800 ms 錯誤）、HTML 大小（>100 KB／>500 KB）、未壓縮、head 裡阻擋渲染的 script、重新導向次數、沒有快取標頭。
    - SEO：noindex、title 缺漏／長度、meta 描述缺漏／長度、H1 缺漏／多個、canonical 缺漏／指到別的主機／無效、圖片 alt、viewport、lang、Open Graph、結構化資料。
    - 安全：非 HTTPS、HSTS、CSP、nosniff、可被嵌入（X-Frame-Options／frame-ancestors）、伺服器版本外洩。
    - 最佳實務：doctype、字元編碼、favicon、HTTPS 頁載入 http 資源、錯誤狀態碼。
    - 每個問題有嚴重度與「怎麼修」；分類分數＝100 − 錯誤 25／警告 10／提示 3（最低 0）。非 HTML（例如 JSON API）不跑 SEO／HTML 規則。
  - **總分不變**：`score`／`grade` 仍只由原本 7 個檢查計算，已設 minScore 的網站健檢監控不會因新規則突然變紅。分類分數是另外顯示的。報告多一個選填 `insights` 欄位；排程監控存報告時，問題的值同樣去掉 URL 的 query。
  - 畫面：新元件 `SiteAuditInsights`——四張分類分數卡（點卡片只看該分類）、錯誤／警告／提示篩選、展開看「修正方式」。用在批次健檢頁的展開列、儀表板的單次健檢對話框、監控頁的健檢報告（最新一份完整顯示，較舊的只顯示分數卡）。en＋zh-TW（84 個新字串由 Sonnet 子代理翻譯）。
  - 驗證：unit 532/533（規則逐條、分數、排序、非 HTML、總分不變、沒抓到頁面就沒有 insights）、typecheck、build；整合 4/4（新：英文與 zh-TW 兩種語系下分數卡數字、篩選數量、分類篩選、修正方式；迴歸：批次＋安全掃描匯出、稽核導覽、zh-TW 頁面）。
  - 待辦（下一步候選）：批次健檢頁本身的英文介面還沒翻（標題、按鈕、表頭）；「Findings」欄目前只算舊的 7 個檢查，應改成顯示新的錯誤／警告數；robots.txt／sitemap.xml、多頁爬取需要多送請求，仍待你決定。

N53 ✅ 批次健檢頁接續：問題計數、CSV、繁中
  - 結果表「Findings」欄：有分類問題清單時改顯示「n 個錯誤 · n 個警告」（紅／橘），沒有時退回舊的 fail／warn；「只看有發現」也把分類問題算進去。排序仍用總分。
  - 批次 CSV 在最後加 7 欄：performanceScore、seoScore、securityScore、bestPracticesScore、issueErrors、issueWarnings、issueNotices（原有欄位與順序不變）。
  - 批次健檢頁模板 i18n（Sonnet 子代理，約 90 處、68 個新 key＋繁中；我審過 diff，只包 `$t`、placeholder／aria-label／testid 未動）。zh-TW 頁面測試加上 `/zh-TW/site-audit`。
  - 驗證：unit 532/533、typecheck、build；整合 7/7（健檢、批次＋安全掃描匯出、稽核導覽、安全掃描、儀表板、zh-TW 頁面）。

N54 ✅ 健檢報告比較延伸到分類問題清單
  - `utils/report-diff.ts` 新增 `diffInsights`：以問題 id 比對「新問題」與「已解決」（錯誤優先排序），另列四個分類分數的升降；舊報告沒有 insights 就不比較。
  - 監控頁健檢報告歷史：在既有「與上一份比較」下方多一段（分類分數 60 → 85、▼ 新問題、▲ 已解決）。最新一份完整顯示問題清單，較舊的只顯示分數卡。
  - 單次健檢對話框的門檻欄位旁說明：「門檻使用總分；分類分數僅供參考，不會決定 UP 或 DOWN」。en＋zh-TW。
  - 驗證：unit 533/534、typecheck、build；整合 3/3（報告比較頁含分類差異與分數卡數量、健檢分類頁、zh-TW 頁面）。

N55 ✅ 再一次完整驗證（網站健檢優化之後）
  - 整合全套 **248/248**（比上次多 4 個：單例工作 ×2、健檢分類、列表目標）；unit 533/534（唯一失敗仍是需要外網的 EPSS）。

---
## 白天迭代（2026-12-07 08:46 起，使用者授權「up to you」，做到 20:00 台北）

決定：heroicons 打包、心跳 trace_id／timing 欄位、健檢 robots／sitemap、同網域爬蟲 → 做；MCP 寫入工具 → 不做（維持唯讀）；延遲告警 → 先不做、時段維持 UTC；KEV／EUVD 授權 → 維持 needs review。部署：使用者要求改完就部署，但本 session 沒有 v-terminal MCP、裝置連不到 v-terminal（000），只能 push 分支，部署需在 v-terminal 主機的 session 執行（步驟見下方「部署步驟」）。

D1 ✅ 設定內頁點了跳回英文（使用者回報）＋設定頁全部翻譯
  - 根因：設定頁左側選單 `:to="item.to"` 沒包 `localePath`，從 `/zh-TW/settings/...` 點下去變成無前綴的英文路由；全站另有約 60 個 NuxtLink、50 處 `navigateTo`／`router.push` 同樣寫法。
  - 修法：新 `middleware/locale-prefix.global.ts`——i18n cookie 記的是非預設語系、目標路由沒有語系前綴時，導到帶前綴的同一路徑（保留 query／hash）；官方 `setLocale` 先寫 cookie 再導覽，所以選回英文不會被拉回。設定頁選單改 `localePath`，並以去掉前綴的路徑比對目前頁（之前中文路徑下標題與選中狀態都不見）。
  - 設定 26 個內頁／元件交 Sonnet 子代理做 i18n（約 600 處、361 個新 key＋繁中）；含 `{{`、`<code>`、`@` 的段落保留英文。我審過 diff：只包 `$t`，script 未動。
  - zh-TW 頁面測試加上：點設定選單仍在 `/zh-TW/...`、弱點資料庫頁無英文段落、直接開無前綴網址會被補回 `/zh-TW`。

S1 ✅ 同網域被動爬蟲（參考 OWASP ZAP baseline）
  - `server/services/security-scan/crawl.ts`：從已抓的首頁 BFS，只爬同 origin、只 GET、深度 2、併發 2、總時間 30 秒、最多 25 頁（預設 10）、每頁 256 KB；先讀 robots.txt（`*` 與 `SealWatch` 群組，最長規則優先、支援 `*`／`$`）；略過 nofollow、download、`mailto:`／`javascript:`、登出／刪除／取消訂閱類路徑與非 HTML 資源；每一跳都經過與首頁相同的 SSRF 檢查；重新導向到別的 origin 的頁面不算。
  - 每頁跑被動規則：標頭、Cookie、mixed content、弱點規則，加上新規則「HTTP 頁面上有密碼欄位」（high，CWE-319）。同一規則跨頁合併成一筆，evidence 帶受影響頁數與前 10 個網址。
  - API：`POST /api/v1/security-scan` 新增選填 `crawl: { maxPages: 2–25 }`；報告多 `crawl`（爬到的頁、略過原因、robots 是否存在）。批次與排程掃描不爬。
  - 掃描頁：「同時掃描同網站的其他頁面」與頁數上限；報告顯示爬到的頁面表與「n 頁」標記。
  - 驗證：unit 538/539（robots 解析、連結萃取、頁數／深度／robots／跨 origin／SSRF、跨頁合併、HTTP 密碼欄位）、typecheck、build；整合全套 247/249 → 2 個失敗：爬蟲 UI 測試的選擇器撞到批次欄位（已修，通過）、`response-time-distribution` 單獨重跑通過（既有時序不穩）。
  - 已推：`1a03755`、`6257d01`（側欄「監控」用自己的 key，不再顯示報表用的「監控數」）。

C5 ✅ 網站比對：Lighthouse 式分類分數＋sitespeed.io 式頁面組成（`c61db11`）
  - 健檢報告多 `composition`（只數 HTML 標籤：外部／內嵌指令碼、阻擋渲染、樣式表、圖片、iframe、字型、第三方網域；同站子網域算第一方）。比對表新增「分類分數」「頁面組成」兩段；列名與格子文字改走 i18n（Sonnet 翻 49 個鍵）。
  - 圖示改打包：`@nuxt/icon` serverBundle（heroicons／lucide／simple-icons）＋clientBundle 掃描、關閉 iconify API 後援——內網／離線部署不再向外取圖示；zh-TW 測試驗證零 iconify 請求。

A1 ✅ 網站健檢 robots.txt／sitemap（`ec6f3d4`）
  - 新檢查 `crawl`（SEO）：固定只多兩個 GET；robots.txt 擋住本頁 → fail；robots.txt 回 HTML（SPA 軟 404）、5xx、找不到／非 XML／空 sitemap → warn；沒有 robots.txt 不算問題；sitemap 超過 1 MB 視為存在。不計入總分（排程 UP/DOWN 不變），`checks.crawl=false` 可關。

D2 ✅ 心跳記 trace id 與時間分段 ⚠️ 資料庫異動
  - migration `20261207020000_heartbeat_trace`：`heartbeats.trace_id`（varchar 32）、`heartbeats.timing`（jsonb）、`monitor_states.trace_id`，全部可為 NULL、無預設值（PostgreSQL 只改 catalog，不重寫大表）。
  - HTTP 類檢查把送出的 traceparent 的 trace id 與 DNS／連線／TLS／TTFB／下載時間寫進心跳（格式不對就不存）；心跳 API 依「trace 網址範本」補 `traceUrl`；重要事件表多「追蹤」欄（可點開 APM），回應時間欄滑鼠提示顯示時間分段；CSV 匯出多 `trace_id` 欄。

S2 ✅ 安全發現生命週期＋分流 ⚠️ 資料庫異動（新表 `security_finding_states`）
  - 參考 Detectify／Intruder／DefectDojo：每份排程掃描與既有紀錄對帳——新出現建檔、仍在更新最後出現與次數、消失標記已解決、解決後又出現算重新開啟（每個監控最多追蹤 500 筆；太長的 key 改成「規則#雜湊」）。
  - 人工分流：接受風險／誤報（必填說明，到期 30／90／365 天或不到期，最長一年；編輯者以上）。分流只讓 failOn 閘門與 alertOnNew 跳過「那一筆」（`evaluateGate` 新增 `ignoreKeys`；ignoreRules 是整條規則），不改掃描分數。
  - API：`GET /api/v1/monitors/:id/security-findings`、`PATCH …/security-findings/:findingId`；監控頁安全掃描區塊多「發現生命週期」面板（未處理／已解決／已分流分頁）。

C10 ✅ 網站比對帶監控歷史
  - `POST /api/v1/site-compare/uptime`：比對的網址若已是本環境的 HTTP 監控（自己的站或拿來盯競品的監控），回近 30 天可用率、停機時間、平均回應時間。監控網址是加密欄位，所以解開後在記憶體比對（同網址優先，其次同 origin 中路徑最短、啟用中的）；只讀 rollup，不對目標送請求。比對表多「監控歷史」一段。

D3 ✅ 全站剩餘英文介面（使用者回報「其他翻譯也沒完善」）
  - 寫了掃描腳本找出 148 個 .vue、約 1,500 處沒包 `$t` 的英文；分 6 批交 Sonnet 子代理並行（各自只改分配到的檔、新鍵寫到各自的 JSON，由我合併，避免同時寫 locales 互相覆蓋）。合併 1,590 個新鍵＋繁中，檢查：佔位符一致、沒有 `{ } @ |`、所有 `$t` 鍵都有翻譯（含 9 個既有缺漏：公開狀態頁可用率、兩步驟驗證）。
  - 我修正的地方：監控列表標題改用「監控」；安全掃描規則的 Key 欄改「規則識別碼」（原本被翻成「金鑰」）；0 個網址時按鈕不再顯示「掃描  個網站」；「Vulnerability database」統一為「漏洞資料庫」。
  - 刻意保留英文：範例值、品牌與通訊協定名稱、含 `@` 的字串（例如 @everyone）、API 回傳的錯誤碼與發現內容。
  - zh-TW 頁面測試新增 8 頁（安全掃描、瀏覽器流程、Bruno、維護、報表、監控即程式碼、群組、監控列表）。

S5 ✅ 攻擊面摘要＋SRI 規則（參考 Detectify Surface Monitoring、ZAP 90003）
  - `server/services/security-scan/surface.ts`：只用掃描已抓到的首頁＋爬到的頁面 HTML、CSP、憑證 SAN（不多送請求）整理出：同站其他主機、只出現在憑證裡的名稱（常是被遺忘的子網域）、第三方網域與用途（script／樣式表／iframe／表單／CSP…）、表單入口點（方法、送往哪裡、是否含密碼／檔案上傳、是否送到別的網站）、跨網域 script 數。
  - 新被動發現 `content.sri.missing`（low，CWE-353）：跨網域 `<script>` 沒有 integrity；歸在 headers 類別（關掉 headers 就不出現）。報告多選填 `surface`；掃描頁新增「攻擊面」區塊。
  - 驗證：unit（攻擊面萃取、掃描只送 1 個請求、類別開關）、整合（掃描頁面板）。

V ✅ 全套回歸（D2／S2／C10／D3／S5 之後）
  - 整合 249/251 → 2 個失敗都已修並單獨重跑通過：Bruno 編輯器的「Skipped lines」被子代理合成「line(s)」（改回單複數兩個 key）、爬蟲頁測試在 build 之後才加了攻擊面斷言。unit 556/557（EPSS 需外網）。

S6 ✅ CSP 品質評估（參考 Google CSP Evaluator、Mozilla Observatory）
  - `server/services/security-scan/csp.ts`：script 有效來源＝script-src 退回 default-src；有 nonce／hash 時不報 unsafe-inline（舊規則會誤報）；有 strict-dynamic 時不報主機白名單與 https:。
  - 規則：unsafe_inline、unsafe_eval、wildcard_source（* / https: / data:）、bypass_host（JSONP／舊 AngularJS 公開主機）、script_unrestricted、object_src、base_uri（info）、report_only。嚴重度刻意偏低（low／info），既有排程掃描分數只小幅變動。
  - 誤報修正：CSP 有 frame-ancestors 就不再報「缺少 X-Frame-Options」；只有 Report-Only 時不報「缺少 CSP」，改報「沒有實際生效」。OWASP 對照補 CWE-353（A08）、CWE-95（A03）。
  - 發現生命週期面板多指標列：未處理依嚴重度、平均修復時間（首次出現 → 解決）。

C8 ✅ 網站比對「基準站落後的地方」（參考 DebugBear／GTmetrix 競品比較）
  - 列出基準站那一格最差、且別站最佳的列（依概覽 → 監控歷史 → 分類 → 安全 → 組成 → SEO 排序，最多 8 項），例如「網站健檢分數：70 (C)，rival.example 為 95 (A)」。

D4 ✅ 繁中第二輪＋英文介面的掃描結果
  - script 裡的使用者文字（toast、確認視窗、錯誤訊息、選項標籤）交 2 個 Sonnet 子代理：20 個檔、60 個新鍵；監控類型名稱、授權標籤、工作程序說明、憑證提示等再補 32 個鍵（Sonnet 翻）。
  - 新增手動巡檢測試 `tests/zh-tw-tour.integration.test.ts`（`ZH_TOUR=1`）：37 頁全頁截圖＋列出仍是英文的句子；最後一輪只剩品牌／產品名（SQL Server、CISA KEV、Cloudflare Tunnel…）與時區名稱。
  - 反方向的問題：掃描器的發現文字是繁中，英文（及其他非中文語系）介面看到的是中文。新增 `shared/security-finding-text.ts`（36 條內建規則的英文標題／說明／建議，Sonnet 由原文翻譯）與 `useFindingText()`；中文語系仍顯示掃描器原文（含具體數值），其他語系顯示英文；exposure.*、使用者規則照原文。用在掃描頁、監控頁報告與差異、發現生命週期。
  - 驗證：整合全套 250/251（唯一失敗是 build 後才改的測試，重建後通過）、unit 562/563。

C8b ✅ 兩站比較監控「競品模式」（拿來盯競品）
  - 原本只有「兩站都要達最低分數才 UP」——拿來盯競品時，競品自己分數低反而讓你的監控變紅。新增 `mode: 'lead'`＋`leadMargin`（0–50）：只要網站 A 達最低分數、且沒有落後網站 B 超過容許分差就 UP；落後時檢查碼 `COMPARE_BEHIND`、訊息寫「behind by N」；ping 存自己的分數。預設 `both` 不變。
  - 表單「何時告警」選單＋「容許分差」欄位，編輯時還原。驗證：unit（模式、分差、競品低分不影響、schema 上限）、整合（表單儲存與還原、既有排程、表單標籤）。

S1b ✅ 排程安全掃描也能爬同網域頁面
  - 排程設定新增 `crawl: { maxPages: 2–10 }`（比手動掃描的 25 頁低，避免每天對目標送太多請求）；掃描頁勾了爬蟲再按「排程」會一起帶上。進階 JSON 範例與說明同步更新。
  - 驗證：unit（設定傳遞、上限 10、未設定不爬）；整合（掃描頁排程後監控設定含 crawl）。

S7 ✅ DNS 郵件／憑證安全（參考 Hardenize、MXToolbox、SSL Labs 的 CAA 檢查）
  - SPF：`+all` → high、沒有 all 或 `?all` → low、多筆 SPF（RFC 7208 permerror）→ medium；`~all`／`-all` 不報。
  - DMARC：`p=none`（或缺 p=）→ low「只監看、不處置」。
  - CAA：沿父網域往上查到可註冊網域（RFC 8659 繼承），都沒有 → info；沒有 MX 的網站也檢查。CAA 查詢每層 1.5 秒、不重試、最多 4 層，DNS 慢時不拖垮掃描。英文對照補 4 條。

L1 ✅ 真瀏覽器量 Core Web Vitals（參考 PageSpeed Insights lab data、DebugBear）
  - `server/services/site-audit/lab.ts`：headless Chromium 載入一次，量 LCP、CLS（排除使用者輸入後的位移）、FCP、TBT（FCP 之後長任務超過 50 ms 的部分）、最長任務、請求數、傳輸量、第三方傳輸量。每個子請求都經過與瀏覽器流程監控相同的公開位址檢查（私網／metadata 擋下並計數）；一個 process 同時最多 2 個量測；瀏覽器一定關閉。
  - `POST /api/v1/site-audit` 新增 `lab: true`（不影響總分；失敗只回 `labError`）。網站比對「用真瀏覽器量 Core Web Vitals」勾選 → 比對表多「真瀏覽器量測」一段（LCP／CLS／TBT／FCP／請求數／頁面重量／第三方重量，低者最佳）；批次健檢每列可按「量測 Core Web Vitals」，結果卡依 web.dev 門檻顯示良好／需要改善／不佳。
  - 驗證：unit（指標計算與私網阻擋、只在要求時量、失敗不影響分數、比對列）；整合：真 Chromium 量本機頁面（LCP、CLS、長任務、私網圖片被擋）、比對頁、批次列量測（英文＋繁中）。
  - 註：`SiteAuditDialog.vue` 目前沒有任何頁面使用（死碼），一併加了選項但不影響使用者。
  - 全套：整合 252/254（兩個失敗：比對頁測試是 build 後才改、競品模式表單測試在全套負載下 networkidle 逾時——改成等元素，重建後 5 個相關測試全過）；unit 569/570。

C11 ✅ 唯讀分享連結（參考 GTmetrix／WebPageTest 的報告分享） ⚠️ 資料庫異動（新表 `shared_snapshots`）
  - migration `20261207040000_shared_snapshots`：token（32 字元隨機）、workspace、建立者、種類、標題、快照 JSON、到期、撤銷。
  - `POST /api/v1/shares`（編輯者以上；1／7／30／90 天；快照上限 512 KB；每工作區最多 200 個有效連結；建立時順手清掉過期／撤銷超過 7 天的）、`GET /api/v1/shares`、`DELETE /api/v1/shares/:token`；公開 `GET /api/public/shares/:token`（不需登入；到期／撤銷／格式不對一律 404；`noindex`、`no-store`）。
  - 去敏感：快照裡所有網址去掉 query／hash（可能帶 token），內部監控名稱換成「monitored」。
  - 網站比對：「分享唯讀連結」＋到期選單、複製、撤銷、目前有效的連結清單；公開頁 `/share/:token`（無側欄、無需登入）沿用同一個比對結果元件（把分數卡＋落後處＋對照表抽成 `SiteAuditCompareResult`）。
  - 其他：監控詳情標題不再被按鈕列擠成直排、類型顯示改用翻譯後的名稱；英文介面下主動探測的檔案曝露也顯示英文。
  - 驗證：整合全套 252/254（兩個失敗都是 build 後才改的測試，重建後通過）；新測試：建立／公開讀取／去敏感／撤銷／權限／過期清理、公開頁沒登入可看、比對頁分享與撤銷。unit 569/570。

L2 ✅ Lighthouse 式實驗室效能分數＋MCP 讀取安全發現
  - `shared/lab-metrics.ts`：依 Lighthouse 桌面版的 log-normal 曲線把 FCP／LCP／TBT／CLS 換成 0–1 再加權（沒有 Speed Index，權重按比例重分配），伺服器量完就算進 `lab.score`；結果卡顯示分數圓章（≥90 綠、≥50 橘、其餘紅），比對表多「實驗室效能分數」列（高者最佳）。
  - MCP 新增唯讀工具 `list_security_findings`（state、minSeverity、monitorId 篩選；依嚴重度與存在天數排序；只看自己的工作區／環境），方便 AI 回答「有哪些高風險還沒修、多久了」。
  - 修正：`utils/` 不能用相對路徑 import `shared/`（Nitro 打包找不到）——分數改由伺服器算好放進結果。
  - 驗證：unit（曲線：中位數 0.5、p10 0.9；缺指標回 null；比對列）、整合（MCP 21 個工具與新工具的範圍／篩選、批次列分數圓章、比對頁）。

C11b ✅ 安全掃描報告也能分享
  - `shares` 新增 `security-scan` 種類（zod 依 kind 分開驗證；發現最多 200 筆；同樣去掉網址 query）。掃描頁報告工具列「分享唯讀連結」（30 天）；公開頁用新的 `SecurityScanSharedReport`（分數、等級、風險、各嚴重度數量、TLS 等級、發現清單＋修正建議；英文介面顯示英文標題）。
  - 驗證：整合（建立、格式錯誤 400、去 query、公開頁英文標題；掃描頁按鈕產生連結）。

C4 ✅ 網站比對首屏縮圖（參考 GTmetrix／DebugBear 並排截圖）
  - 真瀏覽器量測時順便截首屏，在空白頁的 canvas 縮成 480px JPEG data URL（約 20–40 KB；不需影像套件、不受目標站 CSP 影響）；比對結果卡片上方顯示，分享快照上限改 1 MB 容納 5 張縮圖。

S8 ✅ 登入後安全掃描（參考 ZAP authenticated scan）
  - 掃描 API 新增 `auth: { header: 'cookie' | 'authorization', secret: '<環境機密名稱>' }`：伺服器從目前環境解出機密值（含換行或超過 8 KB 拒絕），瀏覽器只送名稱。
  - `createAuditFetcher({ headersFor })`：每一跳轉址都重新判斷，只在同 origin 附加登入標頭（子網域、http 降級、別站都不帶）；爬蟲與主動探測沿用同一個 fetcher。報告只標 `authenticated: true`，不含值。
  - 掃描頁「以登入使用者身分掃描」：選 Cookie／Authorization 與環境機密；報告顯示「登入後掃描」標籤；建議用低權限測試帳號。
  - 驗證：unit（同 origin 判斷、每個同源請求都帶、爬蟲不出站、報告不含值）、整合（未知機密／含換行／不支援的標頭 400、回應不含機密、掃描頁只送名稱並顯示標籤）。全套 254/255（唯一失敗是 build 後才改的測試，重建後通過）；unit 572/573。

DOC ✅ 文件與 OpenAPI 同步
  - `docs/SECURITY_SCAN.md`：檢查表補 CSP 品質、SRI、SPF／DMARC／CAA；新增同網域爬蟲、攻擊面、登入後掃描、發現生命週期與分流、分享等段落；「限制」改寫（現在支援帶一個 Cookie／Authorization 的登入後掃描）。
  - `docs/MCP.md`：新增 `list_security_findings` 與範例問句。`docs/REST_API.md`：健檢 `lab`／`composition`／`crawlability`、比對監控歷史、分享 API。
  - OpenAPI（`/api/swagger-json`）：`SiteAuditRequest.lab`、`SecurityScanRequest.auth`／`crawl`、security-findings（GET／PATCH）、site-compare/uptime、shares（GET／POST／DELETE）、公開 shares。

S6 ✅ 偵測模板（Nuclei 相容的安全子集） ⚠️ 資料庫異動（新表 `security_templates`，migration `20261207050000_security_templates`）
  - `server/services/security-scan/templates.ts`：用 `yaml` 解析（改為直接相依，原本只是傳遞相依），只接受 GET／HEAD、`{{BaseURL}}`／`{{RootURL}}` 後接固定路徑、status／word／regex 比對（and／or、negative、case-insensitive）；payload、raw、body、headers、DSL、其他協定與主機一律 400 並說明原因；regex 拒絕巢狀量詞、反向參照、lookaround（JS 沒有 RE2 的線性保證）。
  - 只在已驗證擁有權的 active_light 執行；每次最多 50 個模板、30 個請求、只打同 origin；比對成功產生 `template.<id>`（exposure 類別），同一模板只報一次。排程掃描不跑模板。
  - API：`GET／POST /api/v1/security-templates`（同 id 再匯入是更新、每工作區最多 200 個）、`PATCH／DELETE /api/v1/security-templates/:id`；掃描頁新增「偵測模板」面板（匯入、範例、錯誤原因、啟用切換、刪除）。文件與 OpenAPI 同步。
  - 驗證：unit（子集解析、拒絕清單與原因、regex 安全、執行與預算、只在 active_light 跑）、整合（權限、驗證錯誤、同 id 更新、停用、面板匯入與錯誤訊息）。
  - 內建入門模板：`server/services/security-scan/starter-templates.ts` 8 個（SVN entries、wp-config 備份、.htpasswd、sftp-config.json、crossdomain.xml 萬用字元、ELMAH、OpenAPI 規格、缺 security.txt），都比對回應內容、不與固定路徑探測重複；面板「加入內建入門模板」＝`POST /api/v1/security-templates` body `{"starter": true}`（同 id 已存在就更新、保留啟用狀態，仍受 200 個上限）。
  - 踩坑：另開 `/security-templates/starter` 路由會讓 Nitro typed routes 推導超過 TS 深度上限（TS2589，報在無關的 `$fetch` 呼叫上），所以併進既有 POST；面板改成清單重新載入完才顯示成功訊息（原本訊息先出現、測試與使用者都會看到舊清單）。
  - 全量：整合 254／257 → 修正後受影響檔案重跑全綠；unit 577／578（只剩需外網的 EPSS）。

C2 ✅ 真瀏覽器量測：手機模式＋3 次取中位數（參考 PageSpeed Insights mobile、WebPageTest median run）
  - `lab` 參數可為 `{device: 'desktop'|'mobile', runs: 1|3}`（`true` 仍＝桌機一次）。手機＝412px 視窗、Moto G Power UA、CDP 4 倍 CPU 降速＋slow 4G（150 ms RTT、1.6 Mbps）；分數用 Lighthouse 手機版曲線（`labScore(lab, device)`）。
  - 3 次各用新 context（冷快取），回傳 LCP 中位數那一次的完整數據（不混不同次的指標）＋`runLcpMs`；縮圖只在最後一次拍。
  - 比對頁：勾「真瀏覽器量測」後可選裝置與次數；比對表 lab 區塊新增「量測條件」列；指標卡顯示「手機 · 3 次中位數 · LCP 範圍」。
  - 驗證：unit（曲線、中位數挑選、每次新 context、手機參數）、真 Chromium（手機 3 次、網路降速使 FCP 變慢）、比對頁瀏覽器測試（送出 mobile×3、條件列）。

C4 ✅ 載入過程 filmstrip（參考 WebPageTest／GTmetrix 並排 filmstrip）
  - 量測時用 CDP `Page.startScreencast`（JPEG q45、桌機 200px／手機 120px 寬）收畫面變化的 frame，以 frame 時間戳對齊導覽開始；只留畫面有變的 frame、單張 ≤40KB、最多 12 張（超過均勻抽樣、保留最後一張）。3 次量測時 filmstrip 與縮圖取自最後一次。
  - `components/site-audit/Filmstrip.vue`：每 0.5 秒一格（太長自動加倍間隔、最多 20 格），每格顯示當時畫面、畫面有變的格子加框；比對頁並排所有網站，單站指標卡也顯示。
  - 分享快照超過 900KB 時先拿掉 filmstrip（縮圖與數據保留），避免撞 1MB 上限。
  - 驗證：unit（去重、抽樣、依時間取格）、真 Chromium（有 frame、時間遞增）、比對頁瀏覽器測試（列數、格數、變化框）。

S11 ✅ 一鍵開工單（參考 Intruder／Detectify 的發現→issue）
  - 每個發現加「複製成 issue」（Markdown：嚴重度、類別、CWE、位置、說明、修正、證據 json 區塊、參考連結；反引號跳脫、內文 ≤6000 字）與「開 issue」。
  - 發現清單上方設定 GitHub／GitLab（含自架）專案 https 網址（只存 localStorage，不保存 token）；github.com 開 `/issues/new?title&body`，其他主機開 GitLab `/-/issues/new?issue[title]&issue[description]`，使用者自行送出。拒絕 http、帶帳密、少於 owner/repo 的網址。
  - `utils/finding-issue.ts`、`components/security-scan/FindingIssueActions.vue`；文件 `docs/SECURITY_SCAN.md`「開工單」。
  - 驗證：unit（Markdown、fence 跳脫、長度上限、兩種網址格式、拒絕清單）、瀏覽器（未設專案→打開設定、http 被拒、預填 GitLab 網址內容、localStorage）。

C8 ✅ 競品基準趨勢圖（參考 DebugBear competitor benchmark）
  - 排程兩站比較的心跳訊息本來就是「Compare A x/B y …」；`GET /api/v1/monitors/:id/ping-series?series=compare` 在伺服器端取最近 200 筆解析成 `{time,a,b}`（心跳原文不出 API；非 site-compare 回空陣列）。併進既有路由以免再觸發 TS2589。
  - 監控詳細頁「網站比較」區塊新增 `MonitorCompareTrend`：兩條分數線、B 超越 A 的時間點（紅點＋tooltip）、「A 在 N 次中領先 M 次、最新差距」摘要。不需要新資料表。
  - 驗證：unit（解析、排序、略過錯誤心跳與越界值）、整合（API 只回分數、詳細頁摘要與超越點數）。

S10 ✅ 安全報告列印／PDF（參考商用掃描器的 PDF 報告）
  - 報告上方「列印／PDF」：`html.print-report` + `@media print` 只印報告（隱藏側欄、工作區列、掃描表單、按鈕與輸入框），列印前展開所有 `<details>`，`afterprint` 時復原；不影響一般 Ctrl+P。文件 `docs/SECURITY_SCAN.md`「列印與 PDF」。
  - 全量整合 255／257：一個是測試改完未重建（重建後綠）、一個 `fetch failed` 暫時性（單獨重跑綠）。

C5 ✅ 請求 waterfall（參考 WebPageTest／GTmetrix）
  - 量測時從 Resource Timing 取每個請求的開始／結束、類型、傳輸量，第一筆是文件本身（navigation responseEnd）；網址只留 origin＋path、依開始時間排序、最多 60 筆，標第三方。
  - `components/site-audit/Waterfall.vue`：橫條時間軸＋FCP／LCP／Load 直線、第一方／第三方配色；單站指標卡與比對頁（收合、各站一張）都可展開。
  - 驗證：unit（排序、去 query、第三方、略過無時間與 data:、上限）、真 Chromium（第一筆是 document）、比對頁瀏覽器測試（列數、大小、第三方配色）。

修 ✅ Nuxt UI 中性色變數未定義（`--ui-border`、`--ui-text-muted`、`--ui-text-toned`、`--ui-bg-elevated`）
  - 用真量測資料做畫面檢查時發現 filmstrip 外框不見：`main.css` 沒有 `@import "@nuxt/ui"`，這幾個變數不存在，`border: 2px solid var(--ui-border)` 整條宣告失效。順帶影響既有的指標卡、健檢 insight 卡、發現生命週期分頁、比對「落後處」框。
  - `main.css` `:root` 補上退路，對應本站語意色（`--border-color` 等），深色模式一起切換；不改全域 Nuxt UI import。

i18n ✅ 繁中畫面巡檢（今天新功能，用真量測資料截圖）
  - 修正：filmstrip 標題「正在載入影格列」→「載入過程影格」；waterfall 的「Load」標線；安全報告的掃描層級徽章（passive）、OWASP Top 10 十個類別名稱、OWASP 列與分享頁的嚴重度徽章、發現的類別與來源（built-in）。
  - 補：批次健檢逐列「量測 Core Web Vitals」旁加裝置選單（桌機／手機），送 `lab: {device}`；`audit-insights-browser` 測試驗證手機請求。
  - 繁中巡檢（ZH_TOUR）：剩下的英文只有品牌與產品名（CISA KEV、NVD、GitHub Advisory、Cloudflare Tunnel、SQL Server…）、時區名稱與 API 文件頁的 OpenAPI 描述。

C3+ ✅ 網站比對：安全標頭逐項並排（參考 securityheaders.com）
  - 從健檢 `headers` 檢查的摘要解析每站 HSTS／CSP／X-Content-Type-Options／X-Frame-Options／Referrer-Policy／Permissions-Policy 有沒有（不另送請求；http 網址不比 HSTS），每個標頭一列、有者為佳，也會進「基準站落後處」。安全區塊標題改為「安全標頭與發現」。
  - 驗證：unit（解析、http 略過 HSTS、沒有檢查就不出列）、比對頁與分享頁瀏覽器測試。
  - 補（S11）：排程掃描的「發現生命週期」未解決項目也能複製成 issue／開 issue（內文附首次／最後出現與次數；專案網址與掃描頁共用）；順帶修正該表與統計列的嚴重度徽章未翻譯。

S7+ ✅ DNS 郵件傳輸安全：MTA-STS 與 TLS-RPT（參考 Hardenize、MXToolbox）
  - 有 MX 的網域才查：`_mta-sts` 沒有 `v=STSv1` TXT → `dns.mta_sts.missing`（info，CWE-319，RFC 8461）；`_smtp._tls` 沒有 `v=TLSRPTv1` → `dns.tls_rpt.missing`（info，RFC 8460）。只查 TXT，不抓 mta-sts 子網域的政策檔（另一個主機，被動掃描不額外送請求）。英文規則文字同步；修正 DMARC 建議裡的簡體字「启」。
  - 驗證：unit（缺少／版本標記錯誤／都有／沒有 MX 不查）。

C11+ ✅ 網站比對列印／PDF＋文件
  - 抽出 `composables/usePrintReport.ts`（安全報告與比對共用）；CSS 改用 `:has(.print-report-root)` 判斷要保留的祖先，`.print-scope` 內只留結果與標題。比對結果旁加「列印／PDF」，只印比較結果、展開收合的 waterfall。
  - 新文件 `docs/SITE_COMPARE.md`：比較內容、真瀏覽器量測（裝置、次數、filmstrip、waterfall）、匯出分享、排程比較與競品趨勢。
  - 全量整合 256／257（唯一失敗是測試改完未重建，重建後綠）。

C2+ ✅ 真瀏覽器量測加 TTFB（navigation responseStart；web.dev 門檻 800／1800 ms）：指標卡第 5 格（有資料才出現）、比對表一列；舊結果沒有這欄不受影響。驗證：unit（門檻、有資料才出列）、真 Chromium（0 ≤ TTFB ≤ FCP）。

MCP ✅ `get_compare_trend`（唯讀，第 22 個工具）：site-compare 監控的競品趨勢（各次兩站分數、A 領先次數、最新差距、超越時間點），只回解析出的分數；非 site-compare 或其他工作區回錯誤。文件 `docs/MCP.md`；整合測試含不外流心跳原文與工作區隔離。
  - 補（C5）：waterfall 上方列出「主要第三方主機」（sitespeed.io Coach 式，依傳輸量取前 5，含請求數與大小）。

C8+ ✅ 比對結果一鍵建立競品基準監控：選一個競品（失敗的站不能選）→ 建立 `site-compare` 監控（每天一次、lead 模式、minScore 60、urlA＝基準站），完成後給監控連結；瀏覽器測試驗證設定內容。

審查 ✅ 獨立代理審查今天的安全相關改動，修正：
  - 【高】模板 regex ReDoS：`safeRegex` 原本只擋巢狀量詞，`(a|aa)+$` 這類交替會指數回溯。改為拒絕「被量詞修飾、內含量詞或 | 的群組」，執行時每個 pattern 在 `node:vm` 跑、50 ms 逾時當作沒比對到並記警告，比對範圍降到 64 KB。
  - 模板請求被轉址到別的 origin 時不算命中（`TEMPLATE_REDIRECT`）；`{{BaseURL}}` 改用 origin＋path（不帶 query）。
  - 兩個入門模板永遠不會命中：SVN entries（錨點＋無 m 旗標）與 OpenAPI（YAML 單引號裡多一層反斜線），已修並加真實內容測試。
  - 開 issue：掃描文字跳脫 Markdown（圖片、連結、@提及、fence）；中文內文編碼後超長會 414 → 網址限 7000 字元、超過就截短內文。
  - 分享快照去敏：query 裡有逗號或括號時會漏出後半段；改成整段吃掉再還回句尾標點，鍵名中的網址也去 query。
  - 實驗室量測：併發上限在釋放瞬間可被插隊（改為名額直接交給等待者）；路由守衛改掛 context（含彈出視窗）；主頁主機名稱解析一次後以 `--host-resolver-rules` 釘給 Chromium，並再檢查一次是公開位址（防 DNS rebinding 讓內網內容出現在縮圖）；filmstrip 滿 200 張改丟中間保留最後畫面；跨網域無 TAO 的資源大小改用 CDP 實際傳輸量；Resource Timing 緩衝加大到 1000；waterfall 網址上限 300 字元。
  - 入門模板連點兩次可能 500：改 `createMany({ skipDuplicates })`。
  - 三次量測中單次失敗改為用其餘成功的（`runs` 回報實際成功次數），全部失敗才拋錯。
  - 未處理（記錄）：子資源主機仍由 Chromium 解析（每個請求有公開位址檢查，但理論上仍有 rebinding 視窗）。

UI ✅ 回應時間圖重做（使用者 16:31 要求；參考 Grafana／Datadog 時間序列面板）
  - 新元件 `components/monitor/ResponseTimeChart.vue`：依容器寬度繪製（不再 `preserveAspectRatio="none"` 把點拉成橢圓）、單調三次平滑曲線＋主題色漸層、1-2-2.5-5 整齊 Y 軸（ms／s）、依期間格式的 5–6 個時間刻度、p95 虛線參考線、停機區段紅色底帶、超過 p95 的點琥珀色、沒資料的時段斷線、滑鼠十字線＋提示（時間、回應時間、檢查數、停機數）；一般點隱藏但保留 `<circle><title>`（與資料表對應）。分布數字改成小藥丸。淺色／深色截圖確認。
  - 順帶修兩個在環境變快後會偶發失敗的測試：`heartbeat-cadence-browser`、`reports-browser`（監控是 active，排程器在測試中途真的檢查一次會多一筆心跳；改為把 nextCheckAt 推到明天）。

範例 ✅ Website audit／Compare two sites 範例改用 esim.226network.com（使用者 16:32 要求）
  - 新增監控表單（網站健檢、兩站比較）加「使用範例」：健檢＝esim.226network.com、每天、低於 60 分告警；比較＝esim.226network.com vs airalo.com、每天、lead 模式落後超過 5 分告警。site-compare 也補上進階 JSON 範例。
  - 批次健檢「載入範例」、網站比較「載入範例」：esim.226network.com＋airalo.com＋holafly.com（自己當基準）；儀表板健檢對話框 placeholder 與「使用範例」。
  - 偵測模板：一次匯入多個（`---` 分隔，最多 20 個、同 id 重複會 400）、匯出成多文件 YAML（`?include=source`）；模板表格嚴重度徽章翻譯。
  - 補：新增／編輯「網站健檢」監控多一個設定表單（最低分數、預期關鍵字、預期狀態碼、各項檢查開關），與下面的 JSON 雙向同步，不必手寫 JSON；瀏覽器測試驗證範例填入、表單改值寫回 JSON 並儲存。儀表板健檢對話框（目前沒有頁面在用）也換成分數環與依狀態排序的檢查卡。

i18n ✅ 網站健檢檢查摘要在地化：伺服器產生的摘要中英混雜（例如「Missing 2: CSP, …」「連線失敗：…」，報告也已存進資料庫），新增 `utils/audit-summary.ts` 把已知格式轉成翻譯 key＋參數（30＋種，含 robots／sitemap 片段與「缺少 X」證據行），不認得的原樣顯示；套用在批次健檢展開列、監控詳細頁的健檢報告（順帶翻譯檢查名稱與狀態）、網站比較的健檢列與健檢對話框。unit 測試覆蓋各格式。
  - 補：證據行（robots／sitemap／TLS／重新導向等 19 種）也在地化，zh-TW 沿用原本的中文用語。
  - 全量整合 258／259：唯一失敗 `dashboard-a11y`（高負載下按鍵早於 hydration，改為未生效時重按，最多 3 次）。
  - 補：「複製比較結果」的文字也翻譯（列名、健檢列狀態與摘要），與畫面一致；CSV 維持原始值。共用 `localizeCompareCell`。繁中巡檢重跑：新功能沒有遺留英文。

驗證（18:05）✅ 全量整合 259／259 全綠；unit 597／598（只剩需外網的 EPSS）；typecheck、build 通過。`docs/SITE_COMPARE.md` 補「範例」與「每天追蹤」。
  - 手機版（390px）檢查：回應時間圖正常；比較區塊的網址列原本把移除鈕擠到下一行，改為不換行、輸入框可縮。
  - 補：比較結果的分數卡加「效能」列（Lighthouse 式實驗室分數徽章＋LCP），有真瀏覽器量測時才出現。

儀表板篩選 ✅（使用者 18:24／18:25 要求）
  - 類型選單不再寫死 6 項：改用 `utils/monitor-type-meta` 的完整清單（與 /monitors 共用，翻譯後依名稱排序）。
  - 群組篩選改由伺服器端（`/api/v1/monitors?groupId=`）篩選全部監控，拿掉「（本頁）」；清單 API 回 `page.total`（同條件 count）。
  - 分頁：每頁 12／24／48／96／200 可選（記在瀏覽器，預設 24），顯示「第 N／M 頁 · 共 X 個監控」、第一頁／上一頁／下一頁；/monitors 頁同步。
  - 圖表期間改成分段按鈕；安全掃描「使用範例」改為 esim.226network.com。
  - 測試：新增 `dashboard-filters-browser`（類型完整、群組跨頁、類型篩選）；`scale-browser` 改驗每頁筆數與頁碼。

收尾（19:25）✅ 全量整合 262 項：260 通過、0 失敗、2 略過（大量資料、繁中巡檢）。本日 47 個 commit，全部在 `iterate/uptime-20261122`（未合併 main、未部署）。
  - 待部署（需在 v-terminal 主機）：`prisma migrate deploy`（4 個只新增的 migration：heartbeat_trace、security_finding_states、shared_snapshots、security_templates）→ build → 重啟。
  - 待使用者決定：網站比較範例的對手（目前 airalo.com）；主動式掃描（S9）未做；實驗室量測子資源 DNS rebinding 的殘餘風險。

晚間（22:49 使用者授權「up to you」、可異動既有資料、用不到就刪、尚未上線無包袱）
資安 ✅ 實驗室量測的 DNS rebinding 缺口補上：新增 `server/services/site-audit/pinning-proxy.ts`，Chromium 的所有連線（主頁、子資源、iframe、彈出視窗、WebSocket）都走本機代理；代理在連線當下解析、檢查（任一答案是內網就拒絕、低號連接埠拒絕），再直接連到檢查過的 IP。關閉 QUIC、WebRTC 不走非代理 UDP、本機連線也經代理。取代只釘主頁的 `--host-resolver-rules`（`pinnedResolverArgs` 已刪）。
  - 測試：unit（解析規則、HTTP／CONNECT 轉送、rebinding 第二次答案被擋、SMTP 埠被擋）；真 Chromium 整合（守門函式全放行，內網圖片仍在代理層被擋、沒連到伺服器）。
  - 影響：瀑布圖的 DNS 時間併入連線時間（瀏覽器不再自己解析）。
資料庫 ✅ 盤點 45 張表、全部欄位：每張表都有程式在用；只有 `maintenances.timezone_option`／`timezone_offset`（Uptime Kuma 匯入遺留）完全沒讀寫。
  - ⚠️ migration `20261207060000_schema_cleanup`（會改動既有資料）：刪除上述兩欄（內容一併刪除）；`shared_snapshots.created_by` 補外鍵到 users（ON DELETE CASCADE，先刪孤兒分享連結）。
  - 過期／撤銷超過 7 天的分享連結改由 runtime cleanup 全域清除（原本只在同工作區再建分享時才清）。
  - 刪除 `prisma/init.sql`（舊初始化腳本，已無任何地方執行；Spec 也要求移除）。
  - 評估過把 36 個 migration 壓成一個 baseline：執行期沒有好處，且主機上若有測試資料庫要重建，不做。
  - 已知、既有：手寫 migration 與 schema 有命名／複合外鍵落差（`migrate diff` 可見），只用 `migrate deploy` 不受影響；未來若改用 `migrate dev` 要先對齊。

清晨（04:08 起，使用者授權執行；04:23 要求持續完善到 11:00）
部署 ❌ 卡住：v-terminal AI 工程師被管理者停用（回應要求勿自動重送），主機上的部署任務建不起來；這個 session 連不到 v-terminal MCP。
  - 新增 `scripts/deploy-lab.mjs`（主機上執行）：build → 打包 → 短命檔案伺服器（≤300 秒、只服務一個檔）→ Stage B 載入 → C migration → D 上線 → 兩網域 200；chart 改動全走 v-terminal MCP（只帶本 chart 的 path），叢集只做唯讀等待；`--dry-run` 只印要寫的 values。
狀態頁 ✅ 每頁筆數：編輯側欄設預設值、訪客可選 5／10／20／50（?per=）；修第一次載入固定送 limit=5 蓋掉設定值。
Reports ✅ 跑版：標題列放操作、篩選收進一張卡片（期間分段按鈕、比較、群組、SLA、筆數、搜尋），手機版直排。
As Code ✅ 從側欄／上方／手機選單移除；監控頁新增「匯入／匯出」入口，頁名改「匯入與匯出監控」（副標 Monitoring as code）。
Website Security audit ✅ Website audit＋Security scan 合併成一個監控類型 `website-security-audit`：
  - 設定 `{url?, audit:{…}, security:{…}}`，任一半可 `enabled:false`；兩半都過才 UP，心跳記較低分；兩份報告照舊保存（詳情頁兩個報告區都顯示，「立即健檢／立即掃描」只跑對應一半）。
  - 舊型別：API／匯入／監控即程式碼／備份還原收到會轉換；已存在的加密資料在啟動時轉換（advisory lock、configVersion +1、排程時間不變）；checker 仍可執行舊型別（滾動更新期間）。新增清單與篩選清單只剩合併類型。
  - 表單：類型選單一項；健檢與安全掃描兩張設定卡（各有啟用開關，至少留一個）；範例一鍵帶入 esim（健檢＋掃描、failOn high、新發現告警）。
  - 範例網站：`scripts/create-wsa-examples.mjs`（esim、226network.com、ai-gen、uptime 自家站含安全掃描；airalo 只健檢），依名稱冪等。
  - 測試：unit（合併判定、ping、關半邊、轉換）、整合（API 轉換、加密資料轉換、表單、詳情頁、篩選、範例設定）。
部署 第一次（使用者 04:42 在主機執行）❌ 停在 Stage B：loader 連得到檔案伺服器但讀回應逾時（兩次 BackoffLimitExceeded）。
  - 原因：腳本用 execFileSync／spawnSync 等同步，檔案伺服器在同一個程序，event loop 被卡住不會回應。舊版本未受影響（application.artifactSha 沒改，rev 981）。
  - 修：全部改非同步子程序；YAML 輸出 lineWidth 0（長網址不摺行）。重跑時 load.attempt 自動 +1。
巡檢 ✅ 桌機＋手機 13 頁截圖，無水平溢出；修：詳情頁標題與 7 個按鈕擠成一列（改上下排、去掉多餘「|」、顯示設定裡的網址）；
  Monitors 頁首手機版按鈕被推出畫面（可換行）；Dashboard 篩選手機版截字（兩欄格線）；報告區「Run audit now」擠成三行；
  Reports 表頭字級不一、期間按鈕手機版 2×2；各處類型顯示內部代碼（WEBSITE-SECURITY-AUDIT、SITE-COMPARE）改顯示類型名稱；
  有表單欄位的類型（安全健檢、健檢、比較）JSON 編輯器收進「進階」摺疊（JSON 錯誤時自動展開）。
  - 測試：8 項舊測試改成新介面（類型合併、期間按鈕 aria-pressed、計數）；相關瀏覽器測試 16/16。
Website Security audit ✅ 詳情頁兩半各自的分數摘要卡（最新報告分數、等級、門檻、風險等級；關掉的一半顯示「此監控未包含」）；第一張統計卡改名「整體分數」（兩者較低分）。
版面 ✅ 健檢／安全掃描／匯入匯出／瀏覽器流程頁的「返回」按鈕不再被擠成兩行，頁首改上緣對齊。
手機版 ✅ 第二輪：健檢／安全掃描／匯入匯出／瀏覽器流程頁首在手機上改上下排（不再把標題擠窄）；Status Pages 列表按鈕換行不超出卡片；
  安全掃描網址欄最小寬度；Maintenance 只有一頁時不顯示翻頁。重拍巡檢截圖確認。
狀態頁 ✅ 頁面上的監控全部暫停時，頁首狀態顯示「監控已暫停」（原本是「等待第一次檢查」，會讓訪客以為馬上有資料）；進行中的事件仍會把狀態往上提；嵌入版同步。
API 文件 ✅ OpenAPI 的監控類型說明改成合併後的清單與 website-security-audit 設定格式。
中文巡檢 ✅ ZH_TOUR：剩餘英文只有品牌／時區／技術名詞與 API 文件內容。
D6 SLO 與錯誤預算 ✅（Datadog SLO、Google SRE Workbook 多視窗燒速）
  - ⚠️ 資料庫異動：migration `20261208010000_monitor_slo` —— monitors 新增 `slo_target`（DOUBLE PRECISION）、`slo_window_days`（INTEGER），可為 NULL、無預設值（只改 catalog），加 CHECK（50 ≤ 目標 < 100；視窗 7／28／30／90）。
  - `shared/slo.ts`：預算＝整個視窗允許的停機；燒速＝實際錯誤率÷允許錯誤率；狀態 healthy／fast-burn（1h ≥ 14.4× 且 6h ≥ 6×）／exhausted／no-data。
  - API：monitor 收 `sloTarget`／`sloWindowDays`（只給目標預設 30 天、清目標一併清視窗）；`/uptime?slo=true` 回摘要（不新增路由，避開 TS2589）。
  - 告警：worker 每 5 分鐘掃有 SLO 的啟用監控，`slo` 事件走 outbox＋dedupe（燒太快每 6 小時一次、用完每視窗一次）；通知標題「burning its error budget fast」／「used its whole error budget」。
  - 介面：表單「SLO 與錯誤預算」（預算即時換算）、詳情頁 SLO 卡（剩餘預算條、達成率、用掉的停機、1／6 小時燒速、狀態徽章）。
  - 測試：unit 3（預算、燒速雙視窗、用完優先、格式）；整合 1（API 驗證與預設、兩種狀態、告警只發一次、卡片、表單、清除）。
D6 延伸 ✅ 報表依監控自己的 SLO 目標算預算與可用率顏色（其他監控照舊用報表上選的 SLA 目標），列上標「SLO 99.9%」；監控列表 API 回 sloTarget／sloWindowDays。
深色模式巡檢 ✅ 主要頁面沒有對比或背景問題。
D9 延遲異常告警 ✅（Datadog anomaly monitor；沿用「延遲對比平常」的同時段基準）
  - ⚠️ 資料庫異動：migration `20261208020000_latency_anomaly_alert` —— monitors 新增 `latency_anomaly_alert` BOOLEAN NOT NULL DEFAULT false（常數預設，只改 catalog）。
  - worker 每 5 分鐘（與 SLO 同一輪）：最近 1 小時 UP 延遲中位數 vs 過去 7 天同時段中位數／MAD，robust z ≥ 3 且 ≥ 1.5 倍 → `latency-anomaly` 通知（outbox＋dedupe，每 3 小時一次）；分數型與 push 跳過。
  - 表單：回應時間門檻下方「同時段異常慢也告警」勾選；詳情頁「延遲對比平常」旁標示告警開／關。計算抽成 computeLatencyBaseline（API、MCP、告警共用）。
  - 測試：整合 1（基準＋最近一小時、開關、正常延遲、分數型、dedupe）。
MCP ✅ 新增唯讀工具 `get_monitor_slo`（23 個工具）：SLO 摘要；找不到或他人工作區回工具錯誤。docs/MCP.md 更新。
驗證（06:45）✅ 全量整合 267 項：265 通過、0 失敗、2 略過。
部署腳本 ✅ 上線後比對線上 `/_nuxt/builds/latest.json` 的 build ID 與這次打包的一致（只看 200 分不出新舊版）；上線後的失敗訊息改成「新版本已同步，請看 Pod 狀態」。
部署腳本 ✅ 本機完整演練（06:36）：假 MCP（存 values 狀態、在同步等待時真的從腳本的檔案伺服器下載並驗 SHA）＋假 kubectl＋本機網站。loader 下載 221 MB、SHA 與大小都對；三段同步依序完成；最後 values 的 sourceUrl 清空、load 關閉、attempt 遞增；線上 build ID 比對通過。`DEPLOY_SITES` 可覆寫上線後要檢查的網址。
D5 延伸 請求時間分段 ✅（Datadog API test Timings）：心跳早已記 timing，但監控頁只有滑鼠提示。
  - `latency-baseline` API（REST 與 MCP `get_latency_baseline`）多回 `phases`：最近 24 小時各段（DNS／連線／TLS／TTFB／下載）中位數 vs 前 6 天；SQL percentile_cont，重用連線的 null 略過；不新增路由、不改資料表。
  - `shared/request-phases.ts`：指出增加最多的一段（≥1.5 倍且多 20 ms；樣本 24h ≥3、基準 ≥20），平常 0 ms 的段以 1 ms 為比例下限。
  - 監控頁「延遲對比平常」下方：分段比例條＋各段「平常 N ms」，變慢的段標黃並給排查方向（TTFB → 應用程式／資料庫／上游；TLS → 憑證鏈／OCSP；…）。沒有 timing 的監控不顯示。
  - 測試：unit 2；整合 1（API 中位數、DOWN 與 8 天前資料排除、重用連線、提示、無資料隱藏）；MCP 19/19。桌機與手機截圖確認。
D11 錄製匯入 ✅（Datadog 瀏覽器測試錄製；Playwright codegen）
  - `shared/playwright-codegen.ts`：把 `npx playwright codegen` 錄出的 JS／TS 腳本轉成宣告式步驟。自己寫的小剖析器只認 codegen 的形狀（`await page.…`、`await expect(…).…`），只接受字串、數字、布林、物件字面值與 codegen 會用的正規表示式；不 eval、不執行任何東西（樣板字串 `${}`、變數、函式呼叫一律拒絕）。
  - 定位器轉成 Playwright 內建選擇器語法（getByRole → `internal:role=button[name="Sign in"i]`、getByText／Label／Placeholder／AltText／Title／TestId、locator、filter hasText、first／last／nth、鏈結用 ` >> `），與 Playwright 自己的轉法一致，所以既有 checker 直接可用，不必改執行端。
  - 對照：click／fill／selectOption／check／uncheck／press／waitFor、keyboard.press、waitForTimeout、goto；expect：toBeVisible／not.toBeVisible／toBeHidden／toContainText／toHaveText／toHaveValue／toHaveCount／toBeChecked、expect(page).toHaveURL／toHaveTitle。dblclick、hover、popup、download、expect.soft、toHaveURL 正規表示式等不猜，逐行列出原因；超過 20 步截斷並告知。
  - 介面：流程頁「匯入流程」加「流程 JSON／Playwright 腳本」切換；轉換後載入編輯器（網址取第一個 goto、名稱空白時用主機名），列出略過的行與原因。純前端轉換，存檔時伺服器照舊驗證。
  - 測試：unit 3（典型錄製 19 種寫法、library 模式與多行、上限、拒絕清單）；整合 2（轉出的 19 步在真 Chromium 跑既有 checker 全過——驗證選擇器語法；流程頁貼上→轉換→略過行→步驟載入）；流程頁相關迴歸 6/6。
D4 WebSocket 監控 ✅（Datadog WebSocket test、Uptime Kuma websocket-upgrade；D4 第三個網路層型別）
  - `server/services/monitor/checkers/websocket-checker.ts`：自己做 RFC 6455 握手與分框（不依賴 ws 套件），用與 HTTP／TCP 相同的目的地規則先解析、驗證，再直接連已驗證的 IP（防 DNS rebinding）；wss 帶 SNI、預設驗憑證（可勾忽略）。
  - 設定沿用既有欄位、不改資料表：url（ws:// 或 wss://）、body＝連上後送的文字（≤4096 bytes，加密欄位）、keyword＝回覆必須包含的文字；沒訊息只設關鍵字＝等伺服器主動推送。回應 ping、重組分片、單則訊息上限 1 MB；結束或失敗後照協定送 close。
  - 檢查碼：WS_REFUSED／WS_UNREACHABLE／TLS_ERROR／WS_HANDSHAKE_FAILED（附 HTTP 狀態）／WS_CLOSED（附 close code）／WS_KEYWORD_MISSING／DESTINATION_DENIED／TIMEOUT，白話說明與繁中都有。
  - API：建立／更新檢查協定與訊息大小（網址可含 {{變數}}）；試跑支援；OpenAPI 說明、型別註冊表、Helm 擴縮型別清單同步。表單：WebSocket 區塊（訊息、回覆必須包含、忽略憑證、測試連線）。
  - 測試：unit 2（網址解析、RFC 6455 範例 accept key、三種長度的框、握手驗證、本機伺服器：純握手／回聲＋分片／關鍵字不符／主動推送＋ping／403／close 1011／metadata 位址／TLS 錯誤／拒絕連線）；整合 1（API 驗證、試跑、排程 UP→關伺服器 DOWN WS_REFUSED、詳情頁類型、表單測試連線）；相關迴歸 4/4。
  - 修：等關鍵字逾時那條路徑原本沒送 close，半開連線會留在伺服器端；改成升級後任何結束都送 close。
D4 gRPC 健康檢查監控 ✅（Datadog gRPC test、Kubernetes gRPC probe；D4 第四個網路層型別）
  - `server/services/monitor/checkers/grpc-health-checker.ts`：呼叫標準 `grpc.health.v1.Health/Check`，請求與回應只有一個欄位，手寫 protobuf 編解碼（不需要使用者上傳 .proto）；用 @grpc/grpc-js（既有依賴）連「已驗證的 IP」，TLS 仍用原主機名驗證憑證（ssl_target_name_override＋authority）。關閉重試、回應上限 4 KB、可取消、有逾時。
  - 結果：SERVING → UP；NOT_SERVING／UNKNOWN → GRPC_NOT_SERVING；SERVICE_UNKNOWN 或 NOT_FOUND → GRPC_SERVICE_UNKNOWN；UNIMPLEMENTED → GRPC_UNIMPLEMENTED（伺服器沒做健康檢查服務）；UNAVAILABLE → GRPC_UNAVAILABLE（連不上或 TLS 失敗）；支援反向檢查。
  - 沿用既有欄位（hostname、port、grpc_service_name、grpc_enable_tls、ignore_tls），不改資料表；舊的 `grpc-keyword`（需 .proto、分散式 worker 不支援）維持原狀。
  - API 驗證（主機、連接埠、服務名稱無空白 ≤200）、試跑、列表顯示主機:連接埠、表單「gRPC 健康檢查」區塊、檢查碼說明與繁中、OpenAPI、型別註冊表、Helm 擴縮型別清單。
  - 測試：unit 2（protobuf 編解碼含兩位元組 varint 與略過未知欄位、目標驗證；本機 grpc-js 伺服器：整體／指定服務 SERVING、NOT_SERVING、未知服務、未實作、逾時、TLS 對明文伺服器、反向、metadata 位址、拒絕連線）；整合 1（API 驗證、試跑、排程 UP→改服務名 DOWN、列表目標、表單測試連線）；網路型別與型別清單迴歸 6/6；unit 616/617（只剩需外網的 EPSS）。
D13 自動修復定位器（保守版）✅（Datadog self-healing、Testim smart locators；照計畫「先做備援、不自動改設定」）
  - 步驟可帶 `fallbackSelectors`（最多 3 個，存在 monitor.body 的流程 JSON，不改資料表）。主要 selector「找不到元素」（逾時或 ELEMENT_NOT_FOUND）時，依序試頁面上真的有的備援（每個最多 2 秒）；文字不符、值不符等真的失敗不換 selector 掩蓋。assertHidden／assertCount 不適用。
  - 用到備援：檢查仍是 UP，但檢查碼改 `FLOW_FALLBACK_USED`，訊息寫哪一步用了第幾個備援，逐步 trace 標 `FALLBACK_USED`——提醒更新主要 selector；不自動改設定。
  - 線上錄製會一併記下其他定位方式（data-testid、id、name、aria-label、短文字的精確比對、tag.class）：第一個當主要、其餘當備援。
  - 流程頁每一步可展開「備援 selector」編輯（一行一個），即時驗證（最多 3 個、不可重複、不可與主要相同）；JSON 匯入／匯出保留。
  - 測試：unit 1（schema 與編輯器規則）；整合 2（真 Chromium：改版後 #buy 不見改用第 2 個備援、FLOW_FALLBACK_USED；沒用到時 FLOW_OK；文字不符不換；沒可用備援維持失敗；流程頁編輯、驗證、JSON 匯入）；既有流程 unit 28/28。
驗證（08:00）✅ 全量整合 272 項（含 WebSocket、gRPC、codegen、請求分段）：268 通過、2 略過、2 失敗——都是全套高負載下的測試時序問題，已修並單獨重跑通過：
  - `monitor-list-density-browser`：監控是啟用的，worker 在全套時真的檢查並蓋掉種下的狀態（NETWORK_ERROR），改成兩種檢查碼都接受（只驗有顯示）。
  - `playwright-codegen-browser`：按鈕早於 hydration 被按到，改成沒生效就重按（最多 5 次）。
  - README：網路層型別已可排程（TCP／DNS／WebSocket／gRPC 健康檢查）、codegen 匯入、備援 selector、延遲對比與請求分段。
D12 自動調查（規則版，不依賴 LLM）✅（Datadog Bits AI／Watchdog RCA 的呈現方式）
  - `shared/investigation-hints.ts`：從證據包的訊號套固定規則，列出最多 5 條「可能原因」＋下一步，標信心 high／medium／low（畫面：可能性高／可能／參考），不假裝確定。
  - 規則：最新失敗檢查碼分類（DNS、TLS、拒絕連線、網路、逾時、HTTP 狀態、內容不符、gRPC 不服務、push 停止、目的地被擋、分數低＋列出沒過的項目）；瀏覽器流程失敗步驟「找不到元素」→ 頁面改版、建議加備援 selector；失敗從改設定（configVersion 不同）後開始；開始失敗前後 15 分鐘內 ≥2 個其他監控也轉 DOWN → 共同依賴或探測端；時好時壞（≥6 次狀態變化）；請求分段變慢的那一段（沒有分段時用延遲對比平常）；憑證無效／14 天內到期；連續失敗次數與開始時間。
  - 證據包（REST `/investigation`）多回 `hints`，agentHint 文字附上；詳情頁 Investigate 對話框新增「可能原因」清單；新 MCP 唯讀工具 `investigate_monitor`（24 個工具，docs/MCP.md 更新）。不改資料表。
  - 為什麼不用 LLM：沒有設定任何模型供應商，且這些判斷用規則就能解釋、可測；之後若要 LLM 摘要，可把 hints＋證據包當輸入（需你決定供應商與費用）。
  - 測試：unit 4（健康無提示、排序與參數、流程步驟兩種、分數、時好時壞、分段優先、TLS 兩種且不重複）；整合 1（改設定後開始失敗＋3 個其他監控同時 DOWN＋連續失敗、健康監控無提示、對話框顯示）；MCP 20/20。
  - 修：check-codes 掃描測試把步驟細節碼 ELEMENT_NOT_FOUND 誤認成心跳碼，改寫法避開。
D9 延伸 ✅ 延遲異常告警指出變慢的那一段：告警時用最近 1 小時 vs 前 6 天的請求分段（`computeRequestPhases` 加 `recentMs` 參數，詳情頁仍是 24 小時），內文附「Slowest change: Time to first byte (server) is 4.8× slower (+300 ms)」，payload 帶 `phase`。整合測試補分段斷言；相關 3/3。
繁中與手機巡檢 ✅ WebSocket／gRPC 表單區塊、可能原因清單（桌機＋390px）：無截字、無英文殘留（品牌與協定名除外）。
D11 延伸 ✅ Playwright codegen 匯入也接受 Python 版（同步 API）：snake_case 方法名轉 camelCase（to_have_url → toHaveURL、not_to_be_visible → not.toBeVisible）、關鍵字參數（name="…", exact=True）收成選項物件、True／False、`re.compile(r"…"[, re.IGNORECASE])` 轉正規表示式、`.first`／`.last` 屬性；Python 樣板（import、def run、with sync_playwright、browser／context／page 建立與關閉、# 註解）略過；`expect_popup`／`page1` 標「不支援彈出視窗」。unit 4/4（新增一份完整的 Python 錄製）。
驗證（08:30）✅ 全量整合 275 項：273 通過、0 失敗、2 略過（大量資料、繁中巡檢）；unit 622/623（只剩需外網的 EPSS）；typecheck 通過。
修 監控即程式碼（匯入／匯出）三個問題 ✅（檢查新型別能不能匯出再匯入時發現）
  - 匯出讀的是資料庫裡的 url／body 欄位，但這兩個是加密欄位（實際存在 requestSecrets）→ 真實資料匯出時 HTTP 監控沒有網址、瀏覽器流程沒有設定。改成先解開再匯出（網址照舊去掉帳密、查詢參數遮成 {{redacted}}）。
  - 套用（apply）建立監控時把 url／body 明文寫進資料庫（啟動時的 backfill 之後才會加密）；更新時明文寫入又會被舊的加密值蓋掉 → 用文件改網址等於沒改。改成與 API 相同的 monitorDbInput／monitorSecretUpdate。
  - 新欄位與型別：dnsRecordType、dnsResolver、grpcServiceName、grpcEnableTls、sloTarget、sloWindowDays、latencyAnomalyAlert、responseTimeThreshold 可匯出／匯入；WebSocket 的訊息（body）、site-compare 設定可匯出；套用時檢查 WebSocket 網址協定與 gRPC 主機／連接埠／服務名稱。
  - 測試：unit 6/6（建立時 body 加密）；整合 1（資料庫無明文、匯出解開、改網址生效、新欄位來回、錯誤的 WebSocket／gRPC 被拒）；既有 stepper 迴歸通過。
修 同類問題再兩處 ✅：備份匯出（`/api/v1/backup/export`）與調查證據包的 urlHost 也直接讀加密前的 url 欄位（永遠是空的）→ 先解開再處理（備份照舊去掉帳密、查詢值遮掉；證據包只留主機名，不含完整網址）。整合：workspace 10/10（新增備份網址斷言）、investigation 1/1（主機名、不含 token）。其他讀網址的地方（狀態頁顯示網址、Bruno 匯出、worker）原本就有解開。

D1／D2 多地點檢查與「N 個地點中 K 個失敗才告警」— 設計（未實作，待你決定）
  - 為什麼沒在這輪做：現在的排程是「每個監控一把租約」（monitors.lease_owner／run_id／scheduled_for，一個監控同時只會有一次檢查）；多地點要變成「每個監控 × 每個地點各一把租約、各自的狀態」，是排程核心與資料表的結構性改動，還牽涉遠端探測點怎麼連回來（網路、認證），不適合在截止前趕。
  - 建議架構（參考 Datadog private locations、Checkly private locations）：
    1. 新表 `monitor_locations`（monitor_id、location、next_check_at、lease_*、run_id、config_version；PK (monitor_id, location)）取代 monitors 上的租約欄位做排程；`monitor_location_states`（每地點最新狀態）。monitors 加 `locations text[]`（空＝預設地點）、`alert_min_locations int`（K）、`alert_for_seconds int`（持續多久）。heartbeats 加 `location varchar(32)`（可為 NULL＝預設地點）。
    2. 總狀態：每次某地點的結果寫入後，用 `monitor_location_states` 算「失敗地點數 ≥ K 且持續 ≥ X 秒」才把 monitor_states 轉 DOWN；恢復要失敗地點數 < K。通知、SLO、狀態頁沿用 monitor_states，不用改。
    3. 地點：叢集內的 worker 加 `WORKER_LOCATION`（預設 `default`），只認領自己地點的工作；遠端探測點跑同一個 image 的 `APP_ROLE=probe`：不連資料庫，只用「探測點金鑰」對 API 長輪詢領工作（`POST /api/v1/probe/claim`）、回報結果（`POST /api/v1/probe/complete`），API 端驗租約 token 後寫入。檢查設定（含解開後的網址與標頭）只在領工作時下發、走 HTTPS。
    4. 介面：表單選地點（多選）＋「至少 K 個地點失敗、持續 X 分鐘才告警」；詳情頁每地點的狀態與延遲；地點管理頁（建立探測點金鑰、最後回報時間、版本）。
  - 需要你決定：
    1. 第一批要哪些地點？（例：台灣家裡主機＋一台雲端 VM；或先只做叢集內多個 worker 標地點）
    2. 遠端探測點的網路：能否從外面連到 API（uptime.226network.com）？要不要另開專用網域／路徑給探測點？
    3. 探測點金鑰的權限邊界：全站共用一組，還是每個工作區自己建探測點（像 Datadog private location 屬於組織）？
    4. 計費／用量：每多一個地點，檢查次數 ×N；是否要對每個工作區限制地點數。
  - 預估：資料表＋排程改造＋總狀態計算＋API 探測模式＋介面，約 3–4 個中型 Spec；需要 ⚠️ 資料庫異動（新表兩張、monitors 三欄、heartbeats 一欄）。
D11 延伸 ✅ Python async 版 codegen 的樣板（async def、await playwright.chromium.launch、async with async_playwright、asyncio.run）也安靜略過；unit 5/5。
驗證（08:55）✅ 全量整合 276 項：274 通過、0 失敗、2 略過（含監控即程式碼加密欄位、備份網址、調查證據包主機名的新斷言）。
D6 延伸 ✅ 儀表板「有風險的 SLO」卡片：燒太快、預算用完、剩不到 25% 的監控（用完的排前面，最多 8 個），顯示目標與視窗、剩餘預算（比例＋時間）、1 小時燒速、狀態；沒有風險時不顯示。資料來自既有 `/api/v1/monitors/summary?slo=true`（批次算 SLO、最多掃 500 個，不新增路由）。整合：SLO 測試補 API 與卡片斷言、儀表板篩選迴歸 2/2。
WebSocket 編輯 ✅ 網址與訊息是加密欄位：編輯頁欄位留空時提示「已設定，留空即保留」，測試連線不再因為網址欄位空白而停用（用已存的網址試跑）。整合測試補編輯頁試跑。
繁中巡檢（09:05）✅ 40 頁：剩下的英文只有品牌、協定、時區名稱與 API 文件。
狀態頁 ✅ 每個監控卡片加回應時間小趨勢線（最近最多 30 筆 UP 心跳的折線，滑鼠提示／讀屏「最近 N 次介於 min–max ms」；少於 3 筆或分數型監控不畫）。用公開頁已經拿到的心跳，不改 API。
  - 修：平均回應時間原本把失敗的檢查（ping 是失敗前耗時，常是逾時）算進去，一次逾時就讓平均暴增；改成排除 DOWN（分數型的低分仍算進平均分數）。
  - 修：狀態頁與嵌入版判斷「分數型」只認 AUDIT_ 碼，合併後的 Website Security audit（WSA_／SCAN_）與比較（COMPARE_）會被顯示成「ms」；改成四種碼都認。
  - 測試：unit 3（趨勢線縮放、略過 DOWN、平線、分數型平均）；整合 3（趨勢線、平均 156 ms 不含失敗、狀態頁每頁筆數與群組健康迴歸）。
API 文件 ✅ OpenAPI 補 `latency-baseline`（含 phases）、`summary?slo=true`、證據包的 hints 與 urlHost 說明。

移除 SLO／錯誤預算（使用者 09:22：「不需要有監控預算，幫我刪掉這個功能」）✅
  - ⚠️ 資料庫異動：新增 migration `20261208030000_remove_monitor_slo` —— 刪 monitors 的 `slo_target`、`slo_window_days` 與兩個 CHECK（IF EXISTS，不論前一個 migration 有沒有跑過都能套用）；schema.prisma 同步拿掉。
  - 移除：表單「SLO 與錯誤預算」、詳情頁 SLO 卡、儀表板「有風險的 SLO」、SLO 告警（worker 每 5 分鐘那輪只剩延遲異常）、通知標題、MCP `get_monitor_slo`（剩 23 個工具）、`/uptime?slo=true`、`summary?slo=true`、API 輸入與 DTO 欄位、監控即程式碼欄位、`shared/slo.ts`、`server/services/uptime/slo.ts`、`slo-alerts.ts`、兩個 SLO 測試檔、README／MCP／REST 文件段落。
  - 報表：回到每列都用報表上選的 SLA 目標（報表原本就有的「錯誤預算」欄保留，它是報表的 SLA 計算，不是監控設定）。
  - 修：WebSocket 改的網址欄提示只套用在 WebSocket（其他型別維持 https://example.com，兩個既有測試靠它找欄位）。
  - 驗證：typecheck、build；整合 25/25（斷言、進階表單、MCP、監控即程式碼、WebSocket、儀表板、延遲異常）＋報表 14/14；unit 621/622（EPSS 需外網）。
D13 延伸 ✅ 流程靠備援 selector 才通過時發提醒：每個監控／通道每天一次（outbox＋dedupe），標題「passed using a fallback selector」、內文說明哪一步用了第幾個備援並提醒更新 selector（網址查詢字串照舊去掉）；一般通過不發。通知紀錄的事件篩選加「比平常慢」「使用了備援 selector」。unit 2（去重、內文、FLOW_OK 不發）；整合 4/4。
驗證（10:05）✅ 移除 SLO 之後的全量整合 276 項：274 通過、0 失敗、2 略過；unit 621/622（EPSS 需外網）；typecheck、build 通過。新 migration 在每次整合測試的新資料庫上都有套用。

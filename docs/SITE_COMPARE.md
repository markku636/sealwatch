# 網站健檢比較（Site compare）

`/site-audit` 頁的「比較網站」區塊可並排比較 2–5 個網站。把自己的網站設為基準，表格會標出每一列的最佳者與落後者，
並在上方列出「基準站落後的地方」。參考 WebPageTest、GTmetrix、DebugBear、sitespeed.io、securityheaders.com、BuiltWith。

## 比較內容

| 區塊 | 內容 | 來源 |
| --- | --- | --- |
| 總覽 | 健檢分數、安全分數、健檢耗時、高風險發現數、重新導向次數 | 健檢＋（選填）被動安全掃描 |
| 監控歷史 | 已有監控的網站：30 天可用率與平均回應時間 | 既有 http／keyword／json-query 監控（以網址比對） |
| 真瀏覽器實驗室指標 | 量測條件、Lighthouse 式效能分數、LCP、CLS、TBT、FCP、TTFB、請求數、頁面大小、第三方大小 | 勾「在真瀏覽器中量測」才跑 |
| 分類分數 | 效能、SEO、安全性、最佳實務（Lighthouse 式） | 健檢 |
| 頁面組成 | HTML 大小、外部／行內指令碼、阻塞渲染、樣式表、圖片、iframe、第三方網域 | 健檢（只看已抓到的 HTML） |
| 健檢檢查 | TLS、安全標頭、中繼資料、連結、Robots 與 Sitemap… | 健檢 |
| SEO | title／description 長度、canonical、robots、OG、Twitter card、JSON-LD、H1、hreflang、alt、lang、viewport、favicon | 健檢 |
| 安全標頭與發現 | 六個安全標頭逐項有／無（HSTS、CSP、X-Content-Type-Options、X-Frame-Options、Referrer-Policy、Permissions-Policy），以及各類別的發現數 | 健檢 headers 檢查＋被動安全掃描 |
| 技術 | 伺服器、技術堆疊（每項技術一列，標出共同或獨有） | 被動安全掃描指紋 |

## 真瀏覽器量測

- 用 headless Chromium 載入頁面，量 LCP、CLS、TBT、FCP、TTFB（web.dev 門檻 800／1800 ms）、請求數與傳輸量；每個子請求都經過公開位址檢查（私網、metadata 一律擋）。
- **裝置**：桌機（1350px）或手機（412px 視窗、Moto G Power UA、4 倍 CPU 降速、slow 4G：150 ms RTT、1.6 Mbps 下行）。手機的效能分數用 Lighthouse 手機版曲線。降速是套在實際頁面上的（不是 Lighthouse 的模擬式），數字會比 PageSpeed Insights 稍慢，但同一組條件下比較各站是公平的。
- **次數**：1 次，或 3 次取中位數（各次都用新的瀏覽器環境、冷快取；回傳 LCP 中位數那一次的完整數據，不混不同次的指標），並顯示各次 LCP 範圍。
- **首屏縮圖**、**載入過程 filmstrip**（每 0.5 秒一格，畫面有變的格子加框）與**請求 waterfall**（時間軸橫條＋FCP／LCP／Load 標線，第一方／第三方分色，網址只留 origin＋path）。3 次量測時這三項取自最後一次。
- 批次健檢結果的每一列也可單獨量測，並可選桌機或手機。
- 一個 process 同時最多 2 個量測；健檢與量測共用每人每分鐘 10 次、全站同時 3 個的上限。

## 匯出與分享

- 複製比較結果（純文字）、下載 CSV（防公式注入）。
- **列印／PDF**：只印比較結果（隱藏網址欄、表單與按鈕，展開收合的 waterfall），在列印對話框選「另存為 PDF」。
- **唯讀分享連結**：1／7／30／90 天到期，可在「目前有效的分享連結」撤銷；快照會去掉網址的 query 與監控名稱，上限 1 MB（太大時先拿掉 filmstrip）。

## 範例

- 比較區塊的「載入範例」：`https://esim.226network.com/`（基準）對 `https://www.airalo.com/`、`https://www.holafly.com/`。
- 批次健檢的「載入範例」用同一組網址。
- 新增監控時選「網站健檢（計分）」或「兩站比較（計分）」，網址欄下方的「使用範例」會填入 esim.226network.com（健檢：每天、低於 60 分告警；比較：對 airalo.com、lead 模式、落後超過 5 分告警）。
- 「網站健檢」監控有設定表單（最低分數、預期關鍵字、預期狀態碼、各項檢查開關），會同步寫入下面的 JSON 設定。

## 排程比較與競品趨勢

- 比較結果下方「每天追蹤」：選一個競品，一鍵建立 `site-compare` 監控（每天一次、lead 模式、minScore 60、基準站為 A）。

監控類型 `site-compare` 會定期跑兩站健檢：

- `mode: both`（兩站都要達 `minScore`）或 `mode: lead`（自己要達 `minScore`，且不能落後對手超過 `leadMargin` 分，否則 `COMPARE_BEHIND`）。
- 監控詳細頁顯示最新一次的兩站摘要，以及**競品基準趨勢圖**：最近 200 次的兩站分數、對手超越的時間點與「A 在 N 次中領先 M 次」。
  資料來自 `GET /api/v1/monitors/:id/ping-series?series=compare`（伺服器端解析心跳，只回 `{time, a, b}`，不回心跳原文）。

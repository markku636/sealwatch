# SealWatch MCP（讓 AI 尋檢監控資料）

SealWatch 在 `/api/v1/mcp` 提供 stateless **Streamable HTTP** MCP endpoint（JSON-RPC 2.0，tools-only）。
它與 REST API 共用同一套驗證與 workspace/environment 隔离：**不新增金鑰機制、不繞過角色**。

## Settings 頁面

在 SealWatch 後台 **Settings → Account & access → MCP**（`/settings/mcp`）可看到目前站台的正確 endpoint、
可直接複製的 AI client 設定、由 `tools/list` 即時讀取的工具清單，以及 **Test connection** 按鈕
（用目前登入 session 呼叫 `initialize` 與 `monitor_overview`，顯示工具數與 scope 內監控數）。
同頁 **API key 權限** 區塊會列出目前 workspace 的金鑰，workspace owner 可直接切換 `read`／`write` scope
（沿用既有 API key 欄位；MCP 工具仍全數唯讀，`write` 只影響 REST 寫入）。

## 連線設定

在 OpenCode / Claude Code 的 MCP 設定加入（把 `SEALWATCH_API_KEY` 設為既有 API key）：

```json
{
  "mcpServers": {
    "sealwatch": {
      "type": "http",
      "url": "https://uptime.markkulab.net/api/v1/mcp",
      "headers": { "x-api-key": "${SEALWATCH_API_KEY}" }
    }
  }
}
```

- 也可用 `Authorization: Bearer <uk_...>`；`uk_` key 只能看到該 key 綁定的 workspace/environment。
- `gk_` 全域 key 可讀取平台上的 workspace，角色仍受原 API key 限制。
- Cookie session（已登入瀏覽器）也能呼叫，但 AI 用戶端建議用 API key。
- 不支援伺服器主動推送（GET 回 405，`Allow: POST`）；所有工具呼叫都是 POST。

## 協定

- `POST /api/v1/mcp`，`Content-Type: application/json`。
- `initialize` 協商 `2025-06-18`（也接受 `2025-03-26`／`2024-11-05`）；`tools/list`、`tools/call`、`ping` 可用。
- notifications（`notifications/initialized` 等）回 `202 Accepted` 且無內容。
- 工具錯誤以 MCP `isError: true` 的 text content 回傳，內部錯誤訊息不外洩。

```bash
curl -sS https://uptime.markkulab.net/api/v1/mcp \
  -H "content-type: application/json" -H "x-api-key: $SEALWATCH_API_KEY" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"monitor_overview","arguments":{}}}'
```

## 工具（唯讀）

| 工具 | 用途 | 輸入重點 |
| --- | --- | --- |
| `search_monitors` | 依名稱／狀態／類型找監控項，回安全摘要與目前狀態 | `query`、`status`、`type`、`limit`（≤100） |
| `monitor_overview` | 目前 scope 的 up/down/pending/maintenance/paused/stale 總數 | 無 |
| `recent_events` | 跨監控項的重要狀態轉換事件，可依監控名篩選與向前分頁 | `query`、`limit`（≤50）、`before`、`beforeId` |
| `get_monitor` | 單一監控項安全摘要與目前狀態 | `id` |
| `monitor_heartbeats` | 最近心跳（ping／checkCode／重要事件），可限定時間與向前分頁 | `id`、`limit`（≤100）、`from`、`to`、`before`、`beforeId`、`importantOnly` |
| `monitor_uptime` | 可用率（24h／7d／30d／1y／all），可附每日歷史 | `id`、`period`、`history`、`historyDays`（≤365） |
| `uptime_batch` | 一次比較最多 50 個監控項的可用率 | `ids`、`period`（24h／7d／30d／1y） |
| `list_incidents` | 狀態頁事件（標題／影響／建立時間，內文截斷） | `query`、`impact`、`limit`（≤50） |
| `get_incident` | 單一事件內文與進度更新（≤50 則） | `id` |
| `list_maintenance` | 維護窗口與關聯監控／狀態頁 | `query`、`activeOnly`、`limit`（≤50） |
| `list_notification_channels` | 通知通道中繼資料（不含 webhook URL／權杖） | `limit`（≤100） |
| `delivery_log` | 投遞紀錄與可讀錯誤指引；**僅平台管理員 session** | `status`、`eventType`、`search`、`workspaceId`、`limit`（≤50） |
| `delivery_health` | 近 24h 通道健康；**僅平台管理員 session** | 無 |
| `list_status_pages` | 狀態頁 slug／標題／發布狀態 | `query`、`limit`（≤50） |
| `get_status_page` | 單一狀態頁設定＋收錄監控＋最近事件 | `slug` |
| `list_security_findings` | 排程安全掃描的發現生命週期（首次／最後出現、次數、已解決／重新開啟、接受風險／誤報與到期），依嚴重度與存在天數排序 | `monitorId`、`state`（open／resolved／triaged／all）、`minSeverity`、`limit`（≤100） |
| `get_security_overview` | 安全總覽（與 `/security` 頁同一份資料）：每個開了安全檢查的監控最新報告的等級、分數、風險、各嚴重度未處理數，加整體彙總 | `onlyAttention`（只回低於門檻／有未處理高風險／down）、`limit`（≤200） |
| `get_latency_baseline` | 延遲對比平常：最近 1 小時中位數 vs 過去 7 天同時段（normal／elevated／insufficient）；`phases` 是請求時間分段（DNS／連線／TLS／TTFB／下載）24 小時中位數對照前 6 天，`changed` 指出變慢最多的一段 | `id` |
| `investigate_monitor` | 調查證據包：最近心跳與檢查碼、TLS、健檢摘要、流程失敗證據、通知投遞，加上依規則推測的 `hints`（信心 high／medium／low；DNS、TLS、拒絕連線、逾時、HTTP 狀態、內容不符、改設定後開始失敗、同時失敗的其他監控、時好時壞、哪一段變慢、憑證快到期）。不含 secret | `id` |
| `get_compare_trend` | 排程兩站比較（`site-compare`）的競品基準趨勢：各次兩站分數、A 領先次數、最新差距、B 超越 A 的時間點（只回解析出的分數，不回心跳原文） | `monitorId`、`limit`（≤200） |
| `search` | 整合搜尋：跨上述資源（含 `events`，管理員可加 `delivery`） | `query`、`kinds`、`limitPerKind`（≤20） |

## 給 AI 的下指令範例

- 「列出目前 workspace 所有 DOWN 的監控項」→ `monitor_overview`，再 `search_monitors {status:"down", limit:50}`。
- 「查 Demo · HTTP 200 最近 24 小時的可用率與 DOWN 次數」→ `search_monitors {query:"Demo · HTTP 200", limit:5}` 找 id → `monitor_uptime {id, period:"24h"}` → `monitor_heartbeats {id, importantOnly:true, limit:50}`。
- 「最近有沒有事件或維護窗口影響狀態頁？」→ `list_incidents {limit:20}` 與 `list_maintenance {activeOnly:true, limit:20}`，或 `search {query:"api", kinds:["incidents","maintenance","status_pages"]}`。
- 「 Discord 通知最近有沒有投遞失敗？」→ `delivery_log {status:"dead", search:"Discord", limit:25}`（需平台管理員 session）或 `delivery_health`。
- 「這個服務變慢是 DNS、網路還是伺服器的問題？」→ `get_latency_baseline {id}` 看 `phases.changed`。
- 「這個監控為什麼掛了？先查哪裡？」→ `investigate_monitor {id}` 看 `hints`（規則推測，不是確定結論）。
- 「我們跟競品最近比起來怎樣？對手什麼時候超過我們？」→ `get_compare_trend {monitorId}`。
- 「整體資安狀況如何？哪些站要先處理？」→ `get_security_overview {onlyAttention:true}`。
- 「有哪些高風險還沒修？放多久了？」→ `list_security_findings {minSeverity:"high"}`（`daysOpen` 是首次出現到現在的天數）。
- 「找名字含 esim 的所有東西」→ `search {query:"esim", kinds:["monitors","events","incidents","status_pages","notifications"], limitPerKind:10}`。
- 「比較監控 1、2、4 最近 7 天的可用率」→ `uptime_batch {ids:[1,2,4], period:"7d"}`（先 `search_monitors` 查 ID）。

工具結果為 text content（JSON 字串）。所有查詢都綁在呼叫者的 scope，
輸出沿用 REST list DTO，**不含**監控 URL、headers/basic auth、通知 payload 或狀態頁密碼雜湊。
`delivery_log`／`delivery_health` 與 REST 一樣要求**平台管理員的已登入 session**；API key 即使有角色也不放寬。
突發大量寫入、管理動作與憑證讀取都不經由 MCP，仍走既有 REST／背景作業。

## 常見問題

- **401 Unauthorized**：API key 無效／過期，或沒有帶 `x-api-key`／`Authorization: Bearer`。新建 key 預設 `scope=read`，配合本端點的唯讀工具已足夠（不必 `write`）。
- **403 Insufficient workspace permission**：通常是 API key 跨 workspace/environment 讀取；MCP 只回 key 綁定的 scope，不要靠改 header 跨越。`delivery_log`／`delivery_health` 則是平台管理員 **session** 限定，API key 會被拒，與 REST 一致。
- **405 Method Not Allowed**：MCP 只接受 POST JSON-RPC；GET 會回 405 且 `Allow: POST`（這是 stateless server 的正常行為）。
- **工具呼叫回 `isError: true`**：先看 text（例如 `Monitor not found`）；代表資源不存在／越界／管理員權限不足，不是協定錯誤。
- **`-32602 Invalid tool arguments`**：檢查工具名稱與 `inputSchema`（例如 `search_monitors` 用 `query` 不是 `search`、上限 100）。
- **看到的資料不完整**：列表工具有上限（`limit`）；`monitor_heartbeats`／`recent_events` 回傳 `oldest` 與 `oldestId`，下次帶 `before: oldest`、`beforeId: oldestId` 可向前分頁；其餘用 `cursor`（REST）或縮小時間／關鍵字再查，不要把單頁當全集。

## 驗證

- 單元：`node --import tsx --test tests/mcp-protocol.test.ts`（也可 `npm test` 跑全量）
- 官方 SDK 煙測（會實際連到 endpoint；`read` scope key 即可）：
  `SEALWATCH_API_KEY=uk_... npm run verify:mcp`（可用 `SEALWATCH_MCP_URL` 改目標）。會檢查 tools/list、四個工具呼叫與「沒有破壞性工具」。
- 整合（需先 `npm run build`，並有本機 loopback PostgreSQL）：
  `TEST_PG_ADMIN_URL=postgresql://uptime@127.0.0.1:55464/postgres node scripts/test-integration.mjs tests/mcp.integration.test.ts`
  2026-11-30 08:xx CST 實跑 **10/10 pass**，涵蓋讀取 scope／API key／admin 閘門／去秘密／read key／工具順序。

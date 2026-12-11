// /security-scan「掃描歷史」的監控清單。
// 舊做法打一次 /api/v1/monitors（預設 limit=100、不翻頁）再在前端篩型別：工作區超過 100 個監控時，
// id 排在後面的安全監控不會出現在下拉。這裡改成依型別查詢並沿 nextCursor 翻完，
// 再排除「只開網站健檢、沒開安全掃描」的 Website Security audit 監控（選到它只會看到空的歷史）。

export const SECURITY_HISTORY_TYPES = ['website-security-audit', 'security-scan'] as const
/** 每個型別最多翻幾頁（200 筆/頁 → 1 萬個監控），防止 cursor 異常時無限迴圈。 */
export const MAX_HISTORY_PAGES = 50
const PAGE_LIMIT = 200
const DETAIL_CONCURRENCY = 4

export interface HistoryMonitorRow { id: number; name: string; active: boolean; interval: number }

interface ListedMonitor { id: number | string; name?: unknown; type?: unknown; active?: unknown; interval?: unknown }
export interface MonitorListPage { data?: ListedMonitor[]; page?: { nextCursor?: string | null } | null }

export interface SecurityHistoryDeps {
  fetchPage: (query: { type: string; limit: number; cursor?: string }) => Promise<MonitorListPage>
  /**
   * 讀監控的設定 body（只有 editor 拿得到）。回 undefined＝不知道（viewer／API key／讀取失敗），
   * 此時不排除，寧可多列一個空的也不要漏掉。
   */
  fetchBody?: (id: number) => Promise<string | null | undefined>
}

/** Website Security audit 的設定是否「明確關閉安全掃描」；不知道就回 false（不排除）。 */
export function securityHalfDisabled(body: unknown): boolean {
  if (body === undefined || body === null || body === '') return false
  let config: any = body
  if (typeof body === 'string') {
    try { config = JSON.parse(body) } catch { return false }
  }
  return !!config && typeof config === 'object' && config.security?.enabled === false
}

async function listType(type: string, fetchPage: SecurityHistoryDeps['fetchPage']): Promise<ListedMonitor[]> {
  const rows: ListedMonitor[] = []
  let cursor: string | undefined
  for (let page = 0; page < MAX_HISTORY_PAGES; page++) {
    const response = await fetchPage({ type, limit: PAGE_LIMIT, ...(cursor ? { cursor } : {}) })
    rows.push(...(response.data || []))
    const next = response.page?.nextCursor
    if (!next || next === cursor) break
    cursor = next
  }
  return rows
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let index = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = index++
      results[current] = await fn(items[current]!)
    }
  })
  await Promise.all(workers)
  return results
}

export async function loadSecurityHistoryMonitors(deps: SecurityHistoryDeps): Promise<HistoryMonitorRow[]> {
  const seen = new Map<number, { row: HistoryMonitorRow; type: string }>()
  for (const type of SECURITY_HISTORY_TYPES) {
    for (const monitor of await listType(type, deps.fetchPage)) {
      // 伺服器已依 type 篩選；這裡再確認一次，避免舊版 API 忽略 type 參數時混進其他型別
      if (monitor.type !== undefined && monitor.type !== type) continue
      const id = Number(monitor.id)
      if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) continue
      seen.set(id, {
        type,
        row: {
          id, name: String(monitor.name ?? `#${id}`),
          active: monitor.active === true || monitor.active === 1,
          interval: Number(monitor.interval) || 86400,
        },
      })
    }
  }
  let entries = [...seen.values()]
  if (deps.fetchBody) {
    const fetchBody = deps.fetchBody
    const disabled = await mapLimit(entries, DETAIL_CONCURRENCY, async entry => {
      if (entry.type !== 'website-security-audit') return false
      try { return securityHalfDisabled(await fetchBody(entry.row.id)) } catch { return false }
    })
    entries = entries.filter((_, i) => !disabled[i])
  }
  return entries.map(entry => entry.row).sort((a, b) => a.id - b.id)
}

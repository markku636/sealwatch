import { z } from 'zod'
import { uptimeWindows } from '../../../services/uptime/rollup-reader'
import { hydrateMonitor } from '../../../utils/monitor-secrets'

// C10：比對表裡的站若已經是這個環境的 HTTP 監控（自己的站或拿來盯競品的監控），
// 補上近 30 天的可用率與平均回應時間。只讀既有 rollup，不對目標送任何請求。
const bodySchema = z.object({ urls: z.array(z.string().url().max(2048).refine(value => /^https?:\/\//i.test(value))).min(1).max(5) }).strict()
const HTTP_TYPES = ['http', 'keyword', 'json-query']
const WINDOW_MS = 30 * 86_400_000

function normalize(value: string): URL | null {
  try { const url = new URL(value); url.hash = ''; return ['http:', 'https:'].includes(url.protocol) ? url : null } catch { return null }
}
const comparable = (url: URL) => `${url.origin}${url.pathname.replace(/\/+$/, '')}${url.search}`

export default defineEventHandler(async event => {
  const scope = await requireRequestSession(event)
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, message: 'Provide 1–5 http(s) URLs' })
  const targets = parsed.data.urls.map(normalize)
  const origins = [...new Set(targets.filter((url): url is URL => !!url).map(url => url.origin))]
  // 監控網址加密存在 requestSecrets（整個請求都算機密），只能解開後在記憶體裡比對；最多看 2000 個 HTTP 監控。
  const rows = origins.length ? await prisma.monitor.findMany({
    where: { workspaceId: scope.workspaceId, environmentId: scope.environmentId, type: { in: HTTP_TYPES } },
    select: { id: true, name: true, url: true, active: true, workspaceId: true, environmentId: true, requestSecrets: true },
    orderBy: { id: 'asc' },
    take: 2000,
  }) : []
  const originSet = new Set(origins)
  const candidates = rows.flatMap(row => {
    let url: string | null = null
    try { url = hydrateMonitor(row).url ?? null } catch { return [] }
    const parsed = url ? normalize(url) : null
    return parsed && originSet.has(parsed.origin) ? [{ id: row.id, name: row.name, active: row.active, url }] : []
  })
  // 同網址優先，其次同 origin 中路徑最短的（通常是首頁監控）；啟用中的優先
  const picks = targets.map(target => {
    if (!target) return null
    const same = candidates.map(row => ({ row, url: row.url ? normalize(row.url) : null })).filter(item => item.url?.origin === target.origin)
    same.sort((a, b) => Number(comparable(b.url!) === comparable(target)) - Number(comparable(a.url!) === comparable(target))
      || Number(b.row.active) - Number(a.row.active) || a.url!.pathname.length - b.url!.pathname.length)
    return same[0] ? { monitor: same[0].row, exact: comparable(same[0].url!) === comparable(target) } : null
  })
  const ids = [...new Set(picks.filter(Boolean).map(pick => pick!.monitor.id))]
  const end = new Date(), start = new Date(end.getTime() - WINDOW_MS)
  const results = ids.length ? await uptimeWindows(ids, [{ key: '30d', start, end }]) : new Map()
  return {
    ok: true,
    data: parsed.data.urls.map((url, index) => {
      const pick = picks[index]
      if (!pick) return { url, monitor: null }
      const result = results.get(`${pick.monitor.id}:30d`)
      return {
        url,
        monitor: { id: pick.monitor.id, name: pick.monitor.name, active: pick.monitor.active, exact: pick.exact },
        uptime: result?.uptime ?? null, avgPing: result?.avgPing ?? null, coverage: result ? Math.round(result.coverage * 1000) / 1000 : 0,
        downtimeMs: result?.downtimeMs ?? 0,
      }
    }),
  }
})

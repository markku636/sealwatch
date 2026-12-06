import { Prisma } from '@prisma/client'
import { visibleStatusPage } from '../../../../../utils/public-status'
import { prisma } from '~/server/utils/prisma'
import { monthKey, neighbourMonths, parseMonth } from '../../../../../../shared/incident-month'

const MONTHS_LISTED = 36
const PER_MONTH = 100

/**
 * P9-U12：公開事件歷史，依月分頁（含已取消釘選的事件；首頁只列釘選的 20 筆）。
 * `?month=YYYY-MM`；省略時回最近一個有事件的月份。密碼保護與未發佈的規則與狀態頁相同。
 */
export default defineEventHandler(async event => {
  const page = await visibleStatusPage(event)
  const counts = await prisma.$queryRaw<Array<{ month: string; count: number }>>(Prisma.sql`
    SELECT to_char(date_trunc('month', created_at AT TIME ZONE 'UTC'), 'YYYY-MM') AS month, count(*)::int AS count
    FROM incidents WHERE status_page_id = ${page.id}
    GROUP BY 1 ORDER BY 1 DESC LIMIT ${MONTHS_LISTED}`)
  const requested = getQuery(event).month
  const range = parseMonth(requested) || parseMonth(counts[0]?.month) || parseMonth(monthKey(new Date()))!
  const incidents = await prisma.incident.findMany({
    where: { statusPageId: page.id, createdAt: { gte: range.start, lt: range.end } },
    orderBy: { createdAt: 'desc' },
    take: PER_MONTH,
    include: { updates: { orderBy: { createdAt: 'asc' }, take: 50 } },
  })
  const { older, newer } = neighbourMonths(range.month, counts.map(row => row.month))
  return {
    ok: true,
    data: {
      month: range.month,
      older,
      newer,
      months: counts,
      incidents: incidents.map(incident => ({
        id: incident.id,
        title: incident.title,
        content: incident.content,
        style: incident.style,
        impact: incident.impact,
        pin: incident.pin,
        createdDate: incident.createdAt.toISOString(),
        lastUpdatedDate: incident.updatedAt?.toISOString() ?? null,
        updates: incident.updates.map(update => ({ id: update.id, status: update.status, message: update.message, createdDate: update.createdAt.toISOString() })),
      })),
    },
  }
})

// TLS 憑證總覽（REST 與 MCP 共用）：只回整理過的欄位（不回整個 tlsInfo），限 workspace／environment。
// I6：「即將到期」天數由 TLS 到期門檻設定推導（與到期通知、安全掃描同一組數字）；有安全掃描報告的監控附上 TLS 等級。
import { Prisma } from '@prisma/client'
import { prisma } from './prisma'
import { certificateCounts, certificateRow, filterCertificates, type CertificateFilter } from '../../shared/certificate-overview'
import { certificateExpiryWindow, loadTlsExpiryDays } from './tls-expiry-settings'

const TLS_GRADES = new Set(['A+', 'A', 'B', 'C', 'F'])

/** 每個監控最新一份 security-report 的 TLS 等級（一條 DISTINCT ON，只取 metrics->tls->grade，不載入整份報告）。 */
async function latestTlsGrades(monitorIds: number[]): Promise<Map<number, string | null>> {
  if (!monitorIds.length) return new Map()
  const rows = await prisma.$queryRaw<Array<{ monitor_id: number; grade: string | null }>>(Prisma.sql`
    SELECT DISTINCT ON (monitor_id) monitor_id, metrics->'tls'->>'grade' AS grade
    FROM visual_check_artifacts
    WHERE monitor_id = ANY(${monitorIds}::int[]) AND viewport_label = 'security-report'
    ORDER BY monitor_id, checked_at DESC, id DESC`)
  return new Map(rows.map(row => [Number(row.monitor_id), row.grade && TLS_GRADES.has(row.grade) ? row.grade : null]))
}

export async function certificateOverview(scope: { workspaceId: number; environmentId: number }, filter: CertificateFilter, limit: number) {
  const monitors = await prisma.monitor.findMany({
    where: { workspaceId: scope.workspaceId, environmentId: scope.environmentId, tlsInfo: { not: Prisma.DbNull } },
    select: { id: true, name: true, active: true, tlsInfo: true, configVersion: true, interval: true, timeout: true, type: true },
    orderBy: { id: 'asc' },
    take: 2000,
  })
  const window = certificateExpiryWindow(await loadTlsExpiryDays(prisma as any))
  const scanned = monitors.filter(monitor => ['website-security-audit', 'security-scan'].includes(monitor.type)).map(monitor => monitor.id)
  const grades = await latestTlsGrades(scanned)
  const now = new Date()
  const rows = monitors.flatMap(monitor => {
    const row = certificateRow(monitor, now)
    return row ? [{ ...row, tlsGrade: grades.get(monitor.id) ?? null, hasSecurityReport: grades.has(monitor.id) }] : []
  })
  return { ok: true, data: filterCertificates(rows, filter, window).slice(0, limit), counts: certificateCounts(rows, window), window }
}

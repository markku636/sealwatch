// TLS 憑證總覽（REST 與 MCP 共用）：只回整理過的欄位（不回整個 tlsInfo），限 workspace／environment。
import { Prisma } from '@prisma/client'
import { prisma } from './prisma'
import { certificateCounts, certificateRow, filterCertificates, type CertificateFilter } from '../../shared/certificate-overview'

export async function certificateOverview(scope: { workspaceId: number; environmentId: number }, filter: CertificateFilter, limit: number) {
  const monitors = await prisma.monitor.findMany({
    where: { workspaceId: scope.workspaceId, environmentId: scope.environmentId, tlsInfo: { not: Prisma.DbNull } },
    select: { id: true, name: true, active: true, tlsInfo: true, configVersion: true, interval: true, timeout: true },
    orderBy: { id: 'asc' },
    take: 2000,
  })
  const now = new Date()
  const rows = monitors.flatMap(monitor => { const row = certificateRow(monitor, now); return row ? [row] : [] })
  return { ok: true, data: filterCertificates(rows, filter).slice(0, limit), counts: certificateCounts(rows) }
}

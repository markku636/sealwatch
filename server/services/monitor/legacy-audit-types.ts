// 2026-12-08：site-audit／security-scan 合併成 website-security-audit。
// 監控設定（body）在資料庫裡是加密的，SQL migration 改不動，所以由應用程式在啟動時轉換：
// 解開 → toWebsiteSecurityAudit → 重新加密寫回（並遞增 configVersion，進行中的舊檢查結果作廢；排程時間不變）。
// 用 advisory lock 讓多個 replica 只有一個在轉；轉過的資料不會再命中，所以重跑是安全的。
import { prisma } from '../../utils/prisma'
import { hydrateMonitor, monitorSecretUpdate } from '../../utils/monitor-secrets'
import { toWebsiteSecurityAudit } from './checkers/website-security-audit-checker'

const LEGACY = ['site-audit', 'security-scan']
const BATCH = 200

export async function migrateLegacyAuditMonitors(db: any = prisma): Promise<number> {
  let converted = 0
  for (let round = 0; round < 50; round++) {
    const count: number = await db.$transaction(async (tx: any) => {
      const [lock] = await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(1420261114, 12) AS acquired`
      if (!lock?.acquired) return -1
      const rows = await tx.monitor.findMany({ where: { type: { in: LEGACY } }, orderBy: { id: 'asc' }, take: BATCH })
      for (const row of rows) {
        const next = toWebsiteSecurityAudit({ type: row.type, body: hydrateMonitor(row).body ?? null })
        // 不重設排程（不然每個每日健檢都會在部署當下一起跑）；只遞增 configVersion 讓進行中的舊檢查結果作廢
        await tx.monitor.update({ where: { id: row.id }, data: { ...monitorSecretUpdate(row, { type: next.type, body: next.body }), configVersion: { increment: 1 } } })
      }
      return rows.length
    })
    if (count <= 0) break
    converted += count
    if (count < BATCH) break
  }
  return converted
}

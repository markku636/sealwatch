// S2：安全發現的生命週期（參考 Detectify／Intruder／DefectDojo 的 issue 狀態）。
// 每份排程掃描報告進來時，與 security_finding_states 對帳：
//   新出現 → 建立（first_seen_at）；仍在 → 更新 last_seen_at、次數；消失 → resolved_at；
//   解決後又出現 → 清掉 resolved_at、reopened_count+1。
// 人工分流（accepted／false_positive，可設到期）只讓 failOn 閘門與 alertOnNew 跳過這筆，不改掃描分數。
import { createHash } from 'node:crypto'
import type { SecurityFinding, SecurityScanReport } from '../../../shared/types/security-scan'

export const FINDING_TRIAGE = ['open', 'accepted', 'false_positive'] as const
export type FindingTriage = typeof FINDING_TRIAGE[number]
/** 每個監控最多追蹤的發現數；超過的新發現不建檔（避免爬蟲大站把表撐爆）。 */
export const MAX_TRACKED_FINDINGS = 500

export interface FindingStateRow {
  id: number
  key: string
  severity: string
  title: string
  resolvedAt: Date | null
  triage: string
  triageExpiresAt: Date | null
}

export interface FindingSyncPlan {
  create: Array<{ key: string; rule: string; category: string; severity: string; title: string }>
  /** changed：嚴重度或標題變了，或重新出現——要逐筆更新；其餘一次 updateMany。 */
  seen: Array<{ id: number; severity: string; title: string; reopened: boolean; changed: boolean }>
  resolve: number[]
}

/** 資料庫欄位 400 字：太長的 key 改成「規則#雜湊」，同一個發現每次都得到同一個值。 */
export function stateKey(finding: Pick<SecurityFinding, 'key' | 'rule'>): string {
  if (finding.key.length <= 400) return finding.key
  return `${finding.rule.slice(0, 200)}#${createHash('sha256').update(finding.key).digest('hex').slice(0, 40)}`
}

/** 分流是否仍有效：accepted／false_positive，且沒有到期。 */
export function triageActive(row: Pick<FindingStateRow, 'triage' | 'triageExpiresAt'>, now: Date): boolean {
  return (row.triage === 'accepted' || row.triage === 'false_positive') && (!row.triageExpiresAt || row.triageExpiresAt.getTime() > now.getTime())
}

/** 純函式：算出這份報告要建立、更新、標記解決的列。 */
export function planFindingSync(existing: FindingStateRow[], findings: SecurityFinding[]): FindingSyncPlan {
  const byKey = new Map(existing.map(row => [row.key, row]))
  const plan: FindingSyncPlan = { create: [], seen: [], resolve: [] }
  const present = new Set<string>()
  let tracked = existing.length
  for (const finding of findings) {
    const key = stateKey(finding)
    if (present.has(key)) continue
    present.add(key)
    const row = byKey.get(key)
    if (row) {
      const title = finding.title.slice(0, 300)
      plan.seen.push({ id: row.id, severity: finding.severity, title, reopened: !!row.resolvedAt, changed: !!row.resolvedAt || row.severity !== finding.severity || row.title !== title })
    }
    else if (tracked < MAX_TRACKED_FINDINGS) {
      tracked++
      plan.create.push({ key, rule: finding.rule.slice(0, 200), category: String(finding.category).slice(0, 40), severity: finding.severity, title: finding.title.slice(0, 300) })
    }
  }
  for (const row of existing) if (!row.resolvedAt && !present.has(row.key)) plan.resolve.push(row.id)
  return plan
}

interface Monitorish { id: number; workspaceId: number; environmentId: number }

/** 報告進來後對帳。db 是 PrismaClient（或交易）；一個監控同時只會有一個 worker 在跑，不另外加鎖。 */
export async function syncFindingStates(db: any, monitor: Monitorish, report: Pick<SecurityScanReport, 'findings'>, now = new Date()): Promise<FindingSyncPlan> {
  const existing: FindingStateRow[] = await db.securityFindingState.findMany({
    where: { monitorId: monitor.id },
    select: { id: true, key: true, severity: true, title: true, resolvedAt: true, triage: true, triageExpiresAt: true },
  })
  const plan = planFindingSync(existing, report.findings || [])
  await db.$transaction(async (tx: any) => {
    if (plan.create.length) await tx.securityFindingState.createMany({
      data: plan.create.map(row => ({ ...row, workspaceId: monitor.workspaceId, environmentId: monitor.environmentId, monitorId: monitor.id, firstSeenAt: now, lastSeenAt: now })),
      skipDuplicates: true,
    })
    const unchanged = plan.seen.filter(row => !row.changed).map(row => row.id)
    if (unchanged.length) await tx.securityFindingState.updateMany({ where: { id: { in: unchanged } }, data: { lastSeenAt: now, occurrences: { increment: 1 } } })
    for (const row of plan.seen.filter(row => row.changed)) {
      await tx.securityFindingState.update({
        where: { id: row.id },
        data: { lastSeenAt: now, severity: row.severity, title: row.title, occurrences: { increment: 1 }, ...(row.reopened ? { resolvedAt: null, reopenedCount: { increment: 1 } } : {}) },
      })
    }
    if (plan.resolve.length) await tx.securityFindingState.updateMany({ where: { id: { in: plan.resolve }, resolvedAt: null }, data: { resolvedAt: now } })
  })
  return plan
}

/** 目前仍有效的分流 key（給排程檢查的閘門用）。 */
export async function loadTriagedKeys(db: any, monitorId: number, now = new Date()): Promise<Set<string>> {
  const rows: Array<Pick<FindingStateRow, 'key' | 'triage' | 'triageExpiresAt'>> = await db.securityFindingState.findMany({
    where: { monitorId, triage: { in: ['accepted', 'false_positive'] } },
    select: { key: true, triage: true, triageExpiresAt: true },
  })
  return new Set(rows.filter(row => triageActive(row, now)).map(row => row.key))
}

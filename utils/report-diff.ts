/**
 * 同站前後比較（P8-C9）：比較同一個監控的這一份與上一份報告，列出新增／修好的問題。
 * 參考 WebPageTest 的同站兩次測試比較與 ZAP baseline 的「只看新出現的問題」。
 */
export type AuditStatus = 'pass' | 'warn' | 'fail' | 'skip'
const STATUS_RANK: Record<string, number> = { fail: 0, warn: 1, pass: 2 }
const SEVERITY_RANK: Record<string, number> = { info: 0, low: 1, medium: 2, high: 3, critical: 4 }

export interface CheckChange { id: string; label: string; from: string; to: string }
export interface AuditDiff { improved: CheckChange[]; regressed: CheckChange[] }

export function diffAuditChecks(
  current: { checks?: Array<{ id: string; label: string; status: string }> } | null | undefined,
  previous: { checks?: Array<{ id: string; label: string; status: string }> } | null | undefined,
): AuditDiff | null {
  if (!current?.checks || !previous?.checks) return null
  const before = new Map(previous.checks.map(check => [check.id, check]))
  const improved: CheckChange[] = [], regressed: CheckChange[] = []
  for (const check of current.checks) {
    const old = before.get(check.id)
    if (!old || old.status === check.status) continue
    const a = STATUS_RANK[old.status], b = STATUS_RANK[check.status]
    if (a == null || b == null) continue // skip 狀態不算變好或變壞
    const change = { id: check.id, label: check.label, from: old.status, to: check.status }
    if (b > a) improved.push(change)
    else regressed.push(change)
  }
  return { improved, regressed }
}

interface FindingLike { rule: string; title: string; severity: string; location?: { url?: string; host?: string; param?: string } }
export interface FindingChange { rule: string; title: string; severity: string; from?: string }
export interface FindingDiff { added: FindingChange[]; fixed: FindingChange[]; escalated: FindingChange[]; reduced: FindingChange[] }

/** 以 rule＋位置路徑辨識同一個問題（報告已去敏感，網址只剩 origin＋path）。 */
function identity(finding: FindingLike): string {
  const where = finding.location?.param || finding.location?.url || finding.location?.host || ''
  return `${finding.rule}|${where}`
}

export function diffFindings(current: { findings?: FindingLike[] } | null | undefined, previous: { findings?: FindingLike[] } | null | undefined): FindingDiff | null {
  if (!current?.findings || !previous?.findings) return null
  const before = new Map(previous.findings.map(finding => [identity(finding), finding]))
  const after = new Map(current.findings.map(finding => [identity(finding), finding]))
  const diff: FindingDiff = { added: [], fixed: [], escalated: [], reduced: [] }
  for (const [key, finding] of after) {
    const old = before.get(key)
    const item = { rule: finding.rule, title: finding.title, severity: finding.severity }
    if (!old) diff.added.push(item)
    else if ((SEVERITY_RANK[finding.severity] ?? 0) > (SEVERITY_RANK[old.severity] ?? 0)) diff.escalated.push({ ...item, from: old.severity })
    else if ((SEVERITY_RANK[finding.severity] ?? 0) < (SEVERITY_RANK[old.severity] ?? 0)) diff.reduced.push({ ...item, from: old.severity })
  }
  for (const [key, finding] of before) if (!after.has(key)) diff.fixed.push({ rule: finding.rule, title: finding.title, severity: finding.severity })
  const bySeverity = (a: FindingChange, b: FindingChange) => (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0)
  diff.added.sort(bySeverity); diff.fixed.sort(bySeverity); diff.escalated.sort(bySeverity); diff.reduced.sort(bySeverity)
  return diff
}

export function diffIsEmpty(diff: AuditDiff | FindingDiff | null): boolean {
  if (!diff) return true
  return Object.values(diff).every(list => list.length === 0)
}

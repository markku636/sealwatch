// server/services/security-scan/rules.ts
// 工作區弱點資料庫規則的讀取與 KEV 優先（P7-S3）。
// 舊版：手動掃描與批次掃描完全沒用到工作區規則；排程掃描只讀前 100 筆。

import type { SecurityRule, SecurityScanSeverity } from '../../../shared/types/security-scan'

export const MAX_SCAN_RULES = 2000

const SEVERITY_ORDER: SecurityScanSeverity[] = ['info', 'low', 'medium', 'high', 'critical']
const CVE_PATTERN = /CVE-\d{4}-\d{4,7}/gi

interface RuleRow {
  key: string; source: string; sourceUrl: string; product: string; signature: string; maxVersion: string | null
  severity: string; title: string; detail: string; recommendation: string; refs: unknown; cwe: unknown; active: boolean
}

export function rowToRule(row: RuleRow): SecurityRule {
  return {
    key: row.key, source: row.source as SecurityRule['source'], sourceUrl: row.sourceUrl, product: row.product,
    signature: row.signature, ...(row.maxVersion ? { maxVersion: row.maxVersion } : {}),
    severity: row.severity as SecurityScanSeverity, title: row.title, detail: row.detail, recommendation: row.recommendation,
    refs: Array.isArray(row.refs) ? row.refs as string[] : [], cwe: Array.isArray(row.cwe) ? row.cwe as string[] : [], active: row.active,
  }
}

/** 規則提到的 CVE 編號（key、來源連結、參考連結、標題、說明）。 */
export function cveIdsOf(rule: Pick<SecurityRule, 'key' | 'sourceUrl' | 'refs' | 'title' | 'detail'>): string[] {
  const text = [rule.key, rule.sourceUrl, ...(rule.refs || []), rule.title, rule.detail].join(' ')
  return [...new Set((text.match(CVE_PATTERN) || []).map(id => id.toUpperCase()))]
}

/** CISA KEV 收錄的 CVE：來自 source = CISA KEV 的規則。 */
export function knownExploitedCves(rules: SecurityRule[]): Set<string> {
  const out = new Set<string>()
  for (const rule of rules) if (rule.source === 'CISA KEV') for (const id of cveIdsOf(rule)) out.add(id)
  return out
}

export function isKnownExploited(rule: SecurityRule, kev: Set<string>): boolean {
  return rule.source === 'CISA KEV' || cveIdsOf(rule).some(id => kev.has(id))
}

/** KEV 收錄＝已有實際攻擊，嚴重度至少 high。 */
export function kevSeverity(severity: SecurityScanSeverity): SecurityScanSeverity {
  return SEVERITY_ORDER.indexOf(severity) < SEVERITY_ORDER.indexOf('high') ? 'high' : severity
}

/** 讀取工作區啟用中的規則（上限 MAX_SCAN_RULES）；讀不到時回空陣列，掃描仍照常執行。 */
export async function loadWorkspaceRules(workspaceId: number, db: { securityRule: { findMany: (args: any) => Promise<RuleRow[]> } }): Promise<SecurityRule[]> {
  try {
    const rows = await db.securityRule.findMany({ where: { workspaceId, active: true }, orderBy: { id: 'asc' }, take: MAX_SCAN_RULES })
    return rows.map(rowToRule)
  } catch {
    return []
  }
}

/**
 * 安全掃描發現對照 OWASP Top 10 2021（P7-S10，參考商用掃描器報告的合規對照）。
 *
 * 先用 OWASP 官方各類別的 CWE 清單對（只收本專案規則會出現、以及常見的 CWE）；
 * 對不到時才依發現類別推定（`inferred: true`，報告上要標明是推定）。
 * 出處：https://owasp.org/Top10/ 各類別頁的「List of Mapped CWEs」。
 */
import type { SecurityFinding, SecurityScanSeverity } from './types/security-scan'
import { severityRank } from './security-gate'

export const OWASP_TOP10_2021 = {
  A01: 'Broken Access Control',
  A02: 'Cryptographic Failures',
  A03: 'Injection',
  A04: 'Insecure Design',
  A05: 'Security Misconfiguration',
  A06: 'Vulnerable and Outdated Components',
  A07: 'Identification and Authentication Failures',
  A08: 'Software and Data Integrity Failures',
  A09: 'Security Logging and Monitoring Failures',
  A10: 'Server-Side Request Forgery',
} as const
export type OwaspId = keyof typeof OWASP_TOP10_2021

const CWE_TO_OWASP: Record<string, OwaspId> = {
  // A01
  'CWE-22': 'A01', 'CWE-23': 'A01', 'CWE-200': 'A01', 'CWE-201': 'A01', 'CWE-284': 'A01', 'CWE-285': 'A01', 'CWE-352': 'A01',
  'CWE-538': 'A01', 'CWE-548': 'A01', 'CWE-552': 'A01', 'CWE-601': 'A01', 'CWE-639': 'A01', 'CWE-668': 'A01', 'CWE-1275': 'A01',
  // A02
  'CWE-261': 'A02', 'CWE-310': 'A02', 'CWE-319': 'A02', 'CWE-326': 'A02', 'CWE-327': 'A02', 'CWE-328': 'A02', 'CWE-330': 'A02',
  'CWE-523': 'A02', 'CWE-757': 'A02', 'CWE-916': 'A02',
  // A03
  'CWE-74': 'A03', 'CWE-77': 'A03', 'CWE-95': 'A03', 'CWE-78': 'A03', 'CWE-79': 'A03', 'CWE-89': 'A03', 'CWE-94': 'A03', 'CWE-917': 'A03',
  // A04
  'CWE-209': 'A04', 'CWE-256': 'A04', 'CWE-501': 'A04', 'CWE-522': 'A04',
  // A05
  'CWE-2': 'A05', 'CWE-11': 'A05', 'CWE-16': 'A05', 'CWE-260': 'A05', 'CWE-315': 'A05', 'CWE-520': 'A05', 'CWE-526': 'A05',
  'CWE-537': 'A05', 'CWE-541': 'A05', 'CWE-547': 'A05', 'CWE-611': 'A05', 'CWE-614': 'A05', 'CWE-756': 'A05', 'CWE-776': 'A05',
  'CWE-942': 'A05', 'CWE-1004': 'A05', 'CWE-1032': 'A05', 'CWE-1174': 'A05',
  // A06
  'CWE-937': 'A06', 'CWE-1035': 'A06', 'CWE-1104': 'A06',
  // A07
  'CWE-287': 'A07', 'CWE-295': 'A07', 'CWE-297': 'A07', 'CWE-306': 'A07', 'CWE-384': 'A07', 'CWE-613': 'A07', 'CWE-798': 'A07',
  // A08
  'CWE-345': 'A08', 'CWE-353': 'A08', 'CWE-494': 'A08', 'CWE-502': 'A08', 'CWE-829': 'A08', 'CWE-915': 'A08',
  // A09
  'CWE-117': 'A09', 'CWE-223': 'A09', 'CWE-532': 'A09', 'CWE-778': 'A09',
  // A10
  'CWE-918': 'A10',
}

// 對不到 CWE 時依發現類別推定（標 inferred）
const CATEGORY_FALLBACK: Record<string, OwaspId> = {
  headers: 'A05', cookies: 'A05', redirect: 'A05', dns: 'A05', fingerprint: 'A05',
  tls: 'A02', exposure: 'A01', vulnerabilities: 'A06',
}

export interface OwaspMapping { id: OwaspId; name: string; inferred: boolean }

export function owaspFor(finding: Pick<SecurityFinding, 'cwe' | 'category'>): OwaspMapping | null {
  for (const cwe of finding.cwe || []) {
    const id = CWE_TO_OWASP[cwe.toUpperCase().trim()]
    if (id) return { id, name: OWASP_TOP10_2021[id], inferred: false }
  }
  const fallback = CATEGORY_FALLBACK[finding.category]
  return fallback ? { id: fallback, name: OWASP_TOP10_2021[fallback], inferred: true } : null
}

export interface OwaspSummaryRow { id: OwaspId; name: string; count: number; maxSeverity: SecurityScanSeverity | null; inferredOnly: boolean }

/** 10 個類別都列出（沒有發現的 count=0），報告可以完整呈現「哪些類別沒有問題」。 */
export function owaspSummary(findings: Array<Pick<SecurityFinding, 'cwe' | 'category' | 'severity'>>): OwaspSummaryRow[] {
  const rows = (Object.keys(OWASP_TOP10_2021) as OwaspId[]).map(id => ({ id, name: OWASP_TOP10_2021[id], count: 0, maxSeverity: null as SecurityScanSeverity | null, inferredOnly: true }))
  for (const finding of findings) {
    const mapping = owaspFor(finding)
    if (!mapping) continue
    const row = rows.find(r => r.id === mapping.id)!
    row.count++
    if (!mapping.inferred) row.inferredOnly = false
    if (row.maxSeverity == null || severityRank(finding.severity) > severityRank(row.maxSeverity)) row.maxSeverity = finding.severity
  }
  return rows.map(row => ({ ...row, inferredOnly: row.count > 0 && row.inferredOnly }))
}

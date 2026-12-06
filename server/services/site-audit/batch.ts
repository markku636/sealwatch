import {
  runSiteAudit, AUDIT_CHECK_CATEGORIES, AUDIT_CHECK_REFERENCES,
  type AuditReport, type AuditInput,
} from './audit'

export interface BatchFinding {
  id: string
  label: string
  category: string
  severity: 'fail' | 'warn'
  summary: string
  detail: string[]
  reference?: { label: string; url: string }
}
export interface BatchAuditRow {
  url: string
  status: 'ok' | 'error'
  score: number | null
  grade: string | null
  finalUrl: string | null
  durationMs: number
  /** D5：首位元組時間（毫秒，選填） */
  ttfbMs?: number | null
  failedChecks: string[]
  error: string | null
  /** Non-passing checks, ready to group by severity/category in the UI. Additive only. */
  findings: BatchFinding[]
  /** 分類分數＋問題清單（效能／SEO／安全／最佳實務；選填）。 */
  insights?: import('../../../shared/audit-insights').AuditInsights
}
export interface BatchAuditResult { results: BatchAuditRow[]; passed: number; failed: number; errors: number }

const CONCURRENCY = 3
const MAX_FINDING_DETAILS = 8

export function toFindings(report: AuditReport): BatchFinding[] {
  return report.checks
    .filter(check => check.status === 'fail' || check.status === 'warn')
    .map(check => {
      const reference = AUDIT_CHECK_REFERENCES[check.id]
      return {
        id: check.id,
        label: check.label,
        category: AUDIT_CHECK_CATEGORIES[check.id] || 'Other',
        severity: check.status as BatchFinding['severity'],
        summary: check.summary,
        detail: (check.detail || []).slice(0, MAX_FINDING_DETAILS),
        ...(reference ? { reference } : {}),
      }
    })
}

/** 把單筆報告轉成與批次結果相同形狀的列，供單列重查沿用同一份 UI 與分群邏輯。 */
export function rowFromReport(url: string, report: AuditReport): BatchAuditRow {
  return {
    url, status: 'ok', score: report.score, grade: report.grade,
    finalUrl: report.finalUrl, durationMs: report.durationMs, ttfbMs: report.timing?.ttfb ?? null,
    failedChecks: report.checks.filter(check => check.status === 'fail').map(check => check.id),
    error: null,
    findings: toFindings(report),
    ...(report.insights ? { insights: report.insights } : {}),
  }
}

/** 有界併發；單一 URL 失敗不影響其他筆，也不丟原始順序。 */
export async function runBatchAudit(
  urls: string[],
  keyword: string | undefined,
  audit: (input: AuditInput) => Promise<AuditReport> = runSiteAudit,
  concurrency = CONCURRENCY,
  checks?: AuditInput['checks'],
  expectedStatus?: number,
): Promise<BatchAuditResult> {
  const limit = Math.max(1, Math.min(5, concurrency))
  const rows: BatchAuditRow[] = new Array(urls.length)
  let cursor = 0
  const worker = async (): Promise<void> => {
    while (cursor < urls.length) {
      const index = cursor++
      const url = urls[index]!
      try {
        const report = await audit({ url, ...(keyword ? { keyword } : {}), ...(checks ? { checks } : {}), ...(expectedStatus ? { expectedStatus } : {}) })
        rows[index] = rowFromReport(url, report)
      } catch (error: any) {
        rows[index] = {
          url, status: 'error', score: null, grade: null, finalUrl: null, durationMs: 0,
          failedChecks: [], error: String(error?.message || error).slice(0, 200),
          findings: [],
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, urls.length) }, worker))
  return {
    results: rows,
    passed: rows.filter(row => row.status === 'ok' && row.failedChecks.length === 0).length,
    failed: rows.filter(row => row.status === 'ok' && row.failedChecks.length > 0).length,
    errors: rows.filter(row => row.status === 'error').length,
  }
}

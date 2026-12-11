// 排程版網站健檢：沿用 on-demand audit 引擎，把分數寫成心跳（ping=score），
// 並把去敏感報告寫入既有 visualCheckArtifact（不新增資料表）。
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import type { CheckResult } from '../checker'
import { runSiteAudit, auditChecksSchema, type AuditInput, type AuditReport } from '../../site-audit/audit'
import { workerPrisma } from '../../../utils/worker-prisma'

export const siteAuditConfigSchema = z.object({
  url: z.string().url().max(8192).optional(),
  keyword: z.string().min(1).max(200).optional(),
  minScore: z.number().int().min(0).max(100).default(60),
  checks: auditChecksSchema.optional(),
  expectedStatus: z.number().int().min(100).max(599).optional(),
}).strict()

/** 正規化後比對目的地，避免 `https://a` 與 `https://a/` 被當成兩站。 */
function normalizeCompareUrl(value: string): string {
  try {
    const url = new URL(value)
    url.hash = ''
    return url.href
  } catch { return value }
}

// 內部用寬鬆版解析（urlA 可缺，checker 再 fallback monitor.url）；
// 對外匯出的 schema 仍是 urlA 必填、其餘欄位 strict 拒絕。
const compareConfigBaseSchema = z.object({
  urlA: z.string().url().max(8192).optional(),
  urlB: z.string().url().max(8192),
  minScore: z.number().int().min(0).max(100).default(60),
  checks: auditChecksSchema.optional(),
  keyword: z.string().min(1).max(200).optional(),
  expectedStatus: z.number().int().min(100).max(599).optional(),
  // C8：競品模式。both（預設）＝兩站都達 minScore 才 UP；lead＝只看 Site A：A 達 minScore、
  // 且沒有落後 Site B 超過 leadMargin 分（競品自己分數低不會讓你的監控變紅）。
  mode: z.enum(['both', 'lead']).optional(),
  leadMargin: z.number().int().min(0).max(50).optional(),
}).strict()

export const siteCompareConfigSchema = compareConfigBaseSchema
  .refine(config => !!config.urlA, { path: ['urlA'], message: 'urlA is required' })
  .refine(
    config => !config.urlA || normalizeCompareUrl(config.urlA) !== normalizeCompareUrl(config.urlB),
    { path: ['urlB'], message: 'urlB must not be the same destination as urlA' },
  )

export interface SiteAuditCheckDeps {
  audit: (input: { url: string; keyword?: string }) => Promise<AuditReport>
  saveReport?: (monitorId: number, report: AuditReport) => Promise<void>
}

/** 寫入既有 visualCheckArtifact.metrics 的去敏感 compare 摘要。 */
export interface CompareReportSummary {
  viewportLabel: 'compare-report'
  a: AuditReport
  b: AuditReport
  reportA: AuditReport
  reportB: AuditReport
  scoreA: number
  scoreB: number
  scoreDelta: number
  minScore: number
  differentCheckIds: string[]
  diffCheckIds: string[]
}

export interface SiteCompareCheckDeps extends SiteAuditCheckDeps {
  audit: (input: AuditInput) => Promise<AuditReport>
  saveCompareReport?: (monitorId: number, summary: CompareReportSummary) => Promise<void>
}

const URL_PATTERN = /https?:\/\/[^\s)）"'，,]+/gi

/** Compare 的錯誤訊息可能帶原始 URL；比照 redactAuditReport 只留 origin + pathname。 */
function redactCompareText(value: string): string {
  return value.replace(URL_PATTERN, raw => {
    try { const url = new URL(raw); return `${url.origin}${url.pathname}` } catch { return '[redacted-url]' }
  })
}

/** 報告可含使用者輸入的 URL（可能帶 token）；只保留 origin + pathname。 */
export function redactAuditReport(report: AuditReport): AuditReport {
  const clean = (value: string): string => value.replace(URL_PATTERN, raw => {
    try { const url = new URL(raw); return `${url.origin}${url.pathname}` } catch { return '[redacted-url]' }
  })
  return {
    ...report,
    url: clean(report.url), finalUrl: clean(report.finalUrl),
    checkedAt: report.checkedAt, durationMs: report.durationMs,
    checks: report.checks.map(check => ({
      ...check, summary: clean(check.summary), detail: check.detail?.map(clean),
    })),
    ...(report.redirectChain ? { redirectChain: report.redirectChain.map(clean) } : {}),
    // SEO 摘要的 canonical 也是網址，同樣去掉 query／fragment
    ...(report.seo ? { seo: { ...report.seo, canonical: report.seo.canonical ? clean(report.seo.canonical) : null } } : {}),
    ...(report.insights ? { insights: { ...report.insights, issues: report.insights.issues.map(issue => issue.value ? { ...issue, value: clean(issue.value) } : issue) } } : {}),
  }
}

const MAX_REPORTS = 20
const defaultSaveReport: NonNullable<SiteAuditCheckDeps['saveReport']> = async (monitorId, report) => {
  const where = { monitorId, viewportLabel: 'audit-report' }
  const existing = await workerPrisma.visualCheckArtifact.findMany({
    where, orderBy: [{ checkedAt: 'desc' }, { id: 'desc' }], take: MAX_REPORTS, select: { id: true },
  })
  if (existing.length >= MAX_REPORTS) {
    await workerPrisma.visualCheckArtifact.deleteMany({ where: { ...where, id: { in: existing.slice(MAX_REPORTS - 1).map(row => row.id) } } })
  }
  await workerPrisma.visualCheckArtifact.create({ data: {
    monitorId, viewportLabel: 'audit-report', status: 1, currentImage: null, diffImage: null,
    metrics: redactAuditReport(report) as unknown as Prisma.InputJsonValue,
  } })
}

// Compare 只保留最新一筆：先清掉同 monitor 的舊 compare-report，再寫入新摘要。
const defaultSaveCompareReport: NonNullable<SiteCompareCheckDeps['saveCompareReport']> = async (monitorId, summary) => {
  const where = { monitorId, viewportLabel: 'compare-report' }
  await workerPrisma.visualCheckArtifact.deleteMany({ where })
  await workerPrisma.visualCheckArtifact.create({ data: {
    monitorId, viewportLabel: 'compare-report', status: 1, currentImage: null, diffImage: null,
    metrics: summary as unknown as Prisma.InputJsonValue,
  } })
}

export async function checkSiteAudit(
  monitor: any,
  startTime: number,
  signal?: AbortSignal,
  deps: SiteAuditCheckDeps = { audit: runSiteAudit, saveReport: defaultSaveReport },
): Promise<CheckResult> {
  let config: z.infer<typeof siteAuditConfigSchema>
  try { config = siteAuditConfigSchema.parse(typeof monitor.body === 'string' ? JSON.parse(monitor.body) : monitor.body || {}) }
  catch { return { status: 0, ping: Date.now() - startTime, code: 'CONFIG_ERROR', msg: 'Invalid site-audit configuration' } }
  const target = config.url || monitor.url
  if (!target) return { status: 0, ping: Date.now() - startTime, code: 'CONFIG_ERROR', msg: 'URL is required for site-audit monitors' }
  if (signal?.aborted) return { status: 0, ping: Date.now() - startTime, code: 'ABORTED', msg: 'Check aborted' }

  try {
    const report = await deps.audit({ url: target, ...(config.keyword ? { keyword: config.keyword } : {}), ...(config.checks ? { checks: config.checks } : {}), ...(config.expectedStatus ? { expectedStatus: config.expectedStatus } : {}) })
    if (signal?.aborted) return { status: 0, ping: Date.now() - startTime, code: 'ABORTED', msg: 'Check aborted' }
    // 報告保存失敗不影響判定，但要記 log 並在心跳訊息註明（否則畫面只會一直沒有報告）
    let saveNote = ''
    if (!monitor.includeTrialResponse && monitor.id && deps.saveReport) {
      try { await deps.saveReport(monitor.id, report) } catch (error) {
        console.warn('[site-audit] report save failed', { monitorId: monitor.id, error })
        saveNote = ' · report not saved'
      }
    }
    const up = report.score >= config.minScore
    const failures = report.checks.filter(check => check.status === 'fail').map(check => check.id)
    return {
      status: up ? 1 : 0,
      // ping 在 site-audit 代表分數（0–100），不是毫秒。
      ping: report.score,
      code: up ? 'AUDIT_OK' : 'AUDIT_LOW',
      msg: `Audit ${report.score}/100 (${report.grade})${failures.length ? ` · fail: ${failures.join(',')}` : ''}${saveNote}`,
    }
  } catch (error: any) {
    return { status: 0, ping: Date.now() - startTime, code: 'AUDIT_ERROR', msg: String(error?.message || error).slice(0, 200) }
  }
}

/**
 * 排程版兩站比較：依序跑兩次 site-audit（A→B，共用 SSRF/public-destination 防護），
 * 兩站都達 minScore 才算 UP；ping 存兩站較低分（0–100，與 site-audit 一致）。
 * 內容差異只記錄在去敏感摘要，不影響判定；trial 不寫 DB，保存失敗也不影響判定。
 */
export async function checkSiteCompare(
  monitor: any,
  startTime: number,
  signal?: AbortSignal,
  deps: SiteCompareCheckDeps = { audit: runSiteAudit, saveCompareReport: defaultSaveCompareReport },
): Promise<CheckResult> {
  const aborted = (): CheckResult => ({ status: 0, ping: Date.now() - startTime, code: 'ABORTED', msg: 'Check aborted' })
  const failed = (code: string, msg: string): CheckResult => ({ status: 0, ping: Date.now() - startTime, code, msg })

  let config: z.infer<typeof compareConfigBaseSchema>
  try { config = compareConfigBaseSchema.parse(typeof monitor.body === 'string' ? JSON.parse(monitor.body) : monitor.body || {}) }
  catch { return failed('COMPARE_CONFIG', 'Invalid site-compare configuration') }

  // urlA 優先用 body 設定，沒有才退回 monitor.url；兩站都必須是有效 URL 且不能指向同一目的地。
  const urlA = config.urlA || monitor.url
  const urlB = config.urlB
  const validUrl = z.string().url().max(8192)
  if (!urlA || !urlB || !validUrl.safeParse(urlA).success || !validUrl.safeParse(urlB).success) {
    return failed('COMPARE_CONFIG', 'Two valid URLs are required for site-compare monitors')
  }
  if (normalizeCompareUrl(urlA) === normalizeCompareUrl(urlB)) {
    return failed('COMPARE_CONFIG', 'urlA and urlB must not be the same destination')
  }
  if (signal?.aborted) return aborted()

  const shared = {
    ...(config.keyword ? { keyword: config.keyword } : {}),
    ...(config.checks ? { checks: config.checks } : {}),
    ...(config.expectedStatus ? { expectedStatus: config.expectedStatus } : {}),
  }

  try {
    if (signal?.aborted) return aborted() // 第一次 audit 前
    const a = await deps.audit({ url: urlA, ...shared })
    if (signal?.aborted) return aborted() // 第一次 audit 後 / 第二次 audit 前
    const b = await deps.audit({ url: urlB, ...shared })
    if (signal?.aborted) return aborted() // 第二次 audit 後

    const minScore = config.minScore
    const scoreA = Math.max(0, Math.min(100, a.score))
    const scoreB = Math.max(0, Math.min(100, b.score))
    const scoreDelta = Math.abs(scoreA - scoreB)
    const lead = config.mode === 'lead'
    const margin = config.leadMargin ?? 0
    const behind = lead && scoreA + margin < scoreB
    const up = lead ? scoreA >= minScore && !behind : scoreA >= minScore && scoreB >= minScore
    const code = up ? 'COMPARE_OK' : behind && scoreA >= minScore ? 'COMPARE_BEHIND' : 'COMPARE_LOW'

    // msg 只放分數與差值，不放任何可能帶 query/token 的 URL。
    const msg = `Compare A ${scoreA}/B ${scoreB} · Δ${scoreDelta} (min ${minScore})${lead ? ` · lead mode${margin ? ` ±${margin}` : ''}${scoreA < scoreB ? ` · behind by ${scoreB - scoreA}` : ''}` : ''}`

    let compareSaveNote = ''
    if (!monitor.includeTrialResponse && monitor.id && deps.saveCompareReport) {
      const aChecks = new Map(a.checks.map(check => [check.id, check.status]))
      const bChecks = new Map(b.checks.map(check => [check.id, check.status]))
      const differentCheckIds = [...new Set([...aChecks.keys(), ...bChecks.keys()])]
        .filter(id => aChecks.get(id) !== bChecks.get(id))
      const redA = redactAuditReport(a)
      const redB = redactAuditReport(b)
      const summary: CompareReportSummary = {
        viewportLabel: 'compare-report', a: redA, b: redB, reportA: redA, reportB: redB,
        scoreA, scoreB, scoreDelta, minScore, differentCheckIds, diffCheckIds: differentCheckIds,
      }
      try { await deps.saveCompareReport(monitor.id, summary) } catch (error) {
        console.warn('[site-compare] report save failed', { monitorId: monitor.id, error })
        compareSaveNote = ' · report not saved'
      }
    }

    // lead 模式的 ping 存自己的分數（趨勢圖看的是自己）；both 模式存兩站較低分
    return { status: up ? 1 : 0, ping: lead ? scoreA : Math.min(scoreA, scoreB), code, msg: `${msg}${compareSaveNote}` }
  } catch (error: any) {
    return failed('COMPARE_ERROR', `Compare failed: ${redactCompareText(String(error?.message || error)).slice(0, 200)}`)
  }
}

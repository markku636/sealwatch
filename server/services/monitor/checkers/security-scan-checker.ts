// 排程版弱點檢查：分數寫進心跳（ping=score），去敏感報告寫入既有 visualCheckArtifact，
// 不發額外通知（沿用既有 DOWN／UP 通知）。S2：每份報告與 security_finding_states 對帳（生命週期＋分流）。
// 排程永遠用 passive：active_light 需要擁有權 token 與即得驗證，不適合沒有人員在場的背景工作。
import { z } from 'zod'
import { loadWorkspaceRules } from '../../security-scan/rules'
import { Prisma } from '@prisma/client'
import type { CheckResult } from '../checker'
import { runSecurityScan } from '../../security-scan/scan'
import type { SecurityCertificateInfo, SecurityScanReport, SecurityRule } from '../../../../shared/types/security-scan'
import { SECURITY_SCAN_CATEGORIES, SECURITY_SCAN_SEVERITIES } from '../../../../shared/types/security-scan'
import { evaluateGate } from '../../../../shared/security-gate'
import { diffFindings } from '../../../../utils/report-diff'
import { workerPrisma } from '../../../utils/worker-prisma'
import { loadTriagedKeys, stateKey, syncFindingStates } from '../../security-scan/finding-lifecycle'
import { loadTlsExpiryDays } from '../../../utils/tls-expiry-settings'

const categorySchema = z.object(Object.fromEntries(
  SECURITY_SCAN_CATEGORIES.map(id => [id, z.boolean().optional()]),
) as Record<typeof SECURITY_SCAN_CATEGORIES[number], z.ZodOptional<z.ZodBoolean>>).strict()

export const securityScanConfigSchema = z.object({
  url: z.string().url().max(8192).optional(),
  minScore: z.number().int().min(0).max(100).default(60),
  categories: categorySchema.optional(),
  // P7-S2／S7：嚴重度門檻與已接受風險。設了 failOn，就只有「門檻以上、未列在 ignoreRules」的發現會讓監控 DOWN
  // （分數門檻 minScore 仍同時生效）。用法同手動掃描 API 的 CI 閘門。
  failOn: z.enum(SECURITY_SCAN_SEVERITIES).optional(),
  ignoreRules: z.array(z.string().trim().min(1).max(200)).max(200).optional(),
  // P7-S11：出現「上一份報告沒有」的 high／critical 發現（或既有發現升級到這個等級）就 DOWN，即使分數還過門檻。
  // 預設關閉，不改變既有監控；第一份報告只當基準。
  alertOnNew: z.boolean().optional(),
  // 排程也可同網域爬蟲（最多 10 頁，比手動掃描的 25 頁低，避免每天對目標站送太多請求）
  crawl: z.object({ maxPages: z.number().int().min(2).max(10) }).strict().optional(),
}).strict()

export interface SecurityScanCheckDeps {
  scan: (input: { url: string; categories?: Record<string, boolean | undefined>; crawl?: { maxPages: number } }, options?: { rules?: SecurityRule[]; tlsExpiryDays?: number[] }) => Promise<SecurityScanReport>
  saveReport?: (monitorId: number, report: SecurityScanReport) => Promise<void>
  /** 上一份已保存的報告（比對新發現用）；沒有就 null。 */
  loadPrevious?: (monitorId: number) => Promise<Pick<SecurityScanReport, 'findings'> | null>
  /** S2：仍有效的分流 key（接受風險／誤報）。 */
  loadTriaged?: (monitorId: number) => Promise<Set<string>>
  /** S2：報告與發現生命週期對帳。 */
  syncFindings?: (monitor: { id: number; workspaceId: number; environmentId: number }, report: SecurityScanReport) => Promise<unknown>
  /** I6：憑證到期門檻（監控自己的 tlsExpiryDays 優先，否則全域設定）；沒注入就用預設。 */
  loadExpiryDays?: (monitor: { tlsExpiryDays?: unknown }) => Promise<number[]>
}

/** I6：排程掃描把伺服器憑證交給 completeMonitorRun，經既有的 projectTLSCache 寫進 monitors.tls_info（也觸發既有的到期通知）。 */
export interface SecurityScanCheckResult extends CheckResult {
  tlsInfo?: SecurityCertificateInfo
}

const URL_PATTERN = /https?:\/\/[^\s)）"'，,]+/gi

/** 報告可能含使用者輸入的 URL（query/fragment 可能有 token）；只留 origin + pathname。 */
export function redactSecurityReport(report: SecurityScanReport): SecurityScanReport {
  const clean = (value: string): string => value.replace(URL_PATTERN, raw => {
    try { const url = new URL(raw); return `${url.origin}${url.pathname}` } catch { return '[redacted-url]' }
  })
  return {
    ...report,
    url: clean(report.url), finalUrl: clean(report.finalUrl),
    findings: report.findings.map(finding => ({
      ...finding,
      detail: clean(finding.detail),
      location: {
        ...(finding.location.url ? { url: clean(finding.location.url) } : {}),
        ...(finding.location.host ? { host: clean(finding.location.host) } : {}),
        ...(finding.location.param ? { param: clean(finding.location.param) } : {}),
      },
    })),
    warnings: report.warnings.map(clean),
    fingerprint: { ...report.fingerprint, finalUrl: clean(report.fingerprint.finalUrl), title: report.fingerprint.title ? clean(report.fingerprint.title) : null },
  }
}

const MAX_REPORTS = 20
const defaultSaveReport: NonNullable<SecurityScanCheckDeps['saveReport']> = async (monitorId, report) => {
  const where = { monitorId, viewportLabel: 'security-report' }
  const existing = await workerPrisma.visualCheckArtifact.findMany({
    where, orderBy: [{ checkedAt: 'desc' }, { id: 'desc' }], take: MAX_REPORTS, select: { id: true },
  })
  if (existing.length >= MAX_REPORTS) {
    await workerPrisma.visualCheckArtifact.deleteMany({ where: { ...where, id: { in: existing.slice(MAX_REPORTS - 1).map(row => row.id) } } })
  }
  await workerPrisma.visualCheckArtifact.create({ data: {
    monitorId, viewportLabel: 'security-report', status: 1, currentImage: null, diffImage: null,
    metrics: redactSecurityReport(report) as unknown as Prisma.InputJsonValue,
  } })
}

const defaultLoadPrevious: NonNullable<SecurityScanCheckDeps['loadPrevious']> = async monitorId => {
  const row = await workerPrisma.visualCheckArtifact.findFirst({
    where: { monitorId, viewportLabel: 'security-report' }, orderBy: [{ checkedAt: 'desc' }, { id: 'desc' }], select: { metrics: true },
  })
  const metrics = row?.metrics as unknown as SecurityScanReport | undefined
  return metrics && Array.isArray(metrics.findings) ? metrics : null
}

const SEVERE = new Set(['high', 'critical'])

export async function checkSecurityScan(
  monitor: any,
  startTime: number,
  signal?: AbortSignal,
  deps: SecurityScanCheckDeps = {
    scan: (input, options) => runSecurityScan(input, options || {}), saveReport: defaultSaveReport, loadPrevious: defaultLoadPrevious,
    loadTriaged: monitorId => loadTriagedKeys(workerPrisma, monitorId),
    syncFindings: (monitor, report) => syncFindingStates(workerPrisma, monitor, report),
    loadExpiryDays: monitor => loadTlsExpiryDays(workerPrisma as any, monitor.tlsExpiryDays),
  },
): Promise<SecurityScanCheckResult> {
  let config: z.infer<typeof securityScanConfigSchema>
  try { config = securityScanConfigSchema.parse(typeof monitor.body === 'string' ? JSON.parse(monitor.body) : monitor.body || {}) }
  catch { return { status: 0, ping: Date.now() - startTime, code: 'CONFIG_ERROR', msg: 'Invalid security-scan configuration' } }
  const target = config.url || monitor.url
  if (!target) return { status: 0, ping: Date.now() - startTime, code: 'CONFIG_ERROR', msg: 'URL is required for security-scan monitors' }
  if (signal?.aborted) return { status: 0, ping: Date.now() - startTime, code: 'ABORTED', msg: 'Check aborted' }

  try {
    // P7-S3：讀全部啟用規則（舊版只取前 100 筆）
    const rules: SecurityRule[] = await loadWorkspaceRules(monitor.workspaceId, workerPrisma as any)
    let tlsExpiryDays: number[] | undefined
    if (deps.loadExpiryDays) { try { tlsExpiryDays = await deps.loadExpiryDays(monitor) } catch { /* 讀不到就用預設門檻 */ } }
    const report = await deps.scan({ url: target, ...(config.categories ? { categories: config.categories } : {}), ...(config.crawl ? { crawl: config.crawl } : {}) }, { rules, ...(tlsExpiryDays ? { tlsExpiryDays } : {}) })
    if (signal?.aborted) return { status: 0, ping: Date.now() - startTime, code: 'ABORTED', msg: 'Check aborted' }
    const scheduled = !monitor.includeTrialResponse && !!monitor.id
    let triaged = new Set<string>()
    if (scheduled && deps.loadTriaged) { try { triaged = await deps.loadTriaged(monitor.id) } catch { /* 讀不到分流就當沒有 */ } }
    const triagedKeys = triaged.size ? report.findings.filter(finding => triaged.has(stateKey(finding))).map(finding => finding.key) : []
    const triagedSet = new Set(triagedKeys)
    // 先讀上一份再保存這一份（保存後最新一筆就是自己了）
    let newSevere: Array<{ rule: string; title: string; severity: string }> = []
    if (config.alertOnNew && monitor.id && deps.loadPrevious) {
      try {
        const previous = await deps.loadPrevious(monitor.id)
        const diff = previous ? diffFindings({ findings: report.findings.filter(finding => !triagedSet.has(finding.key)) }, previous) : null
        const ignoredRules = new Set(config.ignoreRules || [])
        newSevere = diff ? [...diff.added, ...diff.escalated].filter(item => SEVERE.has(item.severity) && !ignoredRules.has(item.rule)) : []
      } catch { newSevere = [] /* 讀不到上一份就不判斷新發現 */ }
    }
    if (!monitor.includeTrialResponse && monitor.id && deps.saveReport) {
      try { await deps.saveReport(monitor.id, report) } catch { /* 報告保存失敗不影響判定 */ }
    }
    if (scheduled && deps.syncFindings && monitor.workspaceId && monitor.environmentId) {
      try { await deps.syncFindings({ id: monitor.id, workspaceId: monitor.workspaceId, environmentId: monitor.environmentId }, report) } catch { /* 生命週期對帳失敗不影響判定 */ }
    }
    const scoreOk = report.score >= config.minScore
    const gate = config.failOn ? evaluateGate(report.findings, { failOn: config.failOn, ignoreRules: config.ignoreRules, ignoreKeys: triagedKeys }) : null
    const up = scoreOk && (!gate || gate.passed) && newSevere.length === 0
    const ignored = new Set(config.ignoreRules || [])
    // 訊息裡的「top」挑沒被接受的發現，否則已接受的風險會一直佔住最顯眼的位置
    const top = report.findings.find(finding => !ignored.has(finding.rule) && !triagedSet.has(finding.key)) || report.findings[0]
    const blocking = gate && !gate.passed ? ` · ${gate.blockingKeys.length} blocking ≥ ${gate.failOn}` : ''
    return {
      status: up ? 1 : 0,
      // ping 在 security-scan 代表分數（0–100），不是毫秒。
      ping: report.score,
      code: up ? 'SCAN_OK' : !scoreOk ? 'SCAN_LOW' : gate && !gate.passed ? 'SCAN_BLOCKING_FINDINGS' : 'SCAN_NEW_SEVERE',
      ...(scheduled && report.certificate ? { tlsInfo: report.certificate } : {}),
      msg: `Scan ${report.score}/100 (${report.grade}) · ${report.riskLevel} · ${report.findings.length} findings${blocking}${newSevere.length ? ` · new ${newSevere[0]!.severity}: ${newSevere[0]!.title}${newSevere.length > 1 ? ` +${newSevere.length - 1}` : ''}` : ''}${gate?.ignored ? ` · ${gate.ignored} accepted` : ''}${top ? ` · top: ${top.title}` : ''}`,
    }
  } catch (error: any) {
    return { status: 0, ping: Date.now() - startTime, code: 'SCAN_ERROR', msg: String(error?.message || error).slice(0, 200) }
  }
}

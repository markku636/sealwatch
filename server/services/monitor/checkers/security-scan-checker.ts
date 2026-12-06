// 排程版弱點檢查：分數寫進心跳（ping=score），去敏感報告寫入既有 visualCheckArtifact，
// 不新增資料表、不發額外通知（沿用既有 DOWN／UP 通知）。
// 排程永遠用 passive：active_light 需要擁有權 token 與即得驗證，不適合沒有人員在場的背景工作。
import { z } from 'zod'
import { loadWorkspaceRules } from '../../security-scan/rules'
import { Prisma } from '@prisma/client'
import type { CheckResult } from '../checker'
import { runSecurityScan } from '../../security-scan/scan'
import type { SecurityScanReport, SecurityRule } from '../../../../shared/types/security-scan'
import { SECURITY_SCAN_CATEGORIES, SECURITY_SCAN_SEVERITIES } from '../../../../shared/types/security-scan'
import { evaluateGate } from '../../../../shared/security-gate'
import { workerPrisma } from '../../../utils/worker-prisma'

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
}).strict()

export interface SecurityScanCheckDeps {
  scan: (input: { url: string; categories?: Record<string, boolean | undefined> }, options?: { rules?: SecurityRule[] }) => Promise<SecurityScanReport>
  saveReport?: (monitorId: number, report: SecurityScanReport) => Promise<void>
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

export async function checkSecurityScan(
  monitor: any,
  startTime: number,
  signal?: AbortSignal,
  deps: SecurityScanCheckDeps = { scan: (input, options) => runSecurityScan(input, options || {}), saveReport: defaultSaveReport },
): Promise<CheckResult> {
  let config: z.infer<typeof securityScanConfigSchema>
  try { config = securityScanConfigSchema.parse(typeof monitor.body === 'string' ? JSON.parse(monitor.body) : monitor.body || {}) }
  catch { return { status: 0, ping: Date.now() - startTime, code: 'CONFIG_ERROR', msg: 'Invalid security-scan configuration' } }
  const target = config.url || monitor.url
  if (!target) return { status: 0, ping: Date.now() - startTime, code: 'CONFIG_ERROR', msg: 'URL is required for security-scan monitors' }
  if (signal?.aborted) return { status: 0, ping: Date.now() - startTime, code: 'ABORTED', msg: 'Check aborted' }

  try {
    // P7-S3：讀全部啟用規則（舊版只取前 100 筆）
    const rules: SecurityRule[] = await loadWorkspaceRules(monitor.workspaceId, workerPrisma as any)
    const report = await deps.scan({ url: target, ...(config.categories ? { categories: config.categories } : {}) }, { rules })
    if (signal?.aborted) return { status: 0, ping: Date.now() - startTime, code: 'ABORTED', msg: 'Check aborted' }
    if (!monitor.includeTrialResponse && monitor.id && deps.saveReport) {
      try { await deps.saveReport(monitor.id, report) } catch { /* 報告保存失敗不影響判定 */ }
    }
    const scoreOk = report.score >= config.minScore
    const gate = config.failOn ? evaluateGate(report.findings, { failOn: config.failOn, ignoreRules: config.ignoreRules }) : null
    const up = scoreOk && (!gate || gate.passed)
    const ignored = new Set(config.ignoreRules || [])
    // 訊息裡的「top」挑沒被接受的發現，否則已接受的風險會一直佔住最顯眼的位置
    const top = report.findings.find(finding => !ignored.has(finding.rule)) || report.findings[0]
    const blocking = gate && !gate.passed ? ` · ${gate.blockingKeys.length} blocking ≥ ${gate.failOn}` : ''
    return {
      status: up ? 1 : 0,
      // ping 在 security-scan 代表分數（0–100），不是毫秒。
      ping: report.score,
      code: up ? 'SCAN_OK' : !scoreOk ? 'SCAN_LOW' : 'SCAN_BLOCKING_FINDINGS',
      msg: `Scan ${report.score}/100 (${report.grade}) · ${report.riskLevel} · ${report.findings.length} findings${blocking}${gate?.ignored ? ` · ${gate.ignored} accepted` : ''}${top ? ` · top: ${top.title}` : ''}`,
    }
  } catch (error: any) {
    return { status: 0, ping: Date.now() - startTime, code: 'SCAN_ERROR', msg: String(error?.message || error).slice(0, 200) }
  }
}

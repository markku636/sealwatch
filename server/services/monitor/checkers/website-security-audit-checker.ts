// Website Security audit（2026-12-08 使用者要求把 Website audit 與 Security scan 合成一個監控類型）：
// 同一個網址依序跑網站健檢（效能／SEO／TLS／標頭…）與被動安全掃描，兩邊都達標才算 UP。
// 兩個引擎、報告保存（audit-report／security-report）與發現生命週期都沿用原本的 checker，這裡只負責設定拆分與結果合併。
import { z } from 'zod'
import type { CheckResult } from '../checker'
import { checkSiteAudit, siteAuditConfigSchema } from './site-audit-checker'
import { checkSecurityScan, securityScanConfigSchema } from './security-scan-checker'

export const WEBSITE_SECURITY_AUDIT_TYPE = 'website-security-audit'

const auditPartSchema = siteAuditConfigSchema.omit({ url: true }).extend({ enabled: z.boolean().optional() }).strict()
const securityPartSchema = securityScanConfigSchema.omit({ url: true }).extend({ enabled: z.boolean().optional() }).strict()

export const websiteSecurityAuditConfigSchema = z.object({
  url: z.string().url().max(8192).optional(),
  /** 網站健檢設定；`enabled: false` 只跑安全掃描 */
  audit: auditPartSchema.optional(),
  /** 被動安全掃描設定；`enabled: false` 只跑網站健檢 */
  security: securityPartSchema.optional(),
}).strict().refine(config => config.audit?.enabled !== false || config.security?.enabled !== false, {
  message: 'Enable the website audit, the security scan, or both',
})

export type WebsiteSecurityAuditConfig = z.infer<typeof websiteSecurityAuditConfigSchema>

type PartChecker = (monitor: any, startTime: number, signal?: AbortSignal) => Promise<CheckResult>
export interface WebsiteSecurityAuditDeps {
  audit?: PartChecker
  security?: PartChecker
}

/** 這些 code 代表沒有拿到分數（ping 是經過的毫秒，不是 0–100 分） */
const NO_SCORE = /_ERROR$|^ABORTED$|^CONFIG_ERROR$/

function parseBody(body: unknown): unknown {
  if (typeof body === 'string') return body.trim() ? JSON.parse(body) : {}
  return body || {}
}

/**
 * 舊的兩個類型（API、匯入、監控即程式碼仍可能送來）轉成合併後的類型與設定；其他類型原樣傳回。
 * 舊設定整份搬到對應的一半，另一半關閉，行為與原本相同。
 */
export function toWebsiteSecurityAudit<T extends { type?: string | null; body?: string | null }>(monitor: T): T {
  if (monitor.type !== 'site-audit' && monitor.type !== 'security-scan') return monitor
  let config: Record<string, unknown> = {}
  try { const parsed = parseBody(monitor.body); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) config = parsed as Record<string, unknown> } catch { /* 壞掉的 JSON 交給 checker 回 CONFIG_ERROR */ }
  const { url, ...rest } = config
  const next = monitor.type === 'site-audit'
    ? { ...(url ? { url } : {}), audit: rest, security: { enabled: false } }
    : { ...(url ? { url } : {}), audit: { enabled: false }, security: rest }
  return { ...monitor, type: WEBSITE_SECURITY_AUDIT_TYPE, body: JSON.stringify(next) }
}

export async function checkWebsiteSecurityAudit(
  monitor: any,
  startTime: number,
  signal?: AbortSignal,
  deps: WebsiteSecurityAuditDeps = {},
): Promise<CheckResult & { tlsInfo?: unknown }> {
  let config: WebsiteSecurityAuditConfig
  try { config = websiteSecurityAuditConfigSchema.parse(parseBody(monitor.body)) }
  catch { return { status: 0, ping: Date.now() - startTime, code: 'CONFIG_ERROR', msg: 'Invalid Website Security audit configuration' } }
  const url = config.url || monitor.url
  if (!url) return { status: 0, ping: Date.now() - startTime, code: 'CONFIG_ERROR', msg: 'URL is required for Website Security audit monitors' }

  const parts: Array<{ kind: 'audit' | 'security'; result: CheckResult }> = []
  if (config.audit?.enabled !== false) {
    const { enabled: _enabled, ...audit } = config.audit || {}
    parts.push({ kind: 'audit', result: await (deps.audit || checkSiteAudit)({ ...monitor, url, body: { url, ...audit } }, startTime, signal) })
  }
  if (signal?.aborted) return { status: 0, ping: Date.now() - startTime, code: 'ABORTED', msg: 'Check aborted' }
  if (config.security?.enabled !== false) {
    const { enabled: _enabled, ...security } = config.security || {}
    parts.push({ kind: 'security', result: await (deps.security || checkSecurityScan)({ ...monitor, url, body: { url, ...security } }, Date.now(), signal) })
  }

  const up = parts.every(part => part.result.status === 1)
  const failed = parts.find(part => part.result.status !== 1)
  // ping 存兩邊較低的分數（0–100，與原本兩個類型一致）；任一邊沒拿到分數就記 0
  const scores = parts.map(part => NO_SCORE.test(String(part.result.code || '')) ? 0 : Number(part.result.ping) || 0)
  // I6：安全掃描拿到的伺服器憑證往上傳，completeMonitorRun 會寫進 monitors.tls_info（憑證總覽、到期通知）
  const tlsInfo = (parts.find(part => part.kind === 'security')?.result as { tlsInfo?: unknown } | undefined)?.tlsInfo
  return {
    status: up ? 1 : 0,
    ping: scores.length ? Math.min(...scores) : 0,
    code: up ? 'WSA_OK' : String(failed?.result.code || 'WSA_FAILED'),
    msg: parts.map(part => part.result.msg).filter(Boolean).join(' | ').slice(0, 1000),
    ...(tlsInfo ? { tlsInfo } : {}),
  }
}

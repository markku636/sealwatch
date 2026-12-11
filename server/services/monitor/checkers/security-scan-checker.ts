// 排程版弱點檢查：分數寫進心跳（ping=score），去敏感報告寫入既有 visualCheckArtifact，
// 不發額外通知（沿用既有 DOWN／UP 通知）。S2：每份報告與 security_finding_states 對帳（生命週期＋分流）。
// 排程預設 passive。I5：使用者在監控勾選 exposure.enabled 時，若該 host 用「已儲存」的驗證 token 通過擁有權驗證，
// 才升成 active_light（只跑 exposure 的 HEAD 探測、不跑模板），每個監控每 24 小時最多探測一次；未驗證完全不送 HEAD。
import { z } from 'zod'
import { loadWorkspaceRules } from '../../security-scan/rules'
import { Prisma } from '@prisma/client'
import type { CheckResult } from '../checker'
import { runSecurityScan, scoreFindings, SEVERITY_RANK } from '../../security-scan/scan'
import { settingTokenStore, verifyStoredOwnership, type StoredOwnershipStatus } from '../../security-scan/verify'
import type { SecurityCertificateInfo, SecurityFinding, SecurityScanProfile, SecurityScanReport, SecurityRule } from '../../../../shared/types/security-scan'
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
  // I5：敏感路徑探測（/.env、/.git/config…，HEAD、固定清單、不看內容）。預設關；只對用已儲存 token 驗證過擁有權的
  // host 執行，每 24 小時最多一次、每次最多 maxProbes 個（預設 6）。
  exposure: z.object({ enabled: z.boolean(), maxProbes: z.number().int().min(0).max(6).optional() }).strict().optional(),
}).strict()

/** I5：同一個監控兩次路徑探測至少間隔 24 小時。 */
export const EXPOSURE_PROBE_INTERVAL_MS = 24 * 60 * 60 * 1000
export const DEFAULT_EXPOSURE_PROBES = 6

interface ScanInput {
  url: string
  categories?: Record<string, boolean | undefined>
  crawl?: { maxPages: number }
  profile?: SecurityScanProfile
  maxProbes?: number
}
interface ScanOptions {
  rules?: SecurityRule[]
  tlsExpiryDays?: number[]
  verifyOwnership?: () => Promise<boolean>
}

export interface SecurityScanCheckDeps {
  scan: (input: ScanInput, options?: ScanOptions) => Promise<SecurityScanReport>
  saveReport?: (monitorId: number, report: SecurityScanReport) => Promise<void>
  /** 上一份已保存的報告（比對新發現用）；沒有就 null。 */
  loadPrevious?: (monitorId: number) => Promise<Pick<SecurityScanReport, 'findings'> | null>
  /** S2：仍有效的分流 key（接受風險／誤報）。 */
  loadTriaged?: (monitorId: number) => Promise<Set<string>>
  /** S2：報告與發現生命週期對帳。 */
  syncFindings?: (monitor: { id: number; workspaceId: number; environmentId: number }, report: SecurityScanReport) => Promise<unknown>
  /** I6：憑證到期門檻（監控自己的 tlsExpiryDays 優先，否則全域設定）；沒注入就用預設。 */
  loadExpiryDays?: (monitor: { tlsExpiryDays?: unknown }) => Promise<number[]>
  /** I5：用 Setting 裡已儲存的 token 驗證擁有權（不收使用者輸入）；沒注入就當作未驗證、不送任何探測。 */
  verifyStoredOwnership?: (workspaceId: number, url: string) => Promise<StoredOwnershipStatus>
  /** I5：最近一份「有做過路徑探測」的報告：探測時間與當時的 exposure 發現。 */
  loadLastProbe?: (monitorId: number) => Promise<{ probedAt: string; findings: SecurityFinding[] } | null>
  now?: () => number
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

const defaultLoadLastProbe: NonNullable<SecurityScanCheckDeps['loadLastProbe']> = async monitorId => {
  const rows = await workerPrisma.$queryRaw<Array<{ probed_at: string | null; findings: unknown }>>(Prisma.sql`
    SELECT metrics->'limits'->>'probedAt' AS probed_at, metrics->'findings' AS findings
    FROM visual_check_artifacts
    WHERE monitor_id = ${monitorId} AND viewport_label = 'security-report' AND metrics->'limits'->>'probedAt' IS NOT NULL
    ORDER BY checked_at DESC, id DESC LIMIT 1`)
  const row = rows[0]
  if (!row?.probed_at || !Number.isFinite(Date.parse(row.probed_at))) return null
  return { probedAt: row.probed_at, findings: Array.isArray(row.findings) ? row.findings as SecurityFinding[] : [] }
}

const workerTokenStore = settingTokenStore(workerPrisma as any)

const OWNERSHIP_NOTES: Record<Exclude<StoredOwnershipStatus, 'verified'>, { warning: string; msg: string }> = {
  'no-token': { warning: 'OWNERSHIP_UNVERIFIED: 這個網站沒有已儲存的擁有權驗證碼，略過路徑探測', msg: 'ownership not verified, path probes skipped' },
  unverified: { warning: 'OWNERSHIP_UNVERIFIED: 擁有權驗證未通過（DNS TXT 與驗證檔都不符），略過路徑探測', msg: 'ownership not verified, path probes skipped' },
  expired: { warning: 'OWNERSHIP_EXPIRED: 擁有權驗證已超過 90 天，改回被動掃描；請到安全掃描頁重新取得驗證碼', msg: 'ownership verification expired, path probes skipped' },
}

/** I5：24 小時內已探測過：沿用上次的 exposure 發現（避免發現在兩次探測之間被當成「已解決」），重新計分。 */
function withCarriedExposure(report: SecurityScanReport, last: { probedAt: string; findings: SecurityFinding[] }): SecurityScanReport {
  const carried = last.findings.filter(finding => finding && finding.category === 'exposure' && typeof finding.key === 'string' && SEVERITY_RANK[finding.severity] !== undefined)
  const keys = new Set(report.findings.map(finding => finding.key))
  const findings = [...report.findings, ...carried.filter(finding => !keys.has(finding.key))]
    .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || a.key.localeCompare(b.key))
  return {
    ...report, ...scoreFindings(findings), findings,
    limits: { ...report.limits, probedAt: last.probedAt },
    warnings: [...report.warnings.filter(warning => !warning.startsWith('EXPOSURE_SKIPPED')), `EXPOSURE_CARRIED: 沿用 ${last.probedAt} 的路徑探測結果（每 24 小時最多探測一次）`],
  }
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
    verifyStoredOwnership: (workspaceId, url) => verifyStoredOwnership(workspaceId, url, { store: workerTokenStore }),
    loadLastProbe: defaultLoadLastProbe,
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
    const scheduled = !monitor.includeTrialResponse && !!monitor.id
    // I5：決定這次要不要做路徑探測（只有使用者勾選、排程、該類別沒關掉時才考慮）
    let ownership: StoredOwnershipStatus | null = null
    let carry: { probedAt: string; findings: SecurityFinding[] } | null = null
    const maxProbes = config.exposure?.maxProbes ?? DEFAULT_EXPOSURE_PROBES
    if (scheduled && config.exposure?.enabled && maxProbes > 0 && config.categories?.exposure !== false && monitor.workspaceId) {
      const now = (deps.now || Date.now)()
      let last: { probedAt: string; findings: SecurityFinding[] } | null = null
      if (deps.loadLastProbe) { try { last = await deps.loadLastProbe(monitor.id) } catch { last = null } }
      const lastAt = last ? Date.parse(last.probedAt) : NaN
      if (last && Number.isFinite(lastAt) && now - lastAt < EXPOSURE_PROBE_INTERVAL_MS && lastAt <= now + 60_000) carry = last
      else {
        try { ownership = deps.verifyStoredOwnership ? await deps.verifyStoredOwnership(monitor.workspaceId, target) : 'unverified' } catch { ownership = 'unverified' }
      }
    }
    const probe = ownership === 'verified'
    let report = await deps.scan(
      { url: target, ...(config.categories ? { categories: config.categories } : {}), ...(config.crawl ? { crawl: config.crawl } : {}), ...(probe ? { profile: 'active_light' as const, maxProbes } : {}) },
      { rules, ...(tlsExpiryDays ? { tlsExpiryDays } : {}), ...(probe ? { verifyOwnership: async () => true } : {}) },
    )
    if (signal?.aborted) return { status: 0, ping: Date.now() - startTime, code: 'ABORTED', msg: 'Check aborted' }
    let exposureNote = ''
    if (probe && report.profile === 'active_light') report = { ...report, limits: { ...report.limits, probedAt: report.checkedAt } }
    else if (carry) report = withCarriedExposure(report, carry)
    else if (ownership && ownership !== 'verified') {
      const note = OWNERSHIP_NOTES[ownership]
      report = { ...report, warnings: [...report.warnings, note.warning] }
      exposureNote = ` · ${note.msg}`
    }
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
    // 保存／對帳失敗不影響判定，但不能無聲：記 log，並在心跳訊息尾端註明，否則畫面只會一直顯示「還沒有報告」
    const persistNotes: string[] = []
    if (!monitor.includeTrialResponse && monitor.id && deps.saveReport) {
      try { await deps.saveReport(monitor.id, report) } catch (error) {
        console.warn('[security-scan] report save failed', { monitorId: monitor.id, error })
        persistNotes.push('report not saved')
      }
    }
    if (scheduled && deps.syncFindings && monitor.workspaceId && monitor.environmentId) {
      try { await deps.syncFindings({ id: monitor.id, workspaceId: monitor.workspaceId, environmentId: monitor.environmentId }, report) } catch (error) {
        console.warn('[security-scan] finding sync failed', { monitorId: monitor.id, error })
        persistNotes.push('findings not synced')
      }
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
      msg: `Scan ${report.score}/100 (${report.grade}) · ${report.riskLevel} · ${report.findings.length} findings${blocking}${newSevere.length ? ` · new ${newSevere[0]!.severity}: ${newSevere[0]!.title}${newSevere.length > 1 ? ` +${newSevere.length - 1}` : ''}` : ''}${gate?.ignored ? ` · ${gate.ignored} accepted` : ''}${exposureNote}${top ? ` · top: ${top.title}` : ''}${persistNotes.map(note => ` · ${note}`).join('')}`,
    }
  } catch (error: any) {
    return { status: 0, ping: Date.now() - startTime, code: 'SCAN_ERROR', msg: String(error?.message || error).slice(0, 200) }
  }
}

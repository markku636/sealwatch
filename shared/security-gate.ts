/**
 * 安全掃描的 CI 閘門與 SARIF 輸出（P7-S7，參考 ZAP baseline 的 FAIL/WARN 規則與 Nuclei 依嚴重度擋）。
 * 純函式，伺服器（API 回應）與頁面（下載 SARIF）共用。
 */
import { SECURITY_SCAN_SEVERITIES, type SecurityFinding, type SecurityScanReport, type SecurityScanSeverity } from './types/security-scan'
import { owaspFor } from './owasp-top10'

export function severityRank(severity: string | null | undefined): number {
  return SECURITY_SCAN_SEVERITIES.indexOf((severity || '') as SecurityScanSeverity)
}

export interface SecurityGateOptions {
  /** 這個嚴重度以上就算失敗。 */
  failOn: SecurityScanSeverity
  /** 已接受風險、不擋的規則 id（例如 `headers.csp.missing`）。 */
  ignoreRules?: string[]
  /** S2：個別發現已分流（接受風險／誤報）的 finding key，只跳過那一筆。 */
  ignoreKeys?: string[]
}

export interface SecurityGateResult {
  passed: boolean
  failOn: SecurityScanSeverity
  /** 擋下的發現數（依嚴重度）。 */
  blocking: Record<SecurityScanSeverity, number>
  /** 擋下的發現 key（最多 50 個，方便在 CI log 列出）。 */
  blockingKeys: string[]
  ignored: number
}

export function evaluateGate(findings: Pick<SecurityFinding, 'key' | 'rule' | 'severity'>[], options: SecurityGateOptions): SecurityGateResult {
  const threshold = severityRank(options.failOn)
  const ignore = new Set(options.ignoreRules || [])
  const ignoreKeys = new Set(options.ignoreKeys || [])
  const blocking = Object.fromEntries(SECURITY_SCAN_SEVERITIES.map(s => [s, 0])) as Record<SecurityScanSeverity, number>
  const blockingKeys: string[] = []
  let ignored = 0
  for (const finding of findings) {
    if (severityRank(finding.severity) < threshold) continue
    if (ignore.has(finding.rule) || ignoreKeys.has(finding.key)) { ignored++; continue }
    blocking[finding.severity]++
    if (blockingKeys.length < 50) blockingKeys.push(finding.key)
  }
  return { passed: blockingKeys.length === 0 && Object.values(blocking).every(n => n === 0), failOn: options.failOn, blocking, blockingKeys, ignored }
}

/** 批次掃描只有每站的最高風險：任一站最高風險達門檻（或掃描失敗）就不通過。 */
export function evaluateBatchGate(rows: Array<{ url: string; status: string; riskLevel: string | null }>, failOn: SecurityScanSeverity, failOnError = true) {
  const threshold = severityRank(failOn)
  const failing = rows.filter(row => (row.status === 'error' ? failOnError : severityRank(row.riskLevel) >= threshold && threshold >= 0)).map(row => row.url)
  return { passed: failing.length === 0, failOn, failing }
}

const SARIF_LEVEL: Record<SecurityScanSeverity, 'none' | 'note' | 'warning' | 'error'> = {
  info: 'note', low: 'note', medium: 'warning', high: 'error', critical: 'error',
}
// GitHub code scanning 用 security-severity（0–10）排序
const SECURITY_SEVERITY: Record<SecurityScanSeverity, string> = { info: '0.0', low: '3.0', medium: '5.5', high: '8.0', critical: '9.5' }

// P7-S10：OWASP Top 10 2021 類別（推定的另標，避免和官方 CWE 對照混淆）
function owaspTag(finding: SecurityFinding): string[] {
  const mapping = owaspFor(finding)
  return mapping ? [`owasp-top10-2021/${mapping.id.toLowerCase()}${mapping.inferred ? '-inferred' : ''}`] : []
}

/** SARIF 2.1.0：每條規則一個 rule，每個發現一個 result，位置用掃描到的 URL。 */
export function toSarif(report: SecurityScanReport, toolVersion = '1'): Record<string, unknown> {
  const rules = new Map<string, SecurityFinding>()
  for (const finding of report.findings) if (!rules.has(finding.rule)) rules.set(finding.rule, finding)
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: {
        name: 'SealWatch security scan',
        version: toolVersion,
        informationUri: 'https://github.com/markku636/uptime-kuma-nuxt',
        rules: [...rules.values()].map(finding => ({
          id: finding.rule,
          name: finding.rule,
          shortDescription: { text: finding.title },
          fullDescription: { text: finding.detail || finding.title },
          help: { text: finding.recommendation || finding.title },
          helpUri: finding.refs[0],
          defaultConfiguration: { level: SARIF_LEVEL[finding.severity] },
          properties: { tags: ['security', finding.category, ...finding.cwe.map(c => `external/cwe/${c.toLowerCase()}`), ...owaspTag(finding), ...finding.tags], 'security-severity': SECURITY_SEVERITY[finding.severity] },
        })),
      } },
      invocations: [{ executionSuccessful: true, endTimeUtc: report.checkedAt }],
      properties: { target: report.url, finalUrl: report.finalUrl, score: report.score, grade: report.grade, profile: report.profile },
      results: report.findings.map(finding => ({
        ruleId: finding.rule,
        level: SARIF_LEVEL[finding.severity],
        message: { text: finding.detail ? `${finding.title}: ${finding.detail}` : finding.title },
        locations: [{ physicalLocation: { artifactLocation: { uri: finding.location.url || report.finalUrl || report.url } } }],
        partialFingerprints: { sealwatchKey: finding.key },
        properties: { severity: finding.severity, category: finding.category, ...(finding.location.param ? { param: finding.location.param } : {}) },
      })),
    }],
  }
}

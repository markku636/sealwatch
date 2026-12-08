/**
 * D12 自動調查（不依賴 LLM 的版本）：把證據包裡的訊號（檢查碼、失敗開始時間、設定版本、
 * 同時失敗的其他監控、延遲與請求分段、TLS、流程失敗步驟）套固定規則，列出「可能原因」與下一步。
 * 參考 Datadog Bits AI／Watchdog RCA 的呈現方式，但每一條都是可解釋的規則，標明信心程度、不假裝確定。
 * title／detail／next 是英文 i18n 鍵，畫面用 params 帶入數字。
 */
import type { RequestPhaseSummary } from './request-phases'

export type HintConfidence = 'high' | 'medium' | 'low'
export interface InvestigationHint {
  id: string
  confidence: HintConfidence
  title: string
  next: string
  params?: Record<string, string | number>
}

export interface HintHeartbeat { time: string; status: number; checkCode: string | null; configVersion?: number | null }
export interface HintInput {
  type: string
  /** 新到舊 */
  heartbeats: HintHeartbeat[]
  tls: { daysRemaining: number; valid: boolean } | null
  latency: { status: string; ratio: number | null } | null
  phases: RequestPhaseSummary | null
  /** 本監控開始失敗前後 15 分鐘內也轉 DOWN 的其他監控數，與工作區啟用中的監控總數 */
  related: { down: number; total: number } | null
  /** 最近一次瀏覽器流程失敗的步驟 */
  flowStep: { index: number; action: string; detail: string | null } | null
  /** 最近一次健檢／掃描報告沒過的項目 */
  failedChecks: string[]
}

const DOWN = 0, UP = 1
const RANK: Record<HintConfidence, number> = { high: 0, medium: 1, low: 2 }
export const MAX_HINTS = 5

const CODE_RULES: Array<{ codes: RegExp; id: string; confidence: HintConfidence; title: string; next: string }> = [
  { codes: /^(DNS_ERROR|DNS_NO_RECORDS|DNS_MISMATCH)$/, id: 'dns', confidence: 'high', title: 'DNS lookups are failing', next: 'Check the DNS records and the DNS provider or registrar status for this domain.' },
  { codes: /^TLS_ERROR$/, id: 'tls', confidence: 'high', title: 'The TLS handshake fails', next: 'Check the certificate chain, expiry and hostname on the server.' },
  { codes: /^(TCP_REFUSED|WS_REFUSED|CONNECTION_REFUSED|GRPC_UNAVAILABLE)$/, id: 'refused', confidence: 'high', title: 'Nothing is accepting connections on the port', next: 'Check that the service and its load balancer are running and listening on the port.' },
  { codes: /^(TCP_UNREACHABLE|WS_UNREACHABLE|NETWORK_ERROR)$/, id: 'network', confidence: 'medium', title: 'The network path to the host is failing', next: 'Check firewall rules, routing and whether the host itself is up.' },
  { codes: /^(TIMEOUT|RUN_DEADLINE)$/, id: 'timeout', confidence: 'medium', title: 'Checks are timing out', next: 'Look for overload or a slow dependency on the server; the timing breakdown shows which phase is slow.' },
  { codes: /^HTTP_STATUS$/, id: 'http-status', confidence: 'high', title: 'The server returns an unexpected HTTP status', next: 'Check the server logs from when failures started: 5xx usually means an application error, 401/403 an auth change, 404 a moved URL.' },
  { codes: /^(ASSERTIONS_FAILED|KEYWORD_MISMATCH|JSON_QUERY_MISMATCH|WS_KEYWORD_MISSING)$/, id: 'content', confidence: 'medium', title: 'The response content no longer matches', next: 'Compare the current response with the assertion; a deploy may have changed the page or API.' },
  { codes: /^(GRPC_NOT_SERVING|GRPC_SERVICE_UNKNOWN)$/, id: 'grpc', confidence: 'high', title: 'The service reports it is not serving', next: 'Check the dependencies the service health depends on (database, queues) and its own logs.' },
  { codes: /^PUSH_MISSED$/, id: 'push', confidence: 'high', title: 'The job stopped reporting', next: 'Check the scheduled job or script that sends the push and its last run.' },
  { codes: /^DESTINATION_DENIED$/, id: 'denied', confidence: 'high', title: 'The destination is blocked by the safety rules', next: 'The host resolves to a private or metadata address; fix DNS or the monitor URL.' },
  { codes: /^(AUDIT_LOW|SCAN_LOW|SCAN_BLOCKING_FINDINGS|SCAN_NEW_SEVERE|COMPARE_LOW|COMPARE_BEHIND)$/, id: 'score', confidence: 'medium', title: 'The score dropped below the minimum', next: 'Open the latest report and fix the failing checks first.' },
]

/** 從新到舊數連續 DOWN，回傳最早那一筆的索引（沒在失敗回 -1） */
function streakStart(beats: HintHeartbeat[]): number {
  let index = -1
  for (let i = 0; i < beats.length && beats[i]!.status === DOWN; i++) index = i
  return index
}

export function investigationHints(input: HintInput): InvestigationHint[] {
  const hints: InvestigationHint[] = []
  const beats = input.heartbeats
  const start = streakStart(beats)
  const failing = start >= 0
  const latest = beats[0]

  if (failing && latest) {
    const first = beats[start]!
    const rule = CODE_RULES.find(item => latest.checkCode && item.codes.test(latest.checkCode))
    if (latest.checkCode === 'FLOW_STEP_FAILED' && input.flowStep) {
      const missing = /ELEMENT_NOT_FOUND|Timeout \d+ms exceeded|waiting for/i.test(input.flowStep.detail || '')
      hints.push(missing
        ? { id: 'ui-changed', confidence: 'medium', title: 'Step {step} could not find its element; the page may have changed', next: 'Open the failure screenshot, then update the selector or add fallback selectors.', params: { step: input.flowStep.index } }
        : { id: 'flow-step', confidence: 'medium', title: 'Step {step} ({action}) failed', next: 'Open the failure screenshot and the step trace to see what the page showed.', params: { step: input.flowStep.index, action: input.flowStep.action } })
    } else if (rule) {
      const params: Record<string, string | number> = {}
      if (rule.id === 'score' && input.failedChecks.length) params.checks = input.failedChecks.slice(0, 5).join(', ')
      hints.push({ id: rule.id, confidence: rule.confidence, title: rule.title, next: rule.id === 'score' && params.checks ? 'Fix the failing checks first: {checks}.' : rule.next, ...(Object.keys(params).length ? { params } : {}) })
    }

    // 失敗是不是剛好從改設定之後開始
    const lastUp = beats.slice(start + 1).find(beat => beat.status === UP)
    if (lastUp && first.configVersion != null && lastUp.configVersion != null && first.configVersion !== lastUp.configVersion) {
      hints.push({ id: 'config-change', confidence: 'high', title: 'Failures started right after the monitor settings changed', next: 'Review the last edit (URL, assertions, headers or steps) before looking at the service.', params: { from: lastUp.configVersion, to: first.configVersion } })
    }
    // 同時失敗的其他監控 → 共同依賴或探測端的問題
    if (input.related && input.related.down >= 2) {
      hints.push({ id: 'shared', confidence: input.related.down >= 3 ? 'high' : 'medium', title: '{count} other monitors started failing at the same time', next: 'Look for a shared dependency (network, DNS, cloud provider) or a problem on the monitoring side before debugging this service alone.', params: { count: input.related.down, total: input.related.total } })
    }
    hints.push({ id: 'since', confidence: 'low', title: 'Failing for {count} checks in a row since {time}', next: 'Correlate this time with deploys, config changes and provider status pages.', params: { count: start + 1, time: first.time } })
  }

  // 時好時壞
  let changes = 0
  for (let i = 1; i < beats.length; i++) if ((beats[i]!.status === UP) !== (beats[i - 1]!.status === UP) && beats[i]!.status !== 3 && beats[i - 1]!.status !== 3) changes++
  if (changes >= 6) hints.push({ id: 'flapping', confidence: 'medium', title: 'The monitor is flapping ({count} state changes recently)', next: 'Look for intermittent capacity or network issues; more retries hide noise but not the cause.', params: { count: changes } })

  // 變慢：哪一段變慢
  if (input.phases?.changed) {
    const { phase, ratio, deltaMs } = input.phases.changed
    hints.push({ id: 'slow-phase', confidence: 'medium', title: '{phase} is {ratio}× slower than usual (+{delta} ms).', next: PHASE_NEXT[phase] ?? 'Check the slow phase.', params: { phase: PHASE_LABEL[phase] ?? phase, ratio, delta: deltaMs } })
  } else if (input.latency?.status === 'elevated' && input.latency.ratio) {
    hints.push({ id: 'slow', confidence: 'medium', title: 'Responses are {ratio}× slower than usual', next: 'Look for load, a slow dependency or a recent deploy on the server.', params: { ratio: input.latency.ratio } })
  }

  // TLS：無效或快到期
  if (input.tls && (!input.tls.valid || input.tls.daysRemaining <= 0) && !hints.some(hint => hint.id === 'tls')) {
    hints.push({ id: 'tls', confidence: 'high', title: 'The TLS certificate is invalid or expired', next: 'Renew or fix the certificate chain on the server.', params: { days: input.tls.daysRemaining } })
  } else if (input.tls && input.tls.daysRemaining <= 14) {
    hints.push({ id: 'tls-expiring', confidence: 'low', title: 'The TLS certificate expires in {days} days', next: 'Renew it before it expires; check that auto-renewal is working.', params: { days: input.tls.daysRemaining } })
  }

  return hints
    .map((hint, order) => ({ hint, order }))
    .sort((a, b) => RANK[a.hint.confidence] - RANK[b.hint.confidence] || a.order - b.order)
    .slice(0, MAX_HINTS)
    .map(item => item.hint)
}

const PHASE_LABEL: Record<string, string> = { dns: 'DNS', connect: 'Connect', tls: 'TLS', ttfb: 'TTFB', download: 'Download' }
const PHASE_NEXT: Record<string, string> = {
  dns: 'Check the DNS provider or the resolver.',
  connect: 'Look at the network path or the server connection backlog.',
  tls: 'Look at the TLS handshake: certificate chain, OCSP or server CPU.',
  ttfb: 'The server takes longer to answer: application, database or upstream.',
  download: 'The response got larger or bandwidth dropped.',
}

/** 給 agentHint 與匯出用的純文字 */
export function hintText(hint: InvestigationHint): string {
  const fill = (text: string) => text.replace(/\{(\w+)\}/g, (_, key) => String(hint.params?.[key] ?? `{${key}}`))
  return `[${hint.confidence}] ${fill(hint.title)} → ${fill(hint.next)}`
}

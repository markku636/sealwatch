/**
 * CI/CD 部署閘門（D7，參考 Datadog Synthetics CI、Checkly `checkly test`）：
 * 部署後在流水線呼叫 POST /api/v1/ci/gate，立即重跑指定監控並等結果；
 * 任何一個不是 UP（或逾時）就 passed=false，流水線據此擋下／回滾。
 */
export const CI_GATE_MAX_MONITORS = 50
export const CI_GATE_MAX_TIMEOUT_SECONDS = 120
export const CI_GATE_DEFAULT_TIMEOUT_SECONDS = 60

export interface CiGateRequest { monitorIds?: number[]; tag?: string; timeoutSeconds: number; allowMaintenance: boolean }

export type CiGateOutcome = 'up' | 'down' | 'pending' | 'maintenance' | 'timeout' | 'paused'

export interface CiGateResult {
  id: number
  name: string
  outcome: CiGateOutcome
  status: number | null
  checkCode: string | null
  checkedAt: string | null
  passed: boolean
}

export function parseCiGateRequest(raw: unknown): { ok: true; value: CiGateRequest } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Body must be an object' }
  const body = raw as Record<string, unknown>
  const hasIds = body.monitorIds !== undefined, hasTag = body.tag !== undefined
  if (hasIds === hasTag) return { ok: false, error: 'Give exactly one of monitorIds or tag' }
  let monitorIds: number[] | undefined
  if (hasIds) {
    if (!Array.isArray(body.monitorIds) || !body.monitorIds.length) return { ok: false, error: 'monitorIds must be a non-empty array' }
    monitorIds = [...new Set(body.monitorIds.map(Number))]
    if (!monitorIds.every(id => Number.isSafeInteger(id) && id > 0)) return { ok: false, error: 'Monitor ids must be positive integers' }
    if (monitorIds.length > CI_GATE_MAX_MONITORS) return { ok: false, error: `At most ${CI_GATE_MAX_MONITORS} monitors` }
  }
  let tag: string | undefined
  if (hasTag) {
    if (typeof body.tag !== 'string' || !body.tag.trim() || body.tag.length > 100) return { ok: false, error: 'tag must be a non-empty name' }
    tag = body.tag.trim()
  }
  const timeoutSeconds = body.timeoutSeconds === undefined ? CI_GATE_DEFAULT_TIMEOUT_SECONDS : Number(body.timeoutSeconds)
  if (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > CI_GATE_MAX_TIMEOUT_SECONDS) {
    return { ok: false, error: `timeoutSeconds must be 1-${CI_GATE_MAX_TIMEOUT_SECONDS}` }
  }
  if (body.allowMaintenance !== undefined && typeof body.allowMaintenance !== 'boolean') return { ok: false, error: 'allowMaintenance must be a boolean' }
  return { ok: true, value: { monitorIds, tag, timeoutSeconds, allowMaintenance: body.allowMaintenance === true } }
}

/** monitor_states.status：0 DOWN、1 UP、2 PENDING、3 MAINTENANCE */
export function outcomeForStatus(status: number): CiGateOutcome {
  return status === 1 ? 'up' : status === 0 ? 'down' : status === 3 ? 'maintenance' : 'pending'
}

export function resultPassed(outcome: CiGateOutcome, allowMaintenance: boolean): boolean {
  return outcome === 'up' || (allowMaintenance && outcome === 'maintenance')
}

export function summarizeGate(results: CiGateResult[]): { passed: boolean; failed: number } {
  const failed = results.filter(result => !result.passed).length
  return { passed: results.length > 0 && failed === 0, failed }
}

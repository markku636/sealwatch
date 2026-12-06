/**
 * 組合監控（P3-D8，參考 Datadog composite monitor `A && B`）：
 * 由同一環境的其他監控目前狀態決定，不對外送任何請求。設定存在 monitor.body（JSON）。
 *
 *   all      全部子監控正常才 UP（任一離線就 DOWN）
 *   any      至少一個正常就 UP（全部離線才 DOWN）
 *   atLeast  至少 min 個正常才 UP
 *
 * 維護中、等待中／沒有狀態的子監控不算離線也不算正常；atLeast 的門檻會扣掉維護中的數量。
 * 沒有任何可判斷（正常或離線）的子監控時，組合監控是 PENDING。
 */
export const COMPOSITE_RULES = ['all', 'any', 'atLeast'] as const
export type CompositeRule = (typeof COMPOSITE_RULES)[number]
export interface CompositeConfig { children: number[]; rule: CompositeRule; min: number }

export const MAX_COMPOSITE_CHILDREN = 50

export function parseCompositeConfig(raw: unknown): { ok: true; config: CompositeConfig } | { ok: false; error: string } {
  let value: any = raw
  if (typeof raw === 'string') {
    try { value = raw.trim() ? JSON.parse(raw) : {} } catch { return { ok: false, error: 'Composite config is not valid JSON' } }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'Composite config must be an object' }
  const children = Array.isArray(value.children) ? [...new Set(value.children.map(Number))] : []
  if (!children.length) return { ok: false, error: 'Pick at least one monitor' }
  if (children.length > MAX_COMPOSITE_CHILDREN) return { ok: false, error: `At most ${MAX_COMPOSITE_CHILDREN} monitors` }
  if (!children.every(id => Number.isSafeInteger(id) && (id as number) > 0)) return { ok: false, error: 'Monitor ids must be positive integers' }
  const rule = value.rule ?? 'all'
  if (!(COMPOSITE_RULES as readonly string[]).includes(rule)) return { ok: false, error: 'Rule must be all, any or atLeast' }
  const min = rule === 'atLeast' ? Number(value.min) : rule === 'any' ? 1 : children.length
  if (!Number.isSafeInteger(min) || min < 1 || min > children.length) return { ok: false, error: 'Minimum must be between 1 and the number of monitors' }
  return { ok: true, config: { children: children as number[], rule: rule as CompositeRule, min } }
}

export interface CompositeChild { id: number; name: string; status: number | null }

/** 0 down／1 up／2 pending／3 maintenance。回傳 CheckResult 需要的 status 與訊息。 */
export function evaluateComposite(children: CompositeChild[], config: CompositeConfig): { status: 0 | 1 | 2; msg: string; up: number; down: number; counted: number } {
  const up = children.filter(child => child.status === 1)
  const down = children.filter(child => child.status === 0)
  const counted = up.length + down.length
  const missing = config.children.length - children.length
  const names = (list: CompositeChild[]) => list.slice(0, 5).map(child => child.name).join(', ') + (list.length > 5 ? ` +${list.length - 5}` : '')
  const suffix = missing > 0 ? `; ${missing} monitor(s) unavailable` : ''
  if (!counted) return { status: 2, msg: `No child has a current up/down status yet${suffix}`, up: 0, down: 0, counted }
  // atLeast：維護中的子監控從門檻扣掉（排定維護不該讓組合監控告警），但門檻至少 1
  const maintenance = children.filter(child => child.status === 3).length
  const needed = Math.max(1, config.min - maintenance)
  const ok = config.rule === 'all' ? down.length === 0 : up.length >= needed
  const label = config.rule === 'all' ? 'all up' : config.rule === 'any' ? 'any up' : `at least ${config.min} up`
  const msg = ok
    ? `${up.length}/${counted} up (${label})${suffix}`
    : `${up.length}/${counted} up, needs ${label}${down.length ? `; down: ${names(down)}` : ''}${suffix}`
  return { status: ok ? 1 : 0, msg, up: up.length, down: down.length, counted }
}

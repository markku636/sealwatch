// 監控內頁用的純函式：試跑結果解析、檢查間隔顯示、下一次排程檢查推估、憑證剩餘天數色調。
// 不碰 Vue／API，方便單元測試（tests/monitor-detail.test.ts）。

export interface TrialSummary {
  passed: boolean
  score: number | null
  grade: string | null
  riskLevel: string | null
  findings: number | null
  top: string | null
  code: string
  /** 解析不到結構時的原文（錯誤訊息等） */
  message: string
}

const RISK = /·\s*(critical|high|medium|low|info|none)\s*(?:·|$)/

/**
 * 「立即健檢／立即掃描」的試跑回應（/api/v1/monitors/test 的 data）→ 結構化摘要。
 * 分數取 ping（分數型監控的 ping 就是 0–100 分）；等級、風險、發現數、最嚴重一筆從 detail
 * （例：`Scan 64/100 (C) · high · 3 findings · top: Session cookie without Secure`）解析，解析不到就留 null。
 */
export function parseTrialResult(data: { status?: number; ping?: number | null; code?: string; msg?: string; detail?: string } | null | undefined): TrialSummary | null {
  if (!data) return null
  const detail = String(data.detail || '')
  const head = detail.match(/(?:Audit|Scan)\s+(\d{1,3})\/100\s*\(([A-F][+-]?)\)/)
  const findings = detail.match(/(\d+)\s+findings?/)
  const top = detail.match(/top:\s*(.+?)(?:\s+·\s+|$)/)
  const score = head ? Number(head[1]) : (typeof data.ping === 'number' && Number.isFinite(data.ping) ? data.ping : null)
  return {
    passed: data.status === 1,
    score,
    grade: head ? head[2]! : null,
    riskLevel: detail.match(RISK)?.[1] ?? null,
    findings: findings ? Number(findings[1]) : null,
    top: top ? top[1]!.trim() : null,
    code: String(data.code || ''),
    message: detail || String(data.msg || ''),
  }
}

export interface IntervalParts { unit: 'day' | 'hour' | 'minute' | 'second'; count: number }

/** 秒數 → 最大的整除單位（86400 → 1 day；5400 → 90 minute；45 → 45 second）。 */
export function intervalParts(seconds: number): IntervalParts {
  const value = Math.max(0, Math.round(Number(seconds) || 0))
  if (value >= 86400 && value % 86400 === 0) return { unit: 'day', count: value / 86400 }
  if (value >= 3600 && value % 3600 === 0) return { unit: 'hour', count: value / 3600 }
  if (value >= 60 && value % 60 === 0) return { unit: 'minute', count: value / 60 }
  return { unit: 'second', count: value }
}

/**
 * 下一次排程檢查的推估時間：上次檢查＋間隔。API 沒有回 nextCheckAt，這只是估計；
 * 沒有上次檢查（剛建立）或推估時間已過，就回 null，畫面改說「下一次排程時產生」。
 */
export function estimateNextCheck(lastCheck: string | Date | null | undefined, intervalSeconds: number, now = Date.now()): Date | null {
  if (!lastCheck || !(intervalSeconds > 0)) return null
  const last = new Date(lastCheck).getTime()
  if (!Number.isFinite(last)) return null
  const next = last + intervalSeconds * 1000
  return next > now ? new Date(next) : null
}

/** 憑證剩餘天數 → 文字色（與 TLS 卡片同一套門檻：≤7 紅、≤14 橘、≤30 黃）。 */
export function certDaysTone(days: number | null | undefined): string {
  if (typeof days !== 'number' || !Number.isFinite(days)) return 'text-gray-500 dark:text-gray-400'
  if (days <= 7) return 'text-red-600 dark:text-red-400'
  if (days <= 14) return 'text-orange-600 dark:text-orange-400'
  if (days <= 30) return 'text-amber-600 dark:text-yellow-400'
  return 'text-emerald-600 dark:text-emerald-400'
}

/**
 * 「立即健檢／立即掃描」的試跑設定：網站安全健檢（合併類型）只跑其中一半，另一半關掉；
 * 舊的 site-audit／security-scan 監控直接換型別。
 */
export function partTrialBody(monitor: any, kind: 'audit' | 'security'): Record<string, unknown> {
  let config: any = {}
  try { config = JSON.parse(monitor?.body || '{}') || {} } catch { config = {} }
  const url = config.url || monitor?.url
  if (monitor?.type !== 'website-security-audit') return { ...monitor, url, type: kind === 'audit' ? 'site-audit' : 'security-scan' }
  const other = kind === 'audit' ? 'security' : 'audit'
  const body = { ...(url ? { url } : {}), [kind]: { ...(config[kind] || {}), enabled: true }, [other]: { enabled: false } }
  return { ...monitor, url, type: 'website-security-audit', body: JSON.stringify(body) }
}

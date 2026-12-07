/**
 * 公開狀態頁的群組／分頁狀態放進網址（P9-U7），重新整理或分享連結時停在同一頁。
 * `?group=<id>&page=<n>&problems=1&per=<n>`；第一個群組、第 1 頁與狀態頁設定的每頁筆數是預設值，不寫進網址。
 */
export interface StatusPageView {
  groupId: number | null
  page: number
  /** P9-U8 只看異常，`?problems=1` */
  problems?: boolean
  /** 訪客自選的每頁筆數，`?per=<n>`；null＝用狀態頁設定的預設 */
  perPage?: number | null
}

/** 訪客可選的每頁筆數（伺服器上限 50） */
export const STATUS_PAGE_SIZES = [5, 10, 20, 50] as const

export function parsePerPage(value: unknown): number | null {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 50 ? parsed : null
}

type QueryValue = string | null | undefined | Array<string | null>
type Query = Record<string, QueryValue>

function firstValue(value: QueryValue): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value
  return raw == null ? undefined : String(raw)
}

export function parseStatusPageQuery(query: Query, groupIds: number[]): StatusPageView {
  const groupRaw = Number(firstValue(query.group))
  const pageRaw = Number(firstValue(query.page))
  const groupId = Number.isSafeInteger(groupRaw) && groupIds.includes(groupRaw) ? groupRaw : (groupIds[0] ?? null)
  const page = Number.isSafeInteger(pageRaw) && pageRaw >= 1 && pageRaw <= 10_000 ? pageRaw : 1
  return { groupId, page, problems: firstValue(query.problems) === '1', perPage: parsePerPage(firstValue(query.per)) }
}

/** 保留其他 query（如 subscribed=1），只改 group／page。 */
export function buildStatusPageQuery(current: Query, view: StatusPageView, groupIds: number[]): Query {
  const next: Query = { ...current }
  delete next.group
  delete next.page
  delete next.problems
  delete next.per
  if (view.groupId != null && view.groupId !== groupIds[0]) next.group = String(view.groupId)
  if (view.page > 1) next.page = String(view.page)
  if (view.problems) next.problems = '1'
  if (view.perPage) next.per = String(view.perPage)
  return next
}

export function sameQuery(a: Query, b: Query): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) {
    if (JSON.stringify(a[key] ?? null) !== JSON.stringify(b[key] ?? null)) return false
  }
  return true
}

export interface ReportViewState {
  period: '24h'|'7d'|'30d'|'1y'
  group: string
  sla: number
  compare: string
  limit: number
  focus: 'all'|'below99'|'downtime'|'paused'|'lowCoverage'|'overBudget'|'declining'|'improving'
  status: 'all'|'up'|'down'|'maintenance'|'stale'|'paused'|'pending'
  q: string
  sort: string
  dir: 'asc'|'desc'
  page: number
  cols?: string
}

export const REPORT_VIEW_DEFAULTS: ReportViewState = {
  period:'30d', group:'all', sla:99, compare:'none', limit:200,
  focus:'all', status:'all', q:'', sort:'uptimeValue', dir:'asc', page:1,
}

const periods = ['24h','7d','30d','1y']
const focuses = ['all','below99','downtime','paused','lowCoverage','overBudget','declining','improving']
const statuses = ['all','up','down','maintenance','stale','paused','pending']
const sorts = ['uptimeValue','avgPing','pingDelta','downtimeMinutes','checksUp','coverageValue','name','compareUptimeValue','uptimeDelta','lastCheckedAt','errorBudgetMinutes']

function one(value: unknown): string | undefined {
  return typeof value === 'string' ? value : Array.isArray(value) && typeof value[0] === 'string' ? value[0] : undefined
}

export function parseReportView(query: Record<string, unknown>): ReportViewState {
  const state = {...REPORT_VIEW_DEFAULTS}
  const period = one(query.period), group = one(query.group), compare = one(query.compare)
  const sla = Number(one(query.sla)), limit = Number(one(query.limit))
  const focus = one(query.focus), status = one(query.status), q = one(query.q)
  const sort = one(query.sort), dir = one(query.dir), page = Number(one(query.page))
  if (period && periods.includes(period)) state.period = period as ReportViewState['period']
  if (group === 'none' || (group && /^\d+$/.test(group))) state.group = group
  if ([95,99,99.9].includes(sla)) state.sla = sla
  if (compare && periods.includes(compare) && compare !== state.period) state.compare = compare
  if ([200,500,1000].includes(limit)) state.limit = limit
  if (focus && focuses.includes(focus)) state.focus = focus as ReportViewState['focus']
  if (status && statuses.includes(status)) state.status = status as ReportViewState['status']
  if (q) state.q = q.slice(0, 120)
  if (sort && sorts.includes(sort)) state.sort = sort
  if (dir === 'asc' || dir === 'desc') state.dir = dir
  if (Number.isSafeInteger(page) && page > 0 && page <= 1000) state.page = page
  const cols = one(query.cols)
  if (cols) state.cols = cols.slice(0, 200)
  return state
}

export function serializeReportView(state: ReportViewState, base: Record<string, unknown> = {}) {
  const query: Record<string, string> = {}
  for (const [key, value] of Object.entries(base)) {
    const single = one(value)
    if (single !== undefined) query[key] = single
  }
  // Drop any report keys from the base query before re-adding non-defaults,
  // otherwise a cleared filter stays in the URL forever.
  for (const key of ['period','group','sla','compare','limit','focus','status','q','sort','dir','cols','page']) delete query[key]
  const d = REPORT_VIEW_DEFAULTS
  if (state.period !== d.period) query.period = state.period
  if (state.group !== d.group) query.group = state.group
  if (state.sla !== d.sla) query.sla = String(state.sla)
  if (state.compare !== d.compare) query.compare = state.compare
  if (state.limit !== d.limit) query.limit = String(state.limit)
  if (state.focus !== d.focus) query.focus = state.focus
  if (state.status !== d.status) query.status = state.status
  if (state.q !== d.q) query.q = state.q
  if (state.sort !== d.sort) query.sort = state.sort
  if (state.dir !== d.dir) query.dir = state.dir
  if (state.page !== d.page) query.page = String(state.page)
  if (state.cols && state.cols !== d.cols) query.cols = state.cols
  return query
}

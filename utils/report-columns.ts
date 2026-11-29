export const REPORT_COLUMNS = [
  'name','group','status','checked','type','uptime','ping','pingDelta','budget','downtime','checks','coverage','compare',
] as const
export type ReportColumn = typeof REPORT_COLUMNS[number]

export const DEFAULT_COLUMNS: ReportColumn[] = [...REPORT_COLUMNS]

export function parseReportColumns(value: unknown): ReportColumn[] {
  if (typeof value !== 'string' || !value.trim()) return DEFAULT_COLUMNS
  const seen = new Set<string>()
  for (const part of value.split(',')) if ((REPORT_COLUMNS as readonly string[]).includes(part)) seen.add(part)
  if (!seen.size) return DEFAULT_COLUMNS
  return REPORT_COLUMNS.filter(column => seen.has(column))
}

export function serializeReportColumns(columns: ReportColumn[]): string | undefined {
  const selected = REPORT_COLUMNS.filter(column => columns.includes(column))
  if (selected.length === REPORT_COLUMNS.length || !selected.length) return undefined
  return selected.join(',')
}

export function toggleReportColumn(columns: ReportColumn[], column: ReportColumn): ReportColumn[] {
  if (!(REPORT_COLUMNS as readonly string[]).includes(column)) return columns
  const next = columns.includes(column) ? columns.filter(item => item !== column) : [...columns, column]
  return next.length ? next : columns
}

/** Never leave a table with zero visible columns, esp. a lone disabled Compare column. */
export function normalizeReportColumns(columns: ReportColumn[], compareEnabled: boolean): ReportColumn[] {
  const selected = REPORT_COLUMNS.filter(column => columns.includes(column))
  if (selected.length && (compareEnabled || selected.some(column => column !== 'compare' && column !== 'pingDelta'))) return selected
  return ['name']
}

import type { ReportRow } from './report-sort'

/** Local, instant filtering of already-loaded rows; AND semantics across whitespace-separated terms. */
export function matchReportRows(rows: ReportRow[], query: string): ReportRow[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return rows
  return rows.filter(row => {
    const haystack = [row.name, row.type, row.groupName].map(value => String(value || '').toLowerCase()).join(' ')
    return terms.every(term => haystack.includes(term))
  })
}

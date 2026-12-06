/**
 * 狀態頁頁首摘要卡（Monitors／Up now／Down now）的數字。
 *
 * P9-U9 後續：舊版只數「目前這一頁」監控的最後一筆心跳 —— 分頁時只算到 5 個，
 * 剛有狀態、還沒有心跳的監控算 0。改用 API 的群組彙總（monitor_states，整個狀態頁），
 * 群組資料缺席時（舊回應）才退回本頁心跳。
 */
export interface SummaryTab { count?: number; up?: number; down?: number; maintenance?: number; pending?: number }
export interface SummaryRow { heartbeats?: Array<{ status?: number | null }> | null }

export interface StatusPageSummary { total: number; up: number; down: number; maintenance: number; source: 'states' | 'heartbeats' }

export function statusPageSummary(tabs: SummaryTab[], visibleRows: SummaryRow[]): StatusPageSummary {
  if (tabs.length && tabs.every(tab => typeof tab.up === 'number')) {
    const sum = (field: keyof SummaryTab) => tabs.reduce((total, tab) => total + (Number(tab[field]) || 0), 0)
    return { total: sum('count'), up: sum('up'), down: sum('down'), maintenance: sum('maintenance'), source: 'states' }
  }
  const last = (row: SummaryRow) => row.heartbeats?.at(-1)?.status
  return {
    total: visibleRows.length,
    up: visibleRows.filter(row => last(row) === 1).length,
    down: visibleRows.filter(row => last(row) === 0).length,
    maintenance: visibleRows.filter(row => last(row) === 3).length,
    source: 'heartbeats',
  }
}

// server/utils/group-health.ts — 狀態頁群組的彙總健康狀態（P9-U9，參考 UptimeRobot 群組狀態指示）。
// 純函式：輸入群組內啟用中監控的最新狀態碼（0 down／1 up／2 pending／3 maintenance），輸出狀態與各狀態數量。

export interface GroupHealth {
  status: 'down' | 'maintenance' | 'pending' | 'up' | 'unknown'
  down: number
  maintenance: number
  pending: number
  up: number
}

export function groupHealth(statuses: Array<number | null | undefined>): GroupHealth {
  const health: GroupHealth = { status: 'unknown', down: 0, maintenance: 0, pending: 0, up: 0 }
  for (const status of statuses) {
    if (status === 0) health.down += 1
    else if (status === 1) health.up += 1
    else if (status === 3) health.maintenance += 1
    else health.pending += 1 // 沒有狀態或未知碼都當作等待中
  }
  if (!statuses.length) return health
  health.status = health.down ? 'down' : health.maintenance ? 'maintenance' : health.pending ? 'pending' : 'up'
  return health
}

/** P9-U8「只看異常」的數量：不是 UP 的啟用中監控（離線、維護中、等待／尚無狀態）。 */
export function problemCount(health: GroupHealth | undefined): number {
  return health ? health.down + health.pending + health.maintenance : 0
}

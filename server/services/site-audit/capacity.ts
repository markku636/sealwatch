// 共用容量守衛：單筆 audit 與單列重查共用同一個每使用者／全站上限，
// 避免新增入口後可以繞過既有 10 req/min、同時 3 個的上限。
const WINDOW_MS = 60_000
const PER_USER = 10
const MAX_ACTIVE = 3
const windows = new Map<number, { time: number; count: number }>()
let active = 0

export async function withAuditCapacity<T>(userId: number, work: () => Promise<T>): Promise<T> {
  const now = Date.now()
  const existing = windows.get(userId)
  const window = existing && now - existing.time < WINDOW_MS ? existing : { time: now, count: 0 }
  if (window.count >= PER_USER || active >= MAX_ACTIVE) {
    throw createError({ statusCode: 429, message: 'Audit capacity reached; retry shortly (10 requests/minute, at most 3 concurrent)' })
  }
  window.count++
  windows.set(userId, window)
  active++
  try {
    return await work()
  } finally {
    active--
  }
}

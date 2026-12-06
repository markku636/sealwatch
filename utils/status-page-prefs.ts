/**
 * 公開狀態頁訪客偏好（P9-U10 版面密度、P9-U9 記住摺疊的群組），存在瀏覽器 localStorage。
 * 只是個人便利：讀不到、寫不進（無痕模式、停用儲存、配額滿）一律當作預設值，不丟錯。
 */
export type StatusDensity = 'comfortable' | 'compact'

interface StorageLike { getItem(key: string): string | null; setItem(key: string, value: string): void }

function storage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
  } catch {
    return null
  }
}

const DENSITY_KEY = 'sealwatch.status.density'
const collapsedKey = (slug: string) => `sealwatch.status.${slug}.collapsed`

export function readDensity(store: StorageLike | null = storage()): StatusDensity {
  try {
    return store?.getItem(DENSITY_KEY) === 'compact' ? 'compact' : 'comfortable'
  } catch {
    return 'comfortable'
  }
}

export function writeDensity(density: StatusDensity, store: StorageLike | null = storage()): void {
  try { store?.setItem(DENSITY_KEY, density) } catch { /* 偏好存不進去就算了 */ }
}

/** 摺疊的群組 id；只收正整數、最多 200 個，避免被竄改的值撐爆。 */
export function readCollapsed(slug: string, store: StorageLike | null = storage()): number[] {
  try {
    const parsed = JSON.parse(store?.getItem(collapsedKey(slug)) || '[]')
    return Array.isArray(parsed) ? parsed.filter(id => Number.isSafeInteger(id) && id > 0).slice(0, 200) : []
  } catch {
    return []
  }
}

export function writeCollapsed(slug: string, ids: Iterable<number>, store: StorageLike | null = storage()): void {
  try { store?.setItem(collapsedKey(slug), JSON.stringify([...ids].slice(0, 200))) } catch { /* 同上 */ }
}

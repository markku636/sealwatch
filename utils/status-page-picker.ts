/**
 * 狀態頁編輯器「加入監控」選擇器的純邏輯（P9-U3／U4／U5）。
 * 參考 UptimeRobot：選項帶狀態與類型、可一次多選、可依標籤或全部加入。
 */
export interface PickerMonitor {
  id: number
  name: string
  pathName?: string | null
  type?: string | null
  viewStatus?: string | null
  tags?: Array<{ id?: number; tagId?: number; name?: string; color?: string | null; tag?: { id: number; name: string; color?: string | null } }>
}

export interface PickerTag { id: number; name: string; color: string | null }

export interface PickerOption {
  label: string
  value: number
  type: string
  viewStatus: string
  tags: PickerTag[]
}

export interface PickerTagOption { label: string; value: number; color: string | null; count: number }

/** 狀態圓點顏色（與狀態頁其他地方一致的語意色）。 */
export const PICKER_STATUS_CLASS: Readonly<Record<string, string>> = {
  up: 'bg-green-500',
  down: 'bg-red-500',
  pending: 'bg-amber-400',
  maintenance: 'bg-blue-500',
  paused: 'bg-gray-400',
  stale: 'bg-gray-400',
}

export function statusDotClass(status: string | null | undefined): string {
  return PICKER_STATUS_CLASS[status || 'pending'] || PICKER_STATUS_CLASS.pending
}

/** monitor 的 tags 可能是 `{ tag: {...} }`（Prisma include）或扁平 `{ id, name }`。 */
export function normalizeTags(monitor: PickerMonitor): PickerTag[] {
  const out: PickerTag[] = []
  const seen = new Set<number>()
  for (const raw of monitor.tags || []) {
    const tag = raw.tag ?? { id: raw.tagId ?? raw.id ?? 0, name: raw.name ?? '', color: raw.color ?? null }
    if (!tag.id || !tag.name || seen.has(tag.id)) continue
    seen.add(tag.id)
    out.push({ id: tag.id, name: tag.name, color: tag.color ?? null })
  }
  return out
}

/** 尚未加入此狀態頁的監控，依名稱排序（不分大小寫，數字自然排序）。 */
export function buildMonitorOptions(monitors: PickerMonitor[], usedIds: Iterable<number>): PickerOption[] {
  const used = new Set(Array.from(usedIds, Number))
  return monitors
    .filter(monitor => !used.has(Number(monitor.id)))
    .map(monitor => ({
      label: monitor.pathName || monitor.name,
      value: Number(monitor.id),
      type: monitor.type || 'http',
      viewStatus: monitor.viewStatus || 'pending',
      tags: normalizeTags(monitor),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }))
}

/** 可用來「依標籤加入」的標籤：只列出還有未加入監控的標籤，附數量。 */
export function tagOptions(options: PickerOption[]): PickerTagOption[] {
  const byId = new Map<number, PickerTagOption>()
  for (const option of options) {
    for (const tag of option.tags) {
      const current = byId.get(tag.id)
      if (current) current.count += 1
      else byId.set(tag.id, { label: tag.name, value: tag.id, color: tag.color, count: 1 })
    }
  }
  return [...byId.values()].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }))
}

export function idsForTag(options: PickerOption[], tagId: number): number[] {
  return options.filter(option => option.tags.some(tag => tag.id === tagId)).map(option => option.value)
}

/** USelectMenu multiple＋value-key 回傳值陣列；舊程式可能拿到物件。統一成數字 id。 */
export function normalizeSelectedIds(value: unknown): number[] {
  const list = Array.isArray(value) ? value : value == null ? [] : [value]
  const ids = list
    .map(item => (item && typeof item === 'object' ? Number((item as { value?: unknown }).value) : Number(item)))
    .filter(id => Number.isSafeInteger(id) && id > 0)
  return [...new Set(ids)]
}

export interface MonitorPage { ok?: boolean; data?: PickerMonitor[]; page?: { hasMore?: boolean; nextCursor?: string | null } }

/**
 * 依 cursor 取完所有監控（API 每頁上限 200）。舊版只取第一頁（預設 100），
 * 第 101 個以後的監控在狀態頁編輯器裡選不到。maxPages 防止無限迴圈。
 */
export async function fetchAllMonitors(fetchPage: (cursor: string | null) => Promise<MonitorPage>, maxPages = 50): Promise<PickerMonitor[]> {
  const out: PickerMonitor[] = []
  let cursor: string | null = null
  for (let page = 0; page < maxPages; page++) {
    const response = await fetchPage(cursor)
    if (!response?.ok || !Array.isArray(response.data)) break
    out.push(...response.data)
    if (!response.page?.hasMore || !response.page.nextCursor) break
    cursor = response.page.nextCursor
  }
  return out
}

/** P9-U5：超過這個數量就虛擬捲動，只渲染可見的選項（上千個監控也不卡）。 */
export const PICKER_VIRTUALIZE_THRESHOLD = 50

export function pickerShouldVirtualize(count: number): boolean {
  return count > PICKER_VIRTUALIZE_THRESHOLD
}

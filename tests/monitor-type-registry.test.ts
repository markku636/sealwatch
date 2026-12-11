import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
// 純資料＋原始碼掃描：不載入 Nitro runtime、DB。
import { CREATABLE_MONITOR_TYPES, LEGACY_MONITOR_TYPES, PUSH_MONITOR_TYPES, RUNTIME_SUPPORTED_MONITOR_TYPES, SCHEDULED_MONITOR_TYPES, isScheduledMonitorType } from '../shared/monitor-types'
import { supportedScheduledTypes } from '../server/services/monitor/runtime-config'
import { MONITOR_TYPE_META } from '../utils/monitor-type-meta'

// P4 型別註冊表：新增型別只改 shared/monitor-types.ts＋checker case＋META；這裡保證三者一致。
test('排程 runtime 清單由共用清單產生', () => {
  assert.deepEqual(supportedScheduledTypes, [...SCHEDULED_MONITOR_TYPES])
  assert.deepEqual([...RUNTIME_SUPPORTED_MONITOR_TYPES], [...SCHEDULED_MONITOR_TYPES, ...PUSH_MONITOR_TYPES])
  assert.ok(isScheduledMonitorType('elk') && !isScheduledMonitorType('push') && !isScheduledMonitorType(null))
})

test('每個排程／push 型別在 checkMonitor 都有 case', () => {
  const checker = readFileSync('server/services/monitor/checker.ts', 'utf8')
  for (const type of RUNTIME_SUPPORTED_MONITOR_TYPES) assert.match(checker, new RegExp(`case '${type}':`), `checker.ts 缺少 case '${type}'`)
})

test('每個可建立型別都有顯示名稱與圖示，可建立型別都是 runtime 支援的', () => {
  for (const type of CREATABLE_MONITOR_TYPES) {
    assert.ok(MONITOR_TYPE_META[type]?.label, `MONITOR_TYPE_META 缺少 ${type}`)
    assert.ok((RUNTIME_SUPPORTED_MONITOR_TYPES as readonly string[]).includes(type), `${type} 可建立但 runtime 不支援`)
  }
  // runtime 支援＝可建立＋已合併的舊型別（site-audit／security-scan 仍可執行，但不提供新建）
  assert.deepEqual(new Set([...CREATABLE_MONITOR_TYPES, ...LEGACY_MONITOR_TYPES]), new Set(RUNTIME_SUPPORTED_MONITOR_TYPES))
  for (const type of LEGACY_MONITOR_TYPES) assert.ok(!(CREATABLE_MONITOR_TYPES as readonly string[]).includes(type), `${type} 已合併，不應出現在新增清單`)
})

test('佇列領取 SQL 的型別白名單來自共用清單，不再寫死', () => {
  const leases = readFileSync('server/services/monitor/leases.ts', 'utf8')
  assert.match(leases, /type IN \(\$\{Prisma\.join\(\[\.\.\.SCHEDULED_MONITOR_TYPES\]\)\}\)/)
  assert.doesNotMatch(leases, /type IN \('http'/)
})

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) files(full, out)
    else if (/\.(ts|vue)$/.test(name)) out.push(full)
  }
  return out
}

test('server／頁面／元件不再寫死整份型別清單', () => {
  // 同時出現這三個相鄰型別名，幾乎一定是又抄了一份清單
  const pattern = /'json-query',\s*'elk',\s*'(bruno|push)'/
  const offenders = ['server', 'pages', 'components', 'composables']
    .flatMap(dir => files(dir))
    .filter(file => pattern.test(readFileSync(file, 'utf8')))
  assert.deepEqual(offenders, [])
})

// 2026-12-11：新增監控的下拉改讀表單登錄表（shared/monitor-form-types.ts），不再在 MonitorForm.vue 寫死一份
test('新增監控下拉讀表單登錄表：涵蓋全部可建立型別、不含舊型別，表單不再寫死型別清單', async () => {
  const { MONITOR_FORM_TYPES } = await import('../shared/monitor-form-types')
  const ids = MONITOR_FORM_TYPES.map(entry => entry.id)
  for (const type of CREATABLE_MONITOR_TYPES) assert.ok(ids.includes(type), `表單登錄表缺 ${type}`)
  for (const type of LEGACY_MONITOR_TYPES) assert.ok(!ids.includes(type), `${type} 已合併，不應出現在下拉`)
  const form = readFileSync('components/monitor/MonitorForm.vue', 'utf8')
  assert.doesNotMatch(form, /const monitorTypes = /, 'MonitorForm.vue 不再寫死下拉清單')
  assert.match(form, /<MonitorTypeSelect /)
  assert.match(readFileSync('components/monitor/form/MonitorTypeSelect.vue', 'utf8'), /MONITOR_FORM_TYPES/)
})

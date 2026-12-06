import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readCollapsed, readDensity, writeCollapsed, writeDensity } from '../utils/status-page-prefs'

function memory() {
  const data = new Map<string, string>()
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value) } }
}
const broken = { getItem: () => { throw new Error('SecurityError') }, setItem: () => { throw new Error('QuotaExceeded') } }

test('版面密度：預設標準，存取後還原', () => {
  const store = memory()
  assert.equal(readDensity(store), 'comfortable')
  writeDensity('compact', store)
  assert.equal(readDensity(store), 'compact')
})

test('摺疊群組依狀態頁分開記，壞值會被丟掉', () => {
  const store = memory()
  writeCollapsed('a', [3, 7], store)
  assert.deepEqual(readCollapsed('a', store), [3, 7])
  assert.deepEqual(readCollapsed('b', store), [])
  store.setItem('sealwatch.status.c.collapsed', '[1,"x",-2,1.5,9]')
  assert.deepEqual(readCollapsed('c', store), [1, 9])
  store.setItem('sealwatch.status.d.collapsed', '{not json')
  assert.deepEqual(readCollapsed('d', store), [])
})

test('儲存不可用時不丟錯、回預設', () => {
  assert.equal(readDensity(broken), 'comfortable')
  assert.deepEqual(readCollapsed('a', broken), [])
  assert.doesNotThrow(() => { writeDensity('compact', broken); writeCollapsed('a', [1], broken) })
  assert.equal(readDensity(null), 'comfortable')
})

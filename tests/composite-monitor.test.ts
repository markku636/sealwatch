import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evaluateComposite, parseCompositeConfig } from '../shared/composite-monitor'

const cfg = (raw: unknown) => { const parsed = parseCompositeConfig(raw); assert.ok(parsed.ok, JSON.stringify(parsed)); return (parsed as any).config }
const kid = (id: number, status: number | null) => ({ id, name: `M${id}`, status })

test('設定解析：去重、預設 all、any 的 min=1、atLeast 範圍檢查', () => {
  assert.deepEqual(cfg('{"children":[3,3,"4"]}'), { children: [3, 4], rule: 'all', min: 2 })
  assert.deepEqual(cfg({ children: [1, 2, 3], rule: 'any' }), { children: [1, 2, 3], rule: 'any', min: 1 })
  assert.deepEqual(cfg({ children: [1, 2, 3], rule: 'atLeast', min: 2 }), { children: [1, 2, 3], rule: 'atLeast', min: 2 })
  for (const bad of ['{', '[]', {}, { children: [] }, { children: [0] }, { children: [1.5] }, { children: [1], rule: 'xor' }, { children: [1, 2], rule: 'atLeast', min: 3 }, { children: Array.from({ length: 51 }, (_, i) => i + 1) }])
    assert.equal(parseCompositeConfig(bad).ok, false, JSON.stringify(bad))
})

test('all：任一離線就 DOWN，訊息列出離線的監控', () => {
  const config = cfg({ children: [1, 2, 3] })
  assert.equal(evaluateComposite([kid(1, 1), kid(2, 1), kid(3, 1)], config).status, 1)
  const down = evaluateComposite([kid(1, 1), kid(2, 0), kid(3, 1)], config)
  assert.equal(down.status, 0)
  assert.match(down.msg, /down: M2/)
})

test('any／atLeast；維護中扣門檻、等待中不計；全部無法判斷時 PENDING', () => {
  assert.equal(evaluateComposite([kid(1, 0), kid(2, 1)], cfg({ children: [1, 2], rule: 'any' })).status, 1)
  assert.equal(evaluateComposite([kid(1, 0), kid(2, 0)], cfg({ children: [1, 2], rule: 'any' })).status, 0)
  const atLeast = cfg({ children: [1, 2, 3], rule: 'atLeast', min: 2 })
  assert.equal(evaluateComposite([kid(1, 1), kid(2, 0), kid(3, 2)], atLeast).status, 0, 'pending 不算正常')
  assert.equal(evaluateComposite([kid(1, 1), kid(2, 0), kid(3, 3)], atLeast).status, 1, '維護中把門檻從 2 降成 1')
  assert.equal(evaluateComposite([kid(1, 3), kid(2, null)], cfg({ children: [1, 2] })).status, 2)
  assert.match(evaluateComposite([kid(1, 1)], cfg({ children: [1, 2] })).msg, /1 monitor\(s\) unavailable/)
})

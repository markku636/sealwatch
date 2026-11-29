import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildBrowserFlowPayload, cleanBrowserFlowSteps, describeFlowCode,
  getBrowserFlowTemplate, validateBrowserFlowStep, BROWSER_FLOW_TEMPLATES,
  type BrowserFlowEditorStep,
} from '../utils/browser-flow-editor'
import { parseBrowserFlowConfig } from '../server/utils/browser-flow-config'

function step(action: string, extra: Partial<BrowserFlowEditorStep> = {}): BrowserFlowEditorStep {
  return { action, selector: '', value: '', timeoutMs: null, ...extra }
}

function input(steps: BrowserFlowEditorStep[]) {
  return { name: 'Journey', url: 'https://example.com', steps, interval: 3600 }
}

test('selectOption / assertCount / goto 的 value 不再被靜默丟掉', () => {
  const steps = [
    step('goto', { value: 'https://example.com/login' }),
    step('selectOption', { selector: 'select#lang', value: 'tw' }),
    step('assertCount', { selector: '.item', value: '3' }),
    step('assertText', { selector: 'h1', value: 'Hello' }),
  ]
  const payload = buildBrowserFlowPayload(input(steps))
  const body = JSON.parse(String(payload.body))
  assert.equal(body.steps[0].value, 'https://example.com/login')
  assert.equal(body.steps[1].value, 'tw')
  assert.equal(body.steps[2].value, '3')
  assert.equal(body.steps[3].value, 'Hello')
  // 產生的 body 必須能通過 server 端 zod（先前 selectOption/assertCount 會 CONFIG_ERROR）
  assert.doesNotThrow(() => parseBrowserFlowConfig(body))
})

test('缺 value / selector 與非法 count 會明確拒絕', () => {
  assert.throws(() => cleanBrowserFlowSteps([step('selectOption', { selector: 'select' })]), /value is required/)
  assert.throws(() => cleanBrowserFlowSteps([step('assertCount', { selector: '.x', value: 'abc' })]), /non-negative integer/)
  assert.throws(() => cleanBrowserFlowSteps([step('click')]), /selector is required/)
  // 切換 action 後舊 selector 仍留在 disabled input，應該被忽略而不是報錯
  const stale = cleanBrowserFlowSteps([step('assertTitle', { selector: 'h1', value: 'Done' })])
  assert.equal(stale[0]!.selector, undefined)
  assert.equal(stale[0]!.value, 'Done')
  assert.throws(() => cleanBrowserFlowSteps([step('click', { selector: 'h1', timeoutMs: 0 })]), /timeout/)
})

test('空 value 的 goto 代表使用 startUrl，乾淨步驟不放 value', () => {
  const clean = cleanBrowserFlowSteps([step('goto'), step('assertVisible', { selector: 'h1' })])
  assert.equal(clean[0]!.value, undefined)
  assert.equal(clean[1]!.selector, 'h1')
  assert.doesNotThrow(() => parseBrowserFlowConfig({ steps: clean }))
})

test('新增動作保留 value 且通過 server schema', () => {
  const steps = [
    step('goto'),
    step('assertUrl', { value: 'https://example.com/done' }),
    step('assertTitle', { value: 'Done' }),
    step('assertHidden', { selector: '#error' }),
    step('press', { value: 'Enter' }),
    step('waitForTimeout', { value: '250' }),
  ]
  const payload = buildBrowserFlowPayload(input(steps))
  const body = JSON.parse(String(payload.body))
  assert.equal(body.steps[1].value, 'https://example.com/done')
  assert.equal(body.steps[4].value, 'Enter')
  assert.doesNotThrow(() => parseBrowserFlowConfig(body))
  assert.throws(() => cleanBrowserFlowSteps([step('waitForTimeout', { value: '99999' })]), /30000/)
  assert.throws(() => cleanBrowserFlowSteps([step('assertUrl', { value: 'javascript:alert(1)' })]), /http\/https/)
})

test('表單基本欄位驗證', () => {
  assert.throws(() => buildBrowserFlowPayload({ ...input([step('goto')]), name: '' }), /name/)
  assert.throws(() => buildBrowserFlowPayload({ ...input([step('goto')]), url: 'javascript:alert(1)' }), /http\/https/)
  assert.throws(() => buildBrowserFlowPayload({ ...input([step('goto')]), interval: 7 }), /interval/)
  assert.throws(() => buildBrowserFlowPayload({ ...input([]) }), /步骤/)
})

test('所有範本皆為有效地宣告式流程，且取出的是可變副本', () => {
  assert.ok(BROWSER_FLOW_TEMPLATES.length >= 3)
  for (const template of BROWSER_FLOW_TEMPLATES) {
    const sample = getBrowserFlowTemplate(template.id)!
    const payload = buildBrowserFlowPayload(input(sample.steps))
    assert.doesNotThrow(() => parseBrowserFlowConfig(JSON.parse(String(payload.body))), template.id)
    assert.ok(sample.steps.length > 0, template.id)
  }
  const first = getBrowserFlowTemplate(BROWSER_FLOW_TEMPLATES[0]!.id)!
  first.steps[0]!.action = 'mutated'
  assert.notEqual(BROWSER_FLOW_TEMPLATES[0]!.steps[0]!.action, 'mutated')
  assert.equal(getBrowserFlowTemplate('does-not-exist'), null)
})

test('inline 驗證重用同一套步驟規則並標示步數', () => {
  assert.equal(validateBrowserFlowStep(step('goto'), 2), null)
  assert.equal(validateBrowserFlowStep(step('assertVisible', { selector: 'h1' }), 0), null)
  assert.match(validateBrowserFlowStep(step('click'), 3)!, /^Step 4: selector is required/)
  assert.match(validateBrowserFlowStep(step('fill', { selector: '#a' }), 0)!, /value is required/)
  assert.match(validateBrowserFlowStep(step('assertCount', { selector: '.x', value: 'abc' }), 0)!, /non-negative integer/)
})

test('失敗碼轉為易懂原因，未知碼保留原文', () => {
  assert.match(describeFlowCode('FLOW_OK'), /passed/)
  assert.match(describeFlowCode('HTTP_503'), /503/)
  assert.match(describeFlowCode('COUNT_MISMATCH:4'), /4/)
  assert.match(describeFlowCode('TEXT_MISMATCH'), /text/)
  assert.equal(describeFlowCode('SOMETHING_NEW'), 'SOMETHING_NEW')
  assert.equal(describeFlowCode(undefined), 'Unknown result')
})

test('workspace 變數 URL 可通過表單與 server 驗證，但仍擋非 http(s) 與壞模板', () => {
  const variables = { steps: [step('goto', { value: '{{baseUrl}}/dashboard' })] }
  const payload = buildBrowserFlowPayload({ ...input(variables.steps), url: '{{baseUrl}}/start' })
  const body = JSON.parse(String(payload.body))
  assert.equal(body.startUrl, '{{baseUrl}}/start')
  assert.equal(body.steps[0].value, '{{baseUrl}}/dashboard')
  assert.doesNotThrow(() => parseBrowserFlowConfig(body))
  assert.doesNotThrow(() => parseBrowserFlowConfig(JSON.stringify({ steps: [{ action: 'assertUrl', value: 'https://{{host}}/done' }] })))
  assert.throws(() => buildBrowserFlowPayload({ ...input([step('goto')]), url: 'javascript:{{x}}' }), /http\/https/)
  assert.throws(() => buildBrowserFlowPayload({ ...input([step('assertUrl', { value: 'javascript:{{x}}' })]), url: 'https://example.com' }), /http\/https/)
  assert.throws(() => parseBrowserFlowConfig(JSON.stringify({ steps: [{ action: 'goto', value: '{{broken' }] })), /invalid/)
})

test('server 設定擋空白 selector 與 goto 的多餘 selector', () => {
  assert.throws(() => parseBrowserFlowConfig(JSON.stringify({ steps: [{ action: 'click', selector: '   ' }] })), /blank/)
  assert.throws(() => parseBrowserFlowConfig(JSON.stringify({ steps: [{ action: 'goto', selector: 'h1' }] })), /does not use a selector/)
})

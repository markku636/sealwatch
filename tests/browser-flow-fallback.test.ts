import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseBrowserFlowConfig} from '../server/utils/browser-flow-config'
import {cleanBrowserFlowSteps, describeFlowCode, parseFallbackSelectors, usesFallbacks} from '../utils/browser-flow-editor'

test('fallback selectors: config schema and editor rules', () => {
  const ok = parseBrowserFlowConfig({steps: [{action: 'click', selector: '#buy', fallbackSelectors: ['[data-testid="buy"]', 'internal:text="Buy"s']}]})
  assert.deepEqual(ok.steps[0]!.fallbackSelectors, ['[data-testid="buy"]', 'internal:text="Buy"s'])
  assert.throws(() => parseBrowserFlowConfig({steps: [{action: 'click', selector: '#a', fallbackSelectors: ['1', '2', '3', '4']}]}))
  assert.throws(() => parseBrowserFlowConfig({steps: [{action: 'click', selector: '#a', fallbackSelectors: ['#a']}]}), /different/)
  assert.throws(() => parseBrowserFlowConfig({steps: [{action: 'assertHidden', selector: '#a', fallbackSelectors: ['#b']}]}), /fallback/)
  assert.throws(() => parseBrowserFlowConfig({steps: [{action: 'goto', fallbackSelectors: ['#b']}]}), /fallback/)

  assert.equal(usesFallbacks('click'), true); assert.equal(usesFallbacks('assertCount'), false); assert.equal(usesFallbacks('goto'), false)
  assert.deepEqual(parseFallbackSelectors(' #b \n\n.c '), ['#b', '.c'])
  const [step] = cleanBrowserFlowSteps([{action: 'click', selector: '#a', value: '', timeoutMs: null, fallbackSelectors: '#b\n.c'}])
  assert.deepEqual(step!.fallbackSelectors, ['#b', '.c'])
  // 不適用的動作：殘值忽略，不擋存檔
  assert.equal(cleanBrowserFlowSteps([{action: 'assertTitle', selector: '', value: 'x', timeoutMs: null, fallbackSelectors: '#b'}])[0]!.fallbackSelectors, undefined)
  assert.throws(() => cleanBrowserFlowSteps([{action: 'click', selector: '#a', value: '', timeoutMs: null, fallbackSelectors: '#a'}]), /must differ/)
  assert.throws(() => cleanBrowserFlowSteps([{action: 'click', selector: '#a', value: '', timeoutMs: null, fallbackSelectors: '1\n2\n3\n4'}]), /at most 3/)
  assert.match(describeFlowCode('FLOW_FALLBACK_USED'), /fallback/)
})

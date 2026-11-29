import { test } from 'node:test'
import assert from 'node:assert/strict'
import { removeLastStep } from '../server/services/browser-flow-recorder'

function fakeSession(steps: Array<{ action: string; selector?: string; value?: string }>, actions = 3) {
  return { id: 's', userId: 1, browser: null, page: null, steps, url: 'https://example.com', createdAt: 0, lastUsed: 0, actions } as any
}

test('removeLastStep pops the last recorded step but keeps the initial goto', () => {
  const session = fakeSession([
    { action: 'goto', value: 'https://example.com/' },
    { action: 'click', selector: '#a' },
    { action: 'fill', selector: '#b', value: 'x' },
  ])
  assert.deepEqual(removeLastStep(session).map(step => step.action), ['goto', 'click'])
  assert.equal(session.actions, 3)
  assert.deepEqual(removeLastStep(session).map(step => step.action), ['goto'])
  assert.deepEqual(removeLastStep(session).map(step => step.action), ['goto'])
})

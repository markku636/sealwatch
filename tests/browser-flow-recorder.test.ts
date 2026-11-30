import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recordAction, removeLastStep } from '../server/services/browser-flow-recorder'

function fakeSession(steps: Array<{ action: string; selector?: string; value?: string }>, actions = 3, page: any = null) {
  return { id: 's', userId: 1, browser: null, page, steps, url: 'https://example.com', createdAt: 0, lastUsed: 0, actions } as any
}

function fakePage() {
  const calls = { evaluate: 0, mouseClick: 0, typed: [] as string[], waitForTimeout: 0, screenshot: 0 }
  const page = {
    evaluate: async (_fn: unknown, _arg: unknown) => {
      calls.evaluate++
      return { selector: '#target', tag: 'div', text: 'Hello world' }
    },
    mouse: { click: async () => { calls.mouseClick++ } },
    keyboard: { type: async (value: string) => { calls.typed.push(value) } },
    waitForTimeout: async () => { calls.waitForTimeout++ },
    screenshot: async () => { calls.screenshot++; return 'fake-image' },
  }
  return { page, calls }
}

function startedSession(page: any) {
  return fakeSession([{ action: 'goto', value: 'https://example.com/' }], 0, page)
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

test('recordAction turns assert + non-blank value into assertText with the right selector and value', async () => {
  const { page } = fakePage()
  const session = startedSession(page)
  const result = await recordAction(session, { type: 'assert', x: 12, y: 34, value: 'Hello world' })
  assert.deepEqual(result.steps.at(-1), { action: 'assertText', selector: '#target', value: 'Hello world' })
})

test('recordAction keeps assertVisible for assert without a usable value', async () => {
  const actions = [
    { type: 'assert' as const, x: 12, y: 34 },
    { type: 'assert' as const, x: 12, y: 34, value: '' },
    { type: 'assert' as const, x: 12, y: 34, value: '   ' },
  ]
  for (const action of actions) {
    const { page } = fakePage()
    const session = startedSession(page)
    const result = await recordAction(session, action)
    assert.deepEqual(result.steps.at(-1), { action: 'assertVisible', selector: '#target' })
  }
})

test('recordAction never clicks or types on the page in assertion mode', async () => {
  const { page, calls } = fakePage()
  const session = startedSession(page)
  await recordAction(session, { type: 'assert', x: 12, y: 34, value: 'Hello' })
  await recordAction(session, { type: 'assert', x: 12, y: 34 })
  assert.equal(calls.mouseClick, 0)
  assert.deepEqual(calls.typed, [])
})

test('recordAction still clicks and types for fill', async () => {
  const { page, calls } = fakePage()
  const session = startedSession(page)
  const result = await recordAction(session, { type: 'fill', x: 12, y: 34, value: 'typed text' })
  assert.equal(calls.mouseClick, 1)
  assert.deepEqual(calls.typed, ['typed text'])
  assert.deepEqual(result.steps.at(-1), { action: 'fill', selector: '#target', value: 'typed text' })
})

test('recordAction still clicks for plain click mode', async () => {
  const { page, calls } = fakePage()
  const session = startedSession(page)
  const result = await recordAction(session, { type: 'click', x: 12, y: 34 })
  assert.equal(calls.mouseClick, 1)
  assert.deepEqual(result.steps.at(-1), { action: 'click', selector: '#target' })
})

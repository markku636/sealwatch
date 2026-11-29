import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildWebhookBody } from '../server/services/notification/providers/webhook'

const message = {
  title: '🔴 example is DOWN',
  body: 'DOWN · HTTP_STATUS',
  monitorName: 'example',
  status: 'down' as const,
  ping: 12,
  time: '2026-11-29T14:00:00.000Z'
}

test('default webhook body carries eventType, defaulting to status', () => {
  const body = buildWebhookBody({ url: 'https://example.com/hook' }, message) as any
  assert.equal(body.eventType, 'status')
  assert.equal((buildWebhookBody({ url: 'x' }, { ...message, eventType: 'resend' }) as any).eventType, 'resend')
})

test('monitorUrlBase builds a safe monitor link from monitorId', () => {
  const withId = { ...message, monitorId: 65 }
  const body = buildWebhookBody({ url: 'x', monitorUrlBase: 'https://uptime.markkulab.net/monitors/' }, withId) as any
  assert.equal(body.monitor.url, 'https://uptime.markkulab.net/monitors/65')
  const noId = buildWebhookBody({ url: 'x', monitorUrlBase: 'https://uptime.markkulab.net/monitors/' }, message) as any
  assert.equal(noId.monitor.url, undefined)
  const bad = buildWebhookBody({ url: 'x', monitorUrlBase: 'javascript:alert(1)' }, withId) as any
  assert.equal(bad.monitor.url, undefined)
  const tpl = buildWebhookBody({ url: 'x', body: '{{monitorUrl}}', monitorUrlBase: 'https://u.example/monitors/' }, withId) as string
  assert.equal(tpl, 'https://u.example/monitors/65')
})

test('custom body template supports {{eventType}}', () => {
  const body = buildWebhookBody(
    { url: 'x', body: '{"status":"{{status}}","eventType":"{{eventType}}","name":"{{monitorName}}"}' },
    { ...message, eventType: 'test-down' }
  )
  const parsed = JSON.parse(body as string)
  assert.deepEqual(parsed, { status: 'down', eventType: 'test-down', name: 'example' })
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openapi } from '../server/utils/openapi'
import { supportedNotificationTypes } from '../server/utils/resource-input'

test('OpenAPI documents status-page incident and maintenance APIs', () => {
  const paths = openapi.paths as Record<string, any>
  for (const path of [
    '/v1/status-pages',
    '/v1/status-pages/{slug}',
    '/v1/status-pages/{slug}/incidents',
    '/v1/status-pages/{slug}/incidents/{id}/updates',
    '/v1/status-pages/{slug}/maintenances',
  ]) assert.ok(paths[path], `missing ${path}`)
  assert.equal(paths['/v1/status-pages/{slug}/incidents/{id}/updates'].post.summary.includes('editor'), true)
})

test('OpenAPI documents notification channels and Discord agent fields', () => {
  const paths = openapi.paths as Record<string, any>
  for (const path of ['/v1/notifications', '/v1/notifications/{id}', '/v1/notifications/test', '/v1/notifications/outbox']) {
    assert.ok(paths[path], `missing ${path}`)
  }
  assert.equal(paths['/v1/notifications/test'].post.requestBody.content['application/json'].schema.properties.eventStatus.enum.join(','), 'up,down')
  const config = (openapi.components.schemas as Record<string, any>).Notification.properties.config.properties
  for (const key of ['webhookUrl', 'agentHint', 'content', 'monitorUrlBase', 'mentionEveryone']) {
    assert.ok(config[key], `missing config.${key}`)
  }
  assert.equal(config.mentionEveryone.default, false)
  const schemaTypes = (openapi.components.schemas as Record<string, any>).Notification.properties.type.enum
  assert.deepEqual(schemaTypes, [...supportedNotificationTypes])
  assert.ok(schemaTypes.includes('email'))
  const outboxParams = paths['/v1/notifications/outbox'].get.parameters.map((item: any) => item.name)
  for (const name of ['status', 'eventType', 'search', 'workspaceId', 'cursor', 'limit']) assert.ok(outboxParams.includes(name), `missing outbox param ${name}`)
})

test('OpenAPI documents escalation and noindex fields', () => {
  const schemas = openapi.components.schemas as Record<string, any>
  assert.ok(schemas.Monitor.properties.notificationDelays)
  assert.ok(schemas.Monitor.properties.notifications)
  assert.equal(schemas.StatusPage.properties.noIndex.default, false)
  assert.deepEqual(schemas.IncidentUpdate.properties.status.enum, ['investigating', 'identified', 'monitoring', 'resolved', 'update'])
})

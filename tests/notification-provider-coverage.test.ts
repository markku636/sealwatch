import assert from 'node:assert/strict'
import { test } from 'node:test'
import { supportedNotificationTypes } from '../server/utils/resource-input'
import { notificationProviders } from '../server/services/notification/sender'

test('every accepted notification type has a delivery provider', () => {
  for (const type of supportedNotificationTypes) {
    assert.ok(typeof notificationProviders[type]?.send === 'function', `missing provider for ${type}`)
  }
})

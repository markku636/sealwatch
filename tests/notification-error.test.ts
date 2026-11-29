import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deliveryErrorInfo } from '../utils/notification-error'

test('known delivery codes map to readable label, hint and retryability', () => {
  assert.equal(deliveryErrorInfo('UNSUPPORTED_PROVIDER')?.retryable, false)
  assert.match(deliveryErrorInfo('MAX_ATTEMPTS')?.hint || '', /Retry failed/)
  assert.equal(deliveryErrorInfo('WEBHOOK_FAILED')?.retryable, true)
  assert.equal(deliveryErrorInfo('DESTINATION_DENIED')?.retryable, false)
})

test('unknown or malformed codes degrade safely', () => {
  assert.equal(deliveryErrorInfo(null), null)
  assert.equal(deliveryErrorInfo('bad code!'), null)
  const unknown = deliveryErrorInfo('NEW_CODE')
  assert.equal(unknown?.label, 'NEW_CODE')
  assert.equal(unknown?.retryable, true)
})

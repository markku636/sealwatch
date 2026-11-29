import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarizeBruFile, findDuplicateBruPaths } from '../composables/useBrunoTestExample'

const bru = `meta {
  name: Login
  type: http
  seq: 1
}

post {
  url: http://127.0.0.1/login
  body: none
  auth: none
}

assert {
  res.status: eq 200
}
`

test('summarizeBruFile reads name, method and type without evaluating the request', () => {
  assert.deepEqual(summarizeBruFile({ path: 'login.bru', content: bru }), {
    path: 'login.bru', name: 'Login', method: 'POST', type: 'http',
  })
  const plain = summarizeBruFile({ path: 'note.txt', content: 'no meta block' })
  assert.equal(plain.name, 'note.txt')
  assert.equal(plain.method, '—')
})

test('findDuplicateBruPaths reports repeated paths only once', () => {
  assert.deepEqual(findDuplicateBruPaths([
    { path: 'a.bru' }, { path: 'b.bru' }, { path: 'a.bru' }, { path: 'a.bru' }, { path: '' },
  ]), ['a.bru'])
  assert.deepEqual(findDuplicateBruPaths([{ path: 'a.bru' }, { path: 'b.bru' }]), [])
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import {checkTcpPort, tcpTarget, tcpFailureCode} from '../server/services/monitor/checkers/tcp-checker'
import {HttpCheckError} from '../server/services/monitor/checkers/http-request'

async function listen(): Promise<{server: net.Server; port: number}> {
  const server = net.createServer(socket => socket.end())
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  return {server, port: (server.address() as net.AddressInfo).port}
}

test('tcp target validation', () => {
  assert.deepEqual(tcpTarget({hostname:' example.com ', port:'443'}), {hostname:'example.com', port:443})
  assert.deepEqual(tcpTarget({hostname:'[::1]', port:22}), {hostname:'::1', port:22})
  for (const bad of [{hostname:'', port:80}, {hostname:'a.com', port:0}, {hostname:'a.com', port:65536}, {hostname:'a.com', port:1.5},
    {hostname:'http://a.com', port:80}, {hostname:'a.com/x', port:80}, {hostname:'user@a.com', port:80}, {hostname:42, port:80}]) {
    assert.equal(tcpTarget(bad as any), null, JSON.stringify(bad))
  }
})

test('tcp check: open port is UP, closed port is refused, inverted mode flips', async () => {
  const {server, port} = await listen()
  try {
    const up = await checkTcpPort({hostname:'127.0.0.1', port, timeout:5}, Date.now())
    assert.equal(up.status, 1); assert.equal(up.code, 'CHECK_OK'); assert.ok(up.ping >= 0)
    const inverted = await checkTcpPort({hostname:'127.0.0.1', port, timeout:5, upsideDown:true}, Date.now())
    assert.equal(inverted.status, 0); assert.equal(inverted.code, 'PORT_OPEN')
  } finally { await new Promise(resolve => server.close(resolve)) }
  const refused = await checkTcpPort({hostname:'127.0.0.1', port, timeout:5}, Date.now())
  assert.equal(refused.status, 0); assert.equal(refused.code, 'TCP_REFUSED')
  const closedExpected = await checkTcpPort({hostname:'127.0.0.1', port, timeout:5, upsideDown:true}, Date.now())
  assert.equal(closedExpected.status, 1)
})

test('tcp check: forbidden, invalid, cancelled and unresolvable targets', async () => {
  for (const hostname of ['169.254.169.254', 'metadata.google.internal', '0.0.0.0']) {
    const denied = await checkTcpPort({hostname, port:80, timeout:5}, Date.now())
    assert.equal(denied.code, 'DESTINATION_DENIED', hostname)
  }
  const strict = await checkTcpPort({hostname:'127.0.0.1', port:80, timeout:5, strictPrivate:true}, Date.now())
  assert.equal(strict.code, 'DESTINATION_DENIED')
  assert.equal((await checkTcpPort({hostname:'a.com', port:0}, Date.now())).code, 'CONFIG_ERROR')
  assert.equal((await checkTcpPort({hostname:'a.com', port:80, timeout:500}, Date.now())).code, 'CONFIG_ERROR')
  const controller = new AbortController(); controller.abort()
  const cancelled = await checkTcpPort({hostname:'127.0.0.1', port:9, timeout:5}, Date.now(), controller.signal)
  assert.equal(cancelled.code, 'TIMEOUT')
  const missing = await checkTcpPort({hostname:'no-such-host.invalid', port:80, timeout:5}, Date.now())
  assert.ok(['DNS_ERROR', 'TIMEOUT'].includes(String(missing.code)), String(missing.code))
})

test('tcp failure codes map from socket errors', () => {
  const err = (code: string) => Object.assign(new Error(code), {code})
  assert.equal(tcpFailureCode(err('ECONNREFUSED'), false), 'TCP_REFUSED')
  assert.equal(tcpFailureCode(err('ENOTFOUND'), false), 'DNS_ERROR')
  assert.equal(tcpFailureCode(err('EHOSTUNREACH'), false), 'TCP_UNREACHABLE')
  assert.equal(tcpFailureCode(err('ETIMEDOUT'), false), 'TIMEOUT')
  assert.equal(tcpFailureCode(err('ECONNREFUSED'), true), 'TIMEOUT')
  assert.equal(tcpFailureCode(new HttpCheckError('DESTINATION_DENIED'), false), 'DESTINATION_DENIED')
  assert.equal(tcpFailureCode(new HttpCheckError('TIMEOUT'), false), 'TIMEOUT')
})

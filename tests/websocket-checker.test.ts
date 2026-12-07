import {test} from 'node:test'
import assert from 'node:assert/strict'
import {acceptKey, decodeFrame, encodeFrame, verifyHandshake, websocketTarget, checkWebSocket} from '../server/services/monitor/checkers/websocket-checker'
import {startWsServer} from './helpers/ws-server'

test('websocket: target parsing, frames and handshake verification', () => {
  assert.equal(websocketTarget('wss://example.com/socket?x=1#frag')?.href, 'wss://example.com/socket?x=1')
  for (const bad of ['https://example.com', 'ws://user:pw@example.com', 'ws://', 'not a url', 42]) assert.equal(websocketTarget(bad), null, String(bad))
  // RFC 6455 範例
  assert.equal(acceptKey('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=')
  for (const size of [5, 300, 70000]) {
    const payload = Buffer.alloc(size, 7)
    const frame = encodeFrame(0x1, payload)
    assert.equal(frame[1]! & 0x80, 0x80, 'client frames are masked')
    const decoded = decodeFrame(frame)!
    assert.equal(decoded.size, frame.length); assert.deepEqual(decoded.frame.payload, payload); assert.equal(decoded.frame.opcode, 1)
    assert.equal(decodeFrame(frame.subarray(0, frame.length - 1)), null, 'partial frame waits for more data')
  }
  const key = 'dGhlIHNhbXBsZSBub25jZQ=='
  verifyHandshake(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: WebSocket\r\nConnection: keep-alive, Upgrade\r\nSec-WebSocket-Accept: ${acceptKey(key)}`, key)
  assert.throws(() => verifyHandshake('HTTP/1.1 200 OK\r\nContent-Type: text/html', key), /WS_HANDSHAKE_FAILED/)
  assert.throws(() => verifyHandshake('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: wrong', key), /WS_HANDSHAKE_FAILED/)
})

test('websocket: checker against a local server', {timeout: 30000}, async () => {
  process.env.HTTP_ALLOW_PRIVATE = 'true'
  const {server, port, received} = await startWsServer()
  const check = (url: string, extra: Record<string, unknown> = {}) => checkWebSocket({url, timeout: 3, ...extra}, Date.now()) as Promise<any>
  try {
    const base = `ws://127.0.0.1:${port}`
    const plain = await check(`${base}/echo`)
    assert.equal(plain.status, 1); assert.equal(plain.code, 'CHECK_OK'); assert.match(plain.msg, /handshake \d+ ms/)
    const echo = await check(`${base}/echo`, {body: 'hello', keyword: 'echo:hello'})
    assert.equal(echo.status, 1, echo.msg); assert.match(echo.msg, /reply: echo:hello/)
    assert.ok(received.includes('hello'))
    const wrong = await check(`${base}/echo`, {body: 'hello', keyword: 'nope', timeout: 1})
    assert.equal(wrong.code, 'WS_KEYWORD_MISSING')
    const push = await check(`${base}/push`, {keyword: 'pong'})
    assert.equal(push.status, 1, push.msg); assert.match(push.msg, /status: pong/)
    assert.equal((await check(`${base}/reject`)).code, 'WS_HANDSHAKE_FAILED')
    assert.match((await check(`${base}/reject`)).msg, /HTTP 403/)
    const closed = await check(`${base}/close`, {body: 'x'})
    assert.equal(closed.code, 'WS_CLOSED'); assert.match(closed.msg, /close 1011/)
    assert.equal((await check(`ws://169.254.169.254/`)).code, 'DESTINATION_DENIED')
    assert.equal((await check('https://example.com')).code, 'CONFIG_ERROR')
    assert.equal((await check(`${base}/echo`, {body: 'x'.repeat(5000)})).code, 'CONFIG_ERROR')
    assert.equal((await check(`wss://127.0.0.1:${port}/echo`, {timeout: 2})).code, 'TLS_ERROR')
  } finally { server.close() }
  await new Promise<void>(resolve => {
    // 拒絕連線
    checkWebSocket({url: 'ws://127.0.0.1:1/', timeout: 2}, Date.now()).then((result: any) => { assert.equal(result.code, 'WS_REFUSED'); resolve() })
  })
})

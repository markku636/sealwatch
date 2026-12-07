import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkGrpcHealth, decodeHealthResponse, encodeHealthRequest, grpcHealthTarget} from '../server/services/monitor/checkers/grpc-health-checker'
import {startGrpcHealthServer} from './helpers/grpc-health-server'

test('grpc health: protobuf encoding and target validation', () => {
  assert.deepEqual(encodeHealthRequest(''), Buffer.alloc(0))
  assert.deepEqual(encodeHealthRequest('api'), Buffer.from([0x0a, 3, 0x61, 0x70, 0x69]))
  const long = encodeHealthRequest('x'.repeat(200))
  assert.deepEqual([...long.subarray(0, 3)], [0x0a, 0xc8, 0x01], '200 as a two-byte varint')
  assert.equal(decodeHealthResponse(Buffer.from([0x08, 0x01])), 1)
  assert.equal(decodeHealthResponse(Buffer.alloc(0)), 0)
  assert.equal(decodeHealthResponse(Buffer.from([0x12, 0x02, 0x61, 0x62, 0x08, 0x02])), 2, 'unknown fields are skipped')
  assert.deepEqual(grpcHealthTarget({hostname: 'api.example.com', port: 443, grpcServiceName: ' api '}), {hostname: 'api.example.com', port: 443, service: 'api'})
  assert.equal(grpcHealthTarget({hostname: 'api.example.com', port: 0}), null)
  assert.equal(grpcHealthTarget({hostname: 'api.example.com', port: 443, grpcServiceName: 'two words'}), null)
})

test('grpc health: checker against a local server', {timeout: 30000}, async () => {
  process.env.HTTP_ALLOW_PRIVATE = 'true'
  const {server, port} = await startGrpcHealthServer()
  const {server: bare, port: barePort} = await startGrpcHealthServer({implementHealth: false})
  const {server: slow, port: slowPort} = await startGrpcHealthServer({delayMs: 3000})
  const check = (extra: Record<string, unknown>) => checkGrpcHealth({hostname: '127.0.0.1', port, timeout: 3, ...extra}, Date.now()) as Promise<any>
  try {
    const ok = await check({})
    assert.equal(ok.status, 1, ok.msg); assert.equal(ok.code, 'CHECK_OK')
    assert.equal((await check({grpcServiceName: 'api'})).code, 'CHECK_OK')
    const down = await check({grpcServiceName: 'down'})
    assert.equal(down.code, 'GRPC_NOT_SERVING'); assert.match(down.msg, /NOT_SERVING/)
    assert.equal((await check({grpcServiceName: 'missing'})).code, 'GRPC_SERVICE_UNKNOWN')
    assert.equal((await check({port: barePort})).code, 'GRPC_UNIMPLEMENTED')
    assert.equal((await check({port: slowPort, timeout: 1})).code, 'TIMEOUT')
    assert.equal((await check({grpcEnableTls: true})).code, 'GRPC_UNAVAILABLE', 'TLS against a plaintext server')
    assert.equal((await check({upsideDown: true, grpcServiceName: 'down'})).status, 1)
    assert.equal((await check({hostname: '169.254.169.254'})).code, 'DESTINATION_DENIED')
    assert.equal((await check({port: 1})).code, 'GRPC_UNAVAILABLE')
    assert.equal((await check({port: 0})).code, 'CONFIG_ERROR')
  } finally { server.forceShutdown(); bare.forceShutdown(); slow.forceShutdown() }
})

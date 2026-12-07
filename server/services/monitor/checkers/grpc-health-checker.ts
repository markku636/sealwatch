// D4：gRPC 健康檢查（參考 Datadog gRPC test 的 health check、Kubernetes gRPC probe）。
// 呼叫標準的 grpc.health.v1.Health/Check，不需要使用者提供 .proto：請求與回應只有一個欄位，直接手寫 protobuf 編解碼。
// 與 HTTP／TCP checker 同一套目的地規則：先解析、驗證位址，再連「已驗證的 IP」（TLS 仍用原主機名驗證憑證）。
import net from 'node:net'
import * as grpc from '@grpc/grpc-js'
import type { CheckResult } from '../checker'
import { HttpCheckError, resolveDestination } from './http-request'
import { tcpTarget } from './tcp-checker'

export type GrpcHealthCode = 'CONFIG_ERROR' | 'DESTINATION_DENIED' | 'DNS_ERROR' | 'GRPC_NOT_SERVING' | 'GRPC_SERVICE_UNKNOWN'
  | 'GRPC_UNIMPLEMENTED' | 'GRPC_UNAVAILABLE' | 'GRPC_ERROR' | 'TIMEOUT'

const messages: Record<string, string> = {
  CHECK_OK: 'Service is serving',
  CONFIG_ERROR: 'Hostname, a port between 1 and 65535 and a service name up to 200 characters are required',
  DESTINATION_DENIED: 'Destination is not permitted',
  DNS_ERROR: 'Hostname could not be resolved',
  GRPC_NOT_SERVING: 'Health check reports NOT_SERVING',
  GRPC_SERVICE_UNKNOWN: 'Health check does not know this service name',
  GRPC_UNIMPLEMENTED: 'Server does not implement grpc.health.v1.Health',
  GRPC_UNAVAILABLE: 'Server unavailable (connection or TLS failed)',
  GRPC_ERROR: 'gRPC call failed',
  TIMEOUT: 'Timed out',
}

const HEALTH_PATH = '/grpc.health.v1.Health/Check'
const SERVING_STATUS = ['UNKNOWN', 'SERVING', 'NOT_SERVING', 'SERVICE_UNKNOWN'] as const

/** HealthCheckRequest { string service = 1; } */
export function encodeHealthRequest(service: string): Buffer {
  const bytes = Buffer.from(service, 'utf8')
  if (!bytes.length) return Buffer.alloc(0)
  const length: number[] = []
  let value = bytes.length
  do { length.push((value & 0x7f) | (value > 0x7f ? 0x80 : 0)); value >>>= 7 } while (value > 0)
  return Buffer.concat([Buffer.from([0x0a, ...length]), bytes])
}

/** HealthCheckResponse { ServingStatus status = 1; }；未知欄位略過，沒有 status 視為 0（UNKNOWN） */
export function decodeHealthResponse(buffer: Buffer): number {
  let offset = 0, status = 0
  const varint = () => {
    let result = 0, shift = 0
    for (;;) {
      if (offset >= buffer.length || shift > 28) throw new Error('bad varint')
      const byte = buffer[offset++]!
      result |= (byte & 0x7f) << shift
      if (!(byte & 0x80)) return result >>> 0
      shift += 7
    }
  }
  while (offset < buffer.length) {
    const tag = varint(), field = tag >>> 3, wire = tag & 7
    if (wire === 0) { const value = varint(); if (field === 1) status = value }
    else if (wire === 2) { const length = varint(); offset += length }
    else if (wire === 1) offset += 8
    else if (wire === 5) offset += 4
    else throw new Error('bad wire type')
  }
  return status
}

export function grpcHealthTarget(monitor: { hostname?: unknown; port?: unknown; grpcServiceName?: unknown }): { hostname: string; port: number; service: string } | null {
  const target = tcpTarget(monitor)
  const service = typeof monitor.grpcServiceName === 'string' ? monitor.grpcServiceName.trim() : ''
  if (!target || service.length > 200 || /[\s]/.test(service)) return null
  return { ...target, service }
}

function callHealth(address: string, target: { hostname: string; port: number; service: string }, secure: boolean, ignoreTls: boolean, deadline: Date, signal: AbortSignal): Promise<number> {
  const credentials = secure
    ? grpc.credentials.createSsl(null, null, null, ignoreTls ? { rejectUnauthorized: false, checkServerIdentity: () => undefined } : {})
    : grpc.credentials.createInsecure()
  const ip = net.isIP(address) === 6 ? `ipv6:[${address}]:${target.port}` : `ipv4:${address}:${target.port}`
  const authority = net.isIP(target.hostname) === 6 ? `[${target.hostname}]:${target.port}` : `${target.hostname}:${target.port}`
  const client = new grpc.Client(ip, credentials, {
    'grpc.default_authority': authority,
    ...(secure && !net.isIP(target.hostname) ? { 'grpc.ssl_target_name_override': target.hostname } : {}),
    'grpc.max_receive_message_length': 4096,
    'grpc.enable_retries': 0,
    'grpc.service_config_disable_resolution': 1,
  })
  return new Promise<number>((resolve, reject) => {
    const call = client.makeUnaryRequest(HEALTH_PATH, (value: string) => encodeHealthRequest(value), (buffer: Buffer) => decodeHealthResponse(buffer),
      target.service, new grpc.Metadata(), { deadline }, (error, response) => {
        signal.removeEventListener('abort', abort)
        client.close()
        if (error) reject(error); else resolve(response ?? 0)
      })
    const abort = () => call.cancel()
    if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true })
  })
}

export async function checkGrpcHealth(monitor: any, startTime: number, externalSignal?: AbortSignal): Promise<CheckResult> {
  const target = grpcHealthTarget(monitor)
  const timeout = Number(monitor.timeout || 48)
  const fail = (code: GrpcHealthCode, detail = ''): CheckResult => {
    const up = monitor.upsideDown === true
    return up
      ? { status: 1, ping: Date.now() - startTime, code: 'CHECK_OK', msg: 'Check passed (inverted)' }
      : { status: 0, ping: Date.now() - startTime, code, msg: detail ? `${messages[code]} (${detail})` : messages[code]! }
  }
  if (!target || !Number.isFinite(timeout) || timeout < 0.05 || timeout > 120) return fail('CONFIG_ERROR')
  const deadlineAt = startTime + timeout * 1000
  const deadline = AbortSignal.timeout(Math.max(1, Math.ceil(deadlineAt - Date.now())))
  const signal = externalSignal ? AbortSignal.any([deadline, externalSignal]) : deadline
  try {
    const host = net.isIP(target.hostname) === 6 ? `[${target.hostname}]` : target.hostname
    let url: URL
    try { url = new URL(`http://${host}:${target.port}/`) } catch { return fail('CONFIG_ERROR') }
    const destination = await resolveDestination(url, signal, monitor.strictPrivate === true ? false : undefined)
    const status = await callHealth(destination.address, target, monitor.grpcEnableTls === true, monitor.ignoreTls === true, new Date(deadlineAt), signal)
    const name = SERVING_STATUS[status] ?? String(status)
    if (status === 1) {
      if (monitor.upsideDown === true) return { status: 0, ping: Date.now() - startTime, code: 'GRPC_SERVING', msg: 'Service is serving (inverted check)' }
      return { status: 1, ping: Date.now() - startTime, code: 'CHECK_OK', msg: messages.CHECK_OK! }
    }
    return fail(status === 3 ? 'GRPC_SERVICE_UNKNOWN' : 'GRPC_NOT_SERVING', name)
  } catch (error: any) {
    if (error instanceof HttpCheckError) return fail(error.code === 'DESTINATION_DENIED' ? 'DESTINATION_DENIED' : error.code === 'TIMEOUT' ? 'TIMEOUT' : 'CONFIG_ERROR')
    const code = error?.code
    if (['ENOTFOUND', 'EAI_AGAIN', 'EAI_NONAME', 'ENODATA'].includes(code)) return fail('DNS_ERROR')
    if (signal.aborted || code === grpc.status.DEADLINE_EXCEEDED || code === grpc.status.CANCELLED) return fail('TIMEOUT')
    if (code === grpc.status.UNIMPLEMENTED) return fail('GRPC_UNIMPLEMENTED')
    // 健康檢查協定：伺服器不認得 service 名稱時回 NOT_FOUND
    if (code === grpc.status.NOT_FOUND) return fail('GRPC_SERVICE_UNKNOWN')
    if (code === grpc.status.UNAVAILABLE) return fail('GRPC_UNAVAILABLE', String(error?.details || '').slice(0, 120))
    const label = typeof code === 'number' ? (grpc.status as any)[code] ?? String(code) : 'error'
    return fail('GRPC_ERROR', label)
  }
}

// D4：TCP 連線檢查（參考 UptimeRobot Port、Datadog TCP test）。
// 與 HTTP checker 共用目的地規則（metadata 主機、HTTP_ALLOWED_HOSTS 白名單、私有網段＋HTTP_ALLOW_PRIVATE），
// 先解析、驗證全部位址再連「已驗證的 IP」，避免 DNS rebinding；可取消、有逾時上限。
import net from 'node:net'
import type { CheckResult } from '../checker'
import { HttpCheckError, resolveDestination } from './http-request'

export type TcpFailureCode = 'CONFIG_ERROR' | 'DESTINATION_DENIED' | 'DNS_ERROR' | 'TCP_REFUSED' | 'TCP_UNREACHABLE' | 'TIMEOUT'

const messages: Record<string, string> = {
  CHECK_OK: 'Connection successful',
  CONFIG_ERROR: 'Hostname and a port between 1 and 65535 are required',
  DESTINATION_DENIED: 'Destination is not permitted',
  DNS_ERROR: 'Hostname could not be resolved',
  TCP_REFUSED: 'Connection refused',
  TCP_UNREACHABLE: 'Host or network unreachable',
  TIMEOUT: 'Connection timed out',
}

export function tcpTarget(monitor: { hostname?: unknown; port?: unknown }): { hostname: string; port: number } | null {
  const hostname = typeof monitor.hostname === 'string' ? monitor.hostname.trim().replace(/^\[|\]$/g, '') : ''
  const port = Number(monitor.port)
  if (!hostname || hostname.length > 253 || /[\s/?#@]/.test(hostname) || !Number.isInteger(port) || port < 1 || port > 65535) return null
  return { hostname, port }
}

function connect(address: string, port: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error('TIMEOUT')); return }
    const socket = net.connect({ host: address, port })
    const finish = (error?: Error) => {
      signal.removeEventListener('abort', abort)
      socket.removeAllListeners()
      socket.on('error', () => {})
      socket.destroy()
      if (error) reject(error); else resolve()
    }
    const abort = () => finish(new Error('TIMEOUT'))
    signal.addEventListener('abort', abort, { once: true })
    socket.once('connect', () => finish())
    socket.once('error', error => finish(error))
  })
}

export function tcpFailureCode(error: unknown, aborted: boolean): TcpFailureCode {
  if (aborted) return 'TIMEOUT'
  if (error instanceof HttpCheckError) return error.code === 'TIMEOUT' ? 'TIMEOUT' : error.code === 'DESTINATION_DENIED' ? 'DESTINATION_DENIED' : 'CONFIG_ERROR'
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  if (code === 'ECONNREFUSED') return 'TCP_REFUSED'
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'EAI_NONAME' || code === 'ENODATA') return 'DNS_ERROR'
  if (code === 'ETIMEDOUT' || (error as Error | undefined)?.message === 'TIMEOUT') return 'TIMEOUT'
  return 'TCP_UNREACHABLE'
}

export async function checkTcpPort(monitor: any, startTime: number, externalSignal?: AbortSignal): Promise<CheckResult> {
  const target = tcpTarget(monitor)
  const timeout = Number(monitor.timeout || 48)
  const fail = (code: TcpFailureCode): CheckResult => {
    const up = monitor.upsideDown === true
    return { status: up ? 1 : 0, ping: Date.now() - startTime, msg: up ? 'Check passed (inverted)' : messages[code]!, code: up ? 'CHECK_OK' : code }
  }
  if (!target || !Number.isFinite(timeout) || timeout < 0.05 || timeout > 120) return fail('CONFIG_ERROR')
  const deadline = AbortSignal.timeout(Math.max(1, Math.ceil(startTime + timeout * 1000 - Date.now())))
  const signal = externalSignal ? AbortSignal.any([deadline, externalSignal]) : deadline
  try {
    // resolveDestination 只吃 URL：借 http:// 形式做同一套驗證（不送任何 HTTP 請求）
    const host = net.isIP(target.hostname) === 6 ? `[${target.hostname}]` : target.hostname
    let url: URL
    try { url = new URL(`http://${host}:${target.port}/`) } catch { return fail('CONFIG_ERROR') }
    const destination = await resolveDestination(url, signal, monitor.strictPrivate === true ? false : undefined)
    await connect(destination.address, target.port, signal)
    if (monitor.upsideDown === true) return { status: 0, ping: Date.now() - startTime, msg: 'Port is open (inverted check)', code: 'PORT_OPEN' }
    return { status: 1, ping: Date.now() - startTime, msg: messages.CHECK_OK!, code: 'CHECK_OK' }
  } catch (error) {
    return fail(tcpFailureCode(error, signal.aborted))
  }
}

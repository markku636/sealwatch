// D4：WebSocket 檢查（參考 Datadog WebSocket test、Uptime Kuma websocket-upgrade）。
// 自己做 RFC 6455 握手與分框，直接連「已驗證的 IP」（與 HTTP／TCP checker 同一套目的地規則，避免 DNS rebinding），
// 不依賴第三方 WebSocket 套件。可選：連上後送一則文字訊息、回覆必須包含指定文字。可取消、有逾時與資料量上限。
import net from 'node:net'
import tls from 'node:tls'
import { createHash, randomBytes } from 'node:crypto'
import { createError } from 'h3'
import type { CheckResult } from '../checker'
import { HttpCheckError, resolveDestination } from './http-request'

export type WebSocketFailureCode = 'CONFIG_ERROR' | 'DESTINATION_DENIED' | 'DNS_ERROR' | 'WS_REFUSED' | 'WS_UNREACHABLE' | 'TLS_ERROR'
  | 'WS_HANDSHAKE_FAILED' | 'WS_CLOSED' | 'WS_KEYWORD_MISSING' | 'TIMEOUT'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const MAX_HEADER_BYTES = 16 * 1024
const MAX_MESSAGE_BYTES = 1024 * 1024
export const WS_MAX_SEND_BYTES = 4096

const messages: Record<string, string> = {
  CHECK_OK: 'WebSocket connected',
  CONFIG_ERROR: 'A ws:// or wss:// URL is required (message up to 4096 bytes)',
  DESTINATION_DENIED: 'Destination is not permitted',
  DNS_ERROR: 'Hostname could not be resolved',
  WS_REFUSED: 'Connection refused',
  WS_UNREACHABLE: 'Host or network unreachable',
  TLS_ERROR: 'TLS handshake failed',
  WS_HANDSHAKE_FAILED: 'Server did not accept the WebSocket upgrade',
  WS_CLOSED: 'Server closed the connection before replying',
  WS_KEYWORD_MISSING: 'Reply did not contain the expected text',
  TIMEOUT: 'Timed out',
}

class WsError extends Error { constructor(public code: WebSocketFailureCode, public detail = '') { super(code) } }

export function websocketTarget(raw: unknown): URL | null {
  if (typeof raw !== 'string' || raw.length > 8192) return null
  try {
    const url = new URL(raw.trim())
    if (!['ws:', 'wss:'].includes(url.protocol) || url.username || url.password || !url.hostname) return null
    url.hash = ''
    return url
  } catch { return null }
}

/** API 層的輸入檢查：網址可含 {{變數}}（執行時才解析），所以只檢查協定；訊息有大小上限 */
export function assertWebSocketInput(url: unknown, body: unknown): void {
  if (typeof url !== 'string' || !/^wss?:\/\/\S+$/i.test(url.trim())) throw createError({ statusCode: 400, message: 'A ws:// or wss:// URL is required for WebSocket monitors' })
  if (body != null && (typeof body !== 'string' || Buffer.byteLength(body) > WS_MAX_SEND_BYTES)) throw createError({ statusCode: 400, message: 'WebSocket message must be at most 4096 bytes' })
}

/** 客戶端送出的框一定要遮罩（RFC 6455 5.3） */
export function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const mask = randomBytes(4)
  const length = payload.length
  const header = length < 126 ? Buffer.from([0x80 | opcode, 0x80 | length])
    : length < 65536 ? Buffer.from([0x80 | opcode, 0x80 | 126, length >> 8, length & 0xff])
      : (() => { const h = Buffer.alloc(10); h[0] = 0x80 | opcode; h[1] = 0x80 | 127; h.writeBigUInt64BE(BigInt(length), 2); return h })()
  const body = Buffer.alloc(length)
  for (let i = 0; i < length; i++) body[i] = payload[i]! ^ mask[i % 4]!
  return Buffer.concat([header, mask, body])
}

export interface DecodedFrame { fin: boolean; opcode: number; payload: Buffer }
/** 從 buffer 開頭解一個框；資料不夠回 null */
export function decodeFrame(buffer: Buffer): { frame: DecodedFrame; size: number } | null {
  if (buffer.length < 2) return null
  const fin = (buffer[0]! & 0x80) !== 0, opcode = buffer[0]! & 0x0f, masked = (buffer[1]! & 0x80) !== 0
  let length = buffer[1]! & 0x7f, offset = 2
  if (length === 126) { if (buffer.length < 4) return null; length = buffer.readUInt16BE(2); offset = 4 }
  else if (length === 127) {
    if (buffer.length < 10) return null
    const big = buffer.readBigUInt64BE(2)
    if (big > BigInt(MAX_MESSAGE_BYTES)) throw new WsError('WS_CLOSED', 'frame too large')
    length = Number(big); offset = 10
  }
  if (length > MAX_MESSAGE_BYTES) throw new WsError('WS_CLOSED', 'frame too large')
  const maskKey = masked ? buffer.subarray(offset, offset + 4) : null
  if (masked) offset += 4
  if (buffer.length < offset + length) return null
  const payload = Buffer.from(buffer.subarray(offset, offset + length))
  if (maskKey) for (let i = 0; i < payload.length; i++) payload[i] = payload[i]! ^ maskKey[i % 4]!
  return { frame: { fin, opcode, payload }, size: offset + length }
}

export function acceptKey(key: string): string {
  return createHash('sha1').update(key + GUID).digest('base64')
}

/** 解析 101 回應的標頭；不是合法的 WebSocket 升級就丟 WS_HANDSHAKE_FAILED */
export function verifyHandshake(head: string, key: string): void {
  const [statusLine = '', ...lines] = head.split('\r\n')
  const status = Number(statusLine.split(' ')[1])
  if (status !== 101) throw new WsError('WS_HANDSHAKE_FAILED', Number.isFinite(status) && status > 0 ? `HTTP ${status}` : 'not HTTP')
  const headers = new Map<string, string>()
  for (const line of lines) {
    const index = line.indexOf(':')
    if (index > 0) headers.set(line.slice(0, index).trim().toLowerCase(), line.slice(index + 1).trim())
  }
  if ((headers.get('upgrade') || '').toLowerCase() !== 'websocket') throw new WsError('WS_HANDSHAKE_FAILED', 'missing Upgrade: websocket')
  if (!(headers.get('connection') || '').toLowerCase().split(',').map(item => item.trim()).includes('upgrade')) throw new WsError('WS_HANDSHAKE_FAILED', 'missing Connection: Upgrade')
  if (headers.get('sec-websocket-accept') !== acceptKey(key)) throw new WsError('WS_HANDSHAKE_FAILED', 'bad Sec-WebSocket-Accept')
}

function failureCode(error: unknown, aborted: boolean): { code: WebSocketFailureCode; detail: string } {
  if (error instanceof WsError) return { code: error.code, detail: error.detail }
  if (aborted) return { code: 'TIMEOUT', detail: '' }
  if (error instanceof HttpCheckError) return { code: error.code === 'TIMEOUT' ? 'TIMEOUT' : error.code === 'DESTINATION_DENIED' ? 'DESTINATION_DENIED' : 'CONFIG_ERROR', detail: '' }
  const code = (error as NodeJS.ErrnoException | undefined)?.code || ''
  if (code === 'ECONNREFUSED') return { code: 'WS_REFUSED', detail: '' }
  if (['ENOTFOUND', 'EAI_AGAIN', 'EAI_NONAME', 'ENODATA'].includes(code)) return { code: 'DNS_ERROR', detail: '' }
  if (code === 'ETIMEDOUT') return { code: 'TIMEOUT', detail: '' }
  if (/^(ERR_TLS|ERR_SSL|CERT_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO|HOSTNAME_MISMATCH)/.test(code) || /certificate|ssl|tls/i.test(String((error as Error)?.message))) return { code: 'TLS_ERROR', detail: code }
  return { code: 'WS_UNREACHABLE', detail: code }
}

interface Options { send: string; keyword: string; ignoreTls: boolean }

/** 連線、握手、（可選）送訊息並等回覆。成功時回傳握手耗時與收到的訊息。 */
function session(url: URL, address: string, options: Options, signal: AbortSignal, start: number): Promise<{ handshakeMs: number; reply: string | null }> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new WsError('TIMEOUT')); return }
    const secure = url.protocol === 'wss:'
    const port = Number(url.port) || (secure ? 443 : 80)
    const hostname = url.hostname.replace(/^\[|\]$/g, '')
    const socket: net.Socket = secure
      ? tls.connect({ host: address, port, servername: net.isIP(hostname) ? undefined : hostname, rejectUnauthorized: !options.ignoreTls, ALPNProtocols: ['http/1.1'] })
      : net.connect({ host: address, port })
    const key = randomBytes(16).toString('base64')
    let buffer = Buffer.alloc(0), upgraded = false, handshakeMs = 0, settled = false
    const fragments: Buffer[] = []
    let fragmentBytes = 0, fragmentOpcode = 0
    const finish = (error?: unknown, value?: { handshakeMs: number; reply: string | null }) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', abort)
      socket.removeAllListeners('data')
      socket.on('error', () => {})
      // 已完成升級就照協定送 close（1000，等不到回覆也一樣），讓伺服器端釋放連線；握手前失敗就直接斷
      if (upgraded && socket.writable) { try { socket.write(encodeFrame(0x8, Buffer.from([0x03, 0xe8]))) } catch { /* 忽略 */ } }
      socket.end(); setTimeout(() => socket.destroy(), 200).unref()
      if (error) reject(error); else resolve(value!)
    }
    const abort = () => finish(new WsError('TIMEOUT', upgraded ? 'no reply' : ''))
    signal.addEventListener('abort', abort, { once: true })
    socket.once('error', error => finish(error))
    socket.once('close', () => finish(new WsError(upgraded ? 'WS_CLOSED' : 'WS_HANDSHAKE_FAILED', upgraded ? '' : 'connection closed')))
    socket.once(secure ? 'secureConnect' : 'connect', () => {
      const host = url.port ? `${url.hostname}:${url.port}` : url.hostname
      socket.write([
        `GET ${url.pathname || '/'}${url.search} HTTP/1.1`, `Host: ${host}`, 'Upgrade: websocket', 'Connection: Upgrade',
        `Sec-WebSocket-Key: ${key}`, 'Sec-WebSocket-Version: 13', 'User-Agent: SealWatch-Monitor', '', '',
      ].join('\r\n'))
    })
    const onMessage = (opcode: number, payload: Buffer) => {
      const text = opcode === 0x1 ? payload.toString('utf8') : null
      if (options.keyword) {
        if (text !== null && text.includes(options.keyword)) finish(undefined, { handshakeMs, reply: text })
        return // 不含關鍵字的訊息略過，繼續等到逾時
      }
      finish(undefined, { handshakeMs, reply: text ?? `(${payload.length} bytes binary)` })
    }
    socket.on('data', (chunk: Buffer) => {
      try {
        buffer = Buffer.concat([buffer, chunk])
        if (!upgraded) {
          const end = buffer.indexOf('\r\n\r\n')
          if (end < 0) { if (buffer.length > MAX_HEADER_BYTES) throw new WsError('WS_HANDSHAKE_FAILED', 'headers too large'); return }
          verifyHandshake(buffer.subarray(0, end).toString('latin1'), key)
          upgraded = true
          handshakeMs = Date.now() - start
          buffer = buffer.subarray(end + 4)
          if (options.send) socket.write(encodeFrame(0x1, Buffer.from(options.send, 'utf8')))
          if (!options.send && !options.keyword) { finish(undefined, { handshakeMs, reply: null }); return }
        }
        for (;;) {
          const decoded = decodeFrame(buffer)
          if (!decoded) break
          buffer = buffer.subarray(decoded.size)
          const { fin, opcode, payload } = decoded.frame
          if (opcode === 0x8) throw new WsError('WS_CLOSED', payload.length >= 2 ? `close ${payload.readUInt16BE(0)}` : '')
          if (opcode === 0x9) { socket.write(encodeFrame(0xa, payload)); continue }
          if (opcode === 0xa) continue
          if (opcode === 0x0 || opcode === 0x1 || opcode === 0x2) {
            if (opcode !== 0x0) { fragments.length = 0; fragmentBytes = 0; fragmentOpcode = opcode }
            fragments.push(payload); fragmentBytes += payload.length
            if (fragmentBytes > MAX_MESSAGE_BYTES) throw new WsError('WS_CLOSED', 'message too large')
            if (fin) { onMessage(fragmentOpcode, Buffer.concat(fragments)); fragments.length = 0; fragmentBytes = 0 }
            if (settled) return
            continue
          }
          throw new WsError('WS_CLOSED', `unexpected opcode ${opcode}`)
        }
      } catch (error) { finish(error) }
    })
  })
}

export async function checkWebSocket(monitor: any, startTime: number, externalSignal?: AbortSignal): Promise<CheckResult> {
  const url = websocketTarget(monitor.url)
  const send = typeof monitor.body === 'string' ? monitor.body : ''
  const keyword = typeof monitor.keyword === 'string' ? monitor.keyword : ''
  const timeout = Number(monitor.timeout || 48)
  const fail = (code: WebSocketFailureCode, detail = ''): CheckResult => ({
    status: 0, ping: Date.now() - startTime, code, msg: detail ? `${messages[code]} (${detail})` : messages[code]!,
  })
  if (!url || Buffer.byteLength(send) > WS_MAX_SEND_BYTES || keyword.length > 500 || !Number.isFinite(timeout) || timeout < 0.05 || timeout > 120) return fail('CONFIG_ERROR')
  const deadline = AbortSignal.timeout(Math.max(1, Math.ceil(startTime + timeout * 1000 - Date.now())))
  const signal = externalSignal ? AbortSignal.any([deadline, externalSignal]) : deadline
  try {
    // 目的地規則只吃 http(s) URL：換成對應的 http(s) 形式做同一套驗證
    const probe = new URL(url.href.replace(/^ws/, 'http'))
    const destination = await resolveDestination(probe, signal, monitor.strictPrivate === true ? false : undefined)
    const result = await session(url, destination.address, { send, keyword, ignoreTls: monitor.ignoreTls === true }, signal, startTime)
    const reply = result.reply === null ? '' : ` · reply: ${result.reply.slice(0, 120)}`
    return { status: 1, ping: Date.now() - startTime, code: 'CHECK_OK', msg: `${messages.CHECK_OK} (handshake ${result.handshakeMs} ms)${reply}` }
  } catch (error) {
    const { code, detail } = failureCode(error, signal.aborted)
    // 已連上、等關鍵字等到逾時 → 回報成「沒收到預期文字」比「逾時」好懂
    if (code === 'TIMEOUT' && detail === 'no reply' && keyword) return fail('WS_KEYWORD_MISSING', 'no matching reply before timeout')
    return fail(code, detail)
  }
}

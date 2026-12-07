import http from 'node:http'
import net from 'node:net'
import { lookup } from 'node:dns/promises'

import { isForbiddenAddress } from '../monitor/checkers/http-request'

/**
 * 實驗室量測用的本機代理：Chromium 的每一條連線（主頁、子資源、iframe、彈出視窗）都經過這裡。
 * 代理在「要連線的那一刻」自己解析主機名稱、檢查位址，然後直接連到檢查過的那個 IP ——
 * 檢查與連線用的是同一個答案，DNS rebinding 沒有時間窗可鑽（取代原本只釘主頁的 --host-resolver-rules）。
 */
export interface PinningProxyOptions {
  lookupFn?: typeof lookup
  /** 位址是否允許連線；預設只允許公開位址（測試可放行 127.0.0.1） */
  allowAddress?: (address: string) => boolean
  /** 允許的連接埠；預設 80、443 與 1024 以上（擋 SMTP 等低號服務） */
  allowPort?: (port: number) => boolean
}

export interface PinningProxy {
  port: number
  /** 被代理拒絕的連線數（位址或連接埠不允許、解析失敗） */
  denied: () => number
  close: () => Promise<void>
}

const defaultAllowAddress = (address: string): boolean => !isForbiddenAddress(address, false)
const defaultAllowPort = (port: number): boolean => port === 80 || port === 443 || (port >= 1024 && port <= 65535)

/** 解析並檢查；任何一個答案不允許就整個拒絕（攻擊者可能讓多筆答案裡混一筆內網位址） */
export async function resolveAllowed(host: string, options: PinningProxyOptions = {}): Promise<{ address: string, family: number } | null> {
  const allowAddress = options.allowAddress || defaultAllowAddress
  const bare = host.replace(/^\[|\]$/g, '')
  const literal = net.isIP(bare)
  if (literal) return allowAddress(bare) ? { address: bare, family: literal } : null
  if (!/^[a-z0-9.-]+$/i.test(bare)) return null
  try {
    const answers = await (options.lookupFn || lookup)(bare, { all: true })
    if (!answers.length || answers.some(({ address }) => !allowAddress(address))) return null
    return answers[0]!
  } catch { return null }
}

function splitHostPort(value: string, fallbackPort: number): { host: string, port: number } | null {
  const match = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(value)
  if (!match) return null
  const port = match[2] ? Number(match[2]) : fallbackPort
  return Number.isInteger(port) && port > 0 && port <= 65535 ? { host: match[1]!, port } : null
}

export async function startPinningProxy(options: PinningProxyOptions = {}): Promise<PinningProxy> {
  const allowPort = options.allowPort || defaultAllowPort
  let denied = 0
  const sockets = new Set<net.Socket>()
  const track = (socket: net.Socket): void => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)) }

  async function target(hostPort: string, fallbackPort: number): Promise<{ address: string, port: number } | null> {
    const parsed = splitHostPort(hostPort, fallbackPort)
    if (!parsed || !allowPort(parsed.port)) return null
    const resolved = await resolveAllowed(parsed.host, options)
    return resolved ? { address: resolved.address, port: parsed.port } : null
  }

  const server = http.createServer(async (req, res) => {
    // 一般 HTTP（非 TLS）請求：絕對網址形式
    let url: URL
    try { url = new URL(req.url || '') } catch { res.writeHead(400).end(); return }
    if (url.protocol !== 'http:') { res.writeHead(400).end(); return }
    const pinned = await target(url.host, 80)
    if (!pinned) { denied++; res.writeHead(403, { 'content-type': 'text/plain' }).end('DESTINATION_DENIED'); return }
    const headers = { ...req.headers }
    delete headers['proxy-connection']; delete headers['proxy-authorization']
    const upstream = http.request({ host: pinned.address, port: pinned.port, method: req.method, path: `${url.pathname}${url.search}`, headers, setHost: false }, response => {
      res.writeHead(response.statusCode || 502, response.headers)
      response.pipe(res)
    })
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end() })
    req.pipe(upstream)
  })

  // HTTPS／WebSocket over TLS：CONNECT host:port，連到檢查過的 IP 後雙向轉送（TLS 仍由瀏覽器與網站自己驗證主機名稱）
  server.on('connect', async (req: http.IncomingMessage, client: net.Socket, head: Buffer) => {
    track(client)
    client.on('error', () => {})
    const pinned = await target(req.url || '', 443)
    if (!pinned) { denied++; client.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return }
    const upstream = net.connect(pinned.port, pinned.address, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head.length) upstream.write(head)
      upstream.pipe(client); client.pipe(upstream)
    })
    track(upstream)
    upstream.on('error', () => client.destroy())
  })
  server.on('connection', track)

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    port: (server.address() as net.AddressInfo).port,
    denied: () => denied,
    close: () => new Promise<void>(resolve => { for (const socket of sockets) socket.destroy(); server.close(() => resolve()) }),
  }
}

/** 讓 Chromium 所有連線都走代理：連本機也不例外，關掉 QUIC（UDP 不經代理）、WebRTC 不走非代理的 UDP */
export function proxyLaunchArgs(port: number): string[] {
  return [
    `--proxy-server=http://127.0.0.1:${port}`,
    '--proxy-bypass-list=<-loopback>',
    '--disable-quic',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  ]
}

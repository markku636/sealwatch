// 測試用的極簡 WebSocket 伺服器（不依賴第三方套件）：/echo 回聲、/push 主動推送、/close 直接關閉、/reject 403、其他路徑不升級
import {createServer, type Server} from 'node:http'
import {acceptKey, decodeFrame} from '../../server/services/monitor/checkers/websocket-checker'

function serverFrame(opcode: number, payload: Buffer): Buffer {
  const header = payload.length < 126 ? Buffer.from([0x80 | opcode, payload.length]) : Buffer.from([0x80 | opcode, 126, payload.length >> 8, payload.length & 0xff])
  return Buffer.concat([header, payload])
}

export async function startWsServer(): Promise<{server: Server; port: number; received: string[]}> {
  const received: string[] = []
  const server = createServer((req, res) => { res.writeHead(req.url === '/reject' ? 403 : 200).end('plain http') })
  server.on('upgrade', (req, socket) => {
    if (req.url === '/reject') { socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n'); return }
    const key = String(req.headers['sec-websocket-key'] || '')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`)
    if (req.url === '/push') { socket.write(serverFrame(0x9, Buffer.from('ping'))); socket.write(serverFrame(0x1, Buffer.from('noise'))); socket.write(serverFrame(0x1, Buffer.from('status: pong'))) }
    if (req.url === '/close') { socket.write(serverFrame(0x8, Buffer.from([0x03, 0xf3]))); socket.end(); return }
    let buffer = Buffer.alloc(0)
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk])
      for (;;) {
        const decoded = decodeFrame(buffer)
        if (!decoded) break
        buffer = buffer.subarray(decoded.size)
        const {opcode, payload} = decoded.frame
        if (opcode === 0x1) {
          received.push(payload.toString())
          // 分成兩片送回，順便測試分片重組
          if (req.url === '/echo') { const text = Buffer.from(`echo:${payload}`); socket.write(Buffer.concat([Buffer.from([0x01, 3]), text.subarray(0, 3)])); socket.write(serverFrame(0x0, text.subarray(3))) }
        }
        if (opcode === 0x8) { socket.end(); return }
      }
    })
    socket.on('error', () => {})
    socket.on('end', () => socket.end())
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  return {server, port: (server.address() as any).port, received}
}

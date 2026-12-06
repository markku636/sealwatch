// 測試用極簡 DNS 伺服器（UDP）：只回答 zone 裡寫死的 A／TXT／MX；
// `nx.*` 回 NXDOMAIN、`fail.*` 回 SERVFAIL、`silent.*` 不回應（測逾時）。
import dgram from 'node:dgram'

export type Zone = Record<string, { A?: string[]; TXT?: string[]; MX?: Array<[number, string]> }>

function encodeName(name: string): Buffer {
  return Buffer.concat([...name.replace(/\.$/, '').split('.').map(label => Buffer.concat([Buffer.from([label.length]), Buffer.from(label)])), Buffer.from([0])])
}

function readQuestion(message: Buffer): { name: string; type: number; end: number } {
  let offset = 12; const labels: string[] = []
  while (message[offset]! > 0) { const length = message[offset]!; labels.push(message.subarray(offset + 1, offset + 1 + length).toString()); offset += length + 1 }
  offset += 1
  return { name: labels.join('.').toLowerCase(), type: message.readUInt16BE(offset), end: offset + 4 }
}

function answer(type: number, data: Buffer): Buffer {
  const head = Buffer.alloc(12)
  head.writeUInt16BE(0xc00c, 0); head.writeUInt16BE(type, 2); head.writeUInt16BE(1, 4); head.writeUInt32BE(60, 6); head.writeUInt16BE(data.length, 10)
  return Buffer.concat([head, data])
}

export async function startDnsServer(zone: Zone): Promise<{ port: number; close: () => Promise<void> }> {
  const socket = dgram.createSocket('udp4')
  socket.on('message', (message, remote) => {
    const question = readQuestion(message)
    if (question.name.startsWith('silent.')) return
    const records = zone[question.name]
    const answers: Buffer[] = []
    if (question.type === 1) for (const ip of records?.A || []) answers.push(answer(1, Buffer.from(ip.split('.').map(Number))))
    if (question.type === 16) for (const text of records?.TXT || []) answers.push(answer(16, Buffer.concat([Buffer.from([text.length]), Buffer.from(text)])))
    if (question.type === 15) for (const [priority, host] of records?.MX || []) { const p = Buffer.alloc(2); p.writeUInt16BE(priority); answers.push(answer(15, Buffer.concat([p, encodeName(host)]))) }
    const rcode = question.name.startsWith('nx.') || !records ? 3 : question.name.startsWith('fail.') ? 2 : 0
    const header = Buffer.alloc(12)
    message.copy(header, 0, 0, 2)
    header.writeUInt16BE(0x8180 | (question.name.startsWith('fail.') ? 2 : rcode), 2)
    header.writeUInt16BE(1, 4); header.writeUInt16BE(answers.length, 6)
    socket.send(Buffer.concat([header, message.subarray(12, question.end), ...answers]), remote.port, remote.address)
  })
  await new Promise<void>(resolve => socket.bind(0, '127.0.0.1', resolve))
  return { port: socket.address().port, close: () => new Promise(resolve => socket.close(() => resolve())) }
}

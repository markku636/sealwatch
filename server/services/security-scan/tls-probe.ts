// server/services/security-scan/tls-probe.ts
// 被動 TLS 探測：只做 handshake，不傳資料、不送出 HTTP 請求。
// 先解析並確認所有位址都是 public，再對「釘住的 IP」握手（servername 用原 host），避免 DNS rebinding。
// P7-S4 起另外量：預設協商的協定／套件、憑證鏈、TLS 1.3、是否接受非前向保密與 3DES 套件。

import tls from 'node:tls'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { isForbiddenAddress } from '../monitor/checkers/http-request'

export interface TlsProbeResult {
  /** 是否接受 TLS 1.0 / 1.1（兩者任一即可）。 */
  legacy: boolean
  /** 握手失敗的版本的錯誤摘要（最多 6 項）。 */
  errors: string[]
  /** 是否接受 TLS 1.3；無法判斷時不存在。 */
  tls13?: boolean
  /** 不限版本、不限套件時伺服器選的協定與套件。 */
  negotiated?: { protocol: string | null; cipher: string | null }
  /** 憑證鏈：authorized＝可鏈到受信任根；error 為 OpenSSL 驗證錯誤碼。 */
  chain?: { authorized: boolean; error: string | null; depth: number; keyType: string | null; keyBits: number | null; signatureAlgorithm?: string | null }
  /** TLS 1.2 只給 RSA 金鑰交換套件時仍握手成功。 */
  nonForwardSecrecyAccepted?: boolean
  /** TLS 1.2 只給 3DES 套件時仍握手成功；本機 OpenSSL 不支援時不存在。 */
  weakCipherAccepted?: boolean
}

export type TlsProber = (host: string, port: number, servername: string) => Promise<TlsProbeResult>

const LEGACY_VERSIONS = ['TLSv1', 'TLSv1.1'] as const
const NON_FS_CIPHERS = 'AES128-GCM-SHA256:AES256-GCM-SHA384:AES128-SHA:AES256-SHA:AES128-SHA256:AES256-SHA256'
const WEAK_CIPHERS = 'DES-CBC3-SHA:@SECLEVEL=0'
const LOCAL_CIPHER_ERRORS = /no cipher|NO_CIPHERS_AVAILABLE|no ciphers available|unknown cipher|NO_CIPHER_MATCH/i

interface Attempt { ok: boolean; message: string; local: boolean }

function handshake(options: tls.ConnectionOptions, inspect?: (socket: tls.TLSSocket) => void): Promise<Attempt> {
  return new Promise(resolve => {
    let socket: tls.TLSSocket
    let settled = false
    const done = (attempt: Attempt) => { if (settled) return; settled = true; try { socket?.destroy() } catch { /* 已關閉 */ } resolve(attempt) }
    try {
      socket = tls.connect({ ...options, rejectUnauthorized: false, timeout: 4000 })
    } catch (error: any) {
      const message = String(error?.message || error)
      resolve({ ok: false, message, local: LOCAL_CIPHER_ERRORS.test(message) })
      return
    }
    socket.once('secureConnect', () => { try { inspect?.(socket) } finally { done({ ok: true, message: '', local: false }) } })
    socket.once('error', (error: Error & { code?: string }) => done({ ok: false, message: error.message, local: LOCAL_CIPHER_ERRORS.test(`${error.code || ''} ${error.message}`) }))
    socket.once('timeout', () => done({ ok: false, message: 'timeout', local: false }))
  })
}

/** 常見簽章演算法 OID → 名稱；只收需要辨認的弱雜湊與常見的現行演算法。 */
const SIGNATURE_OIDS: Readonly<Record<string, string>> = {
  '1.2.840.113549.1.1.2': 'md2WithRSAEncryption',
  '1.2.840.113549.1.1.4': 'md5WithRSAEncryption',
  '1.2.840.113549.1.1.5': 'sha1WithRSAEncryption',
  '1.3.14.3.2.29': 'sha1WithRSA',
  '1.2.840.10040.4.3': 'dsaWithSHA1',
  '1.2.840.10045.4.1': 'ecdsaWithSHA1',
  '1.2.840.113549.1.1.11': 'sha256WithRSAEncryption',
  '1.2.840.113549.1.1.12': 'sha384WithRSAEncryption',
  '1.2.840.113549.1.1.13': 'sha512WithRSAEncryption',
  '1.2.840.113549.1.1.10': 'RSASSA-PSS',
  '1.2.840.10045.4.3.2': 'ecdsaWithSHA256',
  '1.2.840.10045.4.3.3': 'ecdsaWithSHA384',
  '1.2.840.10045.4.3.4': 'ecdsaWithSHA512',
  '1.3.101.112': 'Ed25519',
  '1.3.101.113': 'Ed448',
}

/** 簽章演算法使用 SHA-1／MD5／MD2 的名稱；其餘回 false。 */
export function isWeakSignatureAlgorithm(name: string | null | undefined): boolean {
  return !!name && /md2|md5|sha1/i.test(name)
}

/** 讀 DER 的 tag／length，回傳內容起點與長度；格式不對回 null。 */
function readDer(buffer: Buffer, offset: number): { tag: number; start: number; length: number } | null {
  if (offset + 2 > buffer.length) return null
  const tag = buffer[offset]!
  let length = buffer[offset + 1]!
  let start = offset + 2
  if (length & 0x80) {
    const bytes = length & 0x7f
    if (bytes < 1 || bytes > 4 || start + bytes > buffer.length) return null
    length = 0
    for (let i = 0; i < bytes; i++) length = length * 256 + buffer[start + i]!
    start += bytes
  }
  return start + length <= buffer.length ? { tag, start, length } : null
}

function decodeOid(bytes: Buffer): string {
  const parts: number[] = []
  let value = 0
  for (const byte of bytes) {
    value = value * 128 + (byte & 0x7f)
    if (!(byte & 0x80)) { parts.push(value); value = 0 }
  }
  if (!parts.length) return ''
  const first = parts.shift()!
  return [first < 80 ? Math.floor(first / 40) : 2, first < 80 ? first % 40 : first - 80, ...parts].join('.')
}

/** 從憑證 DER 讀 signatureAlgorithm（Certificate ::= SEQUENCE { tbsCertificate, signatureAlgorithm, signatureValue }）。 */
export function certificateSignatureAlgorithm(raw: Buffer | Uint8Array | undefined | null): string | null {
  if (!raw?.length) return null
  try {
    const der = Buffer.from(raw)
    const certificate = readDer(der, 0)
    if (!certificate || certificate.tag !== 0x30) return null
    const tbs = readDer(der, certificate.start)
    if (!tbs) return null
    const algorithm = readDer(der, tbs.start + tbs.length)
    if (!algorithm || algorithm.tag !== 0x30) return null
    const oid = readDer(der, algorithm.start)
    if (!oid || oid.tag !== 0x06) return null
    const text = decodeOid(der.subarray(oid.start, oid.start + oid.length))
    return SIGNATURE_OIDS[text] ?? text
  } catch { return null }
}

function chainDepth(cert: tls.DetailedPeerCertificate | null | undefined): number {
  let depth = 0
  const seen = new Set<string>()
  let current = cert
  while (current && current.fingerprint256 && !seen.has(current.fingerprint256)) {
    seen.add(current.fingerprint256)
    depth += 1
    current = current.issuerCertificate
  }
  return depth
}

export const defaultTlsProber: TlsProber = async (host, port, servername) => {
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true })
  if (!addresses.length || addresses.some(({ address }) => isForbiddenAddress(address, false))) {
    return { legacy: false, errors: ['DESTINATION_DENIED'] }
  }
  const pinned = addresses.find(({ family }) => family === 6)?.address || addresses[0]!.address
  return probeTlsAddress(pinned, port, servername)
}

/** 對已確認為 public 的位址做探測；目的地檢查在 defaultTlsProber。測試可對本機 TLS server 直接呼叫。 */
export async function probeTlsAddress(address: string, port: number, servername: string): Promise<TlsProbeResult> {
  const base = { host: address, port, servername }
  const errors: string[] = []
  const note = (label: string, attempt: Attempt) => { if (!attempt.ok && errors.length < 6) errors.push(`${label}: ${attempt.message.slice(0, 120)}`) }

  const result: TlsProbeResult = { legacy: false, errors }
  const [defaults, tls13] = await Promise.all([
    handshake(base, socket => {
      const cipher = socket.getCipher()
      const cert = socket.getPeerCertificate(true) as tls.DetailedPeerCertificate
      const asymmetric = (cert as any)?.asn1Curve ? 'EC' : (cert as any)?.bits ? 'RSA' : null
      result.negotiated = { protocol: socket.getProtocol() || null, cipher: cipher?.standardName || cipher?.name || null }
      result.chain = {
        authorized: socket.authorized,
        error: socket.authorized ? null : String(socket.authorizationError || '') || null,
        depth: chainDepth(cert),
        keyType: asymmetric,
        keyBits: typeof (cert as any)?.bits === 'number' ? (cert as any).bits : null,
        signatureAlgorithm: certificateSignatureAlgorithm((cert as any)?.raw),
      }
    }),
    handshake({ ...base, minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3' }),
  ])
  note('default', defaults)
  if (tls13.ok) result.tls13 = true
  else if (!tls13.local) result.tls13 = false

  for (const version of LEGACY_VERSIONS) {
    const attempt = await handshake({ ...base, minVersion: version, maxVersion: version })
    note(version, attempt)
    if (attempt.ok) { result.legacy = true; break }
  }

  const [nonFs, weak] = await Promise.all([
    handshake({ ...base, minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2', ciphers: NON_FS_CIPHERS }),
    handshake({ ...base, minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2', ciphers: WEAK_CIPHERS }),
  ])
  if (nonFs.ok) result.nonForwardSecrecyAccepted = true
  else if (!nonFs.local) result.nonForwardSecrecyAccepted = false
  if (weak.ok) result.weakCipherAccepted = true
  else if (!weak.local) result.weakCipherAccepted = false
  return result
}

// server/services/security-scan/tls-grade.ts
// TLS 深度檢查的評分與 finding（P7-S4，參考 Qualys SSL Labs 的分級精神，簡化版）。
// 純函式：輸入探測結果，輸出等級、摘要與 finding；不做任何網路請求。

import type { SecurityScanSeverity, SecurityTlsSummary } from '../../../shared/types/security-scan'
import type { TlsProbeResult } from './tls-probe'
import { isWeakSignatureAlgorithm } from './tls-probe'

export interface TlsGradeContext {
  url: string
  host: string
  /** 憑證已過期或無效（既有 tlsFindings 判斷）。 */
  certExpired: boolean
  /** 憑證 SAN 不含 host。 */
  hostnameMismatch: boolean
  /** HSTS max-age 秒數；沒有 HSTS 為 null。 */
  hstsMaxAge: number | null
}

export interface TlsGradeFinding {
  rule: string
  category: 'tls'
  severity: SecurityScanSeverity
  title: string
  detail: string
  recommendation: string
  location: { url: string; host: string }
  evidence: Record<string, string | number | boolean | null>
  cwe: string[]
  refs: string[]
  tags: string[]
}

/** 公開資料中被視為不安全或已淘汰的加密套件特徵。 */
const WEAK_CIPHER_PATTERN = /(^|[-_])(RC4|DES|3DES|NULL|EXPORT|EXP|MD5|ANON|ADH|AECDH)([-_]|$)/i
const HALF_YEAR = 15_552_000

export function isForwardSecret(protocol: string | null | undefined, cipher: string | null | undefined): boolean {
  if (!cipher) return false
  if (protocol === 'TLSv1.3' || /^TLS_/.test(cipher)) return true // TLS 1.3 一律 (EC)DHE
  return /(^|-)(ECDHE|DHE|EDH)-/.test(cipher)
}

export function isWeakCipher(cipher: string | null | undefined): boolean {
  return !!cipher && WEAK_CIPHER_PATTERN.test(cipher)
}

function make(ctx: TlsGradeContext, rule: string, severity: SecurityScanSeverity, title: string, detail: string, recommendation: string, evidence: TlsGradeFinding['evidence'], cwe: string[], refs: string[]): TlsGradeFinding {
  return { rule, category: 'tls', severity, title, detail, recommendation, location: { url: ctx.url, host: ctx.host }, evidence, cwe, refs, tags: ['passive', 'tls'] }
}

const CHAIN_ERRORS = new Set(['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'])

export function gradeTls(probe: TlsProbeResult, ctx: TlsGradeContext): { summary: SecurityTlsSummary; findings: TlsGradeFinding[] } {
  const findings: TlsGradeFinding[] = []
  const negotiated = probe.negotiated ?? null
  const chain = probe.chain ?? null
  const forwardSecrecy = negotiated ? isForwardSecret(negotiated.protocol, negotiated.cipher) : null
  const weakNegotiated = negotiated ? isWeakCipher(negotiated.cipher) : false
  const incompleteChain = !!chain?.error && CHAIN_ERRORS.has(chain.error)
  const untrusted = !!chain && !chain.authorized && !incompleteChain && !ctx.hostnameMismatch && !ctx.certExpired && chain.error !== 'CERT_HAS_EXPIRED'
  const smallKey = chain?.keyBits != null && chain.keyType === 'RSA' && chain.keyBits < 2048

  if (incompleteChain) findings.push(make(ctx, 'tls.chain.incomplete', 'medium', '憑證鏈不完整（缺少中繼憑證）',
    `握手時伺服器沒有送出完整的中繼憑證（${chain!.error}）；部分瀏覽器、行動裝置與 API 用戶端會因此連線失敗。`,
    '在伺服器設定中使用完整鏈（fullchain），包含所有中繼憑證。', { chainError: chain!.error, depth: chain!.depth }, ['CWE-295'],
    ['https://developer.mozilla.org/en-US/docs/Web/Security/Certificates']))
  if (untrusted) findings.push(make(ctx, 'tls.chain.untrusted', 'high', '憑證不被信任',
    `憑證無法鏈到受信任的根憑證（${chain!.error || 'unknown'}），常見於自簽憑證。`,
    '改用公開受信任 CA 簽發的憑證（例如 Let’s Encrypt）。', { chainError: chain!.error }, ['CWE-295'],
    ['https://developer.mozilla.org/en-US/docs/Web/Security/Certificates']))
  if (smallKey) findings.push(make(ctx, 'tls.key.small', 'high', `RSA 金鑰過短（${chain!.keyBits} bits）`,
    'RSA 金鑰小於 2048 bits 已不足以抵抗現代攻擊。', '重新簽發至少 2048 bits（建議 3072）RSA 或 ECDSA P-256 憑證。',
    { keyBits: chain!.keyBits, keyType: chain!.keyType }, ['CWE-326'], ['https://www.rfc-editor.org/rfc/rfc8017']))
  const weakSignature = isWeakSignatureAlgorithm(chain?.signatureAlgorithm)
  if (weakSignature) findings.push(make(ctx, 'tls.cert.sha1_signature', 'high', `憑證使用弱簽章演算法（${chain!.signatureAlgorithm}）`,
    `伺服器憑證以 ${chain!.signatureAlgorithm} 簽署；SHA-1／MD5 的碰撞攻擊已可實作，瀏覽器也早已不信任這類憑證。`,
    '重新簽發憑證，使用 SHA-256 以上的簽章演算法（多數 CA 預設如此）。', { signatureAlgorithm: chain!.signatureAlgorithm ?? null }, ['CWE-328'],
    ['https://shattered.io/', 'https://developer.mozilla.org/en-US/docs/Web/Security/Certificates']))
  if (weakNegotiated || probe.weakCipherAccepted) findings.push(make(ctx, 'tls.cipher.weak', 'high', '接受弱加密套件',
    `伺服器${weakNegotiated ? `預設協商出弱套件（${negotiated!.cipher}）` : '在探測時接受 3DES 等弱套件'}；這類套件已有公開攻擊（如 SWEET32）。`,
    '只啟用 AEAD 套件（AES-GCM、ChaCha20-Poly1305），關閉 3DES、RC4、NULL、EXPORT。',
    { negotiatedCipher: negotiated?.cipher ?? null, weakCipherAccepted: !!probe.weakCipherAccepted }, ['CWE-327'],
    ['https://ssl-config.mozilla.org/']))
  if (forwardSecrecy === false || probe.nonForwardSecrecyAccepted) findings.push(make(ctx, 'tls.cipher.no-forward-secrecy', 'medium', '接受不具前向保密的加密套件',
    forwardSecrecy === false ? `預設協商的套件 ${negotiated!.cipher} 不具前向保密；私鑰外洩時，過去錄下的流量可被解密。`
      : '伺服器在探測時接受 RSA 金鑰交換（不具前向保密）的套件。',
    '只啟用 ECDHE／DHE 金鑰交換的套件，或升級至 TLS 1.3。', { negotiatedCipher: negotiated?.cipher ?? null, nonForwardSecrecyAccepted: !!probe.nonForwardSecrecyAccepted },
    ['CWE-327'], ['https://ssl-config.mozilla.org/']))
  if (probe.tls13 === false) findings.push(make(ctx, 'tls.protocol.no-tls13', 'info', '未支援 TLS 1.3',
    '伺服器不接受 TLS 1.3；TLS 1.3 握手更快，且只允許前向保密的 AEAD 套件。', '在反向代理／伺服器啟用 TLS 1.3。',
    { tls13: false }, ['CWE-327'], ['https://datatracker.ietf.org/doc/html/rfc8446']))

  // 等級：從嚴重到輕微逐條套上限（類似 SSL Labs 的 cap）。
  let grade: SecurityTlsSummary['grade'] = 'A'
  const cap = (limit: SecurityTlsSummary['grade']) => { if (GRADE_ORDER.indexOf(limit) > GRADE_ORDER.indexOf(grade)) grade = limit }
  if (ctx.certExpired || ctx.hostnameMismatch || untrusted) cap('F')
  if (probe.legacy || weakNegotiated || probe.weakCipherAccepted) cap('C')
  if (incompleteChain || smallKey || weakSignature || forwardSecrecy === false || probe.nonForwardSecrecyAccepted) cap('B')
  if (grade === 'A' && probe.tls13 && (ctx.hstsMaxAge ?? 0) >= HALF_YEAR) grade = 'A+'

  return {
    summary: {
      grade,
      protocol: negotiated?.protocol ?? null,
      cipher: negotiated?.cipher ?? null,
      forwardSecrecy,
      tls13: probe.tls13 ?? null,
      legacyProtocols: probe.legacy,
      chainComplete: chain ? !incompleteChain : null,
      trusted: chain ? (chain.authorized || incompleteChain) && !untrusted : null,
      keyType: chain?.keyType ?? null,
      keyBits: chain?.keyBits ?? null,
      hstsMaxAge: ctx.hstsMaxAge,
    },
    findings,
  }
}

const GRADE_ORDER: Array<SecurityTlsSummary['grade']> = ['A+', 'A', 'B', 'C', 'F']

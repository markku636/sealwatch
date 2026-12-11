import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import tls from 'node:tls'
// 純函式＋本機 TLS server；不連外網。
import { gradeTls, isForwardSecret, isWeakCipher } from '../server/services/security-scan/tls-grade'
import { certificateSignatureAlgorithm, isWeakSignatureAlgorithm, probeTlsAddress, type TlsProbeResult } from '../server/services/security-scan/tls-probe'

const ctx = { url: 'https://example.com/', host: 'example.com', certExpired: false, hostnameMismatch: false, hstsMaxAge: 31536000 }
const good: TlsProbeResult = { legacy: false, errors: [], tls13: true, negotiated: { protocol: 'TLSv1.3', cipher: 'TLS_AES_256_GCM_SHA384' },
  chain: { authorized: true, error: null, depth: 3, keyType: 'EC', keyBits: null }, nonForwardSecrecyAccepted: false, weakCipherAccepted: false }

test('套件判斷：TLS 1.3 與 ECDHE 為前向保密；3DES／RC4 為弱套件', () => {
  assert.ok(isForwardSecret('TLSv1.3', 'TLS_AES_128_GCM_SHA256'))
  assert.ok(isForwardSecret('TLSv1.2', 'ECDHE-RSA-AES128-GCM-SHA256'))
  assert.ok(!isForwardSecret('TLSv1.2', 'AES128-GCM-SHA256'))
  assert.ok(isWeakCipher('DES-CBC3-SHA'))
  assert.ok(isWeakCipher('RC4-SHA'))
  assert.ok(!isWeakCipher('ECDHE-RSA-AES256-GCM-SHA384'))
})

test('完整設定＋TLS 1.3＋HSTS 半年以上 → A+，沒有 finding', () => {
  const { summary, findings } = gradeTls(good, ctx)
  assert.equal(summary.grade, 'A+')
  assert.deepEqual(findings, [])
  assert.equal(gradeTls(good, { ...ctx, hstsMaxAge: 3600 }).summary.grade, 'A', 'HSTS 太短只拿 A')
})

test('各種問題的等級上限與 finding', () => {
  const cases: Array<[Partial<TlsProbeResult>, Partial<typeof ctx>, string, string]> = [
    [{ legacy: true }, {}, 'C', ''],
    [{ weakCipherAccepted: true }, {}, 'C', 'tls.cipher.weak'],
    [{ nonForwardSecrecyAccepted: true }, {}, 'B', 'tls.cipher.no-forward-secrecy'],
    [{ chain: { authorized: false, error: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', depth: 1, keyType: 'RSA', keyBits: 2048 } }, {}, 'B', 'tls.chain.incomplete'],
    [{ chain: { authorized: false, error: 'DEPTH_ZERO_SELF_SIGNED_CERT', depth: 1, keyType: 'RSA', keyBits: 2048 } }, {}, 'F', 'tls.chain.untrusted'],
    [{ chain: { authorized: true, error: null, depth: 3, keyType: 'RSA', keyBits: 1024 } }, {}, 'B', 'tls.key.small'],
    [{}, { certExpired: true }, 'F', ''],
    [{}, { hostnameMismatch: true }, 'F', ''],
    [{ tls13: false }, {}, 'A', 'tls.protocol.no-tls13'],
  ]
  for (const [probe, context, grade, rule] of cases) {
    const result = gradeTls({ ...good, ...probe }, { ...ctx, ...context })
    assert.equal(result.summary.grade, grade, JSON.stringify(probe) + JSON.stringify(context))
    if (rule) assert.ok(result.findings.some(f => f.rule === rule), `expected ${rule}`)
  }
})

test('過期或主機名不符時，不重複報「不被信任」', () => {
  const probe = { ...good, chain: { authorized: false, error: 'CERT_HAS_EXPIRED', depth: 2, keyType: 'RSA', keyBits: 2048 } }
  assert.ok(!gradeTls(probe, { ...ctx, certExpired: true }).findings.some(f => f.rule === 'tls.chain.untrusted'))
})

test('對本機自簽 TLS server 實際握手：量到協定、套件、自簽、TLS 1.3', async t => {
  let dir = ''
  try { execFileSync('openssl', ['version']) } catch { t.skip('沒有 openssl'); return }
  dir = mkdtempSync(join(tmpdir(), 'tlsprobe-'))
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' })
    const server = tls.createServer({ key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')), minVersion: 'TLSv1.2' }, socket => socket.end())
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const port = (server.address() as any).port
    try {
      const probe = await probeTlsAddress('127.0.0.1', port, 'localhost')
      assert.equal(probe.negotiated?.protocol, 'TLSv1.3')
      assert.ok(probe.negotiated?.cipher, 'cipher recorded')
      assert.equal(probe.tls13, true)
      assert.equal(probe.legacy, false)
      assert.equal(probe.chain?.authorized, false)
      assert.equal(probe.chain?.error, 'DEPTH_ZERO_SELF_SIGNED_CERT')
      assert.equal(probe.chain?.keyType, 'RSA')
      assert.equal(probe.chain?.keyBits, 2048)
      assert.equal(probe.chain?.signatureAlgorithm, 'sha256WithRSAEncryption')
      const graded = gradeTls(probe, { ...ctx, host: 'localhost' })
      assert.equal(graded.summary.grade, 'F', '自簽憑證 → F')
    } finally { server.close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('I4：弱簽章演算法（SHA-1／MD5）報 high 並把等級壓到 B；SHA-256 不報', () => {
  const weak = gradeTls({ ...good, chain: { ...good.chain!, signatureAlgorithm: 'sha1WithRSAEncryption' } }, ctx)
  const finding = weak.findings.find(f => f.rule === 'tls.cert.sha1_signature')
  assert.equal(finding?.severity, 'high')
  assert.equal(finding?.evidence.signatureAlgorithm, 'sha1WithRSAEncryption')
  assert.equal(weak.summary.grade, 'B')
  for (const ok of ['sha256WithRSAEncryption', 'ecdsaWithSHA384', 'Ed25519', null, undefined]) {
    assert.ok(!gradeTls({ ...good, chain: { ...good.chain!, signatureAlgorithm: ok } }, ctx).findings.some(f => f.rule === 'tls.cert.sha1_signature'), String(ok))
  }
  for (const bad of ['sha1WithRSAEncryption', 'ecdsaWithSHA1', 'dsaWithSHA1', 'md5WithRSAEncryption']) assert.ok(isWeakSignatureAlgorithm(bad), bad)
})

test('I4：從憑證 DER 讀簽章演算法 OID（手工組的最小 DER）', () => {
  const certificate = (oid: number[]) => {
    const tbs = Buffer.from([0x30, 0x03, 0x02, 0x01, 0x01])
    const algorithm = Buffer.from([0x30, oid.length + 4, 0x06, oid.length, ...oid, 0x05, 0x00])
    const signature = Buffer.from([0x03, 0x02, 0x00, 0xaa])
    const body = Buffer.concat([tbs, algorithm, signature])
    return Buffer.concat([Buffer.from([0x30, body.length]), body])
  }
  const sha1Rsa = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x05]
  const sha256Rsa = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b]
  assert.equal(certificateSignatureAlgorithm(certificate(sha1Rsa)), 'sha1WithRSAEncryption')
  assert.equal(certificateSignatureAlgorithm(certificate(sha256Rsa)), 'sha256WithRSAEncryption')
  assert.equal(certificateSignatureAlgorithm(Buffer.from([0x01, 0x02])), null)
  assert.equal(certificateSignatureAlgorithm(null), null)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dnsFindings } from '../server/services/security-scan/dns'

const deps = (txt: Record<string, string[]>, opts: { mx?: boolean; caa?: Record<string, boolean> } = {}) => ({
  lookupFn: (async () => [{ address: '93.184.216.34', family: 4 }]) as any,
  resolveMxFn: (async () => opts.mx === false ? [] : [{ exchange: 'mx.example.com', priority: 10 }]) as any,
  resolveTxtFn: (async (name: string) => { if (!txt[name]) throw new Error('ENODATA'); return txt[name]!.map(value => [value]) }) as any,
  resolveCaaFn: (async (name: string) => { if (!opts.caa?.[name]) throw new Error('ENODATA'); return [{ critical: 0, issue: 'letsencrypt.org' }] }) as any,
})
const rules = async (host: string, d: any) => (await dnsFindings(host, `https://${host}/`, d)).findings.map(f => `${f.rule}:${f.severity}`).sort()
// MTA-STS／TLS-RPT 都有時，下面的 SPF／DMARC 測試只看各自的規則
const mailTransport = { '_mta-sts.shop.example.com': ['v=STSv1; id=20261207'], '_smtp._tls.shop.example.com': ['v=TLSRPTv1; rua=mailto:tls@example.com'] }

test('SPF：+all 是 high、沒有 all 或 ?all 是 low、~all／-all 沒問題、多筆是 permerror', async () => {
  const dmarc = { '_dmarc.shop.example.com': ['v=DMARC1; p=reject'], ...mailTransport }
  const caa = { caa: { 'example.com': true } }
  assert.deepEqual(await rules('shop.example.com', deps({ 'shop.example.com': ['v=spf1 include:_spf.google.com +all'], ...dmarc }, caa)), ['dns.spf.permissive:high'])
  assert.deepEqual(await rules('shop.example.com', deps({ 'shop.example.com': ['v=spf1 include:_spf.google.com'], ...dmarc }, caa)), ['dns.spf.permissive:low'])
  assert.deepEqual(await rules('shop.example.com', deps({ 'shop.example.com': ['v=spf1 mx ~all'], ...dmarc }, caa)), [])
  assert.deepEqual(await rules('shop.example.com', deps({ 'shop.example.com': ['v=spf1 mx -all', 'v=spf1 a -all'], ...dmarc }, caa)), ['dns.spf.multiple:medium'])
})

test('DMARC p=none 只監看；CAA 會往上層網域繼承，沒有 MX 也檢查 CAA', async () => {
  assert.deepEqual(await rules('shop.example.com', deps({ 'shop.example.com': ['v=spf1 -all'], '_dmarc.shop.example.com': ['v=DMARC1; p=none; rua=mailto:x@example.com'], ...mailTransport }, { caa: { 'example.com': true } })),
    ['dns.dmarc.monitor_only:low'])
  assert.deepEqual(await rules('www.example.org', deps({}, { mx: false })), ['dns.caa.missing:info'], 'no MX: mail checks skipped, CAA still checked')
  assert.deepEqual(await rules('www.example.org', deps({}, { mx: false, caa: { 'example.org': true } })), [])
})

test('MTA-STS 與 TLS-RPT：有 MX 才檢查，缺少時是 info；記錄要有正確的版本標記', async () => {
  const base = { 'shop.example.com': ['v=spf1 -all'], '_dmarc.shop.example.com': ['v=DMARC1; p=reject'] }
  const caa = { caa: { 'example.com': true } }
  assert.deepEqual(await rules('shop.example.com', deps(base, caa)), ['dns.mta_sts.missing:info', 'dns.tls_rpt.missing:info'])
  assert.deepEqual(await rules('shop.example.com', deps({ ...base, '_mta-sts.shop.example.com': ['v=STSv1; id=1'], '_smtp._tls.shop.example.com': ['not a tls-rpt record'] }, caa)), ['dns.tls_rpt.missing:info'])
  assert.deepEqual(await rules('shop.example.com', deps({ ...base, ...mailTransport }, caa)), [])
  assert.deepEqual(await rules('www.example.org', deps({}, { mx: false, caa: { 'example.org': true } })), [], 'no MX: no MTA-STS / TLS-RPT findings')
  const finding = (await dnsFindings('shop.example.com', 'https://shop.example.com/', deps(base, caa))).findings.find(f => f.rule === 'dns.mta_sts.missing')!
  assert.deepEqual(finding.refs, ['https://datatracker.ietf.org/doc/html/rfc8461'])
})

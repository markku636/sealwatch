// server/services/security-scan/dns.ts
// DNS 建議檢查：只有該 host 有 MX（確實收／寄信）時才要求 SPF／DMARC，
// 避免把不寄信的網站（例如 uptime 後台）誤判為弱點。全部為被動 DNS 查詢，不打第三方。

import { lookup, resolveCaa, resolveMx, resolveTxt, Resolver } from 'node:dns/promises'
import { isIP } from 'node:net'
import type { SecurityFinding } from '../../../shared/types/security-scan'
import { isForbiddenAddress } from '../monitor/checkers/http-request'

type FindingInput = Omit<SecurityFinding, 'key'>

// CAA 查詢最多走 4 層，每層 1.5 秒、不重試：DNS 慢時不拖垮整份掃描
const caaResolver = new Resolver({ timeout: 1500, tries: 1 })
const boundedCaa: typeof resolveCaa = (name: string) => caaResolver.resolveCaa(name)

export interface DnsDeps {
  lookupFn?: typeof lookup
  resolveTxtFn?: typeof resolveTxt
  resolveMxFn?: typeof resolveMx
  resolveCaaFn?: typeof resolveCaa
}

export async function dnsFindings(
  host: string, url: string, deps: DnsDeps,
): Promise<{ findings: FindingInput[]; warnings: string[] }> {
  const lookupFn = deps.lookupFn || lookup
  const resolveTxtFn = deps.resolveTxtFn || resolveTxt
  const resolveMxFn = deps.resolveMxFn || resolveMx
  const warnings: string[] = []
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookupFn(host, { all: true })
  if (!addresses.length || addresses.some(({ address }) => isForbiddenAddress(address, false))) {
    return { findings: [], warnings: ['DNS_SKIPPED: destination denied'] }
  }

  const findings: FindingInput[] = []
  // CAA（RFC 8659）：限定哪些 CA 能替網域簽憑證；會沿父網域往上繼承，所以一路查到可註冊網域。
  if (!isIP(host)) {
    const resolveCaaFn = deps.resolveCaaFn || boundedCaa
    const labels = host.split('.')
    let found = false, lookedUp = 0
    for (let i = 0; i < labels.length - 1 && lookedUp < 4; i++, lookedUp++) {
      try { if ((await resolveCaaFn(labels.slice(i).join('.'))).some(record => record.issue !== undefined || record.issuewild !== undefined)) { found = true; break } } catch { /* 沒有記錄就往上一層 */ }
    }
    if (!found) findings.push({
      rule: 'dns.caa.missing', category: 'dns', severity: 'info',
      title: '沒有 CAA 記錄', detail: `${host} 與其上層網域都沒有 CAA 記錄：任何公開 CA 都能替這個網域簽發憑證。`,
      recommendation: '發布 CAA 記錄，只允許實際使用的 CA（例如 0 issue "letsencrypt.org"），並可加 iodef 接收違規通知。',
      location: { url, host }, evidence: { host }, cwe: ['CWE-295'],
      refs: ['https://datatracker.ietf.org/doc/html/rfc8659'], tags: ['passive', 'dns'],
    })
  }

  let mx: Awaited<ReturnType<typeof resolveMx>> = []
  try { mx = await resolveMxFn(host) } catch { mx = [] }
  if (!mx.length) {
    // 沒有 MX 就沒有寄信身分可驗證，SPF／DMARC 不適用。
    return { findings, warnings: ['DNS_MAIL_SKIPPED: no MX records'] }
  }

  const txt = async (name: string): Promise<string[]> => {
    try { return (await resolveTxtFn(name)).map(parts => parts.join('')) } catch { return [] }
  }
  const spfRecords = (await txt(host)).filter(value => /^v=spf1\b/i.test(value))
  const spf = spfRecords[0]
  if (spfRecords.length > 1) findings.push({
    rule: 'dns.spf.multiple', category: 'dns', severity: 'medium',
    title: '有多筆 SPF 記錄', detail: `${host} 有 ${spfRecords.length} 筆 v=spf1 記錄；依 RFC 7208 這是 permerror，收件端會當作沒有 SPF。`,
    recommendation: '合併成一筆 SPF 記錄。',
    location: { url, host }, evidence: { host, records: spfRecords.length }, cwe: [],
    refs: ['https://datatracker.ietf.org/doc/html/rfc7208#section-4.5'], tags: ['passive', 'dns'],
  })
  const spfAll = spf ? (/\s([+?~-]?)all\b/i.exec(` ${spf}`)?.[1] ?? null) : null
  if (spf && spfRecords.length === 1 && (spfAll === null || spfAll === '+' || spfAll === '' || spfAll === '?')) findings.push({
    rule: 'dns.spf.permissive', category: 'dns', severity: spfAll === '+' || spfAll === '' ? 'high' : 'low',
    title: spfAll === '+' || spfAll === '' ? 'SPF 允許任何人寄信（+all）' : 'SPF 沒有拒絕未授權的寄件者',
    detail: spfAll === null ? 'SPF 記錄沒有 all 機制，未列出的伺服器結果是 neutral。' : `SPF 結尾是 ${spfAll || '+'}all：未列出的伺服器${spfAll === '?' ? '結果是 neutral' : '也會通過'}。`,
    recommendation: '以 ~all（軟失敗）或 -all（拒絕）結尾，並搭配 DMARC。',
    location: { url, host }, evidence: { host, spf: spf.slice(0, 240) }, cwe: [],
    refs: ['https://datatracker.ietf.org/doc/html/rfc7208'], tags: ['passive', 'dns'],
  })
  if (!spf) findings.push({
    rule: 'dns.spf.missing', category: 'dns', severity: 'low',
    title: '未發現 SPF 記錄', detail: `${host} 有 MX 但沒有 v=spf1 TXT 記錄。`,
    recommendation: '為寄信網域發布 SPF 記錄，降低冒名寄信風險。',
    location: { url, host }, evidence: { host }, cwe: [],
    refs: ['https://datatracker.ietf.org/doc/html/rfc7208'], tags: ['passive', 'dns'],
  })
  const dmarc = (await txt(`_dmarc.${host}`)).find(value => /^v=dmarc1\b/i.test(value))
  if (!dmarc) findings.push({
    rule: 'dns.dmarc.missing', category: 'dns', severity: 'medium',
    title: '未發現 DMARC 記錄', detail: `_dmarc.${host} 沒有 v=DMARC1 TXT 記錄。`,
    recommendation: '先發布 SPF／DKIM，再逐步啟用 DMARC（p=none 起步）。',
    location: { url, host }, evidence: { host }, cwe: [],
    refs: ['https://datatracker.ietf.org/doc/html/rfc7489'], tags: ['passive', 'dns'],
  })
  const policy = dmarc ? /\bp\s*=\s*(none|quarantine|reject)\b/i.exec(dmarc)?.[1]?.toLowerCase() : null
  if (dmarc && (policy === 'none' || !policy)) findings.push({
    rule: 'dns.dmarc.monitor_only', category: 'dns', severity: 'low',
    title: 'DMARC 只監看、不處置（p=none）', detail: `_dmarc.${host} 的政策是 ${policy ? 'p=none' : '缺少 p='}：冒名信不會被隔離或拒收。`,
    recommendation: '確認報告中的合法寄件來源都通過後，逐步改為 p=quarantine，再到 p=reject。',
    location: { url, host }, evidence: { host, dmarc: dmarc.slice(0, 240) }, cwe: [],
    refs: ['https://datatracker.ietf.org/doc/html/rfc7489#section-6.3'], tags: ['passive', 'dns'],
  })
  // MTA-STS（RFC 8461）與 TLS-RPT（RFC 8460）：要求寄給本網域的信走驗證過的 TLS，並回報失敗（參考 Hardenize、MXToolbox）。
  // 只查 TXT，不抓 https://mta-sts.<host>/.well-known/mta-sts.txt（那是另一個主機，被動掃描不額外送請求）。
  const mtaSts = (await txt(`_mta-sts.${host}`)).find(value => /^v=STSv1\b/i.test(value))
  if (!mtaSts) findings.push({
    rule: 'dns.mta_sts.missing', category: 'dns', severity: 'info',
    title: '沒有 MTA-STS', detail: `_mta-sts.${host} 沒有 v=STSv1 TXT 記錄：寄到這個網域的信可能被降級成未加密或未驗證的連線。`,
    recommendation: '發布 _mta-sts TXT 記錄，並在 https://mta-sts.<網域>/.well-known/mta-sts.txt 提供政策（先 mode: testing）。',
    location: { url, host }, evidence: { host }, cwe: ['CWE-319'],
    refs: ['https://datatracker.ietf.org/doc/html/rfc8461'], tags: ['passive', 'dns'],
  })
  const tlsRpt = (await txt(`_smtp._tls.${host}`)).find(value => /^v=TLSRPTv1\b/i.test(value))
  if (!tlsRpt) findings.push({
    rule: 'dns.tls_rpt.missing', category: 'dns', severity: 'info',
    title: '沒有 TLS-RPT', detail: `_smtp._tls.${host} 沒有 v=TLSRPTv1 TXT 記錄：其他郵件伺服器遇到 TLS 問題時無法回報給你。`,
    recommendation: '發布 _smtp._tls TXT 記錄（例如 v=TLSRPTv1; rua=mailto:tls-reports@<網域>），與 MTA-STS 一起使用。',
    location: { url, host }, evidence: { host }, cwe: [],
    refs: ['https://datatracker.ietf.org/doc/html/rfc8460'], tags: ['passive', 'dns'],
  })
  return { findings, warnings }
}

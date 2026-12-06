// D4：DNS 監控（參考 Datadog DNS test、UptimeRobot DNS）。
// 用指定的 resolver（IP＋連接埠）查詢一種記錄型別；選填「預期值」：逗號分隔，每個都必須出現在結果中（不分大小寫、忽略結尾的點）。
// resolver 位址走與 HTTP 相同的禁止位址規則（metadata、link-local 等），可取消、有逾時上限；心跳只存固定碼。
import { Resolver } from 'node:dns/promises'
import { isIP } from 'node:net'
import type { CheckResult } from '../checker'
import { isForbiddenAddress } from './http-request'

export const DNS_RECORD_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'CAA', 'SRV', 'SOA', 'PTR'] as const
export type DnsRecordType = (typeof DNS_RECORD_TYPES)[number]

export interface DnsConfig { name: string; type: DnsRecordType; server: string | null; port: number; expected: string[] }

const messages: Record<string, string> = {
  CHECK_OK: 'Records resolved',
  CONFIG_ERROR: 'Hostname, record type and resolver are not valid',
  DESTINATION_DENIED: 'Resolver address is not permitted',
  DNS_NO_RECORDS: 'No records of this type',
  DNS_MISMATCH: 'Records did not include the expected values',
  DNS_ERROR: 'DNS query failed',
  TIMEOUT: 'DNS query timed out',
  DNS_RESOLVED: 'Records exist but the check expects none',
}

export function parseDnsConfig(monitor: any): DnsConfig | null {
  const name = typeof monitor.hostname === 'string' ? monitor.hostname.trim().replace(/\.$/, '') : ''
  if (!name || name.length > 253 || !/^[A-Za-z0-9_.:*-]+$/.test(name)) return null
  const type = String(monitor.dnsRecordType || 'A').toUpperCase()
  if (!(DNS_RECORD_TYPES as readonly string[]).includes(type)) return null
  const rawServer = typeof monitor.dnsResolver === 'string' ? monitor.dnsResolver.trim().replace(/^\[|\]$/g, '') : ''
  if (rawServer && !isIP(rawServer)) return null
  const port = monitor.port === undefined || monitor.port === null || monitor.port === '' ? 53 : Number(monitor.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  const expected = typeof monitor.expectedValue === 'string'
    ? monitor.expectedValue.split(',').map((value: string) => normalize(value)).filter(Boolean).slice(0, 20)
    : []
  return { name, type: type as DnsRecordType, server: rawServer || null, port, expected }
}

function normalize(value: string): string { return value.trim().toLowerCase().replace(/\.$/, '') }

/** 把各型別的結果轉成可比對的字串。 */
export async function queryRecords(resolver: Pick<Resolver, 'resolve4' | 'resolve6' | 'resolveCname' | 'resolveMx' | 'resolveTxt' | 'resolveNs' | 'resolveCaa' | 'resolveSrv' | 'resolveSoa' | 'resolvePtr'>, name: string, type: DnsRecordType): Promise<string[]> {
  switch (type) {
    case 'A': return resolver.resolve4(name)
    case 'AAAA': return resolver.resolve6(name)
    case 'CNAME': return resolver.resolveCname(name)
    case 'MX': return (await resolver.resolveMx(name)).map(r => `${r.priority} ${r.exchange}`)
    case 'TXT': return (await resolver.resolveTxt(name)).map(parts => parts.join(''))
    case 'NS': return resolver.resolveNs(name)
    case 'CAA': return (await resolver.resolveCaa(name)).map(r => `${r.critical} ${r.issue !== undefined ? `issue ${r.issue}` : r.issuewild !== undefined ? `issuewild ${r.issuewild}` : r.iodef !== undefined ? `iodef ${r.iodef}` : ''}`.trim())
    case 'SRV': return (await resolver.resolveSrv(name)).map(r => `${r.priority} ${r.weight} ${r.port} ${r.name}`)
    case 'SOA': { const soa = await resolver.resolveSoa(name); return [`${soa.nsname} ${soa.hostmaster} ${soa.serial}`] }
    case 'PTR': return resolver.resolvePtr(name)
  }
}

/** 每個預期值都要等於某一筆記錄，或（多欄位記錄如 MX）等於記錄中以空白分隔的某一欄。 */
export function recordsMatch(records: string[], expected: string[]): boolean {
  const normalized = records.map(normalize)
  return expected.map(normalize).every(value => normalized.some(record => record === value || record.split(/\s+/).map(normalize).includes(value)))
}

export function dnsFailureCode(error: unknown, aborted: boolean): string {
  if (aborted) return 'TIMEOUT'
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  if (code === 'ENODATA' || code === 'ENOTFOUND') return 'DNS_NO_RECORDS'
  if (code === 'ETIMEOUT' || code === 'ECANCELLED') return 'TIMEOUT'
  return 'DNS_ERROR'
}

export async function checkDnsRecords(monitor: any, startTime: number, externalSignal?: AbortSignal, makeResolver: (timeoutMs: number) => Resolver = timeoutMs => new Resolver({ timeout: timeoutMs, tries: 1 })): Promise<CheckResult> {
  const result = (code: string, passed: boolean): CheckResult => {
    const up = monitor.upsideDown === true ? !passed : passed
    return { status: up ? 1 : 0, ping: Date.now() - startTime, msg: up && !passed ? 'Check passed (inverted)' : messages[code] || 'DNS check failed', code: up ? 'CHECK_OK' : passed ? 'DNS_RESOLVED' : code }
  }
  const config = parseDnsConfig(monitor)
  const timeout = Number(monitor.timeout || 48)
  // 設定錯誤、禁止位址不受反轉模式影響
  if (!config || !Number.isFinite(timeout) || timeout < 0.05 || timeout > 120) return { status: 0, ping: 0, msg: messages.CONFIG_ERROR!, code: 'CONFIG_ERROR' }
  if (config.server && isForbiddenAddress(config.server, monitor.strictPrivate === true ? false : undefined)) {
    return { status: 0, ping: 0, msg: messages.DESTINATION_DENIED!, code: 'DESTINATION_DENIED' }
  }
  const remaining = Math.max(1, Math.ceil(startTime + timeout * 1000 - Date.now()))
  const deadline = AbortSignal.timeout(remaining)
  const signal = externalSignal ? AbortSignal.any([deadline, externalSignal]) : deadline
  if (signal.aborted) return result('TIMEOUT', false)
  const resolver = makeResolver(remaining)
  if (config.server) resolver.setServers([isIP(config.server) === 6 ? `[${config.server}]:${config.port}` : `${config.server}:${config.port}`])
  const cancel = () => resolver.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const records = await queryRecords(resolver, config.name, config.type)
    if (!records.length) return result('DNS_NO_RECORDS', false)
    if (config.expected.length && !recordsMatch(records, config.expected)) return result('DNS_MISMATCH', false)
    return result('CHECK_OK', true)
  } catch (error) {
    return result(dnsFailureCode(error, signal.aborted), false)
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

/**
 * 監控詳情頁顯示的「目標」：HTTP 類是 URL；TCP 是 主機:連接埠（IPv6 加中括號）；
 * DNS 是「名稱 (記錄型別)」，有自訂 resolver 時加「@ resolver:連接埠」——DNS 的 port 是 resolver 的，不是名稱的。
 */
export interface MonitorTarget { text: string; href: string | null }

export function monitorTarget(monitor: { type?: string | null; url?: string | null; hostname?: string | null; port?: number | null; dnsRecordType?: string | null; dnsResolver?: string | null }): MonitorTarget | null {
  if (monitor.url) return { text: monitor.url, href: /^https?:\/\//i.test(monitor.url) ? monitor.url : null }
  const host = (monitor.hostname || '').trim()
  if (!host) return null
  const bracket = (value: string) => value.includes(':') && !value.startsWith('[') ? `[${value}]` : value
  if (monitor.type === 'dns') {
    const resolver = (monitor.dnsResolver || '').trim()
    const via = resolver ? ` @ ${bracket(resolver)}${monitor.port && monitor.port !== 53 ? `:${monitor.port}` : ''}` : ''
    return { text: `${host} (${(monitor.dnsRecordType || 'A').toUpperCase()})${via}`, href: null }
  }
  return { text: monitor.port ? `${bracket(host)}:${monitor.port}` : host, href: null }
}

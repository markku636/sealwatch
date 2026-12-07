// Checkly-style incident impact → overall status mapping.
const INCIDENT_STATUS: Record<string, string> = {
  major: 'major-outage',
  partial: 'partial-outage',
  degraded: 'degraded-performance',
  maintenance: 'maintenance',
}
const SEVERITY = ['operational', 'maintenance', 'degraded-performance', 'partial-outage', 'major-outage']

export function raiseStatusByIncidents(current: string, incidents: Array<{ impact?: string | null; updates?: Array<{ status?: string }> }>): string {
  // paused（頁面上的監控全部暫停）與 unknown 一樣是最低嚴重度，進行中的事件仍會把它往上提
  let status = SEVERITY.includes(current) || current === 'paused' ? current : 'unknown'
  for (const incident of incidents) {
    if (incident.updates?.[0]?.status === 'resolved') continue
    const candidate = INCIDENT_STATUS[String(incident.impact || '')]
    if (candidate && SEVERITY.indexOf(candidate) > SEVERITY.indexOf(status)) status = candidate
  }
  return status
}

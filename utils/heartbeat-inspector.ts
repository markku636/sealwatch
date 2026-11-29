export interface HeartbeatInspectionBeat {
  status?: number | null
  time?: unknown
  ping?: number | null
  msg?: string | null
  checkCode?: string | null
  assertionResults?: unknown
}

export function describeHeartbeat(beat: HeartbeatInspectionBeat | null, scoreMode = false) {
  if (!beat) return null
  const status = Number(beat.status)
  const labels: Record<number, string> = {0:'Down', 1:'Up', 2:'Pending', 3:'Maintenance'}
  const tones: Record<number, string> = {0:'text-red-400', 1:'text-green-500', 2:'text-secondary', 3:'text-yellow-500'}
  const time = beat.time ? String(beat.time) : ''
  return {
    timeUtc: time ? new Date(time).toISOString().slice(0, 19).replace('T',' ') : '—',
    statusLabel: labels[status] || 'Unknown',
    tone: tones[status] || 'text-secondary',
    ping: typeof beat.ping === 'number' ? `${beat.ping}${scoreMode ? '/100' : 'ms'}` : '—',
    msg: beat.msg || labels[status] || '—',
    checkCode: beat.checkCode || '—',
    hasAssertions: !!(beat.assertionResults && typeof beat.assertionResults === 'object'),
  }
}

export function heartbeatEventQuery(beat: HeartbeatInspectionBeat | null) {
  if (!beat) return ''
  return String(beat.checkCode || beat.msg || '').trim()
}

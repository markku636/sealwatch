export interface HeartbeatWindowBeat {
  status?: number | null
  time?: unknown
  [key: string]: unknown
}

export function summarizeHeartbeatWindow(beats: Array<HeartbeatWindowBeat | null>) {
  const filled = beats.filter((beat): beat is HeartbeatWindowBeat => !!beat)
  const count = (status: number) => filled.filter(beat => beat.status === status).length
  const up = count(1), down = count(0), maintenance = count(3)
  const unknown = filled.length - up - down - maintenance
  const empty = beats.length - filled.length

  let currentUpStreak = 0
  for (let i = beats.length - 1; i >= 0; i--) {
    if (!beats[i]) continue // trailing padding means "no data", not a break in the streak
    if (beats[i]?.status === 1) currentUpStreak++
    else break
  }

  let longestDownStreak = 0, running = 0
  for (const beat of beats) {
    if (beat?.status === 0) running++
    else running = 0
    if (running > longestDownStreak) longestDownStreak = running
  }

  const observed = up + down + maintenance
  const times = filled.map(beat => new Date(String(beat.time)).getTime()).filter(value => Number.isFinite(value))
  const windowStart = times.length ? new Date(Math.min(...times)).toISOString().slice(0, 16) : null
  const windowEnd = times.length ? new Date(Math.max(...times)).toISOString().slice(0, 16) : null
  return {
    up, down, maintenance, unknown, empty, total: beats.length,
    uptimePct: observed ? Math.round(up / observed * 10000) / 100 : null,
    currentUpStreak, longestDownStreak,
    windowStart: windowStart ? String(windowStart).slice(0, 16) : null,
    windowEnd: windowEnd ? String(windowEnd).slice(0, 16) : null,
  }
}

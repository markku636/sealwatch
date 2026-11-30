export interface OutageBeat {
  status?: number | null
  time?: unknown
  checkCode?: string | null
}

export interface OutageEpisode {
  start: string | null
  end: string | null
  durationMs: number | null
  checkCode: string | null
  checks: number
  ongoing?: boolean
}

export function summarizeOutages(newestFirst: Array<OutageBeat | null>, intervalSeconds = 60) {
  const chronological = [...newestFirst].reverse()
  const episodes: OutageEpisode[] = []
  let current: OutageEpisode | null = null
  const stamp = (value: unknown) => {
    const time = new Date(String(value)).getTime()
    return Number.isFinite(time) ? time : null
  }

  for (const beat of chronological) {
    if (!beat || beat.status !== 0) {
      current = null
      continue
    }
    if (!current) {
      current = {start: stamp(beat.time) ? new Date(stamp(beat.time)!).toISOString().slice(0, 16) : null,
        end: null, durationMs: null, checkCode: beat.checkCode || null, checks: 0}
      episodes.push(current)
    }
    if (beat.checkCode) current.checkCode = beat.checkCode
    current.checks++
    const time = stamp(beat.time)
    if (time !== null) {
      current.end = new Date(time + Math.max(1, intervalSeconds) * 1000).toISOString().slice(0, 16)
      if (current.start) {
        const startMs = Date.parse(`${current.start}:00.000Z`)
        current.durationMs = time + Math.max(1, intervalSeconds) * 1000 - startMs
      }
    }
  }

  // A still-open outage has no completed recovery time; including it keeps
  // MTTR artificially low while the incident is in progress.
  if (current) current.ongoing = true
  const timed = episodes.filter(episode => typeof episode.durationMs === 'number') as Array<OutageEpisode & {durationMs:number}>
  const completed = timed.filter(episode => !episode.ongoing)
  return {
    count: episodes.length,
    longestMs: timed.length ? Math.max(...timed.map(episode => episode.durationMs)) : null,
    mttrMs: completed.length ? Math.round(completed.reduce((sum, episode) => sum + episode.durationMs, 0) / completed.length) : null,
    recent: episodes.slice(-3).reverse(),
  }
}

export function formatDuration(ms: number | null) {
  if (ms === null) return '—'
  const minutes = Math.round(ms / 60000)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return minutes % 60 ? `${hours}h ${minutes % 60}m` : `${hours}h`
}

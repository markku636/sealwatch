export interface CadenceBeat { time?: unknown; [key:string]: unknown }

export function summarizeCadence(beats: Array<CadenceBeat | null>, configuredIntervalSec = 60, now: number | null = null) {
  const times = beats.filter((beat): beat is CadenceBeat => !!beat && !!beat.time)
    .map(beat => new Date(String(beat.time)).getTime())
    .filter(value => Number.isFinite(value))
    .sort((a, b) => a - b)
  const gaps = times.slice(1).map((time, index) => (time - times[index]!) / 1000).filter(value => value > 0)
  const sortedGaps = [...gaps].sort((a, b) => a - b)
  const observedSec = sortedGaps.length
    ? (() => { const mid = Math.floor(sortedGaps.length / 2); return sortedGaps.length % 2 ? sortedGaps[mid]! : Math.round((sortedGaps[mid-1]! + sortedGaps[mid]!) / 2) })()
    : configuredIntervalSec
  const intervalSec = observedSec > 0 ? observedSec : configuredIntervalSec
  const ageSec = now === null || !times.length ? null : Math.max(0, Math.floor((now - times[times.length-1]!) / 1000))
  const delayed = ageSec !== null && ageSec > 2 * intervalSec
  const ageText = ageSec === null ? '—'
    : ageSec < 60 ? `${ageSec}s ago`
    : ageSec < 3600 ? `${Math.floor(ageSec/60)}m ago`
    : `${Math.floor(ageSec/3600)}h ago`
  return {intervalSec, observedSec, ageSec, delayed, ageText}
}

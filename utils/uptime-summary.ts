export interface UptimeDay {
  date?: unknown
  uptime?: number
}

/** Summary buckets mirror the heatmap colour thresholds, so cards and cells agree. */
export function summarizeUptimeDays(days: UptimeDay[], total = days.length) {
  const valid = days.filter(day => typeof day.uptime === 'number' && Number.isFinite(day.uptime)) as Array<UptimeDay & {uptime:number}>
  return {
    healthyDays: valid.filter(day => day.uptime >= 99).length,
    degradedDays: valid.filter(day => day.uptime >= 90 && day.uptime < 99).length,
    outageDays: valid.filter(day => day.uptime < 90).length,
    unknownDays: Math.max(0, total - valid.length),
  }
}

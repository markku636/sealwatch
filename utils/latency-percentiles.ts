export interface LatencyBucket {
  ping?: number | null
  count?: number | null
  down?: number | null
}

export function summarizeLatency(buckets: LatencyBucket[], precision = 2) {
  const values = buckets
    .map(bucket => bucket?.ping === null || bucket?.ping === undefined ? NaN : Number(bucket.ping))
    .filter(value => Number.isFinite(value) && value >= 0)
    .sort((a, b) => a - b)
  const round = (value: number) => Math.round(value * 10 ** precision) / 10 ** precision
  const at = (fraction: number) => values.length ? round(values[Math.min(values.length - 1, Math.ceil(values.length * fraction) - 1)]!) : null
  const p95 = at(0.95)
  let slow = 0, downBuckets = 0, totalChecks = 0
  for (const bucket of buckets) {
    const ping = Number(bucket?.ping)
    downBuckets += Number(bucket?.down) > 0 ? 1 : 0
    totalChecks += Number(bucket?.count) || 0
    if (p95 !== null && Number.isFinite(ping) && ping > p95) slow += 1
  }
  return {
    p50: at(0.5), p95, p99: at(0.99),
    min: values.length ? round(values[0]!) : null,
    max: values.length ? round(values[values.length - 1]!) : null,
    slow, downBuckets, totalChecks,
  }
}

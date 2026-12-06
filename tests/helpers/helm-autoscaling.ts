import { readFileSync } from 'node:fs'

const TEMPLATE = new URL('../../deploy/helm/uptime-api/templates/autoscaling.yaml', import.meta.url)

/** chart 裡寫死的排程型別清單（KEDA postgresql trigger 用）。 */
export function chartScheduledTypes(): string[] {
  const text = readFileSync(TEMPLATE, 'utf8')
  const match = /\$scheduledTypes := "([^"]+)"/.exec(text)
  if (!match) throw new Error('autoscaling.yaml: $scheduledTypes not found')
  return match[1]!.split(',').map(type => type.trim().replace(/^'|'$/g, ''))
}

/** 渲染後的 KEDA 查詢（等同 helm 的 printf）。 */
export function chartQueueQuery(): string {
  const text = readFileSync(TEMPLATE, 'utf8')
  const match = /printf "(SELECT count\(\*\) FROM monitors[^"]+)" \$scheduledTypes/.exec(text)
  if (!match) throw new Error('autoscaling.yaml: queue query not found')
  return match[1]!.replace('%s', chartScheduledTypes().map(type => `'${type}'`).join(','))
}

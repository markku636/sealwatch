#!/usr/bin/env node
// 建立幾個 Website Security audit 範例監控（2026-12-08 使用者要求「整合完並設定幾個網站」）。
// 用法：SEALWATCH_API_KEY=… node scripts/create-wsa-examples.mjs --url https://uptime.226network.com [--workspace <id>] [--environment <id>] [--dry-run]
// API key 需要 write scope。依名稱冪等：已有同名監控就略過，不會重複建立或改動既有監控。
// 只有自家網站跑安全掃描；競品只做網站健檢（被動掃描也會探測 /.env、/.git 等路徑，不對別人的網站做）。

const SITES = [
  { name: 'Website Security audit · esim.226network.com', url: 'https://esim.226network.com/', security: true },
  { name: 'Website Security audit · 226network.com', url: 'https://226network.com/', security: true },
  { name: 'Website Security audit · ai-gen.226network.com', url: 'https://ai-gen.226network.com/', security: true },
  { name: 'Website Security audit · uptime.226network.com', url: 'https://uptime.226network.com/', security: true },
  { name: 'Website audit · airalo.com (competitor)', url: 'https://www.airalo.com/', security: false },
]

function parseArgs(argv) {
  const options = { dryRun: false }
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index]
    const value = () => { const next = argv[++index]; if (!next) throw new Error(`${flag} needs a value`); return next }
    if (flag === '--url') options.url = value().replace(/\/+$/, '')
    else if (flag === '--workspace') options.workspace = value()
    else if (flag === '--environment') options.environment = value()
    else if (flag === '--dry-run') options.dryRun = true
    else throw new Error(`Unknown option ${flag}`)
  }
  if (!options.url) throw new Error('--url is required')
  return options
}

export function exampleMonitor(site) {
  return {
    name: site.name,
    type: 'website-security-audit',
    url: site.url,
    interval: 86400,
    timeout: 60,
    active: true,
    body: JSON.stringify({
      url: site.url,
      audit: { minScore: 60 },
      security: site.security ? { minScore: 60, failOn: 'high', alertOnNew: true } : { enabled: false },
    }),
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const key = process.env.SEALWATCH_API_KEY
  if (!key && !options.dryRun) throw new Error('SEALWATCH_API_KEY is required (write scope)')
  const headers = { 'content-type': 'application/json', 'x-api-key': key || '',
    ...(options.workspace ? { 'x-workspace-id': options.workspace } : {}), ...(options.environment ? { 'x-environment-id': options.environment } : {}) }
  if (options.dryRun) { for (const site of SITES) console.info(JSON.stringify(exampleMonitor(site))); return }
  const existing = new Set()
  let cursor = null
  do {
    const response = await fetch(`${options.url}/api/v1/monitors?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { headers })
    if (!response.ok) throw new Error(`List monitors failed: HTTP ${response.status}`)
    const json = await response.json()
    for (const monitor of json.data || []) existing.add(monitor.name)
    cursor = json.page?.hasMore ? json.page.nextCursor : null
  } while (cursor)
  for (const site of SITES) {
    if (existing.has(site.name)) { console.info(`skip  ${site.name} (already exists)`); continue }
    const response = await fetch(`${options.url}/api/v1/monitors`, { method: 'POST', headers, body: JSON.stringify(exampleMonitor(site)) })
    if (!response.ok) throw new Error(`Create ${site.name} failed: HTTP ${response.status} ${await response.text().catch(() => '')}`.slice(0, 300))
    const json = await response.json()
    console.info(`added ${site.name} → #${json.data?.id}`)
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(error => { console.error(error.message || error); process.exit(1) })

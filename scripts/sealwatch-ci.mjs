#!/usr/bin/env node
// SealWatch CI 部署閘門 CLI（零依賴，Node 18+ 內建 fetch）。
// 呼叫 POST /api/v1/ci/gate，印出每個監控的結果；退出碼：0 通過、1 未通過、2 參數／API／網路錯誤。
//
//   SEALWATCH_API_KEY=uk_xxx node scripts/sealwatch-ci.mjs --url https://sealwatch.example.com --tag release-gate --timeout 90
//   node scripts/sealwatch-ci.mjs --url ... --monitor 12 --monitor 34 --allow-maintenance
import { pathToFileURL } from 'node:url'

export const USAGE = `Usage: sealwatch-ci --url <base> (--tag <name> | --monitor <id> [--monitor <id> ...])
                    [--timeout <seconds 1-120>] [--allow-maintenance] [--workspace <id>] [--environment <id>]
Environment: SEALWATCH_API_KEY (required), SEALWATCH_URL (default for --url)
Exit codes: 0 passed, 1 failed, 2 usage/API/network error`

export function parseArgs(argv, env = {}) {
  const options = { url: env.SEALWATCH_URL, monitors: [], allowMaintenance: false }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i], value = () => {
      const next = argv[++i]
      if (next === undefined || next.startsWith('--')) throw new Error(`${flag} needs a value`)
      return next
    }
    if (flag === '--url') options.url = value()
    else if (flag === '--tag') options.tag = value()
    else if (flag === '--monitor') options.monitors.push(...value().split(',').map(item => Number(item.trim())))
    else if (flag === '--timeout') options.timeout = Number(value())
    else if (flag === '--allow-maintenance') options.allowMaintenance = true
    else if (flag === '--workspace') options.workspace = value()
    else if (flag === '--environment') options.environment = value()
    else if (flag === '--help' || flag === '-h') options.help = true
    else throw new Error(`Unknown option ${flag}`)
  }
  if (options.help) return options
  if (!options.url) throw new Error('--url (or SEALWATCH_URL) is required')
  if (!/^https?:\/\//.test(options.url)) throw new Error('--url must start with http:// or https://')
  if (!env.SEALWATCH_API_KEY) throw new Error('SEALWATCH_API_KEY is not set')
  if (Boolean(options.tag) === Boolean(options.monitors.length)) throw new Error('Give either --tag or --monitor')
  if (options.monitors.some(id => !Number.isSafeInteger(id) || id <= 0)) throw new Error('--monitor needs positive integer ids')
  if (options.timeout !== undefined && (!Number.isInteger(options.timeout) || options.timeout < 1 || options.timeout > 120)) {
    throw new Error('--timeout must be 1-120 seconds')
  }
  return options
}

export function formatResults(result) {
  const rows = result.results.map(row => [row.passed ? 'PASS' : 'FAIL', String(row.id), row.name, row.outcome, row.checkCode || '-'])
  const header = ['RESULT', 'ID', 'MONITOR', 'OUTCOME', 'CHECK CODE']
  const widths = header.map((title, column) => Math.max(title.length, ...rows.map(row => row[column].length)))
  const line = row => row.map((cell, column) => cell.padEnd(widths[column])).join('  ').trimEnd()
  const verdict = result.passed ? `Gate passed: ${result.results.length} monitor(s) up` : `Gate failed: ${result.failed} of ${result.results.length} monitor(s) not up`
  return [line(header), ...rows.map(line), '', `${verdict} (${Math.round((result.durationMs || 0) / 100) / 10}s)`].join('\n')
}

export async function run(argv, { env = process.env, fetchImpl = globalThis.fetch, out = console.log, err = console.error } = {}) {
  let options
  try { options = parseArgs(argv, env) } catch (error) { err(`sealwatch-ci: ${error.message}\n${USAGE}`); return 2 }
  if (options.help) { out(USAGE); return 0 }
  const body = { ...(options.tag ? { tag: options.tag } : { monitorIds: options.monitors }),
    ...(options.timeout !== undefined ? { timeoutSeconds: options.timeout } : {}), ...(options.allowMaintenance ? { allowMaintenance: true } : {}) }
  const headers = { 'content-type': 'application/json', 'x-api-key': env.SEALWATCH_API_KEY,
    ...(options.workspace ? { 'x-workspace-id': options.workspace } : {}), ...(options.environment ? { 'x-environment-id': options.environment } : {}) }
  let response
  try {
    response = await fetchImpl(new URL('/api/v1/ci/gate', options.url).toString(), {
      method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(((options.timeout ?? 60) + 30) * 1000),
    })
  } catch (error) { err(`sealwatch-ci: request failed: ${error.message}`); return 2 }
  const text = await response.text()
  let parsed
  try { parsed = JSON.parse(text) } catch { parsed = undefined }
  if (!response.ok || !parsed || !Array.isArray(parsed.results)) {
    err(`sealwatch-ci: API returned ${response.status}: ${parsed?.message || text.slice(0, 200)}`)
    return 2
  }
  out(formatResults(parsed))
  return parsed.passed ? 0 : 1
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  run(process.argv.slice(2)).then(code => { process.exitCode = code })
}

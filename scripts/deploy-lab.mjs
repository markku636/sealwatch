#!/usr/bin/env node
// 把目前這份工作副本部署到 lab 的 uptime-api（artifact 模式）—— 在 v-terminal 主機上執行。
//
//   node scripts/deploy-lab.mjs              # 完整：build → 打包 → 載入 → migration → 上線 → 驗證
//   node scripts/deploy-lab.mjs --dry-run    # 只印出每個階段要寫的 values，不改任何東西
//   node scripts/deploy-lab.mjs --skip-build # 沿用現有 .output（確定是這個 commit 的乾淨 build 才用）
//
// 流程照 docs/GITOPS_DEMO_DEPLOYMENT_PLAN.md 的 Stage B／C／D：
// 所有 chart 修改、commit、同步都走 v-terminal MCP（deploy_read_chart_file → deploy_write_chart_file →
// deploy_commit_push（只帶這個 chart 的 path）→ deploy_sync_release → deploy_sync_status）；
// 叢集只用 kubectl 做唯讀等待（wait／rollout status）。任一步失敗就停：舊版本繼續運行（application.artifactSha 沒改）。
//
// 環境變數：VTERM_DIR（v-terminal repo，預設 ~/projects/vibe-coding-terminal）、ARTIFACT_HOST（loader 抓檔用的 LAN IP，
// 預設自動偵測第一個非內部 IPv4）、ARTIFACT_TTL_SECONDS（短命檔案伺服器的硬期限，預設 300）。
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, networkInterfaces } from 'node:os'
import path from 'node:path'
import { parseDocument } from 'yaml'

const NAMESPACE = 'uptime-api-demo-20261114'
const RELEASE = 'uptime-api'
const CHART = `${NAMESPACE}/${RELEASE}`
const VALUES = 'values-lab.yaml'
const ENVIRONMENT = 'lab'
// DEPLOY_SITES：逗號分隔，覆寫要驗證的網址（演練用）
const SITES = (process.env.DEPLOY_SITES || 'https://uptime.226network.com/login,https://uptime.markkulab.net/login').split(',').map(url => url.trim()).filter(Boolean)

const args = new Set(process.argv.slice(2))
const dryRun = args.has('--dry-run')
const skipBuild = args.has('--skip-build')
const VTERM = process.env.VTERM_DIR || path.join(homedir(), 'projects/vibe-coding-terminal')
const MCP = path.join(VTERM, 'scripts/console-e2e/mcp-call.mjs')
const TTL = Math.min(600, Math.max(60, Number(process.env.ARTIFACT_TTL_SECONDS) || 300))

const log = (...parts) => console.info(`[deploy ${new Date().toISOString().slice(11, 19)}]`, ...parts)
let released = false
function fail(message) {
  console.error(`\n✗ ${message}\n  ${released ? '新版本已寫入 values 並同步（application.artifactSha 已改）；請到 v-terminal 佈署管理看 Pod 狀態。' : '舊版本仍在運行（application.artifactSha 未改）。'}`)
  process.exit(1)
}
// 全部用非同步的子程序：同一個程序裡還開著 artifact 檔案伺服器，
// 用 execFileSync／spawnSync 會卡住 event loop，loader 連上來也等不到回應（2026-12-08 第一次部署就是這樣逾時）。
const execFileAsync = promisify(execFile)
function run(command, argv, options = {}) {
  return new Promise(resolve => {
    const child = spawn(command, argv, { stdio: 'inherit', ...options, env: { ...process.env, ...(options.env || {}) } })
    child.on('exit', code => { if (code !== 0) fail(`${command} ${argv.join(' ')} 失敗（exit ${code}）`); resolve() })
    child.on('error', error => fail(`${command} 無法執行：${error.message}`))
  })
}
async function capture(command, argv) { return (await execFileAsync(command, argv, { encoding: 'utf8' })).stdout.trim() }

/** 呼叫 v-terminal MCP 工具，回傳工具輸出裡的 JSON */
async function mcp(tool, input) {
  let out
  try {
    out = (await execFileAsync('node', [MCP, tool, JSON.stringify(input)], { encoding: 'utf8', env: { ...process.env, MCP_CALL_TIMEOUT_MS: '180000' }, maxBuffer: 32 * 1024 * 1024 })).stdout
  } catch (error) { fail(`MCP ${tool} 失敗：${String(error.stdout || '') + String(error.stderr || error.message)}`.slice(0, 1500)) }
  const start = out.indexOf('{'), end = out.lastIndexOf('}')
  if (start < 0) fail(`MCP ${tool} 沒有回傳 JSON：${out.slice(0, 500)}`)
  return JSON.parse(out.slice(start, end + 1))
}

async function readValues() {
  const result = await mcp('deploy_read_chart_file', { chartPath: CHART, relPath: VALUES })
  if (typeof result.content !== 'string') fail(`讀不到 ${CHART}/${VALUES}`)
  return parseDocument(result.content)
}

/** 改 values-lab.yaml → commit＋push（只帶這個 chart）→ 同步 → 等同步結束 */
async function applyValues(stage, mutate) {
  const doc = await readValues()
  mutate(doc)
  // lineWidth 0：長網址不要被摺成多行（YAML 合法但難讀）
  const content = doc.toString({ lineWidth: 0 })
  if (dryRun) { log(`(dry-run) ${stage} 要寫的 ${VALUES}：\n${content}`); return }
  await mcp('deploy_write_chart_file', { chartPath: CHART, relPath: VALUES, content })
  await mcp('deploy_commit_push', { message: `chore(${RELEASE}): ${stage}`, paths: [CHART] })
  const started = await mcp('deploy_sync_release', { name: RELEASE, namespace: NAMESPACE, chartPath: CHART, environment: ENVIRONMENT })
  const jobId = started.jobId || started.statusRef?.args?.jobId || started.job?.jobId
  if (!jobId) fail(`${stage}：同步沒有回 jobId：${JSON.stringify(started).slice(0, 500)}`)
  for (let attempt = 0; attempt < 40; attempt++) {
    const status = await mcp('deploy_sync_status', { jobId, waitSec: 45 })
    if (status.status === 'success') { log(`${stage}：同步完成`); return }
    if (status.status === 'failed') fail(`${stage}：同步失敗：${JSON.stringify(status).slice(0, 1500)}`)
  }
  fail(`${stage}：同步 30 分鐘仍未結束（jobId ${jobId}）`)
}

async function waitJob(name, seconds) {
  if (dryRun) return
  log(`等 Job ${name} 完成（最多 ${seconds} 秒）`)
  await run('kubectl', ['wait', '-n', NAMESPACE, '--for=condition=complete', `job/${name}`, `--timeout=${seconds}s`])
}

function lanAddress() {
  if (process.env.ARTIFACT_HOST) return process.env.ARTIFACT_HOST
  for (const list of Object.values(networkInterfaces())) for (const item of list || []) if (item.family === 'IPv4' && !item.internal) return item.address
  fail('找不到 LAN IPv4；用 ARTIFACT_HOST 指定')
}

/** 只提供一個檔案的 GET／HEAD，硬期限 TTL 秒；不列目錄、不收其他路徑 */
function serveArtifact(file, sha) {
  const route = `/${sha}.tgz`
  const sockets = new Set()
  const server = createServer((req, res) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || req.url !== route) { res.writeHead(404).end(); return }
    res.writeHead(200, { 'content-type': 'application/gzip', 'content-length': statSync(file).size })
    if (req.method === 'HEAD') { res.end(); return }
    createReadStream(file).pipe(res)
  })
  server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)) })
  const host = lanAddress()
  return new Promise(resolve => server.listen(0, host, () => {
    const close = () => { for (const socket of sockets) socket.destroy(); server.close() }
    const timer = setTimeout(() => { log('artifact 檔案伺服器到期，已關閉'); close() }, TTL * 1000)
    timer.unref()
    resolve({ url: `http://${host}:${server.address().port}${route}`, close: () => { clearTimeout(timer); close() } })
  }))
}

async function main() {
  if (!existsSync('package.json') || !existsSync('scripts/package-runtime-artifact.mjs')) fail('請在 SealWatch repo 根目錄執行')
  if (!existsSync(MCP)) fail(`找不到 ${MCP}（用 VTERM_DIR 指定 v-terminal repo）`)
  const commit = await capture('git', ['rev-parse', '--short', 'HEAD'])
  const dirty = await capture('git', ['status', '--porcelain', '--untracked-files=no'])
  if (dirty) fail(`工作副本有未 commit 的改動，artifact 必須對應一個 commit：\n${dirty}`)
  if (Number(process.versions.node.split('.')[0]) !== 24) log(`⚠️ 目前 Node ${process.version}；執行環境是 Node 24（artifactImage node:24），native 模組可能不相容`)
  log(`部署 commit ${commit} → ${ENVIRONMENT} ${CHART}${dryRun ? '（dry-run）' : ''}`)

  // 1. build＋打包（單一、乾淨的 build；並行 build 會讓 .output chunk 不一致）
  if (!skipBuild && !dryRun) {
    await run('npx', ['prisma', 'generate'])
    await run('npx', ['nuxi', 'build'], { env: { NODE_OPTIONS: '--max-old-space-size=8192' } })
  }
  let artifact = { sha256: 'DRY_RUN_SHA256', bytes: 0, archive: '' }
  if (!dryRun) {
    await run('node', ['scripts/package-runtime-artifact.mjs'])
    artifact = JSON.parse(readFileSync('.data/artifacts/artifact.json', 'utf8'))
  }
  const sha = artifact.sha256
  log(`artifact ${sha}（${artifact.bytes} bytes）`)
  const current = await readValues()
  const next = (key) => (Number(current.getIn(key)) || 0) + 1
  const loadAttempt = next(['artifact', 'load', 'attempt'])
  const migrationAttempt = next(['migration', 'attempt'])

  // 2. Stage B：短命檔案伺服器 → loader Job 把 artifact 放進 PVC（驗 SHA 與大小）
  const served = dryRun ? { url: 'http://<lan-ip>:<port>/<sha>.tgz', close: () => {} } : await serveArtifact(artifact.archive, sha)
  try {
    await applyValues(`load artifact ${sha.slice(0, 12)}`, doc => {
      doc.setIn(['artifact', 'enabled'], true)
      doc.setIn(['artifact', 'sha256'], sha)
      doc.setIn(['artifact', 'sizeBytes'], String(artifact.bytes))
      doc.setIn(['artifact', 'sourceUrl'], served.url)
      doc.setIn(['artifact', 'load', 'enabled'], true)
      doc.setIn(['artifact', 'load', 'attempt'], loadAttempt)
    })
    await waitJob(`uptime-artifact-${sha.slice(0, 12)}-${loadAttempt}`, 300)
  } finally { served.close() }
  log('artifact 已載入，檔案伺服器已關閉')

  // 3. Stage C：關掉 loader、清掉下載網址，從 PVC 跑 migration
  await applyValues(`migrate ${sha.slice(0, 12)}`, doc => {
    doc.setIn(['artifact', 'load', 'enabled'], false)
    doc.setIn(['artifact', 'sourceUrl'], '')
    doc.setIn(['migration', 'enabled'], true)
    doc.setIn(['migration', 'artifactSha'], sha)
    doc.setIn(['migration', 'attempt'], migrationAttempt)
  })
  await waitJob(`uptime-migrate-${sha.slice(0, 12)}-${migrationAttempt}`, 300)

  // 4. Stage D：應用程式換成新 artifact（API 與 worker 各 2 個 Pod 滾動更新）
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(4, 12)
  await applyValues(`release ${commit} (${sha.slice(0, 12)})`, doc => {
    doc.setIn(['migration', 'enabled'], false)
    doc.setIn(['application', 'enabled'], true)
    doc.setIn(['application', 'artifactSha'], sha)
    doc.setIn(['application', 'migratedSha'], sha)
    doc.setIn(['application', 'restartToken'], `${commit}-${stamp}`)
  })
  released = !dryRun
  if (!dryRun) for (const role of ['api', 'worker']) await run('kubectl', ['rollout', 'status', '-n', NAMESPACE, `deploy/uptime-${role}`, '--timeout=300s'])

  // 5. 驗證兩個網域
  if (!dryRun) {
    for (const url of SITES) {
      let code = 0
      for (let attempt = 0; attempt < 12 && code !== 200; attempt++) {
        try { code = (await fetch(url, { redirect: 'manual' })).status } catch { code = 0 }
        if (code !== 200) await new Promise(resolve => setTimeout(resolve, 5000))
      }
      if (code !== 200) fail(`${url} 回 ${code}`)
      log(`${url} 200`)
    }
    // 確認線上跑的是這次打包的 build（只看 200 分不出新舊版）
    const expected = JSON.parse(readFileSync('.output/public/_nuxt/builds/latest.json', 'utf8')).id
    const origin = new URL(SITES[0]).origin
    let served = ''
    for (let attempt = 0; attempt < 12 && served !== expected; attempt++) {
      try { served = (await (await fetch(`${origin}/_nuxt/builds/latest.json`, { cache: 'no-store' })).json()).id } catch { served = '' }
      if (served !== expected) await new Promise(resolve => setTimeout(resolve, 5000))
    }
    if (served !== expected) fail(`線上 build ${served || '（讀不到）'} 不是這次的 ${expected}（Pod 可能還沒換完，或 CDN 快取）`)
    log(`線上 build ${expected} ✓`)
  }
  log(`✓ 完成：commit ${commit}、artifact ${sha.slice(0, 12)}`)
  log('範例網站（可選）：SEALWATCH_API_KEY=<write key> node scripts/create-wsa-examples.mjs --url https://uptime.226network.com')
}

main().catch(error => fail(error?.stack || String(error)))

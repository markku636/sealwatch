/**
 * R7 — site-compare scheduling integration test.
 *
 * Run with the disposable-DB harness on the 55465 PostgreSQL port-forward (do NOT
 * use 55464 — that belongs to another session), e.g.:
 *
 *   TEST_PG_ADMIN_URL=postgresql://uptime@127.0.0.1:55465/postgres \
 *     node scripts/test-integration.mjs tests/site-compare-scheduling.integration.test.ts
 *
 * scripts/test-integration.mjs creates the one-off database, sets DATABASE_URL /
 * TEST_BASE_URL and boots the app with APP_ROLE=all. Every fixture below (user,
 * workspace, monitors, Bruno suite) lives in that disposable DB and is removed
 * by cleanup() at the end.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import {
  base, prisma, user, workspace, cleanup, request, data,
  type Identity, type Scope,
} from './helpers/http'
import { supportedScheduledTypes } from '../server/services/monitor/runtime-config'
import { monitorSummary } from '../server/utils/serialize'
import { claimMonitors } from '../server/services/monitor/leases'
import { checkSiteCompare } from '../server/services/monitor/checkers/site-audit-checker'

const pause = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
async function until(condition: () => Promise<boolean> | boolean, timeout = 5000): Promise<boolean> {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await condition()) return true
    await pause(25)
  }
  return false
}

// A minimal, valid Bruno collection used only to prove the existing suite
// scheduler contract (scheduleIntervalSec) still works after R7.
const brunoManifest = {
  collectionId: 'r7-site-compare-suite',
  name: 'R7 Bruno schedule probe',
  files: [
    { path: 'bruno.json', content: JSON.stringify({ name: 'R7 suite', version: '1', type: 'collection' }) },
    {
      path: 'health.bru',
      content: [
        'meta {', '  name: Health', '  type: http', '  seq: 1', '}', '',
        'get {', '  url: http://127.0.0.1:1/health', '  body: none', '  auth: none', '}', '',
        'assert {', '  res.status: eq 200', '}', '',
      ].join('\n'),
    },
  ],
}

test('site-compare is schedulable: R5 DTO, lease allowlist, R4 checker, Bruno suite intact', { timeout: 90000 }, async () => {
  let identity: Identity | undefined
  let scope: Scope | undefined
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  try {
    identity = await user('site-compare-r7')
    scope = await workspace(identity, 'Site compare R7')

    // 1. Create a site-compare monitor directly through the API.
    const urlA = 'http://127.0.0.1:1/a'
    const urlB = 'http://127.0.0.1:1/b'
    const created = await data(await request('/api/v1/monitors', 'POST', identity, scope, {
      name: 'Site compare R7 monitor',
      type: 'site-compare',
      url: urlA,
      active: true,
      interval: 10,
      body: JSON.stringify({ urlA, urlB, minScore: 60 }),
    }))
    const id = Number(created.data.id)
    assert.ok(Number.isInteger(id) && id > 0, 'created monitor has an id')

    // 2. GET -> R5 DTO exposes scheduleSupported / runtimeStatus.
    const fetched = await data(await request(`/api/v1/monitors/${id}`, 'GET', identity, scope))
    assert.equal(fetched.data.type, 'site-compare')
    assert.equal(fetched.data.active, true)
    assert.equal(fetched.data.interval, 10)
    assert.equal(fetched.data.scheduleSupported, true, 'scheduleSupported === true (R5 DTO)')
    assert.equal(fetched.data.runtimeStatus, 'scheduled', 'runtimeStatus === scheduled (R5 DTO)')
    const savedBody = JSON.parse(fetched.data.body)
    assert.equal(savedBody.urlA, urlA)
    assert.equal(savedBody.urlB, urlB)
    assert.equal(savedBody.minScore, 60)

    // 3. Lease-claim verification.
    //    Chosen verification = "direct claimMonitors" (the primary option from the
    //    brief), backed by deterministic R5 DTO/allowlist + R4 unit assertions so
    //    the result never depends on worker timing alone. The harness app also runs a
    //    live worker (APP_ROLE=all), so once we make the row due either our explicit
    //    claim or the worker's SKIP LOCKED poll will hold a lease. We accept either
    //    as proof that site-compare is in claimMonitors' type allowlist; we do NOT
    //    fabricate a worker run.
    assert.ok(supportedScheduledTypes.includes('site-compare'), 'R5 supportedScheduledTypes contains site-compare')
    const serialised = monitorSummary({ id, workspaceId: scope.workspaceId, environmentId: scope.environmentId, name: 'x', type: 'site-compare', active: true, interval: 10, heartbeats: [] } as any)
    assert.equal(serialised.scheduleSupported, true, 'serialize monitorSummary marks site-compare schedulable')
    assert.equal(serialised.runtimeStatus, 'scheduled', 'serialize monitorSummary marks site-compare scheduled')

    await prisma.monitor.update({ where: { id }, data: { active: true, nextCheckAt: new Date('2000-01-01T00:00:00Z') } })
    const leases = await claimMonitors('r7-site-compare-claim', 1, 60000, prisma)
    const claimEvidence = await until(async () => {
      if (leases.some((lease: any) => lease.id === id)) return true // our explicit claim won
      const row = await prisma.monitor.findUnique({ where: { id }, select: { leaseOwner: true } })
      if (row?.leaseOwner) return true                              // live worker holds the lease
      return (await prisma.heartbeat.count({ where: { monitorId: id } })) > 0 // worker ran + committed it
    })
    assert.ok(claimEvidence, 'site-compare monitor is eligible for worker lease claim')

    // 3b. R4 checkSiteCompare unit behaviour with mock deps (no real HTTP / DB writes).
    const savedSummaries: any[] = []
    const fakeReport = (url: string, score: number, tlsStatus: string): any => ({
      url, finalUrl: url, checkedAt: new Date().toISOString(), durationMs: 1, score, grade: 'A',
      checks: [{ id: 'tls', label: 'TLS', status: tlsStatus, summary: 'ok' }],
    })
    const deps: any = {
      audit: async ({ url }: { url: string }) => fakeReport(url, url.endsWith('/a') ? 90 : 70, url.endsWith('/a') ? 'pass' : 'fail'),
      saveCompareReport: async (_monitorId: number, summary: any) => { savedSummaries.push(summary) },
    }
    const outcome = await checkSiteCompare(
      { id: 987654, type: 'site-compare', url: urlA, includeTrialResponse: false, body: JSON.stringify({ urlA, urlB, minScore: 60 }) } as any,
      Date.now(), undefined, deps,
    )
    assert.equal(outcome.status, 1, 'both scores >= minScore -> UP')
    assert.equal(outcome.ping, 70, 'ping stores the lower of the two scores (0-100)')
    assert.equal(outcome.code, 'COMPARE_OK')
    assert.equal(savedSummaries.length, 1, 'de-sensitised compare-report summary is written')
    const summary = savedSummaries[0]
    assert.equal(summary.viewportLabel, 'compare-report')
    assert.equal(summary.scoreA, 90)
    assert.equal(summary.scoreB, 70)
    assert.equal(summary.scoreDelta, 20)
    assert.equal(summary.minScore, 60)
    assert.ok(Array.isArray(summary.differentCheckIds))
    assert.deepEqual(summary.diffCheckIds, summary.differentCheckIds)

    // 4. Existing Bruno suite scheduler is unaffected: scheduleIntervalSec can
    //    still be set/cleared on a real suite. (R7 touches no Bruno code.)
    const preview = await data(await request('/api/v1/bruno/tests/preview', 'POST', identity, scope, brunoManifest))
    assert.equal(preview.ok, true, JSON.stringify(preview.issues))
    const suite = await data(await request('/api/v1/bruno/tests', 'POST', identity, scope, { ...brunoManifest, digest: preview.digest }))
    const scheduled = await data(await request(`/api/v1/bruno/tests/${suite.data.id}`, 'PUT', identity, scope, { scheduleIntervalSec: 300 }))
    assert.equal(scheduled.data.scheduleIntervalSec, 300, 'Bruno scheduleIntervalSec still settable')
    assert.ok(scheduled.data.nextRunAt, 'Bruno schedule still sets nextRunAt')
    // Disable so the background suite scheduler never executes the dummy URL.
    await data(await request(`/api/v1/bruno/tests/${suite.data.id}`, 'PUT', identity, scope, { scheduleIntervalSec: 0 }))

    // 5. Detail page of the new monitor renders without uncaught page errors.
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    await context.addInitScript('globalThis.__name = (fn) => fn')
    await context.addCookies([
      ...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return { name: part.slice(0, i), value: part.slice(i + 1), url: base } }),
      { name: 'workspace_id', value: String(scope.workspaceId), url: base },
      { name: 'environment_id', value: String(scope.environmentId), url: base },
    ])
    await context.route('**/*', route => ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage()
    const pageErrors: string[] = []
    page.on('pageerror', error => pageErrors.push(error.message))
    // C8：競品基準趨勢——三次比較：領先、被超越、又追回
    const hour = 3600_000, now = Date.now()
    await prisma.heartbeat.createMany({ data: [
      { monitorId: Number(id), status: 1, time: new Date(now - 3 * hour), ping: 90, msg: 'Compare A 90/B 80 · Δ10 (min 60)' },
      { monitorId: Number(id), status: 0, time: new Date(now - 2 * hour), ping: 70, msg: 'Compare A 70/B 95 · Δ25 (min 60) · lead mode · behind by 25' },
      { monitorId: Number(id), status: 0, time: new Date(now - 90 * 60_000), ping: 0, msg: 'Compare failed: TIMEOUT' },
      { monitorId: Number(id), status: 1, time: new Date(now - hour), ping: 88, msg: 'Compare A 88/B 85 · Δ3 (min 60)' },
    ] })
    const series = await data(await request(`/api/v1/monitors/${id}/ping-series?series=compare`, 'GET', identity, scope))
    assert.deepEqual(series.data.map((point: any) => [point.a, point.b]), [[90, 80], [70, 95], [88, 85]], 'only parsed scores leave the API, oldest first')
    assert.ok(!JSON.stringify(series).includes('Compare'), 'raw heartbeat messages are not returned')
    await page.goto(`${base}/monitors/${id}`, { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(800)
    assert.ok(page.url().includes(`/monitors/${id}`), 'detail page stays on the site-compare monitor route')
    const trend = page.getByTestId('compare-trend')
    await trend.getByTestId('compare-trend-summary').waitFor()
    assert.match(await trend.getByTestId('compare-trend-summary').innerText(), /A led in 2 of 3 runs; latest gap \+3\./)
    assert.equal(await trend.getByTestId('compare-overtake').count(), 1, 'one point where B overtook A')
    assert.deepEqual(pageErrors, [], 'site-compare monitor detail page has no page errors')
    await context.close()
  } finally {
    await browser.close().catch(() => {})
    // cleanup() deletes the test monitor (by workspace), the Bruno suite
    // (workspace cascade), the workspace and the one-off test user.
    if (identity && scope) await cleanup([identity], [scope])
  }
})

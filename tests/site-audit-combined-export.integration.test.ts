import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium, type Page} from 'playwright'
import {base,user,workspace,cleanup,type Identity,type Scope} from './helpers/http'

const BAD_URL = 'https://bad.example/a,"b"'
const GOOD_URL = 'https://good.example'
const FORMULA_RISK = '=HYPERLINK("http://evil.test/a,b","risk")'

const AUDIT_ROWS = [
  // Deliberately good-first: the export must follow the combined (worst-first) order.
  { url: GOOD_URL, status: 'ok', score: 95, grade: 'A', finalUrl: null, durationMs: 12, failedChecks: [], error: null, findings: [] },
  { url: BAD_URL, status: 'ok', score: 40, grade: null, finalUrl: null, durationMs: 20, failedChecks: [], error: null,
    findings: [{ id: 'hsts', label: 'Missing HSTS', category: 'headers', severity: 'fail', summary: 'no HSTS', detail: [] }] },
]
const SCAN_ROWS = [
  { url: GOOD_URL, score: 88, grade: null, riskLevel: null, findings: 0, error: null },
  { url: BAD_URL, score: 45, grade: null, riskLevel: FORMULA_RISK, findings: 1, error: null },
]

async function waitForValue(page: Page, selector: string, expected: string) {
  for (let i = 0; i < 50; i++) {
    if (await page.locator(selector).inputValue() === expected) return
    await page.waitForTimeout(100)
  }
  assert.equal(await page.locator(selector).inputValue(), expected, `${selector} is prefilled`)
}

test('combined audit CSV export keeps sorted rows and escaping, and reports copy feedback', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('combined-export-owner')
    scope = await workspace(identity, 'Combined export')
    const context = await browser.newContext({viewport:{width:1280,height:900}, acceptDownloads:true})
    // tsx/esbuild keepNames injects __name() into serialized evaluate callbacks.
    await context.addInitScript('globalThis.__name = (fn) => fn')
    // Deterministic clipboard: record what the page copies instead of relying on headless permissions.
    await context.addInitScript(`Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{writeText: async (text) => { globalThis.__copiedText = text }}})`)
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))

    let auditCalls = 0, scanCalls = 0
    await page.route('**/api/v1/site-audit/batch', async route => {
      auditCalls++
      await route.fulfill({status:200, contentType:'application/json', body:JSON.stringify({ok:true, data:{results:AUDIT_ROWS, passed:1, failed:1, errors:0}})})
    })
    await page.route('**/api/v1/security-scan/batch', async route => {
      scanCalls++
      await route.fulfill({status:200, contentType:'application/json', body:JSON.stringify({ok:true, data:{results:SCAN_ROWS}})})
    })

    const urls = [GOOD_URL, BAD_URL].join('\n')
    await page.goto(`${base}/site-audit?urls=${encodeURIComponent(urls)}&combined=1`)
    await waitForValue(page, 'textarea[aria-label="URLs to audit"]', urls)

    // Combined results are only produced when both batch calls settle (Promise.all).
    await page.locator('#combined-audit').getByRole('button', {name:/Run both/}).click()
    await page.waitForFunction(() => document.querySelectorAll('#combined-audit tbody tr').length === 2)
    assert.equal(auditCalls, 1, 'audit batch was called once')
    assert.equal(scanCalls, 1, 'security batch was called once')
    assert.match(await page.locator('#combined-audit tbody tr').first().innerText(), /bad\.example/, 'table shows the worst row first')

    // Read the actual downloaded bytes — the presence of a download event alone proves nothing.
    const downloadPromise = page.waitForEvent('download')
    await page.locator('#combined-audit').getByRole('button', {name:'Download CSV'}).click()
    const download = await downloadPromise
    assert.match(download.suggestedFilename(), /^site-audit-combined-\d+\.csv$/, 'combined CSV has its own filename')
    const stream = await download.createReadStream()
    let csv = ''
    for await (const chunk of stream) csv += chunk.toString()
    csv = csv.replace(/\r\n/g, '\n')

    const lines = csv.trimEnd().split('\n')
    assert.equal(lines.length, 3, 'header plus two combined rows')
    assert.equal(lines[0], 'url,auditScore,auditGrade,scanScore,risk,findings,worst', 'columns follow the combined table order')
    assert.equal(lines[1], `"https://bad.example/a,""b""","40","","45","'=HYPERLINK(""http://evil.test/a,b"",""risk"")","2","40"`, 'worst row is exported first with quotes, commas and formula escaped')
    assert.equal(lines[2], `"https://good.example","95","A","88","","0","88"`, 'second row has empty CSV cells for null values')
    assert.ok(lines[1].includes('""http://evil.test/a,b""'), 'a comma inside a quoted field stays intact')
    assert.ok(lines[1].includes(`"'=HYPERLINK(`), 'formula-looking values are prefixed with an apostrophe')

    // Copy feedback follows the same copiedKey state as the other copy buttons.
    const copyButton = page.locator('#combined-audit').getByRole('button', {name:/^(Copy combined summary|Copied)$/})
    await copyButton.click()
    await page.locator('#combined-audit').getByRole('button', {name:'Copied', exact:true}).waitFor()
    const copied = await page.evaluate(() => (globalThis as typeof globalThis & {__copiedText?: string}).__copiedText)
    assert.ok(copied?.includes(BAD_URL), 'clipboard holds the combined rows')
    assert.ok(copied?.includes('worst 40'), 'clipboard holds the combined summary text')

    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

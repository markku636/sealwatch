import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium, type Page} from 'playwright'
import {base,user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

// 2026-12-11（計劃書 20261211-1845）：安全檢查在「新增監控」用類型切換建立；下拉只有一項網站安全健檢，
// 兩個勾選決定跑健檢／安全掃描（至少一個）；?type=security-scan|site-audit 是深連結別名、?url= 預填。
const WSA = 'website-security-audit'

async function waitForValue(page: Page, selector: string, expected: string) {
  for (let i = 0; i < 50; i++) {
    if (await page.locator(selector).inputValue() === expected) return
    await page.waitForTimeout(100)
  }
  assert.equal(await page.locator(selector).inputValue(), expected, `${selector} value`)
}

test('security checks are created from the monitor form: aliases, URL prefill, at-least-one guard, edit restore', {timeout:150000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('form-security-types'); scope = await workspace(identity, 'Form security types')
    const context = await browser.newContext({viewport:{width:1280,height:1100}})
    await context.addInitScript('globalThis.__name = (fn) => fn')
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = [], posts: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', req => { if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/v1/monitors') posts.push(req.postData() || '') })
    const typeSelect = page.getByTestId('monitor-type-select')
    const urlInput = page.locator('input[placeholder="https://example.com"]')
    const submit = page.locator('form button[type="submit"]')
    const createdId = async () => {
      await page.waitForURL(url => /\/monitors\/\d+$/.test(url.pathname), {timeout:20000})
      return Number(new URL(page.url()).pathname.split('/').pop())
    }
    const savedBody = async (id: number) => {
      const row = (await data(await request(`/api/v1/monitors/${id}`, 'GET', identity, scope))).data
      assert.equal(row.type, WSA)
      return {row, body: JSON.parse(row.body)}
    }

    // 1. 下拉：網站安全健檢在「網站與安全」分組、只有一項；舊型別不在下拉
    await page.goto(`${base}/monitors/add`, {waitUntil:'networkidle'})
    await typeSelect.waitFor()
    assert.equal(await page.locator('form select').first().getAttribute('data-testid'), 'monitor-type-select', 'type select is the first select in the form')
    const group = typeSelect.locator('optgroup[label="Website & security"]')
    assert.deepEqual(await group.locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value)), [WSA])
    assert.equal((await group.locator('option').innerText()).trim(), 'Website & security audit')
    const values = await typeSelect.locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value))
    assert.ok(!values.includes('security-scan') && !values.includes('site-audit'), values.join('|'))
    assert.ok(await typeSelect.locator('optgroup').count() >= 5, 'options are grouped')
    for (const label of ['HTTP', 'Compare & combine', 'Network', 'Services', 'Other']) {
      assert.equal(await typeSelect.locator(`optgroup[label="${label}"]`).count(), 1, `optgroup ${label}`)
    }
    // 下拉切到 WSA：兩個勾選都勾、兩半都出現
    await typeSelect.selectOption(WSA)
    await page.getByTestId('wsa-parts').waitFor()
    assert.equal(await page.getByTestId('wsa-audit-enabled').isChecked(), true)
    assert.equal(await page.getByTestId('wsa-security-enabled').isChecked(), true)
    await page.getByTestId('site-audit-settings').waitFor()
    await page.getByTestId('wsa-security-settings').waitFor()

    // 2. ?type=security-scan&url= → WSA、只勾安全掃描、網址預填；送出 audit.enabled === false
    const scanUrl = 'https://scan-only.example/path?q=1'
    await page.goto(`${base}/monitors/add?type=security-scan&url=${encodeURIComponent(scanUrl)}`, {waitUntil:'networkidle'})
    await waitForValue(page, '[data-testid="monitor-type-select"]', WSA)
    await waitForValue(page, 'input[placeholder="https://example.com"]', scanUrl)
    assert.equal(await page.getByTestId('wsa-security-enabled').isChecked(), true)
    assert.equal(await page.getByTestId('wsa-audit-enabled').isChecked(), false)
    assert.equal(await page.getByTestId('site-audit-settings').count(), 0, 'audit half is hidden when unchecked')
    await page.getByTestId('wsa-security-settings').waitFor()
    assert.match(await page.getByTestId('wsa-security-exposure-help').innerText(), /verified/)
    await page.getByTestId('monitor-name').fill('Security only from deep link')
    await page.getByTestId('wsa-security-min-score').fill('70'); await page.getByTestId('wsa-security-min-score').blur()
    await page.screenshot({path:'.data/validation-logs/monitor-form-security-only.png', fullPage:true})
    await submit.click()
    const securityId = await createdId()
    const securityOnly = await savedBody(securityId)
    assert.equal(securityOnly.row.interval, 86400, 'daily by default')
    assert.equal(securityOnly.body.url, scanUrl)
    assert.equal(securityOnly.body.audit.enabled, false)
    assert.equal(securityOnly.body.security.minScore, 70)
    assert.equal(securityOnly.body.security.enabled, undefined)

    // 3. ?type=site-audit → 只勾網站健檢；送出 security.enabled === false
    await page.goto(`${base}/monitors/add?type=site-audit&url=${encodeURIComponent('https://audit-only.example/')}`, {waitUntil:'networkidle'})
    await waitForValue(page, '[data-testid="monitor-type-select"]', WSA)
    assert.equal(await page.getByTestId('wsa-audit-enabled').isChecked(), true)
    assert.equal(await page.getByTestId('wsa-security-enabled').isChecked(), false)
    assert.equal(await page.getByTestId('wsa-security-settings').count(), 0)
    await page.getByTestId('site-audit-settings').waitFor()
    await page.getByTestId('monitor-name').fill('Audit only from deep link')
    await submit.click()
    const auditId = await createdId()
    const auditOnly = await savedBody(auditId)
    assert.equal(auditOnly.body.url, 'https://audit-only.example/')
    assert.equal(auditOnly.body.security.enabled, false)
    assert.equal(auditOnly.body.audit?.enabled, undefined)

    // 4. 兩個都取消 → 提示並擋下送出（不呼叫 API），焦點回到勾選
    await page.goto(`${base}/monitors/add?type=${WSA}&url=${encodeURIComponent('https://none.example/')}`, {waitUntil:'networkidle'})
    await page.getByTestId('wsa-parts').waitFor()
    await page.getByTestId('monitor-name').fill('Nothing to run')
    await page.getByTestId('wsa-audit-enabled').uncheck()
    await page.getByTestId('wsa-security-enabled').uncheck()
    const partsError = page.getByTestId('wsa-parts-error')
    await partsError.waitFor()
    assert.match(await partsError.innerText(), /at least one/)
    posts.length = 0
    await submit.scrollIntoViewIfNeeded()
    await submit.click()
    await page.waitForTimeout(500)
    assert.deepEqual(posts, [], 'nothing is posted when both parts are off')
    assert.match(new URL(page.url()).pathname, /\/monitors\/add$/)
    assert.equal(await page.getByTestId('wsa-audit-enabled').evaluate(el => el === document.activeElement), true, 'first checkbox is focused')
    await page.screenshot({path:'.data/validation-logs/monitor-form-wsa-none.png'})
    await page.getByTestId('wsa-security-enabled').check()
    await partsError.waitFor({state:'detached'})

    // 5. 深連結的 ?url= 只接受 http(s)
    await page.goto(`${base}/monitors/add?type=security-scan&url=${encodeURIComponent('javascript:alert(1)')}`, {waitUntil:'networkidle'})
    await waitForValue(page, '[data-testid="monitor-type-select"]', WSA)
    assert.equal(await urlInput.inputValue(), '')

    // 6. 編輯只跑安全的監控：勾選由 body 還原；改設定存檔後仍只跑安全
    await page.goto(`${base}/monitors/${securityId}/edit`, {waitUntil:'networkidle'})
    await page.getByTestId('wsa-parts').waitFor()
    await waitForValue(page, '[data-testid="monitor-type-select"]', WSA)
    assert.equal(await page.getByTestId('wsa-audit-enabled').isChecked(), false)
    assert.equal(await page.getByTestId('wsa-security-enabled').isChecked(), true)
    await waitForValue(page, '[data-testid="wsa-security-min-score"]', '70')
    await page.getByTestId('wsa-security-min-score').fill('65'); await page.getByTestId('wsa-security-min-score').blur()
    await submit.click()
    await page.waitForURL(url => url.pathname === '/monitors', {timeout:20000})
    const edited = await savedBody(securityId)
    assert.equal(edited.body.audit.enabled, false, 'still security-only after saving')
    assert.equal(edited.body.security.minScore, 65)
    assert.equal(edited.body.url, scanUrl)

    // 7. 工具頁「在監控表單中調整後建立」：帶網址開表單、只勾安全掃描
    await page.goto(`${base}/security-scan`, {waitUntil:'networkidle'})
    await page.locator('input[aria-label="Target URL"]').fill('https://from-tool.example/')
    const inForm = page.getByTestId('schedule-in-form')
    for (let i = 0; i < 50 && !((await inForm.getAttribute('href')) || '').includes('from-tool'); i++) await page.waitForTimeout(100)
    assert.equal(await inForm.getAttribute('href'), `/monitors/add?type=security-scan&url=${encodeURIComponent('https://from-tool.example/')}`)
    await inForm.click()
    await page.waitForURL(url => url.pathname === '/monitors/add')
    await waitForValue(page, '[data-testid="monitor-type-select"]', WSA)
    await waitForValue(page, 'input[placeholder="https://example.com"]', 'https://from-tool.example/')
    assert.equal(await page.getByTestId('wsa-audit-enabled').isChecked(), false)
    assert.equal(await page.getByTestId('wsa-security-enabled').isChecked(), true)

    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})

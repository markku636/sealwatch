import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium, type Locator, type Page} from 'playwright'
import {base,user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

// 2026-12-11 使用者回報：/monitors/add 選「網站安全健檢」、名稱空白按「建立」完全沒反應。
// 實測：API 回 400「Name is required」，toast 有出現在 DOM，但 toaster 的定位 class 沒被產生，
// 排在整頁最底下（y≈2967，視窗高 900）—— 看不到。這裡斷言錯誤一定在視窗內。
async function inViewport(page: Page, locator: Locator): Promise<boolean> {
  const box = await locator.boundingBox(), size = page.viewportSize()!
  return !!box && box.width > 0 && box.height > 0 && box.y >= 0 && box.x >= 0 && box.y + box.height <= size.height && box.x + box.width <= size.width
}

test('Add monitor: a blocked or failed create is always visible; example fills the name and creates', {timeout:150000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('create-feedback'); scope = await workspace(identity, 'Create feedback')
    const context = await browser.newContext({viewport:{width:1280,height:900}, locale:'zh-TW'})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = [], posts: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', req => { if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/v1/monitors') posts.push(req.url()) })
    const open = async () => {
      await page.goto(`${base}/zh-TW/monitors/add`, {waitUntil:'networkidle'})
      await page.locator('form select').first().selectOption('website-security-audit')
      await page.getByTestId('audit-example-fill').waitFor()
    }
    const submit = page.locator('form button[type="submit"]')

    // 1. 使用者的步驟：手動填網址、名稱空白、捲到底按「建立監控」→ 不送出，名稱欄位下紅字、捲回並聚焦
    await open()
    await page.locator('input[placeholder="https://example.com"]').fill('https://esim.226network.com/')
    assert.equal(await page.getByTestId('monitor-name').inputValue(), '')
    await submit.scrollIntoViewIfNeeded()
    await submit.click()
    const nameError = page.getByTestId('monitor-name-error')
    await nameError.waitFor()
    assert.equal((await nameError.innerText()).trim(), '請輸入名稱')
    assert.ok(await inViewport(page, nameError), 'name error is scrolled into view')
    assert.equal(await page.getByTestId('monitor-name').evaluate(el => el === document.activeElement), true, 'name field focused')
    assert.equal(await page.getByTestId('monitor-name').getAttribute('aria-invalid'), 'true')
    assert.deepEqual(posts, [], 'blank name is caught before calling the API')
    await page.screenshot({path:'.data/validation-logs/monitor-create-name-required.png'})
    // 一輸入名稱紅字就消失
    await page.getByTestId('monitor-name').fill('官網安全健檢')
    await nameError.waitFor({state:'detached'})

    // 2. API 失敗（原本的根因：toast 在畫面外）→ toast 必須在視窗內
    await page.route('**/api/v1/monitors', route => route.request().method() === 'POST'
      ? route.fulfill({status:400, contentType:'application/json', body:JSON.stringify({statusCode:400, message:'Simulated failure'})})
      : route.continue())
    await submit.scrollIntoViewIfNeeded()
    await submit.click()
    const toast = page.locator('li[role="alert"]').filter({hasText:'無法建立監控'})
    await toast.waitFor()
    assert.match(await toast.innerText(), /Simulated failure/)
    assert.ok(await inViewport(page, toast), `toast must be on screen: ${JSON.stringify(await toast.boundingBox())}`)
    // 不透明底色：否則底下的「建立監控」按鈕會透出來
    assert.notEqual(await toast.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)')
    await page.screenshot({path:'.data/validation-logs/monitor-create-toast-visible.png'})
    // 關得掉：沒有 @keyframes 時若留著 animate-[toast-closed] 會卡住不卸載
    await toast.locator('button').last().click()
    await toast.waitFor({state:'detached', timeout:5000})
    await page.unroute('**/api/v1/monitors')
    assert.match(new URL(page.url()).pathname, /\/monitors\/add$/)

    // 3.「使用範例」帶出名稱，按建立成功跳到詳情頁
    await open()
    await page.getByTestId('audit-example-fill').click()
    assert.equal(await page.getByTestId('monitor-name').inputValue(), '網站安全健檢 · esim.226network.com')
    await submit.click()
    await page.waitForURL(url => /\/monitors\/\d+$/.test(url.pathname), {timeout:20000})
    const id = Number(new URL(page.url()).pathname.split('/').pop())
    const saved = (await data(await request(`/api/v1/monitors/${id}`, 'GET', identity, scope))).data
    assert.equal(saved.type, 'website-security-audit')
    assert.equal(saved.name, '網站安全健檢 · esim.226network.com')
    assert.equal(JSON.parse(saved.body).url, 'https://esim.226network.com/')
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})

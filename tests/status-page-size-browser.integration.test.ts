import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

// 2026-12-08 使用者要求：狀態頁要可以設定分頁與每頁筆數。
// 也鎖住修掉的錯誤：狀態頁設定的每頁筆數在第一次載入時被前端固定送的 limit=5 蓋掉。
test('status page page size: owner default applies on first load, visitors can change it via ?per=', {timeout:180000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('status-page-size')
    scope = await workspace(identity, 'Status page size')
    const ids: number[] = []
    for (let i = 1; i <= 23; i++) {
      const created = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:`Size M-${String(i).padStart(2,'0')}`,type:'http',url:`http://127.0.0.1:${i}/`,active:false,interval:60}))
      ids.push(created.data.id)
    }
    const slug = 'size-' + Date.now()
    await data(await request('/api/v1/status-pages', 'POST', identity, scope, {slug, title:'Page size', perPage:10, monitors: ids}))

    // 訪客（未登入）
    const context = await browser.newContext({viewport:{width:1280,height:1100}})
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    const range = () => page.getByTestId('status-pagination-range').innerText()
    const waitRange = (pattern: RegExp) => page.waitForFunction(source => new RegExp(source).test(document.querySelector('[data-testid=status-pagination-range]')?.textContent || ''), pattern.source)

    await page.goto(`${base}/status/${slug}`)
    await page.getByTestId('status-pagination-range').waitFor()
    assert.match(await range(), /1–10 \/ 23/, 'the owner default (10) applies on the very first load')
    assert.match(await range(), /Page 1 of 3/)
    assert.equal(await page.getByTestId('status-page-size').inputValue(), '10')
    // 所有監控都暫停：頁首狀態是「監控已暫停」，不是「等待第一次檢查」
    await page.getByText('Monitoring paused').first().waitFor()
    assert.deepEqual(await page.getByTestId('status-page-size').locator('option').allInnerTexts(), ['5', '10', '20', '50'])

    // 訪客改成 20：回第 1 頁、寫進網址
    await page.getByTestId('status-page-size').selectOption('20')
    await waitRange(/1–20 \/ 23/)
    await page.waitForFunction(() => new URLSearchParams(location.search).get('per') === '20')
    assert.match(await range(), /Page 1 of 2/)
    await page.locator('.pagination-btn-number', {hasText:/^2$/}).click()
    await waitRange(/21–23 \/ 23/)
    await page.waitForFunction(() => location.search.includes('page=2') && location.search.includes('per=20'))
    // 重新整理（或分享連結）停在同一頁、同一個每頁筆數
    await page.reload()
    await page.getByTestId('status-pagination-range').waitFor()
    await waitRange(/21–23 \/ 23/)
    assert.equal(await page.getByTestId('status-page-size').inputValue(), '20')
    await page.screenshot({path:'.data/validation-logs/status-page-size.png', fullPage:true})

    // 選回狀態頁的預設值：?per= 從網址拿掉
    await page.getByTestId('status-page-size').selectOption('10')
    await waitRange(/1–10 \/ 23/)
    await page.waitForFunction(() => !new URLSearchParams(location.search).has('per') && !new URLSearchParams(location.search).has('page'))

    // 擁有者把預設改成 5：新訪客第一次就看到 5 筆
    assert.equal((await request(`/api/v1/status-pages/${slug}`, 'PUT', identity, scope, {perPage:5})).status, 200)
    await page.goto(`${base}/status/${slug}`)
    await page.getByTestId('status-pagination-range').waitFor()
    await waitRange(/1–5 \/ 23/)
    assert.match(await range(), /Page 1 of 5/)
    // 非法的 ?per= 被忽略，回到預設
    await page.goto(`${base}/status/${slug}?per=999`)
    await page.getByTestId('status-pagination-range').waitFor()
    await waitRange(/1–5 \/ 23/)

    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

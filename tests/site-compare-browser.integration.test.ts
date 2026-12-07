import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,prisma,type Identity,type Scope} from './helpers/http'
import {hydrateMonitor} from '../server/utils/monitor-secrets'

// P8-C1／C3／C7：3 站比較、基準站、最佳／落後標示、安全類別、技術堆疊、單站錯誤隔離。
// 健檢與安全掃描 API 以固定報告攔截（實際 API 會擋私有網段，測試環境也沒有外網）。
const audit = (score: number, grade: string, headers: string) => ({ok:true, data:{url:'', finalUrl:'', checkedAt:new Date().toISOString(), durationMs: 1000 - score * 5, score, grade, redirectChain:[''],
  checks:[{id:'tls',label:'TLS certificate',status:'pass',summary:'valid'},{id:'headers',label:'Security headers',status:headers,summary:headers === 'pass' ? '6/6' : '3/6'}],
  seo:{titleLength: headers === 'pass' ? 52 : 12, descriptionLength: headers === 'pass' ? 120 : null, canonical: headers === 'pass' ? 'https://rival.example/' : null,
    openGraph:{title:true, description: headers === 'pass', image: headers === 'pass'}, twitterCard:null, jsonLdTypes: headers === 'pass' ? ['Organization'] : [],
    h1Count:1, hreflangCount:0, imagesMissingAlt: headers === 'pass' ? 0 : 4, imageCount:6, robots:{noindex:false, nofollow:false}},
  insights:{categories:{performance:{score: headers === 'pass' ? 92 : 58}, seo:{score:80}, security:{score:70}, bestPractices:{score:100}}, issues:[]},
  composition:{htmlBytes:20480, scripts: headers === 'pass' ? 4 : 11, inlineScripts:2, stylesheets:2, images:6, iframes:0, fonts:1, renderBlocking: headers === 'pass' ? 0 : 3,
    thirdPartyHosts: headers === 'pass' ? ['cdn.rival-cdn.net'] : ['www.googletagmanager.com', 'connect.facebook.net', 'static.hotjar.com']}}})
const scan = (score: number, grade: string, findings: Array<{category:string;severity:string}>, tech: string[]) => ({ok:true, data:{url:'', score, grade, riskLevel: findings.length ? 'high' : 'none', findings, fingerprint:{status:200,title:null,server:'nginx',technologies:tech,finalUrl:'',redirects:0}, warnings:[]}})

test('site compare: 3 sites, baseline, best/behind marks, security and technology rows', {timeout:120000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('site-compare-ui')
    scope = await workspace(identity, 'Site compare UI')
    const context = await browser.newContext({viewport:{width:1440,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    const labRequested: boolean[] = []
    await context.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (!['localhost','127.0.0.1'].includes(url.hostname)) return route.abort()
      if (route.request().method() === 'POST' && (url.pathname === '/api/v1/site-audit' || url.pathname === '/api/v1/security-scan')) {
        const posted = JSON.parse(route.request().postData() || '{}')
        const target = String(posted.url || '')
        if (url.pathname === '/api/v1/site-audit') labRequested.push(posted.lab?.device === 'mobile' && posted.lab?.runs === 3)
        const isAudit = url.pathname === '/api/v1/site-audit'
        if (target.includes('broken')) return route.fulfill({status:504, contentType:'application/json', body:JSON.stringify({message:'Target timed out'})})
        const body = target.includes('mine')
          ? (isAudit ? audit(70, 'C', 'warn') : scan(66, 'C', [{category:'headers',severity:'medium'},{category:'cookies',severity:'high'}], ['Nuxt']))
          : (isAudit ? audit(95, 'A', 'pass') : scan(100, 'A', [], ['Next.js', 'React']))
        if (isAudit && posted.lab) (body as any).data.lab = target.includes('mine')
          ? {score:38, device:'mobile', runs:3, lcpMs:3900, fcpMs:1400, cls:0.18, tbtMs:420, requests:96, transferBytes:2_400_000, thirdPartyBytes:900_000}
          : {score:96, device:'mobile', runs:3, loadMs:1800, waterfall:[{url:'https://rival.example/',type:'document',startMs:0,durationMs:300,bytes:20000,thirdParty:false},{url:'https://cdn.rival-cdn.net/app.js',type:'script',startMs:350,durationMs:400,bytes:90000,thirdParty:true}], filmstrip:[{ms:0,image:'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=='},{ms:1200,image:'data:image/jpeg;base64,/9j/4AAQSkZJRgABAg=='}], screenshot:'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==', lcpMs:1600, fcpMs:700, cls:0.01, tbtMs:60, requests:38, transferBytes:700_000, thirdPartyBytes:50_000}
        return route.fulfill({status:200, contentType:'application/json', body:JSON.stringify(body)})
      }
      return route.continue()
    })
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/site-audit`, {waitUntil:'networkidle'})
    const compare = page.getByTestId('site-compare')
    await compare.waitFor()
    await page.waitForTimeout(500) // 等 hydration，避免填值事件在 Vue 接手前遺失
    await compare.getByRole('textbox', {name:/site 1/i}).fill('https://mine.example')
    await compare.getByRole('textbox', {name:/site 2/i}).fill('https://rival.example')
    await compare.getByRole('button', {name:/Add site/}).click()
    await compare.getByRole('textbox', {name:/site 3/i}).fill('https://broken.example')
    await compare.getByTestId('compare-lab').check()
    // C2：手機、3 次取中位數
    await compare.getByTestId('compare-lab-device').selectOption('mobile')
    await compare.getByTestId('compare-lab-runs').selectOption('3')
    await page.getByTestId('site-compare-run').click()
    const table = page.getByTestId('site-compare-table')
    await table.waitFor()

    await compare.screenshot({path:'.data/validation-logs/site-compare.png'})
    const cards = page.getByTestId('site-compare-cards')
    assert.match(await cards.innerText(), /mine\.example[\s\S]*Baseline/)
    assert.match(await cards.innerText(), /broken\.example[\s\S]*Target timed out/, 'a failing site is isolated to its own card')

    const auditRow = table.locator('tr', {hasText:'Website audit score'})
    assert.equal(await auditRow.locator('td.compare-best').count(), 1)
    assert.match(await auditRow.locator('td.compare-best').innerText(), /95 \(A\)/)
    assert.match(await auditRow.locator('td.compare-worst').innerText(), /70 \(C\)/)
    assert.equal(await auditRow.locator('.compare-dot').count(), 1, 'only the rival differs from the baseline (broken site shows "error")' )
    assert.match(await table.locator('tr', {hasText:'Cookies'}).innerText(), /1\s+0/)
    assert.match(await table.locator('tr', {hasText:'Technologies'}).innerText(), /Nuxt[\s\S]*Next\.js, React/)
    // P8-C6：SEO 區塊
    assert.equal(await table.getByRole('rowheader', {name:'SEO'}).or(table.locator('tr.compare-section', {hasText:'SEO'})).count() >= 1, true)
    const canonical = table.locator('tr', {hasText:'Canonical URL'})
    assert.match(await canonical.innerText(), /missing[\s\S]*yes/)
    assert.equal(await canonical.locator('td.compare-best').count(), 1)
    assert.match(await table.locator('tr', {hasText:'Open Graph'}).innerText(), /1\/3[\s\S]*3\/3/)

    // L1：真瀏覽器量測
    assert.ok(labRequested.length >= 3 && labRequested.every(Boolean), 'lab is requested for every site, on mobile with 3 runs')
    assert.match(await table.locator('tr', {hasText:'Measured on'}).innerText(), /Mobile, median of 3 runs[\s\S]*Mobile, median of 3 runs/)
    assert.equal(await page.getByTestId('compare-screenshot').count(), 1, 'only sites with a thumbnail show one')
    assert.deepEqual((await page.getByTestId('compare-card-lab').allInnerTexts()).map(text => text.replace(/\s+/g, ' ').trim()), ['38· LCP 3.9 s', '96· LCP 1.6 s'], 'cards show the lab score and LCP')
    // C4：並排 filmstrip：只有帶 frame 的網站一列；0–1.5 s 共 4 格，第一格與 1.5 s（1.2 s 的新畫面）加框
    const strip = page.getByTestId('filmstrip')
    assert.equal(await strip.getByTestId('filmstrip-row').count(), 1)
    assert.match(await strip.getByTestId('filmstrip-row').innerText(), /rival\.example/)
    assert.equal(await strip.getByTestId('filmstrip-frame').count(), 4)
    assert.equal(await strip.locator('.filmstrip-changed').count(), 2)
    // C5：各站 waterfall（收合；只有有資料的網站）
    const waterfalls = page.getByTestId('compare-waterfalls')
    await waterfalls.locator('summary').click()
    assert.equal(await waterfalls.getByTestId('waterfall').count(), 1)
    assert.equal(await waterfalls.getByTestId('waterfall-row').count(), 2)
    assert.match(await waterfalls.getByTestId('waterfall-row').nth(1).innerText(), /cdn\.rival-cdn\.net[\s\S]*script[\s\S]*88 KB/)
    assert.equal(await waterfalls.locator('.wf-third').count() >= 2, true, 'third-party bar and legend use the third-party colour')
    assert.match(await waterfalls.getByTestId('waterfall-third-party').innerText(), /cdn\.rival-cdn\.net · Requests: 1 · 88 KB/)
    assert.match(await table.locator('tr', {hasText:'Largest Contentful Paint'}).innerText(), /3\.9 s[\s\S]*1\.6 s/)
    assert.match(await table.locator('tr', {hasText:'Cumulative Layout Shift'}).locator('td.compare-best').innerText(), /0\.01/)
    // C11：列印／PDF——只印比較結果：網址欄、批次健檢表單與按鈕隱藏，收合的 waterfall 展開
    await page.evaluate(() => { window.print = () => { (window as any).__printed = true } })
    await page.getByTestId('compare-waterfalls').locator('summary').click()  // 上面打開過，先收合
    await compare.getByTestId('compare-print').click()
    assert.equal(await page.evaluate(() => (window as any).__printed), true)
    assert.equal(await page.locator('[data-testid=compare-waterfalls]').evaluate(el => (el as HTMLDetailsElement).open), true)
    await page.emulateMedia({media:'print'})
    assert.equal(await table.isVisible(), true, 'comparison table is printed')
    assert.equal(await compare.getByRole('textbox', {name:/site 1/i}).isVisible(), false, 'URL inputs are hidden in print')
    assert.equal(await page.getByTestId('site-compare-run').isVisible(), false, 'buttons are hidden in print')
    assert.equal(await page.locator('textarea').first().isVisible(), false, 'the batch audit form is hidden in print')
    await page.emulateMedia({media:'screen'})
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
    assert.equal(await page.locator('[data-testid=compare-waterfalls]').evaluate(el => (el as HTMLDetailsElement).open), false, 'collapsed sections are restored')
    // C8：把「基準 vs 競品」存成每天跑的排程比較（壞掉的網站不能選）
    const track = page.getByTestId('compare-track')
    assert.deepEqual(await track.getByTestId('compare-track-target').locator('option').allInnerTexts(), ['rival.example'])
    await track.getByTestId('compare-track-create').click()
    await track.getByTestId('compare-track-link').waitFor()
    const benchmark = await prisma.monitor.findFirstOrThrow({where:{workspaceId:scope!.workspaceId, type:'site-compare'}})
    assert.equal(benchmark.interval, 86400)
    assert.deepEqual(JSON.parse(hydrateMonitor(benchmark).body), {urlA:'https://mine.example', urlB:'https://rival.example', minScore:60, mode:'lead', leadMargin:0})
    // C8：基準站落後處
    const gapsBox = page.getByTestId('compare-gaps')
    assert.match(await gapsBox.innerText(), /Where mine\.example is behind/)
    assert.match(await gapsBox.getByTestId('compare-gap').first().innerText(), /Website audit score: 70 \(C\) vs 95 \(A\) on rival\.example/)
    // C5：Lighthouse 式分類分數與頁面組成（sitespeed.io 式資源數）
    const perf = table.locator('tr').filter({has: page.locator('td.compare-sticky', {hasText:/^Performance$/})})
    assert.match(await perf.locator('td.compare-best').innerText(), /92/)
    assert.match(await table.locator('tr', {hasText:'Render-blocking scripts'}).locator('td.compare-worst').innerText(), /3/)
    assert.match(await table.locator('tr', {hasText:'Third-party hosts'}).innerText(), /googletagmanager/)
    // 換基準站：第 2 站成為基準，標記跟著變
    await compare.getByRole('radio', {name:/site 2 as baseline/i}).check()
    assert.match(await cards.innerText(), /rival\.example[\s\S]*Baseline/)
    assert.equal(await table.locator('tr', {hasText:'Website audit score'}).locator('.compare-dot').count(), 1)

    const download = page.waitForEvent('download')
    await compare.getByRole('button', {name:/Download CSV/}).click()
    let csv = ''
    for await (const chunk of await (await download).createReadStream()) csv += chunk
    assert.match(csv.split('\n')[0], /"\[baseline\] https:\/\/rival\.example"/)
    // C11：唯讀分享連結
    await compare.getByTestId('compare-share').click()
    const shareBox = compare.getByTestId('compare-share-link')
    await shareBox.waitFor()
    const shareUrl = await shareBox.locator('input').inputValue()
    assert.match(shareUrl, /\/share\/[A-Za-z0-9_-]{32}$/)
    const shared = await fetch(`${base}/api/public/shares/${shareUrl.split('/').pop()}`)
    assert.equal(shared.status, 200)
    assert.equal((await shared.json()).data.payload.baselineIndex, 1, 'the current baseline is kept')
    // 有效連結清單看得到這一筆
    await compare.getByTestId('share-list').locator('summary').click()
    await compare.getByTestId('share-item').first().waitFor()
    assert.equal(await compare.getByTestId('share-item').count(), 1)
    await compare.getByTestId('compare-share-revoke').click()
    await shareBox.waitFor({state:'detached'})
    assert.equal((await fetch(`${base}/api/public/shares/${shareUrl.split('/').pop()}`)).status, 404)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

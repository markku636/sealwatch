import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,type Identity,type Scope} from './helpers/http'
import {buildAuditInsights} from '../shared/audit-insights'

// 網站健檢：分類分數卡、嚴重度篩選、怎麼修；英文與 zh-TW
const URL_A = 'https://shop.example'
const insights = buildAuditInsights({finalUrl:URL_A + '/', status:200, headers:{'content-type':'text/html', server:'nginx/1.18.0'},
  html:'<html><head><script src="/a.js"></script></head><body><img src="/x.png"></body></html>', bytes:150 * 1024, ttfbMs:900, redirects:1,
  seo:{titleLength:null, descriptionLength:null, canonical:null, openGraph:{title:false, description:false, image:false}, jsonLdTypes:[], h1Count:0,
    imagesMissingAlt:1, imageCount:1, robots:{noindex:false}, lang:null, viewport:false, favicon:false}})
const ROWS = [{url:URL_A, status:'ok', score:72, grade:'C', finalUrl:URL_A + '/', durationMs:950, ttfbMs:900, failedChecks:[], error:null, findings:[], insights}]

test('site audit shows category scores, severity filters and fixes', {timeout:90000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('insights'); scope = await workspace(identity, 'Insights')
    for (const locale of ['', '/zh-TW']) {
      const context = await browser.newContext({viewport:{width:1280,height:1000}})
      await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
        {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
      await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
      const page = await context.newPage(), errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      await page.route('**/api/v1/site-audit/batch', route => route.fulfill({status:200, contentType:'application/json', body:JSON.stringify({ok:true, data:{results:ROWS, passed:0, failed:1, errors:0}})}))
      await page.goto(`${base}${locale}/site-audit?urls=${encodeURIComponent(URL_A)}`)
      await page.locator('.selection-bar button.btn-primary').click()
      const row = page.locator('tr[aria-expanded]', {hasText:'72'}).first()
      await row.waitFor()
      // Findings 欄改用分類問題的錯誤／警告數
      const counts = page.getByTestId('batch-issue-counts')
      const e = insights.issues.filter(issue => issue.severity === 'error').length, w = insights.issues.filter(issue => issue.severity === 'warning').length
      assert.equal((await counts.innerText()).trim(), locale ? `${e} 個錯誤 · ${w} 個警告` : `${e} errors · ${w} warnings`)
      await row.click()
      const panel = page.getByTestId('audit-insights')
      await panel.waitFor()
      for (const key of ['performance', 'seo', 'security', 'bestPractices'] as const) {
        assert.equal((await panel.getByTestId(`insight-category-${key}`).locator('.insight-score').innerText()).trim(), String(insights.categories[key].score), key)
      }
      const all = await panel.getByTestId('insight-issue').count()
      assert.equal(all, insights.issues.length)
      await panel.getByTestId('insight-severity-error').click()
      const errorCount = insights.issues.filter(issue => issue.severity === 'error').length
      assert.equal(await panel.getByTestId('insight-issue').count(), errorCount)
      assert.ok(errorCount > 0)
      // 點分類卡只看該分類
      await panel.getByTestId('insight-severity-error').click()
      await panel.getByRole('button', {name:locale ? /全部/ : /^All/}).first().click()
      await panel.getByTestId('insight-category-security').click()
      assert.equal(await panel.getByTestId('insight-issue').count(), insights.issues.filter(issue => issue.category === 'security').length)
      // 展開看怎麼修
      const first = panel.getByTestId('insight-issue').first()
      await first.locator('summary').click()
      const text = await first.innerText()
      if (locale) {
        assert.match(text, /修正方式/)
        assert.ok(!/How to fix|Best practices|HSTS is not enabled|Warnings \d/.test(await panel.innerText()), 'zh-TW has no English labels')
        assert.match(await panel.innerText(), /效能|安全性|最佳實務/)
      } else {
        assert.match(text, /How to fix: Send Strict-Transport-Security/)
      }
      // L1：逐列量 Core Web Vitals
      let labBody: any = null
      await page.route('**/api/v1/site-audit', route => { labBody = route.request().postDataJSON(); return route.fulfill({status:200, contentType:'application/json', body:JSON.stringify({ok:true, data:{
        url:URL_A, finalUrl:URL_A, checkedAt:new Date().toISOString(), durationMs:9000, score:72, grade:'C', checks:[],
        lab:{lcpMs:3200, fcpMs:1200, cls:0.05, tbtMs:650, longestTaskMs:400, domContentLoadedMs:1500, loadMs:2600, requests:58, transferBytes:1_536_000, thirdPartyBytes:512_000, blockedRequests:0}}})}) })
      await page.getByTestId('row-lab-device').first().selectOption('mobile')
      await page.getByTestId('row-lab').first().click()
      const labCard = page.getByTestId('lab-metrics')
      await labCard.waitFor()
      assert.deepEqual(labBody.lab, {device:'mobile'}, 'C2: the row measurement can run on mobile')
      assert.match(await page.getByTestId('lab-lcp').innerText(), locale ? /3\.2 s[\s\S]*需要改善/ : /3\.2 s[\s\S]*Needs improvement/)
      assert.match(await page.getByTestId('lab-tbt').innerText(), locale ? /650 ms[\s\S]*不佳/ : /650 ms[\s\S]*Poor/)
      assert.match(await labCard.innerText(), /58[\s\S]*1500 KB[\s\S]*500 KB/)
      const score = Number((await page.getByTestId('lab-score').innerText()).trim())
      assert.ok(score > 0 && score < 90, `lab score ${score} reflects slow LCP and high TBT`)
      await page.screenshot({path:`.data/validation-logs/audit-insights${locale ? '-zh' : ''}.png`, fullPage:true})
      assert.deepEqual(errors, [])
      await context.close()
    }
  } finally {
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})

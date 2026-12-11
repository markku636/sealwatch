import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// zh-TW 畫面檢查：今晚動過的頁面不應再出現英文標籤（截圖存 .data/validation-logs/zh/）
test('pages touched by the overnight work render in Traditional Chinese', {timeout:180000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('zh-qa')
    await prisma.user.update({where:{id:identity.id}, data:{platformAdmin:true}})
    scope = await workspace(identity, 'ZH QA')
    const tcp = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'資料庫連接埠', type:'tcp', hostname:'db.example.com', port:5432, active:false}))).data.id
    const http = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'官網', type:'http', url:'https://www.example.com/', active:false}))).data.id
    const {configVersion} = await prisma.monitor.findUniqueOrThrow({where:{id:http}, select:{configVersion:true}})
    await prisma.monitor.update({where:{id:http}, data:{tlsInfo:{validTo:new Date(Date.now() + 12 * 86_400_000).toISOString(), checkedAt:new Date().toISOString(), configVersion,
      valid:true, issuer:"C=US, O=Let's Encrypt, CN=R11", subject:'CN=www.example.com', subjectAltName:['www.example.com']}}})

    const context = await browser.newContext({viewport:{width:1280,height:1000}, locale:'zh-TW'})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    // 圖示已打包：不應向 iconify API 取圖示，也不應出現載入失敗的警告
    const iconRequests: string[] = [], iconWarnings: string[] = []
    page.on('request', req => { if (/iconify/.test(new URL(req.url()).hostname)) iconRequests.push(req.url()) })
    page.on('console', msg => { if (/\[Icon\]|failed to load icon/i.test(msg.text())) iconWarnings.push(msg.text()) })
    const visit = async (path: string, shot: string, expected: string[], forbidden: string[], prepare?: () => Promise<void>) => {
      await page.goto(`${base}/zh-TW${path}`)
      await page.waitForLoadState('networkidle')
      if (prepare) await prepare()
      await page.screenshot({path:`.data/validation-logs/zh/${shot}.png`, fullPage:true})
      const body = await page.locator('main').innerText().catch(() => page.locator('body').innerText())
      for (const text of expected) assert.ok(body.includes(text), `${path}: shows ${text}`)
      for (const text of forbidden) assert.ok(!body.includes(text), `${path}: no English "${text}"`)
    }
    const formEnglish = ['Basic Information', 'Friendly Name', 'Check Interval', 'Advanced Options', 'Monitor Conditions']
    await visit('/monitors/add', 'add-http', ['基本資訊', '時間設定', '進階選項', '建立監控', '變更會套用到此環境的所有監控'], [...formEnglish, 'HTTP Settings', 'Create Monitor', 'in URLs, headers and bodies'])
    await visit('/monitors/add', 'add-tcp', ['測試連線', '主機名稱'], [...formEnglish, 'Test connection'], async () => {
      await page.getByLabel(/監控類型|Monitor type/).selectOption('tcp')
      await page.getByTestId('tcp-settings').waitFor()
    })
    await visit('/monitors/add', 'add-dns', ['DNS 設定', '預期值', '測試查詢'], [...formEnglish, 'DNS Settings', 'Expected values', 'Test lookup'], async () => {
      await page.getByLabel(/監控類型|Monitor type/).selectOption('dns')
      await page.getByTestId('dns-settings').waitFor()
    })
    await visit(`/monitors/${tcp}`, 'detail-tcp', ['db.example.com:5432', '追蹤'], [])
    await visit(`/monitors/${tcp}/edit`, 'edit-tcp', ['儲存監控', '編輯監控', '返回監控列表'], ['Save Monitor', 'Edit Monitor', 'Back to Monitors'])
    await visit('/monitors/certificates', 'certificates', ['TLS 憑證', '剩餘天數', '簽發者', ' 天'], ['Days left', 'Issuer', 'Expiring in 30 days'])
    await visit('/dashboard', 'dashboard', ['剩餘天數'], ['Days left', 'with certificate data'])
    await visit('/site-audit', 'site-audit', ['健檢', 'Robots 與 Sitemap'], ['Bulk website audit', 'Load examples', 'Clear list'])
    // 下午批次翻譯的頁面：標題與說明不再是英文
    await visit('/security-scan', 'security-scan', ['安全掃描', '掃描模式', '漏洞資料庫'], ['Scan profile', 'Vulnerability database', 'Run scan'])
    await visit('/browser-flows', 'browser-flows', ['瀏覽器流程'], ['Synthetic browser checks'])
    // P3：/bruno-tests 轉到監控列表的 Bruno 測試套件篩選（保留語系前綴）；新增表單的套件區塊是繁中
    await visit('/bruno-tests', 'bruno-tests', ['監控'], ['Upload a Bruno collection'])
    assert.match(page.url(), /\/zh-TW\/monitors\?type=bruno-suite$/)
    await visit('/monitors/add?type=bruno-suite', 'add-bruno-suite', ['Bruno 測試套件（多步）', '匯入 collection', '用範例 collection 試試'], ['Import collection', 'Add existing collection', 'When a collection fails'])
    await visit('/maintenance', 'maintenance', ['維護時段'], ['Maintenance windows', 'Manage planned downtime'])
    await visit('/reports', 'reports', ['各監控的可用率'], ['Uptime, downtime and check counts'])
    await visit('/monitoring-as-code', 'monitoring-as-code', ['匯入', '監控即程式碼'], ['Import & export monitors', 'What this page does'])
    await visit('/monitors/groups', 'groups', ['匯出環境'], ['Export environment'])
    await visit('/monitors', 'monitors', ['監控'], ['Clear filters'])
    await visit('/settings/general', 'settings-general', ['Trace 網址範本'], ['Trace URL template', 'Send a W3C traceparent header'])
    assert.deepEqual(iconRequests, [], 'icons are bundled, no runtime iconify requests')
    assert.deepEqual(iconWarnings, [], 'no icon load warnings')
    // 側欄導覽是「監控」，不是報表計數用的「監控數」
    assert.ok(await page.locator('aside, nav').getByText('監控', {exact:true}).first().isVisible())
    // 設定內頁：點左側選單不會跳回英文；沒帶前綴的站內連結也會被補回 /zh-TW
    await page.goto(`${base}/zh-TW/settings/general`)
    await page.waitForLoadState('networkidle')
    await page.locator('.settings-nav-item[href$="/settings/vulnerability-db"]').click()
    await page.waitForURL(/\/zh-TW\/settings\/vulnerability-db/)
    assert.match(await page.locator('.settings-content-header').innerText(), /漏洞資料庫/)
    assert.ok(!(await page.locator('main').innerText()).includes('Deployment mode'), 'vulnerability DB page is translated')
    await page.goto(`${base}/settings/notifications`)
    await page.waitForURL(/\/zh-TW\/settings\/notifications/)
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})

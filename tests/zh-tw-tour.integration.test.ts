import {test} from 'node:test'
import {mkdirSync, writeFileSync} from 'node:fs'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// 繁中巡檢（手動用：ZH_TOUR=1）：逐頁截圖並列出畫面上仍是英文的句子，報告在 .data/validation-logs/zh-tour/
const PAGES = ['/dashboard', '/monitors', '/monitors/add', '/monitors/groups', '/maintenance', '/maintenance/add', '/reports', '/status-pages',
  '/site-audit', '/security-scan', '/browser-flows', '/bruno-tests', '/bruno-tests/new', '/monitoring-as-code', '/api-docs',
  ...['general', 'appearance', 'notifications', 'tags', 'api-keys', 'backup', 'monitor-history', 'security', 'profile', 'proxies', 'remote-browsers',
    'docker-hosts', 'nodes', 'secrets', 'reverse-proxy', 'workspaces', 'vulnerability-db', 'bruno', 'mcp', 'about'].map(name => `/settings/${name}`)]
// 允許的英文：品牌、通訊協定、程式碼片段
const ALLOW = /^(SealWatch|HTTP|HTTPS|TCP|DNS|TLS|JSON|YAML|CSV|SARIF|API|URL|ID|Bruno|Docker|Kubernetes|MCP|OIDC|SSO|SMTP|Webhook|CSP|HSTS|OWASP|NVD|CISA|KEV|GitHub|OSV|EUVD|CIRCL|Slack|Discord|Telegram|Email|Grafana|Prometheus|Uptime Kuma|SealWatch-[\w-]+)$/i

test('zh-TW tour: screenshots and leftover English', {skip: !process.env.ZH_TOUR, timeout:600000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  const out = '.data/validation-logs/zh-tour'
  mkdirSync(out, {recursive:true})
  try {
    identity = await user('zh-tour')
    await prisma.user.update({where:{id:identity.id}, data:{platformAdmin:true}})
    scope = await workspace(identity, '巡檢')
    const monitor = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'官網', type:'http', url:'https://www.example.com/', active:false}))).data.id
    const context = await browser.newContext({viewport:{width:1280,height:900}, locale:'zh-TW'})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}, {name:'i18n_redirected',value:'zh-TW',url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage()
    const report: Record<string, string[]> = {}
    for (const path of [...PAGES, `/monitors/${monitor}`, `/monitors/${monitor}/edit`]) {
      try {
        await page.goto(`${base}/zh-TW${path}`, {waitUntil:'networkidle', timeout:30000})
        const name = path.replace(/\W+/g, '-').replace(/^-|-$/g, '') || 'home'
        await page.screenshot({path:`${out}/${name}.png`, fullPage:true})
        const text = await page.locator('main').innerText().catch(() => page.locator('body').innerText())
        const english = text.split('\n').map(line => line.trim())
          .filter(line => /[A-Za-z]{3,}\s+[A-Za-z]{3,}/.test(line) && !/[一-鿿]/.test(line) && !ALLOW.test(line) && !/^https?:\/\//.test(line) && !/[{}<>=;]/.test(line))
        if (english.length) report[path] = [...new Set(english)].slice(0, 40)
      } catch (error) { report[path] = [`ERROR ${(error as Error).message.slice(0, 120)}`] }
    }
    writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2))
    console.info(`zh-TW tour: ${Object.keys(report).length} pages with English lines`)
  } finally {
    await browser.close()
    await cleanup(identity ? [identity] : [], scope ? [scope] : [])
  }
})

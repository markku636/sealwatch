import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// TLS 憑證總覽：API 只回自己 workspace／environment、依剩餘天數排序與篩選；頁面表格與篩選
test('certificate overview lists cached certificates by expiry', {timeout:90000}, async () => {
  let identity: Identity | undefined, other: Identity | undefined, scope: Scope | undefined, otherScope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('cert-owner'); other = await user('cert-other')
    scope = await workspace(identity, 'Certs'); otherScope = await workspace(other, 'Certs other')
    const day = 86_400_000, now = Date.now()
    const make = async (who: Identity, where: Scope, name: string, days: number, extra: Record<string, unknown> = {}) => {
      const id = (await data(await request('/api/v1/monitors', 'POST', who, where, {name, type:'http', url:`https://${name.toLowerCase()}.example.com/`, active:false}))).data.id
      const {configVersion} = await prisma.monitor.findUniqueOrThrow({where:{id}, select:{configVersion:true}})
      await prisma.monitor.update({where:{id}, data:{tlsInfo:{validTo:new Date(now + days * day).toISOString(), checkedAt:new Date().toISOString(), configVersion,
        valid:true, issuer:"C=US, O=Let's Encrypt, CN=R11", subject:`CN=${name.toLowerCase()}.example.com`, daysRemaining:999, ...extra}}})
      return id
    }
    const later = await make(identity, scope, 'Later', 80)
    const soon = await make(identity, scope, 'Soon', 7)
    const gone = await make(identity, scope, 'Gone', -2)
    await make(other, otherScope, 'Foreign', 1)
    await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'NoTls', type:'http', url:'http://plain.example.com/', active:false}))

    const list = async (query = '') => data(await request(`/api/v1/monitors/certificates${query}`, 'GET', identity, scope))
    const all = await list()
    assert.deepEqual(all.data.map((row: any) => row.id), [gone, soon, later])
    assert.deepEqual(all.counts, {all:3, soon:1, expired:1})
    const first = all.data[0]
    assert.equal(first.expired, true); assert.equal(first.commonName, 'gone.example.com'); assert.equal(first.host, 'gone.example.com')
    assert.equal('tlsInfo' in first || 'fingerprint' in first, false, 'raw cache is not returned')
    assert.equal(all.data[1].daysRemaining >= 6 && all.data[1].daysRemaining <= 7, true, 'days recomputed, not the cached 999')
    assert.deepEqual((await list('?filter=soon')).data.map((row: any) => row.id), [soon])
    assert.equal((await request('/api/v1/monitors/certificates?filter=bogus', 'GET', identity, scope)).status, 400)

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/certificates`)
    await page.getByTestId('cert-table').waitFor()
    assert.deepEqual(await page.getByTestId('cert-row').locator('td:first-child a').allInnerTexts(), ['Gone', 'Soon', 'Later'])
    assert.match(await page.getByTestId('cert-filter-expired').innerText(), /1/)
    await page.getByTestId('cert-filter-soon').click()
    await page.waitForURL(/filter=soon/)
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=cert-row]').length === 1)
    assert.match(await page.getByTestId('cert-days').innerText(), /^[67] d$/)
    await page.screenshot({path:'.data/validation-logs/certificates.png', fullPage:true})
    await page.reload()
    await page.waitForFunction(() => document.querySelectorAll('[data-testid=cert-row]').length === 1)
    assert.deepEqual(errors, [])
    await context.close()
  } finally {
    await browser.close()
    await cleanup([identity, other].filter(Boolean) as Identity[], [scope, otherScope].filter(Boolean) as Scope[])
  }
})

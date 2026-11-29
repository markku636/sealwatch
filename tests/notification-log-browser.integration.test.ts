import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

test('browser filters and searches the platform delivery log', {timeout:60000}, async () => {
  let owner: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    owner = await user('notif-log-owner')
    scope = await workspace(owner, 'Notification log browser')
    const monitor = await data(await request('/api/v1/monitors','POST',owner,scope,{name:'Log target',type:'http',url:'http://127.0.0.1:1/',active:false}))
    const channel = await data(await request('/api/v1/notifications','POST',owner,scope,{name:'Log channel',type:'webhook',active:true,isDefault:true,config:{url:'http://127.0.0.1:1/notify'}}))
    await prisma.user.update({where:{id:owner.id},data:{platformAdmin:true}})
    const now = Date.now()
    for (const [status, errorCode, createdAt] of [
      ['delivered', null, new Date(now - 60_000)],
      ['dead', 'WEBHOOK_FAILED', new Date(now - 30_000)],
    ] as const) {
      await prisma.notificationOutbox.create({data:{
        runId: randomUUID(), eventType:'down', status, attempts:1, errorCode,
        notificationId: channel.data.id, workspaceId: scope.workspaceId, environmentId: scope.environmentId,
        monitorId: monitor.data.id, payload:{}, createdAt,
      }})
    }

    const context = await browser.newContext({viewport:{width:1280,height:900}, permissions:['clipboard-read','clipboard-write']})
    await context.addCookies([...owner.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/settings/notifications`)
    const summary = page.getByLabel('Delivery summary')
    await summary.waitFor()
    assert.match(await summary.innerText(), /Delivered\s*1/)
    assert.match(await summary.innerText(), /Failed\s*1/)

    const logSection = page.locator('section').filter({has: page.getByRole('heading', {name:'Delivery log', exact:true})})
    const rows = logSection.locator('table tbody tr')
    assert.equal(await rows.count(), 2)
    await page.getByLabel('Copy delivery log summary').click()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    assert.match(copied, /Workspace\s+Monitor/)
    assert.match(copied, /WEBHOOK_FAILED/)
    assert.match(copied, /delivered/)
    await page.getByLabel('Search delivery log').fill('WEBHOOK_FAILED')
    await page.getByLabel('Search delivery log').press('Enter')
    for (let i = 0; i < 20 && await rows.count() !== 1; i++) await page.waitForTimeout(100)
    assert.equal(await rows.count(), 1, 'search narrows the loaded log')
    assert.match(await rows.first().innerText(), /dead/)
    await page.getByLabel('Search delivery log').fill('')
    await page.getByLabel('Search delivery log').press('Enter')
    for (let i = 0; i < 20 && await rows.count() !== 2; i++) await page.waitForTimeout(100)

    await page.getByLabel('Delivery log order').selectOption('asc')
    assert.match(await rows.first().innerText(), /delivered/, 'oldest first puts the delivered row first')
    await page.getByLabel('Filter delivery status').selectOption('dead')
    await page.getByText(/Delivered\s*0/).waitFor()
    await page.getByLabel('Filter delivery status').selectOption('')
    const workspaceFilter = page.getByLabel('Workspace ID filter')
    await workspaceFilter.fill(String(scope.workspaceId))
    await workspaceFilter.press('Tab')
    await logSection.getByRole('cell', {name:'Notification log browser'}).first().waitFor()
    await workspaceFilter.fill('999999')
    await workspaceFilter.press('Tab')
    await page.getByText('No attempts match these filters.').waitFor()
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (owner && scope) await cleanup([owner], [scope])
  }
})

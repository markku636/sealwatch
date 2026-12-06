import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// P3-D8：組合監控——API 驗證、worker 依子監控狀態判斷、表單建立
test('composite monitor combines child states and is created from the form', {timeout:180000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined, other: Identity | undefined, otherScope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('composite-owner')
    scope = await workspace(identity, 'Composite')
    other = await user('composite-other')
    otherScope = await workspace(other, 'Composite other')
    // 子監控：push、長間隔，排程器不會改掉我們寫入的狀態
    const kids: number[] = []
    for (const name of ['Web', 'API', 'DB']) kids.push((await data(await request('/api/v1/monitors', 'POST', identity, scope, {name, type:'push', active:true, interval:86400}))).data.id)
    const foreign = (await data(await request('/api/v1/monitors', 'POST', other, otherScope, {name:'Foreign', type:'push', active:false}))).data.id
    const setStates = async (statuses: number[]) => {
      const now = new Date()
      for (const [i, id] of kids.entries()) await prisma.monitorState.upsert({where:{monitorId:id},
        create:{monitorId:id, workspaceId:scope!.workspaceId, environmentId:scope!.environmentId, status:statuses[i]!, ping:1, checkCode:'test', checkedAt:now, statusChangedAt:now},
        update:{status:statuses[i]!, checkedAt:now}})
    }
    await setStates([1, 0, 1])

    // API 驗證：其他 workspace 的監控 404、設定錯誤 400
    const create = (body: unknown, who = identity!, where = scope!) => request('/api/v1/monitors', 'POST', who, where, {name:'Combined', type:'composite', active:false, interval:10, body: JSON.stringify(body)})
    assert.equal((await create({children:[kids[0], foreign]})).status, 404)
    assert.equal((await create({children:[]})).status, 400)
    assert.equal((await create({children:kids, rule:'atLeast', min:4})).status, 400)

    // all：DB 離線 → DOWN；atLeast 2 → UP
    const all = (await data(await create({children:kids, rule:'all'}))).data.id
    assert.equal((await request(`/api/v1/monitors/${all}`, 'PUT', identity, scope, {body: JSON.stringify({children:[...kids, all]})})).status, 400, 'cannot include itself')
    await data(await request(`/api/v1/monitors/${all}`, 'PUT', identity, scope, {active:true}))
    const stateOf = async (id: number) => {
      for (let i = 0; i < 60; i++) {
        const state = await prisma.monitorState.findUnique({where:{monitorId:id}})
        if (state) return state
        await new Promise(r => setTimeout(r, 250))
      }
      throw new Error(`no state for ${id}`)
    }
    const downState = await stateOf(all)
    assert.equal(downState.status, 0)
    const beat = await prisma.heartbeat.findFirst({where:{monitorId:all}, orderBy:{time:'desc'}})
    // 心跳只存固定訊息＋檢查碼（不存 checker 的自由文字，避免外洩）
    assert.equal(beat?.checkCode, 'COMPOSITE_RULE_FAILED')

    const quorum = (await data(await create({children:kids, rule:'atLeast', min:2}))).data.id
    await data(await request(`/api/v1/monitors/${quorum}`, 'PUT', identity, scope, {active:true}))
    assert.equal((await stateOf(quorum)).status, 1)

    // 表單：選型別、選兩個子監控、規則 any，建立後設定正確
    const context = await browser.newContext({viewport:{width:1280,height:1000}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/monitors/add`)
    await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(b => b.textContent?.trim() === 'Create Monitor' && !(b as HTMLButtonElement).disabled))
    await page.getByLabel('Monitor type').selectOption('composite')
    await page.getByTestId('composite-settings').waitFor()
    await page.getByPlaceholder('My Monitor', {exact:true}).fill('Form composite')
    await page.getByTestId('composite-children').click()
    for (const name of ['Web', 'API']) await page.locator('[role=listbox] [role=option]', {hasText: new RegExp(`^\\s*${name}\\s*$`)}).click()
    assert.equal(await page.locator('[role=listbox] [role=option]', {hasText:'DB'}).count(), 1, 'children are offered')
    assert.equal(await page.locator('[role=listbox] [role=option]', {hasText:'Combined'}).count(), 0, 'other composites are not offered')
    // Escape 關閉選單、焦點回到觸發鈕（全域快捷鍵不再搶先 preventDefault）
    await page.keyboard.press('Escape')
    await page.locator('[role=listbox]').waitFor({state:'detached'})
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-haspopup')), 'listbox', 'focus returns to the trigger')
    await page.getByTestId('composite-rule').selectOption('any')
    await page.screenshot({path:'.data/validation-logs/composite-form.png', fullPage:true})
    await page.getByRole('button', {name:'Create Monitor', exact:true}).click()
    await page.waitForURL(/\/monitors\/\d+$/)
    const formId = Number(new URL(page.url()).pathname.split('/').at(-1))
    const saved = await data(await request(`/api/v1/monitors/${formId}`, 'GET', identity, scope))
    assert.equal(saved.data.type, 'composite')
    const config = JSON.parse(saved.data.body)
    assert.deepEqual({rule: config.rule, children: [...config.children].sort()}, {rule:'any', children:[kids[0], kids[1]].sort()})
    // 編輯頁還原設定
    await page.goto(`${base}/monitors/${formId}/edit`)
    await page.getByTestId('composite-settings').waitFor()
    assert.equal(await page.getByTestId('composite-rule').inputValue(), 'any')
    assert.match(await page.getByTestId('composite-settings').innerText(), /2 selected/)
    // 詳情頁：子監控即時狀態（all 規則的監控，API 離線）
    const live = await data(await request(`/api/v1/monitors/${all}/composite`, 'GET', identity, scope))
    assert.deepEqual(live.data.children.map((c: any) => [c.name, c.status, c.counted]), [['Web', 1, true], ['API', 0, true], ['DB', 1, true]])
    assert.equal(live.data.result.status, 0)
    assert.equal((await request(`/api/v1/monitors/${all}/composite`, 'GET', other, otherScope)).status, 404, 'other workspace cannot read it')
    assert.equal((await request(`/api/v1/monitors/${kids[0]}/composite`, 'GET', identity, scope)).status, 400)
    await page.goto(`${base}/monitors/${all}`)
    const card = page.getByTestId('composite-children-card')
    await card.getByTestId('composite-child').first().waitFor()
    assert.match(await card.getByTestId('composite-summary').innerText(), /All must be up · 2 of 3 counted monitors up/)
    assert.equal(await card.getByTestId('composite-child').count(), 3)
    assert.match(await card.getByTestId('composite-child').nth(1).innerText(), /API[\s\S]*down/i)
    await card.screenshot({path:'.data/validation-logs/composite-children.png'})
    // 檢查碼有白話說明（心跳只存碼）
    const codes = page.getByTestId('check-code').filter({hasText:'COMPOSITE_RULE_FAILED'})
    await codes.first().waitFor()
    assert.equal(await codes.first().getAttribute('title'), 'Combined monitors did not meet the rule')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope && other && otherScope) await cleanup([identity, other], [scope, otherScope])
  }
})

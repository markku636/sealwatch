import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

const TEMPLATE = `id: env-file-exposure
info:
  name: Environment file exposed
  severity: high
  tags: exposure,config
http:
  - method: GET
    path: ["{{BaseURL}}/.env"]
    matchers:
      - type: status
        status: [200]`

// S6：模板匯入、驗證、啟用與權限；面板可匯入範例並顯示錯誤
test('security templates import, validate, toggle and stay workspace-scoped', {timeout:90000}, async () => {
  let owner: Identity | undefined, viewer: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    owner = await user('tpl-owner'); scope = await workspace(owner, 'Templates')
    viewer = await user('tpl-viewer')
    await prisma.workspaceMember.create({data:{workspaceId:scope.workspaceId, userId:viewer.id, role:'viewer'}})
    assert.equal((await request('/api/v1/security-templates', 'POST', viewer, scope, {source:TEMPLATE})).status, 403)
    const rejected = await request('/api/v1/security-templates', 'POST', owner, scope, {source:TEMPLATE.replace('method: GET', 'method: POST')})
    assert.equal(rejected.status, 400)
    assert.match((await rejected.json()).message, /only GET and HEAD/)
    const created = (await data(await request('/api/v1/security-templates', 'POST', owner, scope, {source:TEMPLATE}))).data
    assert.equal(created.key, 'env-file-exposure')
    // 同 id 再匯入是更新，不會多一筆
    await data(await request('/api/v1/security-templates', 'POST', owner, scope, {source:TEMPLATE.replace('Environment file exposed', 'Env file exposed')}))
    const listed = (await data(await request('/api/v1/security-templates', 'GET', viewer, scope))).data
    assert.equal(listed.length, 1)
    assert.equal(listed[0].name, 'Env file exposed')
    assert.equal(listed[0].requests, 1)
    await data(await request(`/api/v1/security-templates/${created.id}`, 'PATCH', owner, scope, {active:false}))
    assert.equal((await prisma.securityTemplate.findUniqueOrThrow({where:{id:created.id}})).active, false)

    // 面板：匯入範例、錯誤訊息
    const context = await browser.newContext({viewport:{width:1280,height:1000}})
    await context.addCookies([...owner.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base}, {name:'environment_id',value:String(scope.environmentId),url:base}])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage()
    await page.goto(`${base}/security-scan`, {waitUntil:'networkidle'})
    const panel = page.getByTestId('templates-panel')
    await panel.waitFor()
    assert.equal(await panel.getByTestId('template-row').count(), 1)
    await panel.locator('summary').click()
    await panel.getByTestId('template-source').fill('id: bad\ninfo: {severity: low}\nhttp:\n  - method: DELETE\n    path: ["{{BaseURL}}/x"]\n    matchers: [{type: status, status: [200]}]')
    await panel.getByTestId('template-import').click()
    assert.match(await panel.getByTestId('template-message').innerText(), /only GET and HEAD/)
    await panel.getByRole('button', {name:'Use example'}).click()
    await panel.getByTestId('template-import').click()
    // 範例和既有模板同 id：更新同一筆，不會多一列
    await panel.getByText('Imported env-file-exposure.').waitFor()
    // 匯入訊息先出現、清單重新載入稍後：等列內容更新
    await panel.getByTestId('template-row').getByText('Environment file exposed').waitFor()
    assert.equal(await panel.getByTestId('template-row').count(), 1)
    // 內建入門模板
    await panel.getByTestId('template-starter').click()
    await panel.getByText(/Added 8 of 8 starter templates/).waitFor()
    assert.equal(await panel.getByTestId('template-row').count(), 9)
    // 一次匯入多個（--- 分隔）；匯出成多文件 YAML
    const second = (id: string) => `id: ${id}\ninfo: {name: ${id}, severity: low}\nhttp:\n  - method: GET\n    path: ["{{BaseURL}}/${id}"]\n    matchers:\n      - type: word\n        words: ["${id}-marker"]`
    if (!(await panel.locator('details').evaluate(el => (el as HTMLDetailsElement).open))) await panel.locator('summary').click()
    await panel.getByTestId('template-source').fill(`${second('multi-one')}\n---\n${second('multi-two')}`)
    await panel.getByTestId('template-import').click()
    await panel.getByText('Imported 2 templates.').waitFor()
    assert.equal(await panel.getByTestId('template-row').count(), 11)
    const [download] = await Promise.all([page.waitForEvent('download'), panel.getByTestId('template-export').click()])
    assert.equal(download.suggestedFilename(), 'sealwatch-templates.yaml')
    const exported = await (await import('node:fs/promises')).readFile(await download.path(), 'utf8')
    assert.equal(exported.split(/^---$/m).length, 11, 'one YAML document per template')
    assert.match(exported, /id: multi-two/)
    const bad = await request('/api/v1/security-templates', 'POST', owner, scope, {source:`${second('dup-a')}\n---\n${second('dup-a')}`})
    assert.equal(bad.status, 400)
  } finally {
    await browser.close()
    await cleanup([owner, viewer].filter(Boolean) as Identity[], scope ? [scope] : [])
  }
})

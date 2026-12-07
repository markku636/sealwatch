import {test} from 'node:test'
import assert from 'node:assert/strict'
import {user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

// S8：登入後掃描只接受目前環境的機密；報告標記 authenticated、不含機密值
test('signed-in security scans resolve an environment secret server-side', {timeout:60000}, async () => {
  let owner: Identity | undefined, scope: Scope | undefined
  try {
    owner = await user('auth-scan'); scope = await workspace(owner, 'Auth scan')
    await data(await request(`/api/v1/workspaces/${scope.workspaceId}/environments/${scope.environmentId}`, 'PUT', owner, scope, {secrets: {SESSION_COOKIE: 'sid=VERY-SECRET', BAD: 'a\nb'}}))
    const scan = (body: Record<string, unknown>) => request('/api/v1/security-scan', 'POST', owner, scope, {url:'https://scan-target.invalid/', categories:{dns:false, tls:false}, ...body})
    assert.equal((await scan({auth:{header:'cookie', secret:'MISSING'}})).status, 400)
    assert.equal((await scan({auth:{header:'cookie', secret:'BAD'}})).status, 400, 'header values with newlines are refused')
    assert.equal((await scan({auth:{header:'x-custom', secret:'SESSION_COOKIE'}})).status, 400, 'only cookie or authorization')
    const response = await scan({auth:{header:'cookie', secret:'SESSION_COOKIE'}})
    const text = await response.text()
    // 測試環境連不到外網：目標解析失敗也照樣回報告（或 DNS 拒絕），但絕不回傳機密
    assert.ok(!text.includes('VERY-SECRET'), 'the secret value never leaves the server')
    if (response.status === 200) assert.equal(JSON.parse(text).data.authenticated, true)
  } finally {
    await cleanup(owner ? [owner] : [], scope ? [scope] : [])
  }
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encryptSecret, decryptSecret, resolveVariables, resolveBodyVariables } from '../server/utils/variables'
process.env.APP_ENCRYPTION_KEY='0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
test('AES-GCM envelopes authenticate ciphertext and workspace/environment/name context',()=>{
  const secret=encryptSecret('secret-sentinel','1:2:token')
  assert.ok(!secret.includes('secret-sentinel')); assert.equal(decryptSecret(secret,'1:2:token'),'secret-sentinel')
  assert.throws(()=>decryptSecret(secret,'1:3:token'))
  assert.throws(()=>decryptSecret(secret.slice(0,-3)+'AAA','1:2:token'))
  const old=process.env.APP_ENCRYPTION_KEY; delete process.env.APP_ENCRYPTION_KEY
  assert.throws(()=>encryptSecret('secret','1:2:token')); process.env.APP_ENCRYPTION_KEY=old
})
test('static variables reject missing variables and prototype names without code evaluation',()=>{
  assert.equal(resolveVariables('{{base}}/v1/{{ id }}',{base:'https://example.test',id:'42'}),'https://example.test/v1/42')
  assert.throws(()=>resolveVariables('{{missing}}',{})); assert.throws(()=>resolveVariables('{{process.env.SECRET}}',{}))
  assert.throws(()=>resolveVariables('{{__proto__}}',{})); assert.throws(()=>resolveVariables('{{foo()}}',{}))
})

test('body variables: nested JSON ending in }} is not a malformed expression',()=>{
  // 網站安全健檢表單存的設定；以前排程檢查在這裡丟 Malformed variable expression → CONFIG_ERROR
  const wsa='{"url":"https://esim.226network.com/","audit":{"minScore":60},"security":{"minScore":60,"failOn":"high"}}'
  assert.throws(()=>resolveVariables(wsa,{}))
  assert.deepEqual(JSON.parse(resolveBodyVariables(wsa,{})),JSON.parse(wsa))
  // JSON 字串值裡的變數照樣替換；缺的變數仍然報錯
  assert.equal(resolveBodyVariables('{"a":{"url":"{{base}}/x","n":[1,{"k":"{{ id }}"}]}}',{base:'https://e.test',id:'7'}),'{"a":{"url":"https://e.test/x","n":[1,{"k":"7"}]}}')
  assert.throws(()=>resolveBodyVariables('{"a":{"url":"{{missing}}"}}',{}))
  // 不是 JSON 的內容維持原本行為（含原樣的位元組與錯誤）
  assert.equal(resolveBodyVariables('name={{n}}&x=1',{n:'a'}),'name=a&x=1')
  assert.equal(resolveBodyVariables('{ "n": {{count}} }',{count:'3'}),'{ "n": 3 }')
  assert.throws(()=>resolveBodyVariables('oops }} here',{}))
})

test('resolveMonitorConfig accepts the compact nested JSON body the monitor form saves',async()=>{
  const {resolveMonitorConfig}=await import('../server/utils/monitor-config')
  const body='{"url":"https://esim.226network.com/","audit":{"minScore":60},"security":{"minScore":60}}'
  const db:any={environment:{findFirst:async()=>({variables:{},secrets:{}})}}
  const resolved=await resolveMonitorConfig({id:1,type:'website-security-audit',workspaceId:1,environmentId:1,url:null,body,headers:{}},undefined,db)
  assert.deepEqual(JSON.parse(resolved.body),JSON.parse(body))
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
// 純資料＋純函式：表單型別登錄表、WSA 別名與 buildWsaBody（計劃書 20261211-1845）
import {
  CREATE_TYPE_QUERY_VALUES, MONITOR_FORM_GROUPS, MONITOR_FORM_TYPES, WSA_TYPE, buildWsaBody, defaultIntervalForType,
  monitorFormLinkFor, monitorFormTraits, prefillUrlFromQuery, resolveCreateTypeQuery, wsaInitialBody, wsaModeFromAlias, wsaPartsFromBody,
} from '../shared/monitor-form-types'
import { CREATABLE_MONITOR_TYPES, LEGACY_MONITOR_TYPES } from '../shared/monitor-types'
import { websiteSecurityAuditConfigSchema } from '../server/services/monitor/checkers/website-security-audit-checker'

const en = JSON.parse(readFileSync('locales/en.json', 'utf8')) as Record<string, string>
const zh = JSON.parse(readFileSync('locales/zh-TW.json', 'utf8')) as Record<string, string>

test('登錄表：可建立型別全部在下拉、舊型別不在、id 不重複、每個分組都有型別', () => {
  const ids = MONITOR_FORM_TYPES.map(entry => entry.id)
  assert.equal(new Set(ids).size, ids.length, 'id 不重複')
  for (const type of CREATABLE_MONITOR_TYPES) assert.ok(ids.includes(type), `${type} 可建立但下拉沒有`)
  for (const type of LEGACY_MONITOR_TYPES) assert.ok(!ids.includes(type), `${type} 已合併，不應出現在下拉`)
  const groupIds = MONITOR_FORM_GROUPS.map(group => group.id) as string[]
  for (const entry of MONITOR_FORM_TYPES) assert.ok(groupIds.includes(entry.group), `${entry.id} 的分組 ${entry.group} 不存在`)
  for (const group of MONITOR_FORM_GROUPS) assert.ok(MONITOR_FORM_TYPES.some(entry => entry.group === group.id), `分組 ${group.id} 沒有型別`)
  // 網站與安全只有一項
  assert.deepEqual(MONITOR_FORM_TYPES.filter(entry => entry.group === 'website-security').map(entry => entry.id), [WSA_TYPE])
  assert.deepEqual(MONITOR_FORM_TYPES.filter(entry => entry.group === 'compare').map(entry => entry.id), ['site-compare', 'composite'])
  assert.deepEqual(MONITOR_FORM_TYPES.filter(entry => entry.group === 'other').map(entry => entry.id), ['push'])
})

test('登錄表：labelKey 與分組名稱在 en.json／zh-TW.json 都有；每項有名稱', () => {
  for (const entry of MONITOR_FORM_TYPES) {
    assert.ok(entry.labelKey || entry.label, `${entry.id} 沒有名稱`)
    if (entry.labelKey) {
      assert.ok(entry.labelKey in en, `en.json 缺 ${entry.labelKey}`)
      assert.ok(entry.labelKey in zh, `zh-TW.json 缺 ${entry.labelKey}`)
    }
  }
  for (const group of MONITOR_FORM_GROUPS) {
    assert.ok(group.labelKey in en, `en.json 缺 ${group.labelKey}`)
    assert.ok(group.labelKey in zh, `zh-TW.json 缺 ${group.labelKey}`)
  }
  assert.equal(zh['Website & security audit'], '網站安全健檢')
  assert.equal(zh['Website & security'], '網站與安全')
})

test('預設間隔：分數型每天一次，其他每分鐘；舊型別也是每天', () => {
  assert.equal(defaultIntervalForType(WSA_TYPE), 86400)
  assert.equal(defaultIntervalForType('site-compare'), 86400)
  assert.equal(defaultIntervalForType('site-audit'), 86400)
  assert.equal(defaultIntervalForType('security-scan'), 86400)
  assert.equal(defaultIntervalForType('http'), 60)
  assert.equal(defaultIntervalForType('composite'), 60)
  assert.equal(defaultIntervalForType('no-such-type'), 60)
  assert.equal(defaultIntervalForType(undefined), 60)
})

test('深連結別名 → WSA＋預設勾選；白名單＝可建立型別＋兩個別名', () => {
  assert.deepEqual(wsaModeFromAlias('security-scan'), { audit: false, security: true })
  assert.deepEqual(wsaModeFromAlias('site-audit'), { audit: true, security: false })
  assert.deepEqual(wsaModeFromAlias(WSA_TYPE), { audit: true, security: true })
  assert.equal(wsaModeFromAlias('http'), null)
  assert.equal(wsaModeFromAlias(undefined), null)

  assert.deepEqual(new Set(CREATE_TYPE_QUERY_VALUES), new Set([...CREATABLE_MONITOR_TYPES, 'security-scan', 'site-audit']))
  assert.deepEqual(resolveCreateTypeQuery('security-scan'), { type: WSA_TYPE, wsaParts: { audit: false, security: true } })
  assert.deepEqual(resolveCreateTypeQuery('site-audit'), { type: WSA_TYPE, wsaParts: { audit: true, security: false } })
  assert.deepEqual(resolveCreateTypeQuery(WSA_TYPE), { type: WSA_TYPE, wsaParts: { audit: true, security: true } })
  assert.deepEqual(resolveCreateTypeQuery('browser-flow'), { type: 'browser-flow' })
  assert.equal(resolveCreateTypeQuery('not-allowed-type'), null)
  assert.equal(resolveCreateTypeQuery('ping'), null, '只存相容、不能新建的型別不接受')
  assert.equal(resolveCreateTypeQuery(['http']), null)
  assert.equal(resolveCreateTypeQuery(undefined), null)
})

test('?url= 只接受 http／https', () => {
  assert.equal(prefillUrlFromQuery('https://example.com/a?b=1'), 'https://example.com/a?b=1')
  assert.equal(prefillUrlFromQuery('  http://example.com  '), 'http://example.com')
  assert.equal(prefillUrlFromQuery('javascript:alert(1)'), '')
  assert.equal(prefillUrlFromQuery('ftp://example.com'), '')
  assert.equal(prefillUrlFromQuery('example.com'), '')
  assert.equal(prefillUrlFromQuery(['https://example.com']), '')
  assert.equal(prefillUrlFromQuery(`https://example.com/${'a'.repeat(9000)}`), '')
  assert.equal(monitorFormLinkFor('security-scan', 'https://example.com/?x=1&y=2'), '/monitors/add?type=security-scan&url=https%3A%2F%2Fexample.com%2F%3Fx%3D1%26y%3D2')
  assert.equal(monitorFormLinkFor('site-audit', 'not a url'), '/monitors/add?type=site-audit')
})

test('初始 body 與勾選還原（編輯時三種形狀）', () => {
  assert.equal(wsaInitialBody({ audit: true, security: true }), '')
  assert.deepEqual(JSON.parse(wsaInitialBody({ audit: false, security: true })), { audit: { enabled: false } })
  assert.deepEqual(JSON.parse(wsaInitialBody({ audit: true, security: false })), { security: { enabled: false } })
  // 只跑安全／只跑健檢／兩者都跑（含空 body、壞 JSON）
  assert.deepEqual(wsaPartsFromBody(JSON.stringify({ url: 'https://a.example/', audit: { enabled: false }, security: { minScore: 50 } })), { audit: false, security: true })
  assert.deepEqual(wsaPartsFromBody({ audit: { minScore: 70 }, security: { enabled: false } }), { audit: true, security: false })
  assert.deepEqual(wsaPartsFromBody(JSON.stringify({ audit: { minScore: 70 }, security: {} })), { audit: true, security: true })
  assert.deepEqual(wsaPartsFromBody(''), { audit: true, security: true })
  assert.deepEqual(wsaPartsFromBody('{not json'), { audit: true, security: true })
})

test('buildWsaBody：形狀與 checker schema 相容；false 關一半、enabled:true 不寫、多的鍵保留', () => {
  const parse = (body: string) => websiteSecurityAuditConfigSchema.parse(JSON.parse(body))
  const securityOnly = buildWsaBody({ url: ' https://a.example/ ', audit: false, security: { minScore: 70, categories: { headers: true }, exposure: { enabled: true, maxProbes: 6 } } })
  assert.deepEqual(JSON.parse(securityOnly), { url: 'https://a.example/', audit: { enabled: false }, security: { minScore: 70, categories: { headers: true }, exposure: { enabled: true, maxProbes: 6 } } })
  assert.equal(parse(securityOnly).audit?.enabled, false)

  const auditOnly = buildWsaBody({ url: 'https://b.example/', audit: { minScore: 60, checks: { tls: true } }, security: false })
  assert.equal(parse(auditOnly).security?.enabled, false)

  const both = buildWsaBody({ url: 'https://c.example/', audit: { minScore: 60, enabled: true }, security: { minScore: 60 } })
  assert.deepEqual(JSON.parse(both), { url: 'https://c.example/', audit: { minScore: 60 }, security: { minScore: 60 } })
  parse(both)

  // 沒有網址就不寫 url（編輯時保留設定裡原本的值由外殼處理）
  assert.deepEqual(JSON.parse(buildWsaBody({ audit: { minScore: 60 } })), { audit: { minScore: 60 } })
  assert.equal(buildWsaBody({}), '{}')
  parse(buildWsaBody({}))

  // 兩半都關：checker schema 拒絕（表單的 validate 會先擋下）
  assert.throws(() => parse(buildWsaBody({ url: 'https://d.example/', audit: false, security: false })))
  // 多出來的鍵不默默丟掉：交給後端 strict schema 回報
  const stray = buildWsaBody({ url: 'https://e.example/', foo: 1 })
  assert.equal(JSON.parse(stray).foo, 1)
  assert.throws(() => parse(stray))
})

test('工具頁與表單不再各自組 WSA body', () => {
  for (const file of ['pages/security-scan/index.vue', 'pages/site-audit/index.vue']) {
    const source = readFileSync(file, 'utf8')
    assert.match(source, /buildWsaBody\(/, `${file} 用 buildWsaBody`)
    assert.doesNotMatch(source, /JSON\.stringify\(\{\s*url: row\.url, audit|JSON\.stringify\(config\)/, `${file} 不再手寫 WSA body`)
    assert.match(source, /data-testid="schedule-in-form"/, `${file} 有「在監控表單中調整後建立」`)
  }
  assert.match(readFileSync('components/monitor/form/types/WebsiteSecurityAuditSection.vue', 'utf8'), /buildWsaBody\(/)
  // utils/ 不 import shared/ 的值（nuxi build 會解析失敗）
  assert.doesNotMatch(readFileSync('utils/monitor-type-meta.ts', 'utf8'), /from '(#shared|\.\.\/shared)\/monitor-form-types'/)
})

// P6：外殼原本寫死的型別集合改讀登錄表；這裡把拆分前的清單原樣列出，確保每個型別的行為沒變
test('型別特性：與拆分前 MonitorForm.vue 寫死的集合完全一致', () => {
  const every = [...new Set([...MONITOR_FORM_TYPES.map(entry => entry.id), ...LEGACY_MONITOR_TYPES, 'group', 'unknown-type'])]
  const expected = {
    urlField: ['http', 'keyword', 'json-query', 'elk', 'visual-diff', 'browser-flow', 'site-audit', 'site-compare', 'security-scan', 'website-security-audit', 'websocket'],
    hostnameField: ['tcp', 'ping', 'dns', 'grpc', 'mqtt', 'kafka', 'rabbitmq', 'steam', 'gamedig', 'radius', 'tailscale-ping'],
    portField: ['tcp', 'grpc', 'mqtt', 'kafka', 'rabbitmq', 'steam', 'gamedig', 'radius'],
    httpSettings: ['http', 'keyword', 'json-query', 'elk'],
    conditions: ['grpc-keyword', 'tcp', 'dns', 'mqtt', 'snmp', 'visual-diff'],
    bodyUrl: ['browser-flow', 'site-audit', 'security-scan', 'website-security-audit', 'visual-diff'],
    advancedConfig: ['site-audit', 'security-scan', 'website-security-audit'],
  } as const
  for (const type of every) {
    const traits = monitorFormTraits(type)
    for (const [key, list] of Object.entries(expected)) {
      assert.equal(traits[key as keyof typeof traits] === true, (list as readonly string[]).includes(type), `${type}.${key}`)
    }
    // 延遲異常告警：除了分數型、push、組合監控以外都支援（含沒列到的型別）
    assert.equal(traits.noLatencyAnomaly !== true, !['website-security-audit', 'site-audit', 'security-scan', 'site-compare', 'push', 'composite'].includes(type), `${type}.latencyAnomaly`)
  }
})

// 計劃書 20261212-0010 P1：Bruno 測試套件（多步）是 HTTP 分組裡緊接 bruno 的一項，預設 15 分鐘，可用 ?type= 深連結
test('登錄表：bruno-suite 緊接 bruno、預設 900 秒、名稱有翻譯、?type=bruno-suite 可直接開', () => {
  const http = MONITOR_FORM_TYPES.filter(entry => entry.group === 'http').map(entry => entry.id)
  assert.equal(http[http.indexOf('bruno') + 1], 'bruno-suite')
  assert.equal(defaultIntervalForType('bruno-suite'), 900)
  const entry = MONITOR_FORM_TYPES.find(item => item.id === 'bruno-suite')!
  assert.equal(en[entry.labelKey!], 'Bruno suite (multi-step)')
  assert.equal(zh[entry.labelKey!], 'Bruno 測試套件（多步）')
  assert.deepEqual(resolveCreateTypeQuery('bruno-suite'), { type: 'bruno-suite' })
  assert.match(readFileSync('components/monitor/form/registry.ts', 'utf8'), /'bruno-suite': BrunoSuiteSection/)
})

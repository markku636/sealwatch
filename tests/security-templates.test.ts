import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boundedRegexTest, compileTemplate, runTemplates, safeRegex, TemplateError } from '../server/services/security-scan/templates'
import { runSecurityScan } from '../server/services/security-scan/scan'

const GIT = `
id: git-config-exposure
info:
  name: Git config file exposed
  severity: medium
  description: The .git/config file is publicly accessible.
  reference:
    - https://example.org/git-exposure
  tags: exposure,git
http:
  - method: GET
    path:
      - "{{BaseURL}}/.git/config"
    matchers-condition: and
    matchers:
      - type: status
        status: [200]
      - type: word
        words: ["[core]"]
      - type: word
        part: header
        words: ["text/html"]
        negative: true
`

test('解析：支援的子集轉成正規化定義', () => {
  const compiled = compileTemplate(GIT)
  assert.equal(compiled.id, 'git-config-exposure')
  assert.equal(compiled.severity, 'medium')
  assert.deepEqual(compiled.tags, ['exposure', 'git'])
  assert.deepEqual(compiled.requests[0]!.paths, ['base:/.git/config'])
  assert.equal(compiled.requests[0]!.condition, 'and')
  assert.equal(compiled.requests[0]!.matchers.length, 3)
})

test('解析：子集以外的功能一律拒絕並說明原因', () => {
  const bad = (source: string, message: RegExp) => assert.throws(() => compileTemplate(source), (error: unknown) => error instanceof TemplateError && message.test((error as Error).message))
  bad(GIT.replace('method: GET', 'method: POST'), /only GET and HEAD/)
  bad(GIT.replace('"{{BaseURL}}/.git/config"', '"https://evil.example/x"'), /BaseURL/)
  bad(GIT.replace('"{{BaseURL}}/.git/config"', '"{{BaseURL}}/{{payload}}"'), /BaseURL/)
  bad(GIT.replace('    path:', '    payloads:\n      p: [a]\n    path:'), /payloads/)
  bad(GIT.replace('severity: medium', 'severity: urgent'), /severity/)
  bad('id: x\ninfo: {severity: low}\ndns:\n  - name: x', /HTTP only/)
  bad(GIT.replace('type: word\n        words: ["[core]"]', 'type: regex\n        regex: ["(a+)+$"]'), /inner quantifiers/)
  bad('a: [', /invalid YAML/)
  assert.throws(() => safeRegex('(?<=x)y'), TemplateError)
  assert.ok(safeRegex('version [0-9.]+').test('Version 1.2'))
})

test('執行：比對成功產生 exposure 發現；預算用完就停；只打同 origin', async () => {
  const seen: string[] = []
  const fetcher = (async (url: string) => {
    seen.push(url)
    return url.endsWith('/.git/config')
      ? { status: 200, headers: { 'content-type': 'text/plain' }, body: '[core]\n\trepositoryformatversion = 0', elapsed: 1, finalUrl: url }
      : { status: 404, headers: {}, body: '', elapsed: 1, finalUrl: url }
  }) as any
  const compiled = compileTemplate(GIT)
  const result = await runTemplates(new URL('https://shop.example/app/'), [compiled], fetcher)
  assert.deepEqual(seen, ['https://shop.example/app/.git/config'])
  assert.equal(result.findings[0]!.rule, 'template.git-config-exposure')
  assert.equal(result.findings[0]!.category, 'exposure')
  assert.deepEqual(result.findings[0]!.refs, ['https://example.org/git-exposure'])
  const root = compileTemplate(GIT.replace('{{BaseURL}}', '{{RootURL}}'))
  await runTemplates(new URL('https://shop.example/app/'), [root], fetcher)
  assert.equal(seen.at(-1), 'https://shop.example/.git/config', 'RootURL is the origin')
  const many = Array.from({ length: 5 }, (_, i) => compileTemplate(GIT.replace('git-config-exposure', `t${i}`).replace('/.git/config', `/missing-${i}`)))
  const limited = await runTemplates(new URL('https://shop.example/'), many, fetcher, 3)
  assert.equal(limited.requests, 3)
  assert.match(limited.warnings.join(), /TEMPLATE_BUDGET/)
})

test('掃描：模板只在 active_light（已驗證）執行', async () => {
  const fetched: string[] = []
  const deps = {
    fetcher: (async (url: string) => { fetched.push(url); return { status: url.endsWith('/.git/config') ? 200 : 404, headers: { 'content-type': 'text/plain' }, body: '[core]', elapsed: 1, finalUrl: url, redirectChain: [] } }) as any,
    lookupFn: (async () => [{ address: '93.184.216.34', family: 4 }]) as any,
    templates: [compileTemplate(GIT)],
  }
  const passive = await runSecurityScan({ url: 'https://shop.example/', categories: { dns: false, tls: false } }, deps as any)
  assert.equal(passive.findings.some(f => f.rule.startsWith('template.')), false)
  assert.equal(fetched.some(url => url.endsWith('/.git/config')), false, 'no template request without ownership')
  const active = await runSecurityScan({ url: 'https://shop.example/', profile: 'active_light', maxProbes: 0, categories: { dns: false, tls: false } }, { ...deps, verifyOwnership: async () => true } as any)
  assert.equal(active.findings.some(f => f.rule === 'template.git-config-exposure'), true)
})

test('內建入門模板全部在安全子集內，且比對內容（不只看狀態碼）', async () => {
  const { STARTER_TEMPLATES } = await import('../server/services/security-scan/starter-templates')
  assert.ok(STARTER_TEMPLATES.length >= 8)
  for (const source of STARTER_TEMPLATES) {
    const compiled = compileTemplate(source)
    assert.ok(compiled.requests.every(request => request.matchers.some(matcher => matcher.type !== 'status')), compiled.id)
  }
  const fetcher = (async (url: string) => url.endsWith('/.htpasswd')
    ? { status: 200, headers: { 'content-type': 'text/plain' }, body: 'admin:$apr1$abcdefgh$0123456789abcdef', elapsed: 1, finalUrl: url }
    : url.endsWith('security.txt') ? { status: 404, headers: {}, body: 'Not found', elapsed: 1, finalUrl: url }
    : { status: 200, headers: { 'content-type': 'text/html' }, body: '<html>soft 404</html>', elapsed: 1, finalUrl: url }) as any
  const result = await runTemplates(new URL('https://shop.example/'), STARTER_TEMPLATES.map(compileTemplate), fetcher)
  assert.deepEqual(result.findings.map(f => f.rule).sort(), ['template.htpasswd-exposure', 'template.security-txt-missing'], 'soft-404 HTML pages do not trigger content-matched templates')
})

test('regex 安全：拒絕交替或量詞的量化群組；執行時逾時當作沒比對到', () => {
  for (const pattern of ['(a|aa)+$', '(a|a?)+$', '(\\w|\\d)+$', '(?:ab+)*c', '(x{1,3})+']) assert.throws(() => safeRegex(pattern), TemplateError, pattern)
  for (const pattern of ['"(swagger|openapi)"\\s*:', '^\\d+[ \\t]*\\r?\\n', '[(a|b)]+x', 'v\\(1\\)+']) assert.ok(safeRegex(pattern), pattern)
  // 直接建構一個會爆炸的 regex（繞過匯入檢查）：50 ms 內回 null，不卡住
  const start = Date.now()
  assert.equal(boundedRegexTest(/(a|aa)+$/, 'a'.repeat(40) + '!'), null)
  assert.ok(Date.now() - start < 1000)
  assert.equal(boundedRegexTest(/core/i, '[core]'), true)
  assert.equal(boundedRegexTest(/core/i, 'x'.repeat(70_000) + 'core'), false, 'only the first 64 KB is searched')
})

test('執行：轉址到別的 origin 不算數；{{BaseURL}} 不帶 query', async () => {
  const requested: string[] = []
  const fetcher = (async (url: string) => { requested.push(url); return { status: 200, headers: { 'content-type': 'text/plain' }, body: '[core]', elapsed: 1, finalUrl: url.replace('shop.example', 'other.example') } }) as any
  const result = await runTemplates(new URL('https://shop.example/app/?token=1#x'), [compileTemplate(GIT)], fetcher)
  assert.deepEqual(requested, ['https://shop.example/app/.git/config'])
  assert.equal(result.findings.length, 0)
  assert.match(result.warnings.join(' '), /TEMPLATE_REDIRECT/)
})

test('入門模板：SVN entries 與 OpenAPI 比對真實內容', async () => {
  const { STARTER_TEMPLATES } = await import('../server/services/security-scan/starter-templates')
  const bodies: Record<string, string> = { '/.svn/entries': '10\n\ndir\n1234\nhttps://svn.example/repo\n', '/openapi.json': '{"openapi": "3.0.1", "info": {}}' }
  const fetcher = (async (url: string) => {
    const path = new URL(url).pathname
    return bodies[path] ? { status: 200, headers: { 'content-type': 'application/json' }, body: bodies[path], elapsed: 1, finalUrl: url } : { status: 404, headers: {}, body: '', elapsed: 1, finalUrl: url }
  }) as any
  const templates = STARTER_TEMPLATES.map(compileTemplate).filter(t => ['svn-entries-exposure', 'openapi-spec-exposure'].includes(t.id))
  const result = await runTemplates(new URL('https://shop.example/'), templates, fetcher)
  assert.deepEqual(result.findings.map(f => f.rule).sort(), ['template.openapi-spec-exposure', 'template.svn-entries-exposure'])
})

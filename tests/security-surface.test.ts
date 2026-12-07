import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildAttackSurface, siteOf } from '../server/services/security-scan/surface'
import { runSecurityScan } from '../server/services/security-scan/scan'

const html = `<html><head>
<script src="/app.js"></script>
<script src="https://cdn.jsdelivr.net/npm/lib@1/x.js" integrity="sha384-abc" crossorigin="anonymous"></script>
<script src="https://www.googletagmanager.com/gtm.js?id=1"></script>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=x">
</head><body>
<a href="https://blog.shop.example.com/post">blog</a> <a href="https://shop.example.com/about">about</a>
<iframe src="https://www.youtube.com/embed/x"></iframe>
<form action="/login" method="POST"><input name="u"><input type="password" name="p"></form>
<form action="https://forms.hubspot.com/submit"><input type="file" name="cv"></form>
</body></html>`

test('攻擊面：同站子網域、第三方用途、表單入口點、缺 SRI 的跨網域指令碼', () => {
  const surface = buildAttackSurface([{ url: 'https://shop.example.com/', html }, { url: 'https://shop.example.com/help', html: '<a href="https://status.shop.example.com/">s</a>' }],
    { csp: "default-src 'self'; script-src 'self' https://js.stripe.com *.cloudflare.com; img-src data:", certificateNames: ['shop.example.com', 'admin.shop.example.com', 'blog.shop.example.com'] })
  assert.equal(surface.pagesAnalyzed, 2)
  assert.deepEqual(surface.sameSiteHosts, ['blog.shop.example.com', 'status.shop.example.com'])
  assert.deepEqual(surface.certificateOnlyNames, ['admin.shop.example.com'], 'SAN names never linked from the site')
  const byHost = Object.fromEntries(surface.thirdParty.map(item => [item.host, item.uses]))
  assert.deepEqual(byHost['www.googletagmanager.com'], ['script'])
  assert.deepEqual(byHost['fonts.googleapis.com'], ['style'])
  assert.deepEqual(byHost['www.youtube.com'], ['frame'])
  assert.deepEqual(byHost['js.stripe.com'], ['csp'])
  assert.deepEqual(surface.scripts, { external: 3, crossOrigin: 2, withoutIntegrity: ['https://www.googletagmanager.com/gtm.js'] })
  assert.deepEqual(surface.forms.map(form => [form.action, form.method, form.password, form.fileUpload, form.crossSite]), [
    ['https://shop.example.com/login', 'post', true, false, false],
    ['https://forms.hubspot.com/submit', 'get', false, true, true],
  ])
  assert.equal(siteOf('www.example.com.tw'), 'example.com.tw')
})

test('掃描報告帶 surface，並把缺 SRI 列成一筆 low 發現（不多送請求）', async () => {
  const requests: string[] = []
  const report = await runSecurityScan({ url: 'https://shop.example.com/', categories: { dns: false, tls: false } }, {
    fetcher: async url => { requests.push(url); return { status: 200, headers: { 'content-type': 'text/html' }, body: html, elapsed: 5, finalUrl: url, redirectChain: [] } },
    lookupFn: (async () => [{ address: '93.184.216.34', family: 4 }]) as any,
  } as any)
  assert.deepEqual(requests, ['https://shop.example.com/'], 'surface mapping adds no requests')
  const sri = report.findings.find(finding => finding.rule === 'content.sri.missing')
  assert.equal(sri?.severity, 'low')
  assert.equal(sri?.evidence.scripts, 1)
  assert.equal(report.surface?.forms.length, 2)
  const off = await runSecurityScan({ url: 'https://shop.example.com/', categories: { dns: false, tls: false, headers: false } }, {
    fetcher: async url => ({ status: 200, headers: {}, body: html, elapsed: 5, finalUrl: url, redirectChain: [] }),
    lookupFn: (async () => [{ address: '93.184.216.34', family: 4 }]) as any,
  } as any)
  assert.equal(off.findings.some(finding => finding.rule === 'content.sri.missing'), false, 'headers category off → no SRI finding')
  assert.ok(off.surface, 'surface is still reported')
})

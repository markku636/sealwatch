import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildAuditInsights, renderBlockingScripts, type InsightInput} from '../shared/audit-insights'

const goodSeo = {titleLength:42, descriptionLength:120, canonical:'https://example.com/', openGraph:{title:true, description:true, image:true}, jsonLdTypes:['Organization'],
  h1Count:1, imagesMissingAlt:0, imageCount:3, robots:{noindex:false}, lang:'en', viewport:true, favicon:true}
const goodHeaders = {'content-type':'text/html; charset=utf-8', 'content-encoding':'br', 'cache-control':'max-age=60', 'strict-transport-security':'max-age=31536000',
  'content-security-policy':"default-src 'self'; frame-ancestors 'self'", 'x-content-type-options':'nosniff', server:'nginx'}
const base = (over: Partial<InsightInput> = {}): InsightInput => ({finalUrl:'https://example.com/', status:200, headers:goodHeaders,
  html:'<!doctype html><html lang="en"><head><meta charset="utf-8"><script src="/a.js" defer></script></head><body><h1>x</h1></body></html>', bytes:20_000, ttfbMs:120, redirects:0, seo:goodSeo, ...over})

test('a well-configured page has no issues and full category scores', () => {
  const result = buildAuditInsights(base())
  assert.deepEqual(result.issues, [])
  for (const category of Object.values(result.categories)) assert.equal(category.score, 100)
})

test('performance rules: TTFB, size, compression, render-blocking, redirects, caching', () => {
  const html = '<!doctype html><html><head><meta charset="utf-8">' + '<script src="/x.js"></script>'.repeat(4) + '<script type="module" src="/m.js"></script></head></html>'
  assert.equal(renderBlockingScripts(html), 4, 'module and body scripts are not blocking')
  const result = buildAuditInsights(base({html, ttfbMs:2000, bytes:600 * 1024, redirects:2, headers:{...goodHeaders, 'content-encoding':'', 'cache-control':''}}))
  const ids = Object.fromEntries(result.issues.filter(i => i.category === 'performance').map(i => [i.id, i.severity]))
  assert.deepEqual(ids, {'slow-ttfb':'error', 'large-html':'warning', 'no-compression':'warning', 'render-blocking':'warning', 'redirect-chain':'warning', 'no-cache-validators':'notice'})
  assert.equal(result.categories.performance.score, 100 - 25 - 10 * 4 - 3)
  assert.equal(result.issues[0]!.severity, 'error', 'errors first')
  assert.equal(buildAuditInsights(base({ttfbMs:700})).issues[0]!.severity, 'warning')
})

test('SEO rules use the parsed summary', () => {
  const result = buildAuditInsights(base({seo:{...goodSeo, titleLength:null, descriptionLength:200, canonical:'https://other.example.net/x', h1Count:2,
    imagesMissingAlt:7, imageCount:9, robots:{noindex:true}, viewport:false, lang:null, openGraph:{title:true, description:false, image:false}, jsonLdTypes:[]}}))
  const seo = Object.fromEntries(result.issues.filter(i => i.category === 'seo').map(i => [i.id, i.severity]))
  assert.deepEqual(seo, {'noindex':'error', 'title-missing':'error', 'description-length':'notice', 'h1-multiple':'notice', 'canonical-other-host':'warning',
    'img-alt':'warning', 'viewport-missing':'error', 'lang-missing':'notice', 'open-graph':'notice', 'structured-data':'notice'})
  assert.equal(result.issues.find(i => i.id === 'open-graph')!.value, 'og:description, og:image')
  assert.equal(result.issues.find(i => i.id === 'img-alt')!.value, '7 / 9')
  assert.equal(result.categories.seo.score, 0, 'score floors at 0')
})

test('security and best-practice rules', () => {
  const plain = buildAuditInsights(base({finalUrl:'http://example.com/', headers:{'content-type':'text/html', 'x-powered-by':'PHP/7.4.3'},
    html:'<html><head></head><body><img src="http://cdn.example.com/a.png"></body></html>', seo:{...goodSeo, favicon:false}, status:404}))
  const ids = plain.issues.map(i => i.id)
  for (const id of ['not-https', 'csp', 'nosniff', 'clickjacking', 'version-disclosure', 'doctype', 'charset', 'favicon', 'error-status']) assert.ok(ids.includes(id), id)
  assert.ok(!ids.includes('mixed-content'), 'mixed content only applies to HTTPS pages')
  assert.ok(!ids.includes('hsts'), 'HSTS only applies to HTTPS')
  const mixed = buildAuditInsights(base({html:'<!doctype html><head><meta charset="utf-8"></head><img src="http://cdn.example.com/a.png">'}))
  assert.ok(mixed.issues.some(i => i.id === 'mixed-content'))
  // 非 HTML（例如 JSON API）：不跑 SEO／HTML 規則
  const json = buildAuditInsights(base({html:null, seo:null, headers:{'content-type':'application/json', 'strict-transport-security':'max-age=1', 'x-content-type-options':'nosniff'}}))
  assert.deepEqual(json.issues, [])
})

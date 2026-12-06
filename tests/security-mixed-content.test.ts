import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mixedContentFindings } from '../server/services/security-scan/mixed-content'
import { owaspFor } from '../shared/owasp-top10'

const page = `<html><head>
<script src="http://cdn.example/a.js"></script><script src="https://cdn.example/ok.js"></script>
<link href="http://cdn.example/s.css" rel="stylesheet"><link rel="icon" href="http://cdn.example/f.ico">
<!-- <script src="http://commented.example/x.js"></script> -->
</head><body><img src="http://img.example/1.png"><img src='http://img.example/1.png'><img src="/rel.png">
<iframe src="http://frame.example/"></iframe><form action="http://post.example/login"></form>
<video poster="http://img.example/p.jpg"><source src="http://media.example/v.mp4"></video><a href="http://link.example/">link is fine</a></body></html>`

test('https 頁面：主動內容 high、被動內容 low，去重、略過註解與連結', () => {
  const findings = mixedContentFindings(page, true, 'https://site.example/')
  const active = findings.find(f => f.rule === 'tls.mixed_content.active')!
  const passive = findings.find(f => f.rule === 'tls.mixed_content.passive')!
  assert.equal(active.severity, 'high')
  assert.equal(active.evidence.count, 4, 'script, stylesheet, iframe, form（icon 不算 stylesheet、註解略過）')
  assert.match(String(active.evidence.examples), /a\.js/)
  assert.doesNotMatch(String(active.evidence.examples), /commented/)
  assert.equal(passive.severity, 'low')
  assert.equal(passive.evidence.count, 3, '同一張圖只算一次；poster 與 source 也算')
  assert.equal(owaspFor(active)!.id, 'A02')
})

test('http 頁面、CSP upgrade-insecure-requests、沒有 http 資源時不報', () => {
  assert.deepEqual(mixedContentFindings(page, false, 'http://site.example/'), [])
  assert.deepEqual(mixedContentFindings(page, true, 'https://site.example/', "default-src 'self'; upgrade-insecure-requests"), [])
  assert.deepEqual(mixedContentFindings('<img src="https://x/1.png"><script src="//x/a.js"></script>', true, 'https://site.example/'), [])
})

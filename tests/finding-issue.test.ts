import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findingIssue, issueTrackerUrl } from '../utils/finding-issue'

const labels = { severity: 'Severity', category: 'Category', location: 'Location', detail: 'Details', fix: 'Fix', evidence: 'Evidence', references: 'References', footer: 'Reported by SealWatch' }
const finding = { title: 'Cookie without Secure', detail: 'The session cookie lacks Secure.', recommendation: 'Set Secure', severity: 'medium', category: 'cookies',
  location: { url: 'https://shop.example/login', host: 'shop.example' }, cwe: ['CWE-614'], refs: ['https://owasp.org/x'], evidence: { cookie: 'sid`x' }, key: 'cookies.secure|x|' }

test('S11：發現轉成 issue 標題與 Markdown；反引號跳脫、內容有上限', () => {
  const issue = findingIssue(finding, labels)
  assert.equal(issue.title, '[MEDIUM] Cookie without Secure — shop.example')
  assert.match(issue.body, /\*\*Severity:\*\* medium/)
  assert.match(issue.body, /CWE-614/)
  assert.match(issue.body, /### Fix\nSet Secure/)
  assert.match(issue.body, /- https:\/\/owasp\.org\/x/)
  assert.match(issue.body, /```json\n\{"cookie":"sid`x"\}\n```/, 'evidence sits in a json fence')
  const fenced = findingIssue({ ...finding, evidence: { body: 'a```b' } }, labels)
  assert.equal((fenced.body.match(/```/g) || []).length, 2, 'a triple backtick in evidence cannot close the fence early')
  const huge = findingIssue({ ...finding, detail: 'x'.repeat(10_000) }, labels)
  assert.ok(huge.body.length <= 6001)
})

test('S11：GitHub 與 GitLab（含自架）新 issue 網址；只收 https 專案網址', () => {
  const issue = { title: 'T', body: 'B & C' }
  assert.equal(issueTrackerUrl('https://github.com/acme/web', issue), 'https://github.com/acme/web/issues/new?title=T&body=B+%26+C')
  assert.equal(issueTrackerUrl('https://github.com/acme/web/issues/', issue), 'https://github.com/acme/web/issues/new?title=T&body=B+%26+C')
  assert.equal(issueTrackerUrl('https://git.acme.tw/group/sub/web.git', issue), 'https://git.acme.tw/group/sub/web/-/issues/new?issue%5Btitle%5D=T&issue%5Bdescription%5D=B+%26+C')
  assert.equal(issueTrackerUrl('http://github.com/acme/web', issue), null)
  assert.equal(issueTrackerUrl('https://github.com/acme', issue), null)
  assert.equal(issueTrackerUrl('https://user:pw@gitlab.com/a/b', issue), null)
  assert.equal(issueTrackerUrl('javascript:alert(1)', issue), null)
})

test('S11：掃描文字的 Markdown 被跳脫；中文內文的網址不超過 7000 字元', () => {
  const evil = findingIssue({ ...finding, detail: 'See ![x](https://evil.example/p.png) and @admin ```', recommendation: '[click](https://evil.example)' }, labels)
  assert.ok(!evil.body.includes('![x](https://evil.example'), 'image markdown is neutralised')
  assert.ok(evil.body.includes('\\!\\[x\\]\\(https://evil.example/p.png\\)'))
  assert.ok(evil.body.includes('\\@admin'))
  assert.ok(evil.body.includes('\\[click\\]'))
  const cjk = findingIssue({ ...finding, detail: '回應沒有設定安全標頭。'.repeat(400) }, labels)
  const url = issueTrackerUrl('https://github.com/acme/web', cjk)!
  assert.ok(url.length <= 7000, `url length ${url.length}`)
  assert.match(decodeURIComponent(new URL(url).searchParams.get('body') || ''), /truncated/)
  assert.equal(new URL(url).searchParams.get('title'), cjk.title, 'the title is kept')
})

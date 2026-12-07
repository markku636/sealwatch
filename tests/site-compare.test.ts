import { test } from 'node:test'
import assert from 'node:assert/strict'
// 純函式：不載入 Nuxt runtime。
import { buildCompareMatrix, compareCsv, normalizeCompareUrls, winsPerSite, type CompareSite } from '../utils/site-compare'

const sites: CompareSite[] = [
  { url: 'https://mine.example', audit: { score: 80, grade: 'B', durationMs: 900, redirectChain: ['a', 'b'], checks: [{ id: 'tls', label: 'TLS', status: 'pass', summary: '90 days' }, { id: 'headers', label: 'Headers', status: 'warn', summary: '4/6' }] },
    security: { score: 70, grade: 'C', riskLevel: 'high', findings: [{ category: 'headers', severity: 'medium' }, { category: 'cookies', severity: 'high' }], fingerprint: { server: 'nginx', technologies: ['Nuxt'] } } },
  { url: 'https://rival.example', audit: { score: 95, grade: 'A', durationMs: 400, checks: [{ id: 'tls', label: 'TLS', status: 'pass', summary: '90 days' }, { id: 'headers', label: 'Headers', status: 'pass', summary: '6/6' }] },
    security: { score: 100, grade: 'A', riskLevel: 'none', findings: [], fingerprint: { server: 'cloudflare', technologies: ['Next.js', 'React'] } } },
  { url: 'https://down.example', auditError: 'timeout', securityError: 'timeout' },
]

test('網址正規化：去重、只收 http(s)、最多 5 個', () => {
  const { urls, errors } = normalizeCompareUrls(['https://a.example', 'https://a.example/', 'ftp://x', 'nope', 'https://b.example', 'https://c.example', 'https://d.example', 'https://e.example', 'https://f.example'])
  assert.equal(urls.length, 5)
  assert.equal(errors.length, 4)
})

test('分數：高者最佳、低者落後；和基準站不同的格子被標記', () => {
  const rows = buildCompareMatrix(sites, 0)
  const audit = rows.find(r => r.id === 'audit-score')!
  assert.deepEqual(audit.cells.map(c => [c.isBest, c.isWorst]), [[false, true], [true, false], [false, false]])
  assert.equal(audit.cells[2].text, 'error')
  assert.equal(audit.cells[0].differsFromBaseline, false, '基準站自己不標')
  assert.equal(audit.cells[1].differsFromBaseline, true)
  assert.equal(audit.cells[2].differsFromBaseline, false, '失敗的站不算與基準不同')
})

test('時間與嚴重發現：低者最佳', () => {
  const rows = buildCompareMatrix(sites, 0)
  assert.equal(rows.find(r => r.id === 'response-ms')!.cells[1].isBest, true)
  const severe = rows.find(r => r.id === 'severe-findings')!
  assert.deepEqual(severe.cells.map(c => c.text), ['1', '0', '—'])
  assert.equal(severe.cells[1].isBest, true)
  assert.deepEqual(rows.find(r => r.id === 'redirects')!.cells.map(c => c.text), ['1', '0', '—'])
})

test('健檢項目依 pass > warn > fail 排名；全部相同不標', () => {
  const rows = buildCompareMatrix(sites, 0)
  const tls = rows.find(r => r.id === 'check-tls')!
  assert.ok(tls.cells.every(c => !c.isBest && !c.isWorst), 'TLS 兩站都 pass，不分高下')
  const headers = rows.find(r => r.id === 'check-headers')!
  assert.equal(headers.cells[1].isBest, true)
  assert.equal(headers.cells[0].isWorst, true)
})

test('安全類別只列有發現的類別；技術堆疊並排', () => {
  const rows = buildCompareMatrix(sites, 1)
  assert.deepEqual(rows.filter(r => r.section === 'security' && r.id.startsWith('security-')).map(r => r.id), ['security-headers', 'security-cookies'])
  assert.equal(rows.find(r => r.id === 'technologies')!.cells[1].text, 'Next.js, React')
  assert.equal(rows.find(r => r.id === 'technologies')!.cells[0].differsFromBaseline, true, '基準換成第 2 站')
})

test('勝出項數與 CSV（防公式注入）', () => {
  const rows = buildCompareMatrix(sites, 0)
  const wins = winsPerSite(rows, 3)
  assert.ok(wins[1] > wins[0])
  const csv = compareCsv([{ url: '=cmd' }, ...sites.slice(1)], rows, 1)
  assert.match(csv.split('\n')[0], /"'=cmd"/, '以 = 開頭的值加 \' 前綴')
  assert.match(csv.split('\n')[0], /"\[baseline\] https:\/\/rival\.example"/)
})

test('TLS 等級列：A+ > A > B，沒有 TLS 摘要時不出現', () => {
  const withTls: CompareSite[] = [
    { ...sites[0]!, security: { ...sites[0]!.security!, tls: { grade: 'B', protocol: 'TLSv1.2' } } },
    { ...sites[1]!, security: { ...sites[1]!.security!, tls: { grade: 'A+', protocol: 'TLSv1.3' } } },
  ]
  const row = buildCompareMatrix(withTls, 0).find(r => r.id === 'tls-grade')!
  assert.deepEqual(row.cells.map(c => c.text), ['B · TLSv1.2', 'A+ · TLSv1.3'])
  assert.equal(row.cells[1].isBest, true)
  assert.ok(!buildCompareMatrix(sites, 0).some(r => r.id === 'tls-grade'))
})

test('P8-C7：每項技術一列，標出共同／獨有；未掃描的站顯示 —', () => {
  const stack: CompareSite[] = [
    { url: 'https://a.example', security: { score: 90, grade: 'A', riskLevel: 'low', findings: [], fingerprint: { technologies: ['Nuxt', 'Vue.js', 'Cloudflare'] } } },
    { url: 'https://b.example', security: { score: 90, grade: 'A', riskLevel: 'low', findings: [], fingerprint: { technologies: ['vue.js', 'Cloudflare', 'Nuxt'] } } },
    { url: 'https://c.example', security: { score: 90, grade: 'A', riskLevel: 'low', findings: [], fingerprint: { technologies: ['WordPress', 'Cloudflare'] } } },
    { url: 'https://d.example', securityError: 'timeout' },
  ]
  const rows = buildCompareMatrix(stack).filter(r => r.id.startsWith('tech-'))
  assert.deepEqual(rows.map(r => r.label), ['Cloudflare (shared)', 'Nuxt (2/3)', 'Vue.js (2/3)', 'WordPress (unique)'])
  assert.deepEqual(rows[1]!.cells.map(c => c.text), ['✓', '✓', '✗', '—'], '大小寫不同視為同一項；未掃描的站是 —')
  assert.ok(rows.every(r => r.direction === 'none'), '技術不參與勝負')
})

test('D5：時間分段列，低者最佳；沒有 timing 的站顯示 —', () => {
  const t = (ttfb: number, tls: number | null) => ({ score: 90, grade: 'A', durationMs: 1, checks: [], timing: { dns: 5, connect: 10, tls, ttfb, download: 3 } })
  const rows = buildCompareMatrix([{ url: 'https://a', audit: t(120, 30) }, { url: 'https://b', audit: t(300, null) }, { url: 'https://c', audit: { score: 90, grade: 'A', durationMs: 1, checks: [] } }])
  const ttfb = rows.find(r => r.id === 'ttfb')!
  assert.deepEqual(ttfb.cells.map(c => c.text), ['120 ms', '300 ms', '—'])
  assert.equal(ttfb.cells[0]!.isBest, true)
  assert.equal(rows.find(r => r.id === 'timing-tls')!.cells[1]!.text, '—', '連線重用時沒有 TLS 時間')
  assert.equal(buildCompareMatrix([{ url: 'https://c', audit: { score: 1, grade: 'F', durationMs: 1, checks: [] } }]).some(r => r.id === 'ttfb'), false)
})

test('分類分數與頁面組成列：高分最佳、資源少者最佳；舊報告顯示 —', async () => {
  const { pageComposition } = await import('../shared/audit-insights')
  const composition = pageComposition(`<html><head><script src="/a.js"></script><script src="https://www.googletagmanager.com/gtm.js"></script><script>x()</script>
    <link rel="stylesheet" href="/s.css"><link rel="stylesheet" href="https://fonts.googleapis.com/css2"><link rel="preload" as="font" href="/f.woff2"></head>
    <body><img src="https://cdn.shop.example.com/a.png"><img src="https://img.other-cdn.net/b.png"><iframe src="https://www.youtube.com/embed/x"></iframe>
    <script src="https://static.shop.example.com/b.js" defer></script></body></html>`, 'https://www.shop.example.com/', 4096)
  assert.deepEqual({ ...composition, thirdPartyHosts: composition.thirdPartyHosts }, { htmlBytes: 4096, scripts: 3, inlineScripts: 1, stylesheets: 2, images: 2, iframes: 1, fonts: 1, renderBlocking: 2,
    thirdPartyHosts: ['fonts.googleapis.com', 'img.other-cdn.net', 'www.googletagmanager.com', 'www.youtube.com'] }, 'subdomains of the same site are first-party')
  const insights = (perf: number, errors: number) => ({ categories: { performance: { score: perf }, seo: { score: 80 }, security: { score: 70 }, bestPractices: { score: 100 } },
    issues: Array.from({ length: errors }, () => ({ severity: 'error' })) })
  const audit = (extra: Record<string, unknown>) => ({ score: 80, grade: 'B', durationMs: 100, checks: [], ...extra })
  const rows = buildCompareMatrix([
    { url: 'https://a.example', audit: audit({ insights: insights(90, 0), composition: { ...composition, scripts: 2, thirdPartyHosts: ['x.com'] } }) },
    { url: 'https://b.example', audit: audit({ insights: insights(60, 2), composition }) },
    { url: 'https://c.example', audit: audit({}) },
  ] as any, 0)
  const perf = rows.find(r => r.id === 'category-performance')!
  assert.equal(perf.section, 'categories')
  assert.deepEqual(perf.cells.map(c => c.text), ['90', '60', '—'])
  assert.equal(perf.cells[0]!.isBest, true); assert.equal(perf.cells[1]!.isWorst, true)
  assert.deepEqual(rows.find(r => r.id === 'issue-errors')!.cells.map(c => c.text), ['0', '2', '—'])
  const third = rows.find(r => r.id === 'comp-third-party')!
  assert.deepEqual(third.cells.map(c => c.text), ['1', '4', '—'])
  assert.equal(third.cells[0]!.isBest, true)
  assert.match(rows.find(r => r.id === 'comp-third-party-list')!.cells[1]!.text, /www\.googletagmanager\.com/)
  assert.equal(rows.find(r => r.id === 'comp-html')!.cells[0]!.text, '4 KB')
})

test('C10：有監控的站帶 30 天可用率；沒有監控的站顯示「not monitored」、不排名', () => {
  const rows = buildCompareMatrix([
    { url: 'https://a.example', uptime: { monitorName: 'A 首頁', uptime: 99.95, avgPing: 180, downtimeMs: 1_296_000, coverage: 1 } },
    { url: 'https://b.example', uptime: { monitorName: 'B competitor', uptime: 99.5, avgPing: 420, downtimeMs: 12_960_000, coverage: 1 } },
    { url: 'https://c.example', uptime: null },
  ], 0)
  const uptime = rows.find(r => r.id === 'uptime-30d')!
  assert.equal(uptime.section, 'uptime')
  assert.deepEqual(uptime.cells.map(c => c.text), ['99.95%', '99.5%', '—'])
  assert.equal(uptime.cells[0]!.isBest, true); assert.equal(uptime.cells[1]!.isWorst, true)
  assert.deepEqual(rows.find(r => r.id === 'uptime-downtime')!.cells.map(c => c.text), ['22 min', '3.6 h', '—'])
  assert.deepEqual(rows.find(r => r.id === 'uptime-monitor')!.cells.map(c => c.text), ['A 首頁', 'B competitor', 'not monitored'])
  assert.equal(buildCompareMatrix([{ url: 'https://x.example' }, { url: 'https://y.example' }], 0).some(r => r.section === 'uptime'), false, 'no section when nothing is monitored')
})

test('C8：基準站落後處只列「基準最差、他站最佳」的列，依區段優先排序', async () => {
  const { baselineGaps } = await import('../utils/site-compare')
  const rows = buildCompareMatrix(sites, 0)
  const gaps = baselineGaps(rows, 0)
  assert.ok(gaps.length > 0)
  assert.equal(gaps[0]!.rowId, 'audit-score')
  assert.equal(gaps[0]!.yours, '80 (B)')
  assert.equal(gaps[0]!.best, '95 (A)')
  assert.equal(gaps[0]!.bestIndex, 1)
  assert.ok(gaps.every(gap => rows.find(row => row.id === gap.rowId)!.direction !== 'none'))
  assert.deepEqual(baselineGaps(rows, 1), [], 'the leader is never behind')
})

test('C8：從比較心跳訊息取出兩站分數趨勢（排序、略過錯誤心跳與越界值）', async () => {
  const { parseCompareTrend } = await import('../shared/compare-trend')
  const points = parseCompareTrend([
    { time: '2026-12-07T03:00:00Z', msg: 'Compare A 70/B 95 · Δ25 (min 60) · lead mode · behind by 25' },
    { time: '2026-12-07T01:00:00Z', msg: 'Compare A 90/B 80 · Δ10 (min 60)' },
    { time: '2026-12-07T02:00:00Z', msg: 'Compare failed: TIMEOUT' },
    { time: '2026-12-07T02:30:00Z', msg: 'Compare A 300/B 80 · Δ220 (min 60)' },
    { time: 'nope', msg: 'Compare A 1/B 2' },
    { time: '2026-12-07T04:00:00Z', msg: null },
  ])
  assert.deepEqual(points, [{ time: '2026-12-07T01:00:00Z', a: 90, b: 80 }, { time: '2026-12-07T03:00:00Z', a: 70, b: 95 }])
})

test('安全標頭逐項並排：從 headers 檢查解析；http 網址不比 HSTS；沒有檢查就不出這幾列', () => {
  const site = (url: string, status: string, summary: string) => ({ url, audit: { score: 80, grade: 'B', durationMs: 1, checks: [{ id: 'headers', label: 'Security headers', status, summary }] } })
  const rows = buildCompareMatrix([
    site('https://a.example', 'warn', 'Missing 2: CSP, Permissions-Policy'),
    site('https://b.example', 'pass', 'All 6 checks present'),
    site('http://c.example', 'fail', 'Missing 3: CSP, X-Frame-Options, Referrer-Policy'),
  ] as any, 0)
  const csp = rows.find(r => r.id === 'header-csp')!
  assert.equal(csp.section, 'security')
  assert.deepEqual(csp.cells.map(c => c.text), ['missing', 'present', 'missing'])
  assert.equal(csp.cells[1]!.isBest, true)
  assert.deepEqual(rows.find(r => r.id === 'header-hsts')!.cells.map(c => c.text), ['present', 'present', '—'])
  assert.deepEqual(rows.find(r => r.id === 'header-x-frame-options')!.cells.map(c => c.text), ['present', 'present', 'missing'])
  const none = buildCompareMatrix([{ url: 'https://a.example', audit: { score: 1, grade: 'F', durationMs: 1, checks: [] } }, { url: 'https://b.example', audit: { score: 1, grade: 'F', durationMs: 1, checks: [] } }] as any, 0)
  assert.equal(none.some(r => r.id.startsWith('header-')), false)
})

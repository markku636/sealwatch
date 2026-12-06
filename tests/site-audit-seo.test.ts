import { test } from 'node:test'
import assert from 'node:assert/strict'
// 純函式：不連網。
import { parseSeo } from '../server/services/site-audit/seo'
import { buildCompareMatrix, type CompareSite } from '../utils/site-compare'

const good = `<!doctype html><html lang="en"><head>
<title>Fast global eSIM plans for travellers | Example</title>
<meta content="Buy prepaid travel eSIM data plans for 190+ countries, activate in minutes and keep your number." name="description">
<link rel="canonical" href="https://good.example/">
<meta property="og:title" content="t"><meta property="og:description" content="d"><meta property="og:image" content="https://good.example/og.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="alternate" hreflang="zh-TW" href="https://good.example/zh-TW/"><link rel="alternate" hreflang="en" href="https://good.example/">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization"},{"@type":["WebSite","Thing"]}]}</script>
<script type="application/ld+json">not json</script>
</head><body><h1>Hi</h1><img src="a.png" alt="A"><img src="b.png" alt=""><img src="c.png" role="presentation"></body></html>`

test('解析常見 SEO 訊號（屬性順序不拘、無效 JSON-LD 略過）', () => {
  const seo = parseSeo(good)
  assert.equal(seo.titleLength, 47)
  assert.equal(seo.descriptionLength, 96)
  assert.equal(seo.canonical, 'https://good.example/')
  assert.deepEqual(seo.openGraph, { title: true, description: true, image: true })
  assert.equal(seo.twitterCard, 'summary_large_image')
  assert.deepEqual(seo.jsonLdTypes, ['Organization', 'WebSite', 'Thing'])
  assert.equal(seo.h1Count, 1)
  assert.equal(seo.hreflangCount, 2)
  assert.equal(seo.imageCount, 3)
  assert.equal(seo.imagesMissingAlt, 1, '空 alt 算缺；role=presentation 不算')
  assert.deepEqual(seo.robots, { noindex: false, nofollow: false })
})

test('缺少的項目回 null／空；noindex 被偵測', () => {
  const seo = parseSeo('<html><head><meta name="robots" content="noindex, nofollow"></head><body><h1>a</h1><h1>b</h1></body></html>')
  assert.equal(seo.titleLength, null)
  assert.equal(seo.canonical, null)
  assert.deepEqual(seo.jsonLdTypes, [])
  assert.equal(seo.h1Count, 2)
  assert.deepEqual(seo.robots, { noindex: true, nofollow: true })
})

test('網站比較的 SEO 列：合適的標題長度、可索引、單一 H1 勝出', () => {
  const base = { score: 90, grade: 'A', durationMs: 100, checks: [] }
  const sites: CompareSite[] = [
    { url: 'https://good.example', audit: { ...base, seo: parseSeo(good) } },
    { url: 'https://bad.example', audit: { ...base, seo: parseSeo('<html><head><title>x</title><meta name="robots" content="noindex"></head><body><h1>a</h1><h1>b</h1><img src="x"><img src="y"></body></html>') } },
  ]
  const rows = buildCompareMatrix(sites, 0).filter(r => r.section === 'seo')
  const byId = Object.fromEntries(rows.map(r => [r.id, r]))
  assert.equal(byId['seo-title']!.cells[0]!.isBest, true)
  assert.equal(byId['seo-robots']!.cells[1]!.text, 'noindex')
  assert.equal(byId['seo-robots']!.cells[1]!.isWorst, true)
  assert.equal(byId['seo-h1']!.cells[0]!.isBest, true)
  assert.equal(byId['seo-og']!.cells[0]!.text, '3/3')
  assert.equal(byId['seo-alt']!.cells[1]!.text, '2/2')
  assert.equal(byId['seo-alt']!.cells[1]!.isWorst, true)
  assert.ok(!buildCompareMatrix([{ url: 'a', audit: base }, { url: 'b', audit: base }], 0).some(r => r.section === 'seo'), '沒有 seo 資料時不顯示')
})

test('P8-C6：lang、viewport、favicon；舊報告沒有這些欄位時不參與排名', () => {
  const html = `<html class="x" lang="zh-Hant-TW"><head><meta name="viewport" content="width=device-width"><link rel="shortcut icon" href="/f.ico"></head></html>`
  const seo = parseSeo(html)
  assert.equal(seo.lang, 'zh-Hant-TW')
  assert.equal(seo.viewport, true)
  assert.equal(seo.favicon, true)
  const bare = parseSeo('<html><head></head></html>')
  assert.deepEqual([bare.lang, bare.viewport, bare.favicon], [null, false, false])
  assert.equal(parseSeo('<link rel="apple-touch-icon" href="/a.png">').favicon, true)
  const old = { ...parseSeo(html) } as any
  delete old.lang; delete old.viewport; delete old.favicon
  const rows = buildCompareMatrix([
    { url: 'https://new.example', audit: { score: 90, grade: 'A', durationMs: 1, checks: [], seo: seo } as any },
    { url: 'https://old.example', audit: { score: 90, grade: 'A', durationMs: 1, checks: [], seo: old } as any },
  ])
  const viewport = rows.find(r => r.id === 'seo-viewport')!
  assert.deepEqual(viewport.cells.map(c => [c.text, c.value]), [['yes', 1], ['—', null]])
  assert.equal(rows.find(r => r.id === 'seo-lang')!.cells[0]!.text, 'zh-Hant-TW')
})

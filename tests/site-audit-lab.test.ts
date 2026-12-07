import { test } from 'node:test'
import assert from 'node:assert/strict'
import { measureLab, rateLab } from '../server/services/site-audit/lab'
import { runSiteAudit, type AuditFetcher } from '../server/services/site-audit/audit'
import { buildCompareMatrix } from '../utils/site-compare'

function fakeBrowser(evaluated: any, requests: string[]) {
  const closed: string[] = []
  let handler: any
  const page = {
    route: async (_: string, fn: any) => { handler = fn },
    addInitScript: async () => {},
    goto: async () => {
      // 模擬頁面發出的子請求都經過 route
      for (const url of requests) await handler({ request: () => ({ url: () => url }), continue: async () => {}, abort: async () => {} })
    },
    waitForTimeout: async () => {},
    url: () => 'https://shop.example/',
    evaluate: async () => evaluated,
  }
  return { closed, launch: async () => ({ newContext: async () => ({ newPage: async () => page }), close: async () => { closed.push('closed') } }) }
}

test('實驗室量測：LCP／CLS／TBT（FCP 之後超過 50 ms 的部分）、請求數、第三方傳輸量；私網子請求被擋', async () => {
  const browser = fakeBrowser({
    lab: { lcp: 2345.6, cls: 0.12345, longTasks: [[100, 300], [900, 120], [1500, 40]] }, fcp: 800, dcl: 1200, load: 2100, navBytes: 20_000,
    resources: [['https://shop.example/app.js', 50_000], ['https://cdn.other.net/lib.js', 30_000], ['data:image/png;base64,xx', 0]],
  }, ['https://shop.example/app.js', 'http://10.0.0.5/admin', 'https://cdn.other.net/lib.js'])
  const metrics = await measureLab('https://shop.example/', {
    launch: browser.launch, settleMs: 0,
    guard: async url => { if (url.hostname.startsWith('10.')) throw new Error('DESTINATION_DENIED') },
  })
  assert.deepEqual(metrics, { lcpMs: 2346, fcpMs: 800, cls: 0.123, tbtMs: 70, longestTaskMs: 300, domContentLoadedMs: 1200, loadMs: 2100,
    requests: 4, transferBytes: 100_000, thirdPartyBytes: 30_000, blockedRequests: 1, score: metrics.score })
  assert.equal(typeof metrics.score, 'number')
  assert.deepEqual(browser.closed, ['closed'], 'browser is always closed')
  await assert.rejects(measureLab('http://169.254.169.254/', { launch: browser.launch, guard: async () => { throw new Error('DESTINATION_DENIED') } }), /DESTINATION_DENIED/)
  assert.equal(rateLab('lcpMs', 2400), 'good'); assert.equal(rateLab('cls', 0.2), 'needs-improvement'); assert.equal(rateLab('tbtMs', 700), 'poor')
})

test('健檢只在要求時量測；量測失敗只記 labError，不影響總分', async () => {
  const fetcher: AuditFetcher = async url => ({ status: 200, headers: { 'content-type': 'text/html' }, body: '<html lang="en"><title>t</title></html>', elapsed: 1, finalUrl: url })
  const lookupFn = (async () => [{ address: '93.184.216.34', family: 4 }]) as any
  const base = { url: 'http://a.example/', checks: { links: false, crawl: false } as const }
  let calls = 0
  const lab = async () => { calls++; return { lcpMs: 1000, fcpMs: 500, cls: 0, tbtMs: 0, longestTaskMs: 0, domContentLoadedMs: 600, loadMs: 900, requests: 3, transferBytes: 1000, thirdPartyBytes: 0, blockedRequests: 0 } }
  const off = await runSiteAudit(base, { fetcher, lookupFn, lab })
  assert.equal(calls, 0); assert.equal(off.lab, undefined)
  const on = await runSiteAudit({ ...base, lab: true }, { fetcher, lookupFn, lab })
  assert.equal(on.lab?.lcpMs, 1000)
  const failed = await runSiteAudit({ ...base, lab: true }, { fetcher, lookupFn, lab: async () => { throw new Error('browser crashed') } })
  assert.equal(failed.labError, 'browser crashed')
  assert.equal(failed.score, on.score)
})

test('比對表：真瀏覽器量測一段，低者最佳；量測失敗顯示 error', () => {
  const audit = (lab: any, labError?: string) => ({ score: 90, grade: 'A', durationMs: 1, checks: [], ...(lab ? { lab } : {}), ...(labError ? { labError } : {}) })
  const rows = buildCompareMatrix([
    { url: 'https://a.example', audit: audit({ score: 92, lcpMs: 1800, fcpMs: 900, cls: 0.02, tbtMs: 50, requests: 40, transferBytes: 900_000, thirdPartyBytes: 100_000 }) },
    { url: 'https://b.example', audit: audit({ score: 21, lcpMs: 4200, fcpMs: 1500, cls: 0.3, tbtMs: 700, requests: 120, transferBytes: 3_500_000, thirdPartyBytes: 1_800_000 }) },
    { url: 'https://c.example', audit: audit(null, 'TIMEOUT') },
  ] as any, 0)
  const lcp = rows.find(r => r.id === 'lab-lcp')!
  assert.equal(lcp.section, 'lab')
  assert.deepEqual(lcp.cells.map(c => c.text), ['1.8 s', '4.2 s', 'error'])
  assert.equal(lcp.cells[0]!.isBest, true)
  assert.deepEqual(rows.find(r => r.id === 'lab-cls')!.cells.map(c => c.text), ['0.02', '0.3', 'error'])
  assert.deepEqual(rows.find(r => r.id === 'lab-tbt')!.cells.map(c => c.text), ['50 ms', '700 ms', 'error'])
  const score = rows.find(r => r.id === 'lab-score')!
  assert.equal(score.direction, 'higher')
  assert.ok(Number(score.cells[0]!.text) > Number(score.cells[1]!.text))
  assert.equal(score.cells[0]!.isBest, true)
})

test('Lighthouse 式效能分數：中位數 0.5、p10 0.9；缺指標回 null', async () => {
  const { metricScore, labScore } = await import('../shared/lab-metrics')
  assert.ok(Math.abs(metricScore('lcpMs', 2400) - 0.5) < 0.01)
  assert.ok(Math.abs(metricScore('lcpMs', 1200) - 0.9) < 0.01)
  assert.ok(Math.abs(metricScore('cls', 0.1) - 0.9) < 0.01)
  assert.equal(metricScore('tbtMs', 0), 1)
  assert.ok(labScore({ fcpMs: 500, lcpMs: 800, tbtMs: 0, cls: 0 })! >= 98)
  assert.ok(labScore({ fcpMs: 4000, lcpMs: 8000, tbtMs: 2000, cls: 0.6 })! <= 5)
  assert.equal(labScore({ fcpMs: 500, lcpMs: null, tbtMs: 0, cls: 0 }), null)
})

test('C2：手機曲線比桌機寬鬆；3 次取 LCP 中位數那一次的完整數據', async () => {
  const { labScore, medianRunIndex } = await import('../shared/lab-metrics')
  const sample = { fcpMs: 2000, lcpMs: 3000, tbtMs: 300, cls: 0.05 }
  assert.ok(labScore(sample, 'mobile')! > labScore(sample, 'desktop')!, 'same numbers score higher on mobile curves')
  assert.equal(medianRunIndex([3000, 1000, 2000]), 2)
  assert.equal(medianRunIndex([null, 1500, 900]), 1, 'a run without LCP ranks last')
  assert.equal(medianRunIndex([1200]), 0)

  // 三次量測：LCP 3000／1000／2000 → 取第三次（2000）；縮圖只在最後一次拍
  const lcps = [3000, 1000, 2000]
  let run = 0, contexts = 0
  const options: any[] = []
  const launch = async () => ({
    newContext: async (opts: any) => {
      options.push(opts); contexts++
      const lcp = lcps[run++]
      return {
        newPage: async () => ({
          route: async () => {}, addInitScript: async () => {}, goto: async () => {}, waitForTimeout: async () => {},
          url: () => 'https://shop.example/',
          evaluate: async () => ({ lab: { lcp, cls: 0, longTasks: [] }, fcp: 500, dcl: 600, load: 900, navBytes: 1000, resources: [] }),
          screenshot: async () => { throw new Error('no screenshot in test') },
        }),
        close: async () => {},
      }
    },
    close: async () => {},
  })
  const metrics = await measureLab('https://shop.example/', { launch, settleMs: 0, guard: async () => {} }, { device: 'mobile', runs: 3 })
  assert.equal(contexts, 3, 'each run gets a fresh context (cold cache)')
  assert.equal(metrics.lcpMs, 2000)
  assert.equal(metrics.device, 'mobile'); assert.equal(metrics.runs, 3)
  assert.deepEqual(metrics.runLcpMs, [3000, 1000, 2000])
  assert.equal(options[0].isMobile, true); assert.equal(options[0].viewport.width, 412)
  assert.equal(metrics.score, labScore({ fcpMs: 500, lcpMs: 2000, tbtMs: 0, cls: 0 }, 'mobile'))
  // 桌機單次：沒有 device／runs 欄位（與舊結果相容）
  run = 0
  const single = await measureLab('https://shop.example/', { launch, settleMs: 0, guard: async () => {} })
  assert.equal(single.device, undefined); assert.equal(single.runs, undefined)
})

test('C2：比對表加「量測條件」列', () => {
  const lab = (extra: any) => ({ score: 80, lcpMs: 1000, fcpMs: 500, cls: 0, tbtMs: 0, requests: 1, transferBytes: 1, thirdPartyBytes: 0, ...extra })
  const rows = buildCompareMatrix([
    { url: 'https://a.example', audit: { score: 90, grade: 'A', durationMs: 1, checks: [], lab: lab({ device: 'mobile', runs: 3 }) } },
    { url: 'https://b.example', audit: { score: 90, grade: 'A', durationMs: 1, checks: [], lab: lab({}) } },
  ] as any, 0)
  assert.deepEqual(rows.find(r => r.id === 'lab-conditions')!.cells.map(c => c.text), ['Mobile, median of 3 runs', 'Desktop'])
})

test('C4：filmstrip 只留畫面有變的 frame、超過 12 張均勻抽樣保留最後一張；依時間取當時畫面', async () => {
  const { buildFilmstrip } = await import('../server/services/site-audit/lab')
  const { filmstripAt } = await import('../shared/lab-metrics')
  const start = 1_000_000
  const strip = buildFilmstrip([
    { at: start - 50, data: 'blank' }, { at: start + 300, data: 'blank' }, { at: start + 800, data: 'hero' }, { at: start + 1700, data: 'done' },
    { at: Number.NaN, data: 'bad' }, { at: start + 1800, data: 'x'.repeat(50_000) },
  ], start)
  assert.deepEqual(strip.map(f => [f.ms, f.image.slice(23)]), [[0, 'blank'], [800, 'hero'], [1700, 'done']])
  assert.ok(strip.every(f => f.image.startsWith('data:image/jpeg;base64,')))
  assert.equal(filmstripAt(strip, 500)?.ms, 0)
  assert.equal(filmstripAt(strip, 1000)?.ms, 800)
  assert.equal(filmstripAt([], 1000), null)
  const many = buildFilmstrip(Array.from({ length: 30 }, (_, i) => ({ at: start + i * 100, data: `f${i}` })), start)
  assert.equal(many.length, 12)
  assert.equal(many[0]!.ms, 0); assert.equal(many[11]!.ms, 2900)
})

test('C5：waterfall 第一筆是文件、依開始時間排序、網址去掉 query、標第三方、最多 60 筆', async () => {
  const { buildWaterfall } = await import('../server/services/site-audit/lab')
  const rows = buildWaterfall('https://shop.example/?token=secret', 20_000, 180.4, [
    ['https://cdn.other.net/lib.js?v=1', 30_000, 400.2, 650.9, 'script'],
    ['https://shop.example/app.css', 5_000, 200, 260, 'link'],
    ['data:image/png;base64,xx', 0, 10, 11, 'img'],
    ['https://shop.example/no-timing.js', 10],
  ] as any, 'https://shop.example')
  assert.deepEqual(rows, [
    { url: 'https://shop.example/', type: 'document', startMs: 0, durationMs: 180, bytes: 20_000, thirdParty: false },
    { url: 'https://shop.example/app.css', type: 'link', startMs: 200, durationMs: 60, bytes: 5_000, thirdParty: false },
    { url: 'https://cdn.other.net/lib.js', type: 'script', startMs: 400, durationMs: 251, bytes: 30_000, thirdParty: true },
  ])
  const many = buildWaterfall('https://a.example/', 1, 10, Array.from({ length: 100 }, (_, i) => [`https://a.example/${i}.js`, 1, i, i + 1, 'script']) as any, 'https://a.example')
  assert.equal(many.length, 60)
})

test('TTFB：門檻 800／1800 ms；比對表只有在有資料時才出這一列', () => {
  assert.equal(rateLab('ttfbMs', 600), 'good'); assert.equal(rateLab('ttfbMs', 1200), 'needs-improvement'); assert.equal(rateLab('ttfbMs', 2000), 'poor')
  const audit = (lab: any) => ({ score: 90, grade: 'A', durationMs: 1, checks: [], lab: { score: 80, lcpMs: 1000, fcpMs: 500, cls: 0, tbtMs: 0, requests: 1, transferBytes: 1, thirdPartyBytes: 0, ...lab } })
  const withTtfb = buildCompareMatrix([{ url: 'https://a.example', audit: audit({ ttfbMs: 300 }) }, { url: 'https://b.example', audit: audit({ ttfbMs: 1400 }) }] as any, 0)
  assert.deepEqual(withTtfb.find(r => r.id === 'lab-ttfb')!.cells.map(c => c.text), ['300 ms', '1.4 s'])
  const without = buildCompareMatrix([{ url: 'https://a.example', audit: audit({}) }, { url: 'https://b.example', audit: audit({}) }] as any, 0)
  assert.equal(without.some(r => r.id === 'lab-ttfb'), false)
})

test('同時最多 2 個量測；失敗也會釋放名額；waterfall 網址最長 300 字元', async () => {
  let active = 0, peak = 0
  const launch = async () => {
    active++; peak = Math.max(peak, active)
    await new Promise(resolve => setTimeout(resolve, 20))
    return {
      newContext: async () => ({ newPage: async () => ({ route: async () => {}, addInitScript: async () => {}, goto: async () => {}, waitForTimeout: async () => {}, url: () => 'https://a.example/',
        evaluate: async () => ({ lab: { lcp: 1, cls: 0, longTasks: [] }, fcp: 1, dcl: 1, load: 1, navBytes: 1, resources: [] }), screenshot: async () => { throw new Error('x') } }), close: async () => {} }),
      close: async () => { active-- },
    }
  }
  const failing = async () => { throw new Error('launch failed') }
  await Promise.allSettled([
    measureLab('https://a.example/', { launch: failing, guard: async () => {} }),
    ...Array.from({ length: 5 }, () => measureLab('https://a.example/', { launch, settleMs: 0, guard: async () => {} })),
  ])
  assert.ok(peak <= 2, `peak concurrency ${peak}`)
  const { buildWaterfall } = await import('../server/services/site-audit/lab')
  const long = buildWaterfall('https://a.example/', 1, 1, [[`https://a.example/${'x'.repeat(500)}`, 1, 1, 2, 'img']] as any, 'https://a.example')
  assert.equal(long[1]!.url.length, 300)
})

test('pinning proxy：連線當下解析並檢查位址；任一答案是內網就拒絕', async () => {
  const { resolveAllowed } = await import('../server/services/site-audit/pinning-proxy')
  const answers: Record<string, Array<{ address: string, family: number }>> = {
    'shop.example': [{ address: '93.184.216.34', family: 4 }],
    'mixed.example': [{ address: '93.184.216.34', family: 4 }, { address: '169.254.169.254', family: 4 }],
    'v6.example': [{ address: '2606:2800:220:1::1', family: 6 }],
  }
  const lookupFn = (async (host: string) => { const found = answers[host]; if (!found) throw new Error('ENOTFOUND'); return found }) as any
  assert.deepEqual(await resolveAllowed('shop.example', { lookupFn }), { address: '93.184.216.34', family: 4 })
  assert.deepEqual(await resolveAllowed('[2606:2800:220:1::1]', { lookupFn }), { address: '2606:2800:220:1::1', family: 6 })
  assert.equal(await resolveAllowed('v6.example', { lookupFn }).then(r => r?.address), '2606:2800:220:1::1')
  assert.equal(await resolveAllowed('mixed.example', { lookupFn }), null, 'one private answer refuses the whole name')
  assert.equal(await resolveAllowed('169.254.169.254', { lookupFn }), null)
  assert.equal(await resolveAllowed('127.0.0.1', { lookupFn }), null)
  assert.equal(await resolveAllowed('missing.example', { lookupFn }), null)
  assert.equal(await resolveAllowed('bad host', { lookupFn }), null)
})

test('pinning proxy：HTTP 與 CONNECT 都連到檢查過的 IP；rebinding 的第二次答案被擋', async () => {
  const http = await import('node:http')
  const net = await import('node:net')
  const { startPinningProxy, proxyLaunchArgs } = await import('../server/services/site-audit/pinning-proxy')
  const upstream = http.createServer((req, res) => res.end(`ok ${req.headers.host} ${req.url}`))
  await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve))
  const upstreamPort = (upstream.address() as any).port
  // 同一個名稱第一次回本機（測試中視為允許的「公開」位址），之後回 metadata 位址 —— 典型 rebinding
  let calls = 0
  const lookupFn = (async (host: string) => {
    if (host === 'site.test') return [{ address: '127.0.0.1', family: 4 }]
    if (host === 'rebind.test') return [{ address: calls++ === 0 ? '127.0.0.1' : '169.254.169.254', family: 4 }]
    throw new Error('ENOTFOUND')
  }) as any
  const proxy = await startPinningProxy({ lookupFn, allowAddress: address => address === '127.0.0.1' })
  const viaProxy = (url: string) => new Promise<{ status: number, body: string }>((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: proxy.port, path: url, headers: { host: new URL(url).host } }, res => {
      let body = ''; res.on('data', chunk => body += chunk); res.on('end', () => resolve({ status: res.statusCode || 0, body }))
    }).on('error', reject)
  })
  const connect = (target: string) => new Promise<string>((resolve) => {
    const socket = net.connect(proxy.port, '127.0.0.1', () => socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`))
    let data = ''
    socket.on('data', chunk => { data += chunk; if (data.includes('\r\n\r\n')) { socket.destroy(); resolve(data.split('\r\n')[0]!) } })
    socket.on('error', () => resolve(data))
  })
  try {
    const ok = await viaProxy(`http://site.test:${upstreamPort}/a?b=1`)
    assert.equal(ok.status, 200)
    assert.equal(ok.body, `ok site.test:${upstreamPort} /a?b=1`, 'Host header and path reach the pinned upstream unchanged')
    assert.equal((await viaProxy(`http://rebind.test:${upstreamPort}/`)).status, 200, 'first answer is allowed')
    assert.equal((await viaProxy(`http://rebind.test:${upstreamPort}/`)).status, 403, 'rebinding answer is refused at connect time')
    assert.match(await connect(`site.test:${upstreamPort}`), /^HTTP\/1\.1 200/)
    assert.match(await connect(`rebind.test:${upstreamPort}`), /^HTTP\/1\.1 403/)
    assert.match(await connect('site.test:25'), /^HTTP\/1\.1 403/, 'low ports such as SMTP are refused')
    assert.equal(proxy.denied(), 3)
    assert.ok(proxyLaunchArgs(proxy.port).includes('--proxy-bypass-list=<-loopback>'), 'loopback goes through the proxy too')
  } finally { await proxy.close(); upstream.close() }
})

test('3 次量測中有一次失敗：用其餘成功的；全部失敗才拋錯', async () => {
  let run = 0
  const launch = async () => ({
    newContext: async () => {
      const current = run++
      return { newPage: async () => ({ route: async () => {}, addInitScript: async () => {}, waitForTimeout: async () => {}, url: () => 'https://a.example/',
        goto: async () => { if (current === 1) throw new Error('TIMEOUT') },
        evaluate: async () => ({ lab: { lcp: current === 0 ? 3000 : 1000, cls: 0, longTasks: [] }, fcp: 1, dcl: 1, load: 1, navBytes: 1, resources: [] }), screenshot: async () => { throw new Error('x') } }), close: async () => {} }
    },
    close: async () => {},
  })
  const metrics = await measureLab('https://a.example/', { launch, settleMs: 0, guard: async () => {} }, { runs: 3 })
  assert.equal(metrics.runs, 2)
  assert.deepEqual(metrics.runLcpMs, [3000, 1000])
  const broken = async () => ({ newContext: async () => ({ newPage: async () => ({ route: async () => {}, addInitScript: async () => {}, goto: async () => { throw new Error('TIMEOUT') } }), close: async () => {} }), close: async () => {} })
  await assert.rejects(measureLab('https://a.example/', { launch: broken, settleMs: 0, guard: async () => {} }, { runs: 3 }), /TIMEOUT/)
})

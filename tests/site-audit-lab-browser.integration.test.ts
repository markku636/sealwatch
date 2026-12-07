import {test} from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {chromium} from 'playwright'
import {measureLab} from '../server/services/site-audit/lab'

// L1：真的 Chromium 量本機頁面——LCP、CLS（版面位移）、TBT（長任務）、第三方請求被擋的計數
test('lab metrics come from a real browser', {timeout:180000}, async () => {
  const page = `<!doctype html><html><head><title>lab</title></head><body>
    <h1 id="hero" style="font-size:64px">Hello lab</h1><div id="slot"></div><p>${'text '.repeat(200)}</p>
    <script>
      const start = performance.now(); while (performance.now() - start < 180) {}  // 長任務約 180 ms
      setTimeout(() => { document.getElementById('slot').style.height = '300px' }, 200)  // 版面位移
    </script>
    <img src="http://10.255.255.1/pixel.png" alt="">
  </body></html>`
  const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(page) })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(server.address() as any).port}/`
  try {
    const metrics = await measureLab(url, {
      launch: () => chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']}),
      guard: async target => { if (target.hostname !== '127.0.0.1') throw new Error('DESTINATION_DENIED') },
      settleMs: 800,
    })
    assert.ok(metrics.lcpMs !== null && metrics.lcpMs > 0, `LCP ${metrics.lcpMs}`)
    assert.ok(metrics.fcpMs !== null && metrics.fcpMs > 0)
    assert.ok(typeof metrics.ttfbMs === 'number' && metrics.ttfbMs >= 0 && metrics.ttfbMs <= (metrics.fcpMs ?? Infinity), `TTFB ${metrics.ttfbMs}`)
    assert.ok((metrics.cls ?? 0) > 0, `CLS ${metrics.cls}`)
    assert.ok((metrics.longestTaskMs ?? 0) >= 150, `longest task ${metrics.longestTaskMs}`)
    assert.equal(metrics.blockedRequests, 1, 'the private-address image is blocked')
    assert.ok(metrics.requests >= 1)
    assert.match(metrics.screenshot || '', /^data:image\/jpeg;base64,/, 'a first-screen thumbnail is captured')
    assert.ok((metrics.screenshot || '').length < 200_000, 'thumbnail stays small')
    assert.equal(typeof metrics.score, 'number')
    // C5：waterfall 第一筆是文件本身，網址不帶 query
    assert.equal(metrics.waterfall?.[0]?.type, 'document')
    assert.ok(metrics.waterfall!.every(entry => !entry.url.includes('?') && entry.durationMs >= 0))
    // C4：filmstrip（screencast frame，時間遞增、都是小張 JPEG）
    assert.ok((metrics.filmstrip?.length ?? 0) >= 1, 'filmstrip frames are captured')
    assert.ok(metrics.filmstrip!.every((frame, index, all) => frame.image.startsWith('data:image/jpeg;base64,') && (index === 0 || frame.ms >= all[index - 1]!.ms)))

    // C2：手機（412px、CPU 降速、slow 4G）跑 3 次取中位數；slow 4G 的 150 ms RTT 讓 FCP 明顯變慢
    // （頁面的長任務是以時間為準的忙迴圈，CPU 降速不會讓它變長，所以用網路延遲驗證降速有套上）
    const mobile = await measureLab(url, {
      launch: () => chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']}),
      guard: async target => { if (target.hostname !== '127.0.0.1') throw new Error('DESTINATION_DENIED') },
      settleMs: 800,
    }, {device:'mobile', runs:3})
    assert.equal(mobile.device, 'mobile'); assert.equal(mobile.runs, 3)
    assert.equal(mobile.runLcpMs?.length, 3)
    assert.ok(mobile.runLcpMs!.includes(mobile.lcpMs), 'reported LCP is one of the runs')
    assert.ok((mobile.fcpMs ?? 0) > (metrics.fcpMs ?? 0) + 100, `network throttling: FCP ${mobile.fcpMs} vs ${metrics.fcpMs}`)
    assert.match(mobile.screenshot || '', /^data:image\/jpeg;base64,/)
  } finally { server.close() }
})

// DNS rebinding：真的 Chromium 全部連線經過 pinning proxy；守門函式全部放行，證明擋下內網子資源的是 proxy 本身
test('lab browser connections go through the pinning proxy', {timeout:120000}, async () => {
  const {startPinningProxy, proxyLaunchArgs} = await import('../server/services/site-audit/pinning-proxy')
  let hits = 0
  const server = http.createServer((req, res) => {
    hits++
    if (req.url === '/') { res.setHeader('content-type', 'text/html'); res.end(`<!doctype html><title>p</title><h1>Proxied</h1><img src="http://inside.test:${(server.address() as any).port}/secret.png" alt="">`) }
    else { res.statusCode = 404; res.end() }
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as any).port
  // site.test 指到本機（測試中視為允許）；inside.test 解析成 metadata 位址
  const lookupFn = (async (host: string) => {
    if (host === 'site.test') return [{address:'127.0.0.1', family:4}]
    if (host === 'inside.test') return [{address:'169.254.169.254', family:4}]
    throw new Error('ENOTFOUND')
  }) as any
  const proxy = await startPinningProxy({lookupFn, allowAddress: address => address === '127.0.0.1'})
  try {
    const metrics = await measureLab(`http://site.test:${port}/`, {
      launch: () => chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage', ...proxyLaunchArgs(proxy.port)]}),
      guard: async () => {},
      settleMs: 300,
    })
    assert.ok(metrics.fcpMs !== null && metrics.fcpMs > 0, 'the page loads through the proxy')
    assert.equal(hits, 1, 'only the document reached the server; the metadata-address image never connected')
    assert.ok(proxy.denied() >= 1, `proxy denied ${proxy.denied()}`)
  } finally { await proxy.close(); server.close() }
})

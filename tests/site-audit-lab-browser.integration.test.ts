import {test} from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {chromium} from 'playwright'
import {measureLab} from '../server/services/site-audit/lab'

// L1：真的 Chromium 量本機頁面——LCP、CLS（版面位移）、TBT（長任務）、第三方請求被擋的計數
test('lab metrics come from a real browser', {timeout:60000}, async () => {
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
    assert.ok((metrics.cls ?? 0) > 0, `CLS ${metrics.cls}`)
    assert.ok((metrics.longestTaskMs ?? 0) >= 150, `longest task ${metrics.longestTaskMs}`)
    assert.equal(metrics.blockedRequests, 1, 'the private-address image is blocked')
    assert.ok(metrics.requests >= 1)
    assert.match(metrics.screenshot || '', /^data:image\/jpeg;base64,/, 'a first-screen thumbnail is captured')
    assert.ok((metrics.screenshot || '').length < 200_000, 'thumbnail stays small')
    assert.equal(typeof metrics.score, 'number')
  } finally { server.close() }
})

// L1：真瀏覽器實驗室量測（參考 Lighthouse／PageSpeed Insights 的 lab data、DebugBear）。
// 用 headless Chromium 載入一次頁面，量 LCP、CLS、FCP、TBT（長任務超過 50 ms 的部分加總）、
// 請求數與傳輸量。每一個子請求都經過與瀏覽器流程監控相同的公開位址檢查（私網／metadata 一律擋）。
// 一個 process 同時最多 2 個量測，避免多站比較把 worker 的 CPU 吃光。
import { chromium } from 'playwright'
import { assertPublicUrl } from '../monitor/checkers/browser-flow-checker'

import { labScore, medianRunIndex, type LabMetrics, type LabOptions } from '../../../shared/lab-metrics'
export { LAB_THRESHOLDS, rateLab, type LabMetrics, type LabRating, type LabOptions } from '../../../shared/lab-metrics'

export interface LabDeps {
  launch?: () => Promise<any>
  guard?: (url: URL) => Promise<void>
  timeoutMs?: number
  settleMs?: number
}

const MAX_CONCURRENT = 2
let running = 0
const waiting: Array<() => void> = []
async function acquire(): Promise<() => void> {
  if (running >= MAX_CONCURRENT) await new Promise<void>(resolve => waiting.push(resolve))
  running++
  return () => { running--; waiting.shift()?.() }
}

async function defaultLaunch(): Promise<any> {
  try { return await chromium.launch({ headless: true }) } catch { return await chromium.launch({ headless: true, channel: 'chrome' }) }
}

// 在頁面任何指令碼之前註冊觀察器；buffered 讓已發生的項目也收得到。
const OBSERVER_SCRIPT = `(() => {
  const w = window; w.__lab = { lcp: null, cls: 0, longTasks: [] };
  try { new PerformanceObserver(list => { for (const e of list.getEntries()) w.__lab.lcp = e.renderTime || e.loadTime || e.startTime }).observe({ type: 'largest-contentful-paint', buffered: true }) } catch {}
  try { new PerformanceObserver(list => { for (const e of list.getEntries()) if (!e.hadRecentInput) w.__lab.cls += e.value }).observe({ type: 'layout-shift', buffered: true }) } catch {}
  try { new PerformanceObserver(list => { for (const e of list.getEntries()) w.__lab.longTasks.push([e.startTime, e.duration]) }).observe({ type: 'longtask', buffered: true }) } catch {}
})()`

// C2：手機量測（參考 Lighthouse／PageSpeed Insights 的 mobile 預設）：Moto G Power 視窗與 UA、4 倍 CPU 降速、
// slow 4G（150 ms RTT、1.6 Mbps 下行、750 kbps 上行）。降速用 CDP 套在實際頁面上（devtools throttling），
// 不是 Lighthouse 的模擬式；數字會比 PSI 稍慢，但同一組設定下比較各站是公平的。
const MOBILE = {
  viewport: { width: 412, height: 823 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
  userAgent: 'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
}
const MOBILE_NETWORK = { offline: false, latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 }

export async function measureLab(rawUrl: string, deps: LabDeps = {}, options: LabOptions = {}): Promise<LabMetrics> {
  const guard = deps.guard || ((url: URL) => assertPublicUrl(url.href))
  await guard(new URL(rawUrl))
  const device = options.device === 'mobile' ? 'mobile' : 'desktop'
  const runs = options.runs === 3 ? 3 : 1
  const release = await acquire()
  let browser: any
  try {
    browser = await (deps.launch || defaultLaunch)()
    const results: LabMetrics[] = []
    // 每次用新的 context（冷快取、無 cookie），和第一次造訪的使用者一致
    for (let run = 0; run < runs; run++) results.push(await measureOnce(browser, rawUrl, guard, device, deps, run === runs - 1 || runs === 1))
    const pick = runs === 1 ? 0 : medianRunIndex(results.map(result => result.lcpMs))
    const chosen = results[pick]!
    // 縮圖只在最後一次拍（省時間）；中位數那次沒有縮圖時借用最後一次的
    const screenshot = chosen.screenshot || results.find(result => result.screenshot)?.screenshot
    return {
      ...chosen, ...(screenshot ? { screenshot } : {}),
      ...(device === 'mobile' ? { device } : {}),
      ...(runs > 1 ? { runs, runLcpMs: results.map(result => result.lcpMs) } : {}),
    }
  } finally {
    try { await browser?.close() } catch { /* 已關閉 */ }
    release()
  }
}

async function measureOnce(browser: any, rawUrl: string, guard: (url: URL) => Promise<void>, device: 'desktop' | 'mobile', deps: LabDeps, takeScreenshot: boolean): Promise<LabMetrics> {
  const context = await browser.newContext(device === 'mobile'
    ? { ...MOBILE, serviceWorkers: 'block' }
    : { viewport: { width: 1350, height: 940 }, userAgent: undefined, serviceWorkers: 'block' })
  try {
    const page = await context.newPage()
    if (device === 'mobile') {
      try {
        const cdp = await context.newCDPSession(page)
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
        await cdp.send('Network.enable')
        await cdp.send('Network.emulateNetworkConditions', MOBILE_NETWORK)
      } catch { /* 非 Chromium（測試替身）就不降速 */ }
    }
    let blockedRequests = 0
    await page.route('**/*', async (route: any) => {
      try { await guard(new URL(route.request().url())); await route.continue() }
      catch { blockedRequests++; await route.abort('blockedbyclient') }
    })
    await page.addInitScript(OBSERVER_SCRIPT)
    const timeout = deps.timeoutMs ?? (device === 'mobile' ? 45_000 : 20_000)
    await page.goto(rawUrl, { waitUntil: 'load', timeout })
    // LCP 與 CLS 在 load 之後還會更新；等一下讓它們穩定
    await page.waitForTimeout(deps.settleMs ?? 1500)
    const origin = new URL(page.url()).origin
    const raw = await page.evaluate(`(() => {
      const w = window, nav = performance.getEntriesByType('navigation')[0] || {};
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      const resources = performance.getEntriesByType('resource').map(r => [r.name, r.transferSize || 0]);
      return { lab: w.__lab || null, fcp: fcp ? fcp.startTime : null, dcl: nav.domContentLoadedEventEnd || null, load: nav.loadEventEnd || null,
        navBytes: nav.transferSize || 0, resources };
    })()`) as { lab: { lcp: number | null; cls: number; longTasks: Array<[number, number]> } | null; fcp: number | null; dcl: number | null; load: number | null; navBytes: number; resources: Array<[string, number]> }
    const round = (value: number | null | undefined) => value == null || !Number.isFinite(value) ? null : Math.round(value)
    const fcp = raw.fcp
    // TBT：FCP 之後、每個長任務超過 50 ms 的部分（Lighthouse 的定義；沒有 TTI 就算到量測結束）
    const tasks = raw.lab?.longTasks || []
    const tbt = tasks.filter(([start]) => fcp == null || start >= fcp).reduce((sum, [, duration]) => sum + Math.max(0, duration - 50), 0)
    let thirdPartyBytes = 0
    for (const [name, bytes] of raw.resources) { try { if (new URL(name).origin !== origin) thirdPartyBytes += bytes } catch { /* 略過 data: 等 */ } }
    const metrics: LabMetrics = {
      lcpMs: round(raw.lab?.lcp), fcpMs: round(fcp),
      cls: raw.lab ? Math.round(raw.lab.cls * 1000) / 1000 : null,
      tbtMs: raw.lab ? Math.round(tbt) : null,
      longestTaskMs: tasks.length ? Math.round(Math.max(...tasks.map(([, duration]) => duration))) : (raw.lab ? 0 : null),
      domContentLoadedMs: round(raw.dcl), loadMs: round(raw.load),
      requests: raw.resources.length + 1,
      transferBytes: raw.navBytes + raw.resources.reduce((sum, [, bytes]) => sum + bytes, 0),
      thirdPartyBytes, blockedRequests,
    }
    // C4：首屏縮圖。截圖在空白頁的 canvas 縮成 480px JPEG（不受目標站 CSP 影響、不需要影像套件）
    let screenshot: string | undefined
    if (takeScreenshot) try {
      const png: Buffer = await page.screenshot({ type: 'png', timeout: 5000 })
      const scratch = await context.newPage()
      const dataUrl = await scratch.evaluate(`(async () => {
        const img = new Image(); img.src = 'data:image/png;base64,${png.toString('base64')}'; await img.decode();
        const width = Math.min(480, img.width);
        const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = Math.round(width * img.height / img.width);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.7);
      })()`) as string
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/jpeg;base64,') && dataUrl.length < 200_000) screenshot = dataUrl
    } catch { /* 縮圖失敗不影響量測 */ }
    return { ...metrics, score: labScore(metrics, device), ...(screenshot ? { screenshot } : {}) }
  } finally {
    try { await context.close?.() } catch { /* 已關閉 */ }
  }
}

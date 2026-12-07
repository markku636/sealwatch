// L1：真瀏覽器實驗室量測（參考 Lighthouse／PageSpeed Insights 的 lab data、DebugBear）。
// 用 headless Chromium 載入一次頁面，量 LCP、CLS、FCP、TBT（長任務超過 50 ms 的部分加總）、
// 請求數與傳輸量。每一個子請求都經過與瀏覽器流程監控相同的公開位址檢查（私網／metadata 一律擋）。
// 一個 process 同時最多 2 個量測，避免多站比較把 worker 的 CPU 吃光。
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { chromium } from 'playwright'
import { assertPublicUrl } from '../monitor/checkers/browser-flow-checker'
import { HttpCheckError, isForbiddenAddress } from '../monitor/checkers/http-request'

import { labScore, medianRunIndex, type FilmstripFrame, type LabMetrics, type LabOptions, type WaterfallEntry } from '../../../shared/lab-metrics'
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
// 名額直接交給下一個等待者（不先減再加），避免釋放瞬間被新來的呼叫插隊而超過上限
async function acquire(): Promise<() => void> {
  if (running >= MAX_CONCURRENT) await new Promise<void>(resolve => waiting.push(resolve))
  else running++
  let released = false
  return () => {
    if (released) return
    released = true
    const next = waiting.shift()
    if (next) next()
    else running--
  }
}

async function defaultLaunch(args: string[] = []): Promise<any> {
  try { return await chromium.launch({ headless: true, args }) } catch { return await chromium.launch({ headless: true, channel: 'chrome', args }) }
}

/**
 * 防 DNS rebinding：主頁的主機名稱在檢查時解析一次，再用 --host-resolver-rules 釘給 Chromium，
 * 瀏覽器就不會自己再解析一次（第二次可能被換成內網位址，主頁內容會出現在縮圖與 filmstrip）。
 * 子資源的主機仍由 Chromium 解析，但每個請求都先經過公開位址檢查。
 */
export async function pinnedResolverArgs(rawUrl: string, lookupFn: typeof lookup = lookup): Promise<string[]> {
  const host = new URL(rawUrl).hostname.replace(/^\[|\]$/g, '')
  if (!host || isIP(host) || !/^[a-z0-9.-]+$/i.test(host)) return []
  try {
    const addresses = await lookupFn(host, { all: true })
    const first = addresses[0]
    if (!first?.address) return []
    // 釘的這次解析也要是公開位址（攻擊者可能讓檢查那次與這次回不同答案）
    if (addresses.some(({ address }) => isForbiddenAddress(address, false))) throw new HttpCheckError('DESTINATION_DENIED')
    return [`--host-resolver-rules=MAP ${host} ${first.family === 6 ? `[${first.address}]` : first.address}`]
  } catch (error) {
    if (error instanceof HttpCheckError) throw error
    return []
  }
}

// 在頁面任何指令碼之前註冊觀察器；buffered 讓已發生的項目也收得到。
const OBSERVER_SCRIPT = `(() => {
  const w = window; w.__lab = { lcp: null, cls: 0, longTasks: [] };
  try { performance.setResourceTimingBufferSize(1000) } catch {}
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
    browser = deps.launch ? await deps.launch() : await defaultLaunch(await pinnedResolverArgs(rawUrl))
    const results: LabMetrics[] = []
    // 每次用新的 context（冷快取、無 cookie），和第一次造訪的使用者一致
    // 多次量測時單次失敗（逾時等）不丟掉其他次；全部失敗才拋錯
    let lastError: unknown = null
    for (let run = 0; run < runs; run++) {
      try { results.push(await measureOnce(browser, rawUrl, guard, device, deps, run === runs - 1 || runs === 1)) }
      catch (error) { if (runs === 1) throw error; lastError = error }
    }
    if (!results.length) throw lastError ?? new Error('LAB_FAILED')
    const pick = results.length === 1 ? 0 : medianRunIndex(results.map(result => result.lcpMs))
    const chosen = results[pick]!
    // 縮圖與 filmstrip 只在最後一次拍（省時間）；中位數那次沒有時借用最後一次的
    const screenshot = chosen.screenshot || results.find(result => result.screenshot)?.screenshot
    const filmstrip = chosen.filmstrip || results.find(result => result.filmstrip)?.filmstrip
    return {
      ...chosen, ...(screenshot ? { screenshot } : {}), ...(filmstrip ? { filmstrip } : {}),
      ...(device === 'mobile' ? { device } : {}),
      ...(runs > 1 ? { runs: results.length, runLcpMs: results.map(result => result.lcpMs) } : {}),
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
    let cdp: any = null
    try { cdp = await context.newCDPSession?.(page) } catch { cdp = null }  // 非 Chromium（測試替身）就沒有
    if (device === 'mobile' && cdp) {
      try {
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
        await cdp.send('Network.enable')
        await cdp.send('Network.emulateNetworkConditions', MOBILE_NETWORK)
      } catch { /* 降速失敗就照常量 */ }
    }
    // C4：filmstrip。screencast 只在畫面變化時送 frame；用 frame 自帶的時間戳對齊導覽開始時間
    // 跨網域資源沒有 Timing-Allow-Origin 時 Resource Timing 的 transferSize 是 0：用 CDP 的實際傳輸量補上
    const wireBytes = new Map<string, number>()
    if (cdp) {
      try {
        const urls = new Map<string, string>()
        cdp.on('Network.responseReceived', (event: any) => { if (urls.size < 2000 && event?.requestId && event?.response?.url) urls.set(event.requestId, event.response.url) })
        cdp.on('Network.loadingFinished', (event: any) => {
          const url = urls.get(event?.requestId)
          if (url && Number.isFinite(event?.encodedDataLength)) wireBytes.set(url, (wireBytes.get(url) || 0) + Math.max(0, Math.round(event.encodedDataLength)))
        })
        if (device !== 'mobile') await cdp.send('Network.enable')
      } catch { /* 拿不到就用 Resource Timing */ }
    }
    const frames: Array<{ at: number; data: string }> = []
    let navStart = 0
    if (takeScreenshot && cdp) {
      try {
        cdp.on('Page.screencastFrame', (event: any) => {
          if (typeof event?.data === 'string') {
            // 最多留 200 張：滿了就丟中間那張，保住開頭與最後畫面（畫面完成）
            if (frames.length >= 200) frames.splice(100, 1)
            frames.push({ at: Number(event.metadata?.timestamp) * 1000, data: event.data })
          }
          cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => {})
        })
        await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 45, maxWidth: device === 'mobile' ? 120 : 200, maxHeight: 220, everyNthFrame: 1 })
      } catch { /* 沒有 filmstrip 也照常量 */ }
    }
    let blockedRequests = 0
    // 掛在 context 上：彈出視窗、iframe 開的新頁也都經過同一道公開位址檢查
    await (context.route ? context : page).route('**/*', async (route: any) => {
      try { await guard(new URL(route.request().url())); await route.continue() }
      catch { blockedRequests++; await route.abort('blockedbyclient') }
    })
    await page.addInitScript(OBSERVER_SCRIPT)
    const timeout = deps.timeoutMs ?? (device === 'mobile' ? 45_000 : 20_000)
    navStart = Date.now()
    await page.goto(rawUrl, { waitUntil: 'load', timeout })
    // LCP 與 CLS 在 load 之後還會更新；等一下讓它們穩定
    await page.waitForTimeout(deps.settleMs ?? 1500)
    if (frames.length) try { await cdp.send('Page.stopScreencast') } catch { /* 已停止 */ }
    const filmstrip = buildFilmstrip(frames, navStart)
    const origin = new URL(page.url()).origin
    const raw = await page.evaluate(`(() => {
      const w = window, nav = performance.getEntriesByType('navigation')[0] || {};
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      const resources = performance.getEntriesByType('resource').map(r => [r.name, r.transferSize || 0, r.startTime, r.responseEnd, r.initiatorType || 'other']);
      return { lab: w.__lab || null, fcp: fcp ? fcp.startTime : null, dcl: nav.domContentLoadedEventEnd || null, load: nav.loadEventEnd || null,
        navBytes: nav.transferSize || 0, navEnd: nav.responseEnd || null, ttfb: nav.responseStart || null, resources };
    })()`) as { lab: { lcp: number | null; cls: number; longTasks: Array<[number, number]> } | null; fcp: number | null; dcl: number | null; load: number | null; navBytes: number; navEnd?: number | null; ttfb?: number | null; resources: Array<[string, number, number?, number?, string?]> }
    const round = (value: number | null | undefined) => value == null || !Number.isFinite(value) ? null : Math.round(value)
    const fcp = raw.fcp
    // TBT：FCP 之後、每個長任務超過 50 ms 的部分（Lighthouse 的定義；沒有 TTI 就算到量測結束）
    const tasks = raw.lab?.longTasks || []
    const tbt = tasks.filter(([start]) => fcp == null || start >= fcp).reduce((sum, [, duration]) => sum + Math.max(0, duration - 50), 0)
    // transferSize 是 0（跨網域無 TAO）時改用 CDP 量到的傳輸量
    if (wireBytes.size) raw.resources = raw.resources.map(([name, bytes, ...rest]) => [name, bytes || wireBytes.get(name) || 0, ...rest] as typeof raw.resources[number])
    let thirdPartyBytes = 0
    for (const [name, bytes] of raw.resources) { try { if (new URL(name).origin !== origin) thirdPartyBytes += bytes } catch { /* 略過 data: 等 */ } }
    const metrics: LabMetrics = {
      lcpMs: round(raw.lab?.lcp), fcpMs: round(fcp),
      cls: raw.lab ? Math.round(raw.lab.cls * 1000) / 1000 : null,
      tbtMs: raw.lab ? Math.round(tbt) : null,
      longestTaskMs: tasks.length ? Math.round(Math.max(...tasks.map(([, duration]) => duration))) : (raw.lab ? 0 : null),
      domContentLoadedMs: round(raw.dcl), loadMs: round(raw.load),
      ...(raw.ttfb != null ? { ttfbMs: round(raw.ttfb) } : {}),
      requests: raw.resources.length + 1,
      transferBytes: raw.navBytes + raw.resources.reduce((sum, [, bytes]) => sum + bytes, 0),
      thirdPartyBytes, blockedRequests,
    }
    const waterfall = buildWaterfall(page.url(), raw.navBytes, raw.navEnd ?? null, raw.resources, origin)
    if (waterfall.length) metrics.waterfall = waterfall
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
    return { ...metrics, score: labScore(metrics, device), ...(screenshot ? { screenshot } : {}), ...(filmstrip.length ? { filmstrip } : {}) }
  } finally {
    try { await context.close?.() } catch { /* 已關閉 */ }
  }
}

const FILMSTRIP_MAX = 12
const FRAME_MAX_CHARS = 40_000
/** screencast frame → filmstrip：只留畫面有變的 frame（相鄰相同就略過），超過上限時均勻抽樣、保留最後一張（畫面完成）。 */
export function buildFilmstrip(frames: Array<{ at: number; data: string }>, navStart: number): FilmstripFrame[] {
  const out: FilmstripFrame[] = []
  for (const frame of frames) {
    if (!Number.isFinite(frame.at) || frame.data.length > FRAME_MAX_CHARS) continue
    if (out.length && out[out.length - 1]!.image.endsWith(frame.data)) continue
    out.push({ ms: Math.max(0, Math.round(frame.at - navStart)), image: `data:image/jpeg;base64,${frame.data}` })
  }
  if (out.length <= FILMSTRIP_MAX) return out
  const picked: FilmstripFrame[] = []
  for (let i = 0; i < FILMSTRIP_MAX; i++) picked.push(out[Math.round(i * (out.length - 1) / (FILMSTRIP_MAX - 1))]!)
  return picked
}

const WATERFALL_MAX = 60
/**
 * C5：請求 waterfall（參考 WebPageTest／GTmetrix）。來自 Resource Timing：開始時間、結束時間、類型、傳輸量。
 * 網址只留 origin＋path（query 可能帶 token）；依開始時間排序，最多 60 筆（第一筆是文件本身）。
 */
export function buildWaterfall(pageUrl: string, navBytes: number, navEnd: number | null,
  resources: Array<[string, number, number?, number?, string?]>, origin: string): WaterfallEntry[] {
  const clean = (raw: string): string | null => { try { const url = new URL(raw); return /^https?:$/.test(url.protocol) ? `${url.origin}${url.pathname}`.slice(0, 300) : null } catch { return null } }
  const entries: WaterfallEntry[] = []
  const documentUrl = clean(pageUrl)
  if (documentUrl && navEnd != null && Number.isFinite(navEnd)) entries.push({ url: documentUrl, type: 'document', startMs: 0, durationMs: Math.max(0, Math.round(navEnd)), bytes: navBytes, thirdParty: false })
  const rest: WaterfallEntry[] = []
  for (const [name, bytes, start, end, type] of resources) {
    const url = clean(name)
    if (!url || start == null || end == null || !Number.isFinite(start) || !Number.isFinite(end)) continue
    let thirdParty = false
    try { thirdParty = new URL(name).origin !== origin } catch { /* 上面已過濾 */ }
    rest.push({ url, type: String(type || 'other').slice(0, 20), startMs: Math.max(0, Math.round(start)), durationMs: Math.max(0, Math.round(end - start)), bytes: Math.max(0, Math.round(bytes || 0)), thirdParty })
  }
  rest.sort((a, b) => a.startMs - b.startMs)
  return [...entries, ...rest].slice(0, WATERFALL_MAX)
}

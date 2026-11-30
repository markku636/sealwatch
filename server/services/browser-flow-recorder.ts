// 線上錄製：由 server 端受控的 Playwright 頁面截取畫面，使用者點選／填值後產生宣告式 steps。
// 所有目標 URL 都經 assertPublicUrl 檢查；不接受使用者提供的 JS／正則；session 有數量與時間上限。
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'
import { assertPublicUrl } from './monitor/checkers/browser-flow-checker'

interface RecordedStep { action: string; selector?: string; value?: string; timeoutMs?: number }
interface Session {
  id: string
  userId: number
  browser: any
  page: any
  steps: RecordedStep[]
  url: string
  createdAt: number
  lastUsed: number
  actions: number
}
const sessions = new Map<string, Session>()
const TTL_MS = 5 * 60 * 1000
const MAX_SESSIONS = 2
const MAX_ACTIONS = 60
const MAX_STEPS = 20
const VIEWPORT = { width: 1280, height: 800 }

function sweep(): void {
  const now = Date.now()
  for (const [id, session] of sessions) {
    if (now - session.lastUsed > TTL_MS) void closeSession(id)
  }
}

export function getSession(id: string, userId: number): Session | null {
  sweep()
  const session = sessions.get(id)
  if (!session || session.userId !== userId) return null
  session.lastUsed = Date.now()
  return session
}

export async function closeSession(id: string): Promise<void> {
  const session = sessions.get(id)
  if (!session) return
  sessions.delete(id)
  try { await session.browser.close() } catch { /* already gone */ }
}

async function screenshot(session: Session): Promise<string> {
  const buffer = await session.page.screenshot({ type: 'jpeg', quality: 60 })
  return Buffer.from(buffer).toString('base64')
}

async function launch(): Promise<any> {
  try { return await chromium.launch({ headless: true }) } catch (bundled) {
    try { return await chromium.launch({ headless: true, channel: 'chrome' }) } catch (chrome) {
      const text = (error: any) => String(error?.message || error).slice(-300)
      throw new Error(`Browser unavailable: bundled=${text(bundled)}; chrome=${text(chrome)}`)
    }
  }
}

export async function startRecording(userId: number, rawUrl: string): Promise<{ sessionId: string; screenshot: string; steps: RecordedStep[] }> {
  const url = new URL(rawUrl)
  await assertPublicUrl(url.href)
  sweep()
  for (const [id, session] of sessions) if (session.userId === userId) await closeSession(id)
  if (sessions.size >= MAX_SESSIONS) throw new Error('Recorder capacity reached; try again shortly')
  const browser = await launch()
  try {
    const context = await browser.newContext({ viewport: VIEWPORT, ignoreHTTPSErrors: false })
    const page = await context.newPage()
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 20_000 })
    const session: Session = {
      id: randomUUID(), userId, browser, page,
      steps: [{ action: 'goto', value: url.href }], url: url.href,
      createdAt: Date.now(), lastUsed: Date.now(), actions: 0,
    }
    sessions.set(session.id, session)
    return { sessionId: session.id, screenshot: await screenshot(session), steps: session.steps }
  } catch (error) {
    await browser.close().catch(() => {})
    throw error
  }
}

async function describeAt(page: any, x: number, y: number): Promise<{ selector?: string; tag: string; text: string } | null> {
  return page.evaluate(({ x, y }: { x: number; y: number }) => {
    const win: any = globalThis
    const element: any = win.document.elementFromPoint(x, y)
    if (!element) return null
    const text = (element.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80)
    for (const attr of ['data-testid', 'id', 'name', 'aria-label']) {
      const value = element.getAttribute(attr)
      if (value && /^[A-Za-z0-9._:-]{1,80}$/.test(value)) {
        return { selector: `[${attr}="${value}"]`, tag: element.tagName.toLowerCase(), text }
      }
    }
    const classes = (Array.from(element.classList) as string[]).filter(name => /^[A-Za-z0-9_-]{1,40}$/.test(name)).slice(0, 2)
    const tag = element.tagName.toLowerCase()
    return { selector: classes.length ? `${tag}.${classes.join('.')}` : tag, tag, text }
  }, { x, y })
}

export async function recordAction(
  session: Session,
  action: { type: 'click' | 'fill' | 'assert' | 'goto'; x?: number; y?: number; value?: string; url?: string },
): Promise<{ screenshot: string; steps: RecordedStep[]; detail: string }> {
  if (session.actions >= MAX_ACTIONS || session.steps.length >= MAX_STEPS) throw new Error('Recording limit reached (60 actions / 20 steps)')
  session.actions++
  let detail = ''
  if (action.type === 'goto' && action.url) {
    const target = new URL(action.url)
    await assertPublicUrl(target.href)
    await session.page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 20_000 })
    session.url = target.href
    session.steps.push({ action: 'goto', value: target.href })
    detail = `Navigated to ${target.href}`
  } else {
    const x = Number(action.x), y = Number(action.y)
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > VIEWPORT.width || y > VIEWPORT.height) throw new Error('Invalid click position')
    const target = await describeAt(session.page, x, y)
    if (!target?.selector) throw new Error('No element at that position')
    if (action.type === 'assert') {
      // 斷言模式不點選頁面，避免誤觸按鈕／連結；value 為非空白時改為文字斷言（向後相容 assertVisible）。
      const value = String(action.value ?? '').trim().slice(0, 4096)
      if (value) {
        session.steps.push({ action: 'assertText', selector: target.selector, value })
        detail = `Asserted text “${value}” at ${target.selector}`
      } else {
        session.steps.push({ action: 'assertVisible', selector: target.selector })
        detail = `Asserted ${target.selector}`
      }
    } else {
      await session.page.mouse.click(x, y)
      if (action.type === 'fill') {
        const value = String(action.value ?? '').slice(0, 4096)
        await session.page.keyboard.type(value)
        session.steps.push({ action: 'fill', selector: target.selector, value })
        detail = `Filled ${target.selector}`
      } else {
        session.steps.push({ action: 'click', selector: target.selector })
        detail = `Clicked ${target.selector}`
      }
    }
  }
  await session.page.waitForTimeout(250)
  return { screenshot: await screenshot(session), steps: session.steps, detail }
}

export function removeLastStep(session: Session): RecordedStep[] {
  if (session.steps.length > 1) session.steps.pop()
  return session.steps
}

export function recorderLimits() { return { maxSteps: MAX_STEPS, maxActions: MAX_ACTIONS, ttlMs: TTL_MS, viewport: VIEWPORT } }

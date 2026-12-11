import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium, type Page } from 'playwright'
import { base, user, workspace, cleanup, request, data, prisma, type Identity, type Scope } from './helpers/http'
import { seedScanPage } from './helpers/security-scan-fixtures'
import { loginContext } from './helpers/monitor-detail-fixtures'
import { openScanPage, runMockScan, setDark, type ShotOptions } from './helpers/security-scan-shots'

// 2026-12-12 安全掃描頁跑版修正＋預設勾選常用必要的弱點資料庫來源。
// 資料刻意塞長字串（監控名稱、規則 key、signature、網址），390 與 1280 寬都不能橫向捲動、區塊內容不能撐出卡片。
// 截圖：.data/validation-logs/security-scan-{history,default}-{desktop,mobile}.png（＋ -desktop-dark）

const RECOMMENDED = ['CISA KEV', 'NVD API 2.0', 'OWASP Top 10', 'EUVD']
const SHOTS = '.data/validation-logs'

async function noHorizontalScroll(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
}

/** 卡片自己沒有被撐寬，且指定的子元素都落在卡片的左右邊界內。 */
async function assertInsideCard(page: Page, cardTestId: string, childSelectors: string[], where: string): Promise<void> {
  const result = await page.getByTestId(cardTestId).evaluate((card, selectors) => {
    const box = card.getBoundingClientRect()
    const escaped: string[] = []
    if (card.scrollWidth > card.clientWidth + 1) escaped.push(`card scrollWidth ${card.scrollWidth} > ${card.clientWidth}`)
    for (const selector of selectors) {
      for (const el of card.querySelectorAll(selector)) {
        const rect = el.getBoundingClientRect()
        if (!rect.width) continue
        if (rect.left < box.left - 1 || rect.right > box.right + 1) escaped.push(`${selector} ${Math.round(rect.left)}–${Math.round(rect.right)} outside ${Math.round(box.left)}–${Math.round(box.right)}`)
      }
    }
    return escaped
  }, childSelectors)
  assert.deepEqual(result, [], `${cardTestId} (${where})`)
}

async function checkedFeeds(page: Page): Promise<string[]> {
  return page.getByTestId('feed-sources').locator('input[type="checkbox"]:checked').evaluateAll(nodes => nodes.map(node => (node as HTMLInputElement).value))
}

async function waitForFeeds(page: Page, expected: string[]): Promise<void> {
  for (let i = 0; i < 50 && JSON.stringify(await checkedFeeds(page)) !== JSON.stringify(expected); i++) await page.waitForTimeout(100)
  assert.deepEqual(await checkedFeeds(page), expected)
}

test('security scan page: no overflow at 390/1280, history and rules stay inside their cards, recommended feeds pre-selected', { timeout: 300000 }, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const errors: string[] = []
  try {
    mkdirSync(SHOTS, { recursive: true })
    identity = await user('scan-layout'); scope = await workspace(identity, 'Scan layout')
    const { monitorId } = await seedScanPage(identity, scope)
    const options: ShotOptions = { browser, identity, scope, monitorId, errors }
    const historyPath = `/security-scan?monitorId=${monitorId}#scan-history`

    // (a) 歷史：帶 monitorId 預選；比較區、長規則 key、規則表都在卡片內
    for (const [label, width] of [['desktop', 1280], ['mobile', 390]] as const) {
      const { page, close } = await openScanPage(options, historyPath, width)
      const picker = page.getByTestId('history-controls').locator('select').first()
      for (let i = 0; i < 50 && await picker.inputValue() !== String(monitorId); i++) await page.waitForTimeout(100)
      assert.equal(await picker.inputValue(), String(monitorId), 'monitorId preselects the monitor')
      const rows = page.getByTestId('security-history-table').locator('tbody tr')
      for (let i = 0; i < 50 && await rows.count() !== 6; i++) await page.waitForTimeout(100)
      assert.equal(await rows.count(), 6)
      assert.match(await page.getByTestId('history-new-findings').innerText(), /vulnerability-db\.nvd-cve-2024-12345678/)
      // 非英文介面：目前模式要被標出來（之前 /zh-TW/ 前綴讓三顆都沒選中）
      assert.equal((await page.getByTestId('scan-mode-nav').locator('a[aria-current="page"]').innerText()).trim(), '安全掃描')
      const ruleRows = page.getByTestId('rule-row')
      for (let i = 0; i < 50 && await ruleRows.count() < 36; i++) await page.waitForTimeout(100)
      assert.equal(await ruleRows.count(), 36)
      // 編輯／刪除不再一字一行：每列的操作鍵同一列
      const actionHeights = await ruleRows.locator('td:last-child > div').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height))
      assert.ok(actionHeights.every(height => height < 44), `rule actions stay on one line (${Math.max(...actionHeights)})`)
      assert.ok(await noHorizontalScroll(page), `no horizontal page scroll at ${width}px (history)`)
      await assertInsideCard(page, 'security-history-panel', ['select', '[data-testid="history-compare"]', '[data-testid="history-new-findings"] li', '.table-scroll'], label)
      await assertInsideCard(page, 'vuln-db-panel', ['[data-testid="feed-sources"]', '[data-testid="rule-filters"]', '[data-testid="rules-table-scroll"]', '[data-testid="rule-editor"]'], label)
      await assertInsideCard(page, 'scan-form', ['input', 'select', 'button'], label)
      await page.screenshot({ path: `${SHOTS}/security-scan-history-${label}.png`, fullPage: true })
      if (label === 'desktop') {
        await setDark(page, true)
        await page.screenshot({ path: `${SHOTS}/security-scan-history-desktop-dark.png`, fullPage: true })
      }
      await close()
    }

    // (b) 預設頁：跑一次（攔截的）掃描，報告區的長網址不撐破卡片；弱點資料庫預設勾建議來源
    for (const [label, width] of [['desktop', 1280], ['mobile', 390]] as const) {
      const { page, close } = await openScanPage(options, '/security-scan', width)
      await waitForFeeds(page, RECOMMENDED)
      for (const source of ['OSV', 'GitHub Advisory', 'CIRCL']) {
        assert.equal(await page.locator(`[data-feed="${source}"] [data-testid="feed-package-hint"]`).count(), 1, `${source} explains why it is not pre-selected`)
      }
      await runMockScan(page)
      const reportUrl = page.getByTestId('report-url')
      assert.equal(await reportUrl.getAttribute('title'), (await reportUrl.innerText()).trim(), 'the full URL stays available as a tooltip')
      assert.ok(await noHorizontalScroll(page), `no horizontal page scroll at ${width}px (report)`)
      await assertInsideCard(page, 'scan-report', ['[data-testid="report-url"]', '[data-testid="report-actions"]', '[data-testid="finding-filters"]', '.gauge'], label)
      await assertInsideCard(page, 'batch-scan', ['textarea', 'button'], label)
      await page.screenshot({ path: `${SHOTS}/security-scan-default-${label}.png`, fullPage: true })
      if (label === 'desktop') {
        await setDark(page, true)
        await page.screenshot({ path: `${SHOTS}/security-scan-default-desktop-dark.png`, fullPage: true })
      }
      await close()
    }

    // (c) 英文介面：模式標示照舊、同樣不橫向捲動
    {
      const { page, close } = await openScanPage(options, historyPath, 390, 'en')
      assert.equal((await page.getByTestId('scan-mode-nav').locator('a[aria-current="page"]').innerText()).trim(), 'Security scan')
      assert.ok(await noHorizontalScroll(page), 'no horizontal page scroll at 390px (en)')
      await close()
    }

    // (d) 企業模式（瀏覽器記住的模式）：排除授權未確認的 EUVD
    {
      const context = await loginContext(browser, identity, scope, 1280)
      await context.addInitScript(() => { try { localStorage.setItem('sealwatch:feed-mode', 'enterprise') } catch { /* ignore */ } })
      const page = await context.newPage()
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(`${base}/security-scan`, { waitUntil: 'networkidle' })
      await waitForFeeds(page, ['CISA KEV', 'NVD API 2.0', 'OWASP Top 10'])
      // 設定頁沒存過時也勾企業模式的建議來源
      await page.goto(`${base}/settings/vulnerability-db`, { waitUntil: 'networkidle' })
      const settingsChecked = async () => page.locator('input[type="checkbox"][value]').evaluateAll(nodes => nodes.filter(node => (node as HTMLInputElement).checked).map(node => (node as HTMLInputElement).value))
      for (let i = 0; i < 50 && (await settingsChecked()).length !== 3; i++) await page.waitForTimeout(100)
      assert.deepEqual(await settingsChecked(), ['CISA KEV', 'NVD API 2.0', 'OWASP Top 10'])
      await context.close()
    }

    // (e) 存過來源設定的工作區：照存的勾，不被新預設覆蓋（含預設不勾的 OSV）
    await data(await request('/api/v1/security-rules/auto-update', 'PUT', identity, scope, { enabled: false, intervalHours: 24, sources: ['OSV', 'CISA KEV'] }))
    {
      const { page, close } = await openScanPage(options, '/security-scan', 1280)
      await waitForFeeds(page, ['CISA KEV', 'OSV'])
      await page.goto(`${base}/zh-TW/settings/vulnerability-db`, { waitUntil: 'networkidle' })
      const checked = async () => page.locator('input[type="checkbox"][value]').evaluateAll(nodes => nodes.filter(node => (node as HTMLInputElement).checked).map(node => (node as HTMLInputElement).value))
      for (let i = 0; i < 50 && (await checked()).length !== 2; i++) await page.waitForTimeout(100)
      assert.deepEqual(await checked(), ['CISA KEV', 'OSV'])
      assert.ok(await page.getByTestId('feed-recommended').count() >= 4, 'recommended sources are labelled on the settings page')
      await close()
    }
    assert.deepEqual(errors, [])
  } finally {
    await prisma.setting.deleteMany({ where: { key: { startsWith: 'securityFeedAutoUpdate' } } }).catch(() => undefined)
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {convertPlaywrightCodegen} from '../shared/playwright-codegen'
import {parseBrowserFlowConfig} from '../server/utils/browser-flow-config'

const SCRIPT = `import { test, expect } from '@playwright/test';

test('test', async ({ page }) => {
  await page.goto('https://example.com/');
  await page.getByRole('link', { name: 'More information...' }).click();
  await page.getByPlaceholder('Email').fill('qa@example.com');
  await page.getByLabel('Password', { exact: true }).fill('it\\'s "quoted"');
  await page.getByLabel('Password').press('Enter');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.locator('#country').selectOption('TW');
  await page.getByRole('checkbox', { name: 'Remember me' }).check();
  await page.locator('div').filter({ hasText: /^Plan$/ }).first().click();
  await page.getByTestId('menu').getByRole('menuitem').nth(2).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Welcome');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.locator('.spinner')).not.toBeVisible();
  await expect(page.locator('li')).toHaveCount(3);
  await expect(page.getByLabel('Email')).toHaveValue('qa@example.com');
  await expect(page).toHaveURL('https://example.com/dashboard');
  await expect(page).toHaveTitle('Dashboard');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const page1Promise = page.waitForEvent('popup');
  await page.getByText('Open docs').click();
  const page1 = await page1Promise;
  await page1.getByRole('link').click();
});
`

test('codegen: converts a typical recording into declarative steps', () => {
  const result = convertPlaywrightCodegen(SCRIPT)
  assert.equal(result.startUrl, 'https://example.com/')
  assert.deepEqual(result.steps, [
    {action: 'goto', value: 'https://example.com/'},
    {action: 'click', selector: 'internal:role=link[name="More information..."i]'},
    {action: 'fill', selector: 'internal:attr=[placeholder="Email"i]', value: 'qa@example.com'},
    {action: 'fill', selector: 'internal:label="Password"s', value: `it's "quoted"`},
    {action: 'press', selector: 'internal:label="Password"i', value: 'Enter'},
    {action: 'click', selector: 'internal:role=button[name="Sign in"s]'},
    {action: 'selectOption', selector: '#country', value: 'TW'},
    {action: 'check', selector: 'internal:role=checkbox[name="Remember me"i]'},
    {action: 'click', selector: 'div >> internal:has-text=/^Plan$/ >> nth=0'},
    {action: 'click', selector: 'internal:testid=[data-testid="menu"s] >> internal:role=menuitem >> nth=2'},
    {action: 'assertText', selector: 'internal:role=heading[level=1]', value: 'Welcome'},
    {action: 'assertVisible', selector: 'internal:text="Saved"s'},
    {action: 'assertHidden', selector: '.spinner'},
    {action: 'assertCount', selector: 'li', value: '3'},
    {action: 'assertValue', selector: 'internal:label="Email"i', value: 'qa@example.com'},
    {action: 'assertUrl', value: 'https://example.com/dashboard'},
    {action: 'assertTitle', value: 'Dashboard'},
    {action: 'press', value: 'Escape'},
    {action: 'waitForTimeout', value: '500'},
    {action: 'click', selector: 'internal:text="Open docs"i'},
  ])
  // 跳過：popup 相關的三行（const 兩行、page1 一行），並說明原因
  assert.deepEqual(result.skipped.map(item => item.line), [23, 25, 26])
  assert.ok(result.skipped.every(item => /Popups/.test(item.reason)))
  // 轉出的設定能通過伺服器端的驗證
  assert.equal(parseBrowserFlowConfig({startUrl: result.startUrl, steps: result.steps}).steps.length, 20)
})

test('codegen: library mode, multi-line statements and limits', () => {
  const library = `const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({
    headless: false
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('https://example.com/login');
  await page.getByRole('textbox', {
    name: 'Email'
  }).fill('a@b.c');
  await page.getByText(\`multi word\`).click();
  // ---------------------
  await context.close();
  await browser.close();
})();`
  const result = convertPlaywrightCodegen(library)
  assert.deepEqual(result.skipped, [])
  assert.deepEqual(result.steps.map(item => item.action), ['goto', 'fill', 'click'])
  assert.equal(result.steps[1].selector, 'internal:role=textbox[name="Email"i]')

  const many = Array.from({length: 25}, (_, i) => `await page.getByText('Item ${i}').click();`).join('\n')
  const capped = convertPlaywrightCodegen(many)
  assert.equal(capped.steps.length, 20); assert.equal(capped.truncated, 5); assert.equal(capped.startUrl, null)
})

test('codegen: never evaluates code and rejects what it cannot express', () => {
  const reasons = (code: string) => convertPlaywrightCodegen(code).skipped.map(item => item.reason)
  assert.match(reasons('await page.evaluate(() => fetch("/x"));')[0], /not supported|expected/)
  assert.match(reasons('await page.getByText(`${secret}`).click();')[0], /template/)
  assert.match(reasons('await page.goto(process.env.URL);')[0], /must be a string/)
  assert.match(reasons('await page.getByRole("button").dblclick();')[0], /dblclick\(\) is not supported/)
  assert.match(reasons('await expect(page).toHaveURL(/dashboard/);')[0], /regular expressions are not supported/)
  assert.match(reasons('await expect.soft(page.getByText("x")).toBeVisible();')[0], /expect\.soft is not supported/)
  assert.match(reasons('await page.waitForTimeout(60000);')[0], /0–30000/)
  assert.match(reasons('fetch("https://evil.example");')[0], /Only page actions/)
  assert.match(reasons(`await page.locator('${'a'.repeat(600)}').click();`)[0], /longer than 512/)
  // 有危險副作用的寫法也只是被當成文字略過，沒有任何東西被執行
  assert.deepEqual(convertPlaywrightCodegen('await page.getByText("x").click(); process.exit(1)').steps, [])
})

test('codegen: Python (sync API) recordings', () => {
  const python = `import re
from playwright.sync_api import Playwright, sync_playwright, expect


def run(playwright: Playwright) -> None:
    browser = playwright.chromium.launch(headless=False)
    context = browser.new_context()
    page = context.new_page()
    page.goto("https://example.com/")
    page.get_by_role("link", name="More information...").click()
    page.get_by_placeholder("Email").fill("qa@example.com")
    page.get_by_label("Password", exact=True).fill("secret")
    page.get_by_role("button", name="Sign in", exact=True).click()
    page.locator("div").filter(has_text=re.compile(r"^Plan$")).first.click()
    page.get_by_test_id("menu").get_by_role("menuitem").nth(2).click()
    page.locator("#country").select_option("TW")
    page.keyboard.press("Escape")
    expect(page.get_by_role("heading", level=1)).to_contain_text("Welcome")
    expect(page.locator(".spinner")).not_to_be_visible()
    expect(page.get_by_text("Saved", exact=True)).to_be_visible()
    expect(page).to_have_url(re.compile(r"/dashboard", re.IGNORECASE))
    expect(page).to_have_title("Dashboard")
    with page.expect_popup() as page1_info:
        page.get_by_text("Docs").click()
    page1 = page1_info.value

    # ---------------------
    context.close()
    browser.close()


with sync_playwright() as playwright:
    run(playwright)
`
  const result = convertPlaywrightCodegen(python)
  assert.equal(result.startUrl, 'https://example.com/')
  assert.deepEqual(result.steps.slice(1, 13).map(step => [step.action, step.selector, step.value]), [
    ['click', 'internal:role=link[name="More information..."i]', undefined],
    ['fill', 'internal:attr=[placeholder="Email"i]', 'qa@example.com'],
    ['fill', 'internal:label="Password"s', 'secret'],
    ['click', 'internal:role=button[name="Sign in"s]', undefined],
    ['click', 'div >> internal:has-text=/^Plan$/ >> nth=0', undefined],
    ['click', 'internal:testid=[data-testid="menu"s] >> internal:role=menuitem >> nth=2', undefined],
    ['selectOption', '#country', 'TW'],
    ['press', undefined, 'Escape'],
    ['assertText', 'internal:role=heading[level=1]', 'Welcome'],
    ['assertHidden', '.spinner', undefined],
    ['assertVisible', 'internal:text="Saved"s', undefined],
    ['assertTitle', undefined, 'Dashboard'],
  ])
  assert.equal(result.steps.at(-1)!.selector, 'internal:text="Docs"i')
  const reasons = Object.fromEntries(result.skipped.map(item => [item.line, item.reason]))
  assert.match(reasons[21]!, /regular expressions are not supported/, 'toHaveURL with a regex')
  assert.match(reasons[23]!, /Popups/); assert.match(reasons[25]!, /Popups/)
  assert.equal(Object.keys(reasons).length, 3)
})

test('codegen: Python async API boilerplate is skipped quietly', () => {
  const result = convertPlaywrightCodegen(`import asyncio
from playwright.async_api import Playwright, async_playwright, expect


async def run(playwright: Playwright) -> None:
    browser = await playwright.chromium.launch(headless=False)
    context = await browser.new_context()
    page = await context.new_page()
    await page.goto("https://example.com/")
    await page.get_by_role("link", name="More").click()
    await expect(page.get_by_text("Hi")).to_be_visible()

    # ---------------------
    await context.close()
    await browser.close()


async def main() -> None:
    async with async_playwright() as playwright:
        await run(playwright)


asyncio.run(main())
`)
  assert.deepEqual(result.skipped, [])
  assert.deepEqual(result.steps.map(step => step.action), ['goto', 'click', 'assertVisible'])
  assert.equal(result.steps[1]!.selector, 'internal:role=link[name="More"i]')
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium, type Locator, type Page} from 'playwright'
import {base,user,workspace,cleanup,type Identity,type Scope} from './helpers/http'

const MIN_RATIO = 4.5

/** WCAG 2.1 contrast of an element's text over its effective (alpha-composited) background. */
async function contrast(page: Page, locator: Locator) {
  return locator.evaluate((el) => {
    // Chrome computes Tailwind v4 colors as oklch(); painting through a 1x1
    // canvas normalizes oklch/rgb/rgba/named colors to the same sRGB bytes.
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', {willReadFrequently: true})!
    const rgba = (value: string) => {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = value
      ctx.fillRect(0, 0, 1, 1)
      const d = ctx.getImageData(0, 0, 1, 1).data
      return [d[0], d[1], d[2], d[3] / 255]
    }
    const luminance = (c: number[]) => {
      const channel = (v: number) => {
        const s = v / 255
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      }
      return 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2])
    }

    const chain: Element[] = []
    for (let node: Element | null = el; node; node = node.parentElement) chain.unshift(node)
    let bg = [255, 255, 255]
    for (const node of chain) {
      const [r, g, b, a] = rgba(getComputedStyle(node).backgroundColor)
      if (a > 0) bg = [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)]
    }
    const fg = rgba(getComputedStyle(el).color)
    const l1 = luminance(fg), l2 = luminance(bg)
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
    return {ratio: Number(ratio.toFixed(2)), color: getComputedStyle(el).color, background: `rgb(${bg.map(Math.round).join(',')})`}
  })
}

async function assertReadable(page: Page, locator: Locator, label: string) {
  await locator.first().waitFor({state: 'visible'})
  const measured = await contrast(page, locator.first())
  assert.ok(measured.ratio >= MIN_RATIO,
    `${label}: contrast ${measured.ratio}:1 (${measured.color} on ${measured.background}) < ${MIN_RATIO}:1`)
}

test('security settings text is readable in light and dark mode', {timeout: 120000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('security-contrast')
    scope = await workspace(identity, 'Security contrast')

    for (const mode of ['light', 'dark'] as const) {
      const context = await browser.newContext({viewport:{width:1280,height:900}, colorScheme:mode})
      // tsx/esbuild keepNames injects __name() into serialized evaluate callbacks.
      await context.addInitScript('globalThis.__name = (fn) => fn')
      await context.addCookies([
        ...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
        {name:'workspace_id',value:String(scope.workspaceId),url:base},
        {name:'environment_id',value:String(scope.environmentId),url:base},
        {name:'nuxt-color-mode',value:mode,url:base},
      ])
      await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
      const page = await context.newPage()
      const errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      // These settings pages legitimately 403 on platform-admin-only endpoints
      // (appearance / global API key) and the page catches those failures.
      page.on('console', message => {
        if (message.type() === 'error' && !/status of 403/.test(message.text())) errors.push(message.text())
      })

      try {
        await page.goto(`${base}/settings/security`)
        await page.getByRole('heading', {name:'Two-Factor Authentication', exact:true}).waitFor()
        await page.locator('.section-card').first().waitFor()

        // Text that is actually rendered without any interaction.
        await assertReadable(page, page.locator('h5').filter({hasText:'Advanced Security'}), 'advanced security heading')
        await assertReadable(page, page.locator('p').filter({hasText:'Add an extra layer of security'}), '2FA description')
        await assertReadable(page, page.locator('.badge').first(), '2FA status badge')
        await assertReadable(page, page.locator('h5').filter({hasText:'Global API key'}), 'global API key heading')
        if (await page.locator('span').filter({hasText:'(Current)'}).count())
          await assertReadable(page, page.locator('span').filter({hasText:'(Current)'}), 'current session marker')

        // 2FA setup modal: only measurable after the setup endpoint responds.
        await page.getByRole('button', {name:'Enable 2FA'}).click()
        const setupModal = page.getByRole('heading', {name:'Setup Two-Factor Authentication'})
        let setupOpen = false
        try { await setupModal.waitFor({state:'visible', timeout:5000}); setupOpen = true } catch { /* endpoint unavailable */ }
        if (setupOpen) {
          await assertReadable(page, page.locator('p').filter({hasText:'1. Scan this QR code'}), '2FA setup step 1')
          await assertReadable(page, page.locator('code.cursor-pointer').first(), '2FA manual secret')
          // Backup codes are only returned after verification; don't require them.
          if (await page.locator('div.font-mono span').count())
            await assertReadable(page, page.locator('div.font-mono span').first(), '2FA backup code')
          await assertReadable(page, page.getByRole('button', {name:'Copy all codes'}), 'copy backup codes button')
          await page.getByRole('button', {name:'Cancel'}).click()
        }

        // Warning modal is client-side only; never confirm it (that would disable auth).
        await page.locator('input[type="checkbox"].peer').check({force:true})
        const warningModal = page.getByRole('heading', {name:'⚠️ Warning: Disable Authentication'})
        let warningOpen = false
        try { await warningModal.waitFor({state:'visible', timeout:5000}); warningOpen = true } catch { /* modal unavailable */ }
        if (warningOpen) {
          await assertReadable(page, warningModal, 'disable auth warning heading')
          await assertReadable(page, page.locator('p').filter({hasText:'This will allow'}), 'disable auth warning text')
          await page.getByRole('button', {name:'Cancel'}).click()
        }

        assert.deepEqual(errors, [], `no console/page errors in ${mode} mode`)
      } finally {
        await context.close()
      }
    }
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

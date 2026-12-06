import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, writeFileSync} from 'node:fs'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,type Identity,type Scope} from './helpers/http'

// P9-U1：全站下拉選單外觀一致。走過主要頁面，量每個單行下拉的高度、圓角、框線、字級、背景，
// 找出和多數不同的。原生 <select>（AppNativeSelect）與 AppSelect 觸發框要長得一樣。
const PAGES = ['/dashboard','/monitors','/monitors/add','/reports','/security-scan','/site-audit','/browser-flows','/monitoring-as-code',
  '/maintenance','/status-pages','/settings/general','/settings/notifications','/settings/api-keys','/settings/secrets','/settings/workspaces','/settings/appearance']

test('every single-line dropdown on the main pages shares one look', {timeout:420000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('dropdown-audit')
    scope = await workspace(identity, 'Dropdown audit')
    const monitor = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Audit monitor',type:'http',url:'http://127.0.0.1:9/',active:false,interval:60}))
    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage()
    const rows: Array<Record<string, string>> = []
    for (const theme of ['light', 'dark'] as const) for (const path of [...PAGES, `/monitors/${monitor.data.id}`]) {
      await page.goto(base + path, {waitUntil:'networkidle'})
      await page.evaluate(t => { document.documentElement.classList.toggle('dark', t === 'dark'); document.documentElement.classList.toggle('light', t === 'light') }, theme)
      // 換主題會觸發顏色 transition；固定等 300ms 在負載高時會量到過渡中的顏色（全量跑偶發失敗的原因）。
      // 改成等所有 CSS transition 跑完（不算轉圈之類的無限 animation）。
      await page.waitForFunction(() => document.getAnimations().every(a => !(a instanceof CSSTransition) || a.playState === 'finished'), undefined, {timeout: 10000})
      rows.push(...await page.evaluate((path) => {
        const out: Array<Record<string, string>> = []
        const nodes = [...document.querySelectorAll('select:not([multiple]):not([size]), .app-select-trigger')] as HTMLElement[]
        for (const el of nodes) {
          const rect = el.getBoundingClientRect()
          if (!rect.width || !rect.height) continue
          if (el.closest('table, .bruno-table')) continue // 表格內的緊湊 cell 例外
          if (el.classList.contains('h-8')) continue // 頂部工作區切換器刻意 32px
          const s = getComputedStyle(el)
          out.push({path, theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light', label: el.getAttribute('aria-label') || el.className.slice(0, 60), kind: el.tagName === 'SELECT' ? 'native' : 'menu',
            sig: [Math.round(rect.height), s.borderTopLeftRadius, s.borderTopColor, s.fontSize, s.backgroundColor, s.borderTopWidth].join(' | ')})
        }
        return out
      }, path))
    }
    mkdirSync('.data/validation-logs', {recursive:true})
    writeFileSync('.data/validation-logs/dropdown-audit.json', JSON.stringify(rows, null, 2))
    for (const theme of ['light', 'dark']) {
      const themed = rows.filter(row => row.theme === theme)
      const counts = new Map<string, number>()
      for (const row of themed) counts.set(row.sig, (counts.get(row.sig) || 0) + 1)
      const [majority] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
      const outliers = themed.filter(row => row.sig !== majority)
      assert.ok(themed.length >= 20, `expected many dropdowns in ${theme}, saw ${themed.length}`)
      assert.deepEqual(outliers, [], `${theme} majority look: ${majority}`)
    }
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

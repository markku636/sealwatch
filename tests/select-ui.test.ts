import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
// 純函式＋原始碼掃描：不載入 Nuxt runtime。
import { mergeSelectUi, SELECT_ENFORCED_UI } from '../utils/select-ui'


test('呼叫端的 ui.content 是追加，必要 class 永遠在最後', () => {
  const ui = mergeSelectUi({ content: 'z-50 max-h-72 w-[var(--reka-select-trigger-width)]' })
  assert.ok(ui.content.includes('max-h-72'), '保留呼叫端的 class')
  assert.ok(ui.content.endsWith(SELECT_ENFORCED_UI.content), '必要 class 在最後，tailwind-merge 時勝出')
  assert.ok(ui.content.includes('app-select-content'), '彈出層樣式 class 不會被拿掉')
  assert.ok(mergeSelectUi({ base: 'w-40' }).base.endsWith('app-select-trigger'), '觸發框樣式 class 不會被拿掉')
})

test('AppSelect 不讓 attrs 蓋掉合併後的 ui，且以自己的 CSS 保證同寬、不透明、最上層', () => {
  const source = readFileSync('components/common/AppSelect.vue', 'utf8')
  assert.match(source, /defineOptions\(\{\s*inheritAttrs:\s*false\s*\}\)/, 'attrs 不可再次套到 USelectMenu')
  assert.match(source, /ui: _ui, content: _content/, '呼叫端 ui／content 不直接透傳')
  const css = source.slice(source.indexOf('.app-select-content {'))
  assert.match(css, /width: var\(--reka-combobox-trigger-width\)/, 'SelectMenu 是 combobox，用 combobox 的寬度變數')
  assert.match(css, /background-color: var\(--bg-secondary/, '不透明背景')
  assert.match(css, /z-index: 1000/, '最上層')
})

test('沒有呼叫端 ui 時仍有 base／content', () => {
  const ui = mergeSelectUi(undefined)
  for (const key of ['base', 'content']) assert.ok(ui[key]?.length, `${key} 不可為空`)
})

test('呼叫端的其他 key 原樣保留', () => {
  const ui = mergeSelectUi({ trailingIcon: 'size-4', content: 123 as unknown as string })
  assert.equal(ui.trailingIcon, 'size-4')
  assert.ok(!ui.content.includes('123'), '非字串值忽略')
})

function vueFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) vueFiles(full, out)
    else if (name.endsWith('.vue')) out.push(full)
  }
  return out
}

test('全站沒有頁面再用不存在的 --reka-select-trigger-width 撐 SelectMenu', () => {
  const offenders = ['pages', 'components', 'layouts']
    .flatMap(dir => vueFiles(dir))
    .filter(file => /CommonAppSelect|USelectMenu/.test(readFileSync(file, 'utf8')) && readFileSync(file, 'utf8').includes('--reka-select-trigger-width'))
  assert.deepEqual(offenders, [])
})

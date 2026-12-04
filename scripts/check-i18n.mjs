#!/usr/bin/env node
/**
 * i18n 覆蓋率審計。
 * 比較每個 locale 與 en.json 的 key，輸出缺少數；缺少的 key 會走 vue-i18n fallbackLocale='en'。
 * 用法：node scripts/check-i18n.mjs [--json]
 */
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = dirname(fileURLToPath(import.meta.url)) + '/..'
const dir = join(root, 'locales')
const json = process.argv.includes('--json')

const read = (code) => JSON.parse(readFileSync(join(dir, `${code}.json`), 'utf8'))
const en = read('en')
const enKeys = Object.keys(en)
const enSet = new Set(enKeys)

const rows = []
for (const file of readdirSync(dir)) {
  if (!file.endsWith('.json')) continue
  const code = file.slice(0, -5)
  if (code === 'en') continue
  const d = read(code)
  const keys = Object.keys(d)
  const missing = enKeys.filter(k => !(k in d))
  const empty = keys.filter(k => !String(d[k] ?? '').trim())
  rows.push({ code, keys: keys.length, missing: missing.length, extra: keys.filter(k => !enSet.has(k)).length, empty: empty.length, missingKeys: missing })
}
rows.sort((a, b) => b.missing - a.missing)

if (json) {
  console.log(JSON.stringify({ enKeys: enKeys.length, locales: rows.length, rows }, null, 2))
} else {
  console.log(`en keys: ${enKeys.length}`)
  console.log(`locales: ${rows.length}`)
  console.log('code\tkeys\tmissing\textra\tempty')
  for (const r of rows) console.log(`${r.code}\t${r.keys}\t${r.missing}\t${r.extra}\t${r.empty}`)
  const any = rows.filter(r => r.missing > 0)
  console.log(`\nlocales with any missing: ${any.length}`)
  console.log(`total missing across locales: ${rows.reduce((a, r) => a + r.missing, 0)}`)
  console.log('(missing keys fall back to English at runtime; no page breaks.)')
}

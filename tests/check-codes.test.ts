import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { CHECK_CODE_DESCRIPTIONS, describeCheckCode } from '../utils/check-codes'

test('每個 checker 會回傳的檢查碼都有白話說明，且有 zh-TW', () => {
  const dir = 'server/services/monitor/checkers/'
  const sources = [...readdirSync(dir).filter(f => f.endsWith('.ts')).map(f => readFileSync(dir + f, 'utf8')), readFileSync('server/services/monitor/checker.ts', 'utf8')].join('\n')
  const codes = new Set<string>()
  for (const match of sources.matchAll(/code:\s*'([A-Z][A-Z0-9_]{2,})'/g)) codes.add(match[1]!)
  for (const match of sources.matchAll(/code\s*=\s*'([A-Z][A-Z0-9_]{2,})'/g)) codes.add(match[1]!)
  for (const match of sources.matchAll(/HttpCheckError\('([A-Z_]+)'\)/g)) codes.add(match[1]!)
  for (const match of sources.matchAll(/failure\(startTime, '([A-Z][A-Z0-9_]{2,})'/g)) codes.add(match[1]!)
  for (const match of sources.matchAll(/code\s*\?\?\s*'([A-Z][A-Z0-9_]{2,})'/g)) codes.add(match[1]!)
  for (const match of sources.matchAll(/code\s*=\s*[^;\n]*'([A-Z][A-Z0-9_]{2,})'/g)) codes.add(match[1]!)
  for (const match of sources.matchAll(/\?\s*'([A-Z][A-Z0-9_]{3,})'\s*:\s*'([A-Z][A-Z0-9_]{3,})'/g)) { codes.add(match[1]!); codes.add(match[2]!) }
  const missing = [...codes].filter(code => !CHECK_CODE_DESCRIPTIONS[code])
  assert.deepEqual(missing, [], `checker codes without a description: ${missing.join(', ')}`)
  const zh = JSON.parse(readFileSync('locales/zh-TW.json', 'utf8'))
  assert.deepEqual(Object.values(CHECK_CODE_DESCRIPTIONS).filter(text => !zh[text]), [])
})

test('未知碼回 null', () => {
  assert.equal(describeCheckCode('SCAN_NEW_SEVERE'), 'New high or critical finding since the previous scan')
  assert.equal(describeCheckCode('MADE_UP'), null)
  assert.equal(describeCheckCode(null), null)
})

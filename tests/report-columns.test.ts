import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseReportColumns, serializeReportColumns, toggleReportColumn, normalizeReportColumns, DEFAULT_COLUMNS, REPORT_COLUMNS } from '../utils/report-columns'

test('column parsing is whitelisted, deduplicated and falls back to all', () => {
  assert.deepEqual(parseReportColumns('type,uptime,type,evil'), ['type','uptime'])
  assert.deepEqual(parseReportColumns('evil,'), DEFAULT_COLUMNS)
  assert.deepEqual(parseReportColumns(undefined), DEFAULT_COLUMNS)
  assert.equal(serializeReportColumns(DEFAULT_COLUMNS), undefined)
  assert.equal(serializeReportColumns(['name','uptime']), 'name,uptime')
})

test('toggling never leaves zero visible columns', () => {
  assert.deepEqual(toggleReportColumn(['name'], 'name'), ['name'])
  assert.deepEqual(toggleReportColumn(['name'], 'uptime'), ['name','uptime'])
  assert.equal(REPORT_COLUMNS.length, 13)
})

test('a lone comparison column falls back to Monitor when comparison is off', () => {
  assert.deepEqual(normalizeReportColumns(['compare'], false), ['name'])
  assert.deepEqual(normalizeReportColumns(['pingDelta'], false), ['name'])
  assert.deepEqual(normalizeReportColumns(['compare'], true), ['compare'])
  assert.deepEqual(normalizeReportColumns([], false), ['name'])
  assert.deepEqual(normalizeReportColumns(['uptime','compare'], false), ['uptime','compare'])
})

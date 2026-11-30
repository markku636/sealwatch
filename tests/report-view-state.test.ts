import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseReportView, serializeReportView, REPORT_VIEW_DEFAULTS } from '../utils/report-view-state'

test('parse applies a strict whitelist and ignores junk', () => {
  const state = parseReportView({period:'7d', sla:'99.9', focus:'below99', status:'down', q:'api', sort:'uptimeDelta', dir:'desc', bogus:'x'})
  assert.equal(state.period, '7d')
  assert.equal(state.sla, 99.9)
  assert.equal(state.focus, 'below99')
  assert.equal(state.status, 'down')
  assert.equal(parseReportView({status:'pending'}).status, 'pending')
  assert.equal(state.q, 'api')
  assert.equal(state.dir, 'desc')
  assert.equal(parseReportView({sort:'pingDelta'}).sort, 'pingDelta')
  assert.deepEqual(parseReportView({period:'evil', sla:'50', group:'a/b', sort:'drop'}), REPORT_VIEW_DEFAULTS)
})

test('page is a positive integer and round-trips only when non-default', () => {
  assert.equal(parseReportView({page:'3'}).page, 3)
  for (const bad of ['0','-2','abc','99999','2.5']) assert.equal(parseReportView({page:bad}).page, 1)
  assert.equal(serializeReportView({...REPORT_VIEW_DEFAULTS, page:3}).page, '3')
  assert.deepEqual(serializeReportView(REPORT_VIEW_DEFAULTS, {page:'7', tab:'x'}), {tab:'x'})
  assert.equal(parseReportView(serializeReportView({...REPORT_VIEW_DEFAULTS, page:3})).page, 3)
})

test('comparison focuses round-trip through the view state', () => {
  for (const focus of ['declining','improving'] as const) {
    assert.equal(parseReportView({focus}).focus, focus)
    assert.equal(parseReportView(serializeReportView({...REPORT_VIEW_DEFAULTS, focus})).focus, focus)
  }
  assert.equal(parseReportView({focus:'decline'}).focus, 'all')
})

test('serialize omits defaults and round-trips with unrelated query preserved', () => {
  const query = serializeReportView({...REPORT_VIEW_DEFAULTS, group:'12', q:'api'}, {tab:'alerts'})
  assert.deepEqual(query, {tab:'alerts', group:'12', q:'api'})
  assert.deepEqual(parseReportView(query).group, '12')
  assert.equal(parseReportView(query).q, 'api')
  assert.deepEqual(serializeReportView(REPORT_VIEW_DEFAULTS), {})
  assert.deepEqual(serializeReportView(REPORT_VIEW_DEFAULTS, {q:'old', status:'down', focus:'declining', tab:'alerts'}), {tab:'alerts'}, 'cleared filters are removed from the URL')
})

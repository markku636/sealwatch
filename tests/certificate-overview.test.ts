import {test} from 'node:test'
import assert from 'node:assert/strict'
import {certificateRow, filterCertificates, certificateTone, certificateCounts, commonNameOf} from '../shared/certificate-overview'
import {certificateExpiryWindow} from '../server/utils/tls-expiry-settings'

const now = new Date('2026-12-07T00:00:00Z')
const day = 86_400_000
const tls = (days: number, extra: Record<string, unknown> = {}) => ({validTo:new Date(now.getTime() + days * day).toISOString(), checkedAt:now.toISOString(), configVersion:1,
  valid:true, issuer:"C=US, O=Let's Encrypt, CN=R11", subject:'CN=app.example.com', daysRemaining:999, ...extra})
const row = (id: number, name: string, info: unknown, extra: Record<string, unknown> = {}) =>
  certificateRow({id, name, tlsInfo:info, configVersion:1, interval:60, timeout:30, ...extra}, now)!

test('certificate rows recompute days from validTo and flag stale or self-signed data', () => {
  const r = row(1, 'App', tls(10.5))
  assert.equal(r.daysRemaining, 10, 'cached daysRemaining (999) is ignored')
  assert.equal(r.host, 'app.example.com'); assert.equal(r.commonName, 'app.example.com'); assert.equal(r.expired, false); assert.equal(r.stale, false)
  assert.equal(row(2, 'Old', tls(-1)).expired, true)
  assert.equal(row(3, 'Changed', tls(50), {configVersion:2}).stale, true, 'config changed since the check')
  assert.equal(row(4, 'Late', tls(50, {checkedAt:new Date(now.getTime() - day).toISOString()})).stale, true)
  assert.equal(row(5, 'Self', tls(50, {issuer:'CN=box', subject:'CN=box'})).selfSigned, true)
  assert.equal(certificateRow({id:6, name:'x', tlsInfo:{issuer:'a'}}, now), null, 'no validTo')
  assert.equal(certificateRow({id:7, name:'x', tlsInfo:null}, now), null)
  assert.equal(row(8, 'San', tls(50, {subjectAltName:['www.example.com', 'example.com']})).host, 'www.example.com', 'host comes from the certificate, not the encrypted URL')
  assert.equal(commonNameOf('O=Org, CN=*.example.com, C=TW'), '*.example.com')
  assert.equal(commonNameOf('O=Org'), '')
})

test('filters, sorting, counts and tone (window from the TLS expiry setting)', () => {
  const rows = [row(1, 'B', tls(90)), row(2, 'A', tls(5)), row(3, 'C', tls(-3)), row(4, 'D', tls(30)), row(5, 'E', tls(5)), row(6, 'F', tls(21))]
  const wide = certificateExpiryWindow([7, 14, 30]), standard = certificateExpiryWindow()
  assert.deepEqual(filterCertificates(rows, 'all', standard).map(r => r.id), [3, 2, 5, 6, 4, 1])
  assert.deepEqual(filterCertificates(rows, 'soon', wide).map(r => r.id), [2, 5, 6, 4])
  assert.deepEqual(filterCertificates(rows, 'soon', standard).map(r => r.id), [2, 5, 6], 'default thresholds 7/14/21: 21 days is the soon window')
  assert.deepEqual(filterCertificates(rows, 'expired', standard).map(r => r.id), [3])
  assert.deepEqual(certificateCounts(rows, wide), {all:6, soon:4, expired:1})
  assert.deepEqual(certificateCounts(rows, standard), {all:6, soon:3, expired:1})
  assert.equal(certificateTone({expired:true, daysRemaining:100}, standard), 'danger')
  assert.equal(certificateTone({expired:false, daysRemaining:14}, standard), 'danger')
  assert.equal(certificateTone({expired:false, daysRemaining:15}, standard), 'warning')
  assert.equal(certificateTone({expired:false, daysRemaining:21}, standard), 'warning')
  assert.equal(certificateTone({expired:false, daysRemaining:22}, standard), 'success')
  assert.equal(certificateTone({expired:false, daysRemaining:30}, wide), 'warning')
  assert.equal(certificateTone({expired:false, daysRemaining:31}, wide), 'success')
})

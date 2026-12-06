import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkDnsRecords, parseDnsConfig, recordsMatch, dnsFailureCode} from '../server/services/monitor/checkers/dns-checker'
import {startDnsServer} from './helpers/dns-server'

test('dns config validation', () => {
  assert.deepEqual(parseDnsConfig({hostname:'Example.com.', dnsRecordType:'mx', dnsResolver:' 1.1.1.1 ', port:5353, expectedValue:'10 Mail.example.com., x'}),
    {name:'Example.com', type:'MX', server:'1.1.1.1', port:5353, expected:['10 mail.example.com', 'x']})
  assert.equal(parseDnsConfig({hostname:'a.com', dnsRecordType:'ANY'}), null)
  assert.equal(parseDnsConfig({hostname:'a.com', dnsResolver:'dns.google'}), null, 'resolver must be an IP')
  assert.equal(parseDnsConfig({hostname:'a b.com'}), null)
  assert.equal(parseDnsConfig({hostname:'a.com', port:70000}), null)
  assert.equal(parseDnsConfig({hostname:'a.com'})?.server, null)
  assert.equal(parseDnsConfig({hostname:'a.com', dnsResolver:'[::1]'})?.server, '::1')
})

test('records match every expected value, whole record or a field', () => {
  assert.equal(recordsMatch(['93.184.216.34', '1.2.3.4'], ['1.2.3.4']), true)
  assert.equal(recordsMatch(['93.184.216.34'], ['93.184.216.3']), false, 'no substring matches')
  assert.equal(recordsMatch(['10 mx.example.com'], ['mx.example.com.']), true)
  assert.equal(recordsMatch(['1.2.3.4'], ['1.2.3.4', '5.6.7.8']), false, 'all expected values must be present')
  assert.equal(dnsFailureCode(Object.assign(new Error(), {code:'ENOTFOUND'}), false), 'DNS_NO_RECORDS')
  assert.equal(dnsFailureCode(Object.assign(new Error(), {code:'ESERVFAIL'}), false), 'DNS_ERROR')
  assert.equal(dnsFailureCode(Object.assign(new Error(), {code:'ETIMEOUT'}), false), 'TIMEOUT')
  assert.equal(dnsFailureCode(new Error(), true), 'TIMEOUT')
})

test('dns check against a local resolver', async () => {
  const dns = await startDnsServer({
    'app.test': {A:['10.0.0.5', '10.0.0.6'], TXT:['v=spf1 -all'], MX:[[10, 'mail.app.test']]},
    'fail.app.test': {}, 'silent.app.test': {},
  })
  const check = (extra: Record<string, unknown>) => checkDnsRecords({hostname:'app.test', dnsResolver:'127.0.0.1', port:dns.port, timeout:3, ...extra}, Date.now())
  try {
    assert.equal((await check({})).code, 'CHECK_OK')
    assert.equal((await check({expectedValue:'10.0.0.6'})).code, 'CHECK_OK')
    assert.equal((await check({expectedValue:'10.0.0.7'})).code, 'DNS_MISMATCH')
    assert.equal((await check({dnsRecordType:'TXT', expectedValue:'v=spf1 -all'})).code, 'CHECK_OK')
    assert.equal((await check({dnsRecordType:'MX', expectedValue:'mail.app.test'})).code, 'CHECK_OK')
    assert.equal((await check({hostname:'nx.app.test'})).code, 'DNS_NO_RECORDS')
    assert.equal((await check({dnsRecordType:'AAAA'})).code, 'DNS_NO_RECORDS')
    assert.equal((await check({hostname:'fail.app.test'})).code, 'DNS_ERROR')
    const inverted = await check({hostname:'nx.app.test', upsideDown:true})
    assert.equal(inverted.status, 1)
    const exists = await check({upsideDown:true})
    assert.equal(exists.status, 0); assert.equal(exists.code, 'DNS_RESOLVED')
    const slowStart = Date.now()
    const slow = await check({hostname:'silent.app.test', timeout:0.5})
    assert.equal(slow.code, 'TIMEOUT'); assert.ok(Date.now() - slowStart < 3000)
    const controller = new AbortController(); setTimeout(() => controller.abort(), 100)
    const cancelled = await checkDnsRecords({hostname:'silent.app.test', dnsResolver:'127.0.0.1', port:dns.port, timeout:10}, Date.now(), controller.signal)
    assert.equal(cancelled.code, 'TIMEOUT')
    for (const server of ['169.254.169.254', '0.0.0.0']) assert.equal((await check({dnsResolver:server})).code, 'DESTINATION_DENIED')
    assert.equal((await check({dnsResolver:'127.0.0.1', strictPrivate:true})).code, 'DESTINATION_DENIED')
    assert.equal((await check({dnsRecordType:'ANY'})).code, 'CONFIG_ERROR')
  } finally { await dns.close() }
})

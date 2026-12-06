import {test} from 'node:test'
import assert from 'node:assert/strict'
import {monitorTarget} from '../utils/monitor-target'

test('monitor target labels per type', () => {
  assert.deepEqual(monitorTarget({type:'http', url:'https://a.example/x'}), {text:'https://a.example/x', href:'https://a.example/x'})
  assert.deepEqual(monitorTarget({type:'http', url:'javascript:alert(1)'}), {text:'javascript:alert(1)', href:null}, 'only http(s) is linked')
  assert.equal(monitorTarget({type:'tcp', hostname:'db.internal', port:5432})?.text, 'db.internal:5432')
  assert.equal(monitorTarget({type:'tcp', hostname:'::1', port:22})?.text, '[::1]:22')
  assert.equal(monitorTarget({type:'dns', hostname:'example.com', port:53, dnsRecordType:'mx'})?.text, 'example.com (MX)')
  assert.equal(monitorTarget({type:'dns', hostname:'example.com', port:5353, dnsRecordType:'A', dnsResolver:'1.1.1.1'})?.text, 'example.com (A) @ 1.1.1.1:5353')
  assert.equal(monitorTarget({type:'dns', hostname:'example.com', port:53, dnsResolver:'2606:4700::1111'})?.text, 'example.com (A) @ [2606:4700::1111]')
  assert.equal(monitorTarget({type:'push'}), null)
})

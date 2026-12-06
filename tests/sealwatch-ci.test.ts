import {test} from 'node:test'
import assert from 'node:assert/strict'
import {run, parseArgs, formatResults} from '../scripts/sealwatch-ci.mjs'

const env = {SEALWATCH_API_KEY:'uk_test', SEALWATCH_URL:'https://watch.example'}
const reply = (status: number, body: unknown) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), {status})
const capture = () => { const lines: string[] = []; return {lines, write:(line: string) => lines.push(line)} }
const gate = (passed: boolean) => ({passed, failed:passed ? 0 : 1, durationMs:4200, results:[
  {id:1, name:'Web', outcome:'up', status:1, checkCode:'OK', checkedAt:null, passed:true},
  ...(passed ? [] : [{id:22, name:'Checkout API', outcome:'down', status:0, checkCode:'HTTP_STATUS', checkedAt:null, passed:false}]),
]})

test('cli validates arguments before calling the API', () => {
  assert.throws(() => parseArgs(['--tag', 'x'], {}), /SEALWATCH_URL|--url/)
  assert.throws(() => parseArgs(['--tag', 'x'], {SEALWATCH_URL:'https://a'}), /SEALWATCH_API_KEY/)
  assert.throws(() => parseArgs([], env), /either --tag or --monitor/)
  assert.throws(() => parseArgs(['--tag', 'x', '--monitor', '1'], env), /either/)
  assert.throws(() => parseArgs(['--monitor', 'abc'], env), /positive integer/)
  assert.throws(() => parseArgs(['--tag', 'x', '--timeout', '500'], env), /1-120/)
  assert.throws(() => parseArgs(['--tag'], env), /needs a value/)
  assert.throws(() => parseArgs(['--bogus'], env), /Unknown option/)
  assert.deepEqual(parseArgs(['--monitor', '1,2', '--monitor', '3'], env).monitors, [1, 2, 3])
})

test('cli exits 0 on pass, 1 on fail, 2 on errors', async () => {
  let sent: any
  const ok = capture()
  assert.equal(await run(['--tag', 'release', '--timeout', '30'], {env, out:ok.write, err:ok.write, fetchImpl:async (url: string, init: any) => {
    sent = {url, init}; return new Response(JSON.stringify(gate(true)))
  }}), 0)
  assert.equal(sent.url, 'https://watch.example/api/v1/ci/gate')
  assert.equal(sent.init.headers['x-api-key'], 'uk_test')
  assert.deepEqual(JSON.parse(sent.init.body), {tag:'release', timeoutSeconds:30})
  assert.match(ok.lines.join('\n'), /Gate passed: 1 monitor\(s\) up \(4\.2s\)/)

  const bad = capture()
  assert.equal(await run(['--monitor', '1', '--monitor', '22'], {env, out:bad.write, err:bad.write, fetchImpl:reply(200, gate(false))}), 1)
  const table = bad.lines.join('\n')
  assert.match(table, /^RESULT\s+ID\s+MONITOR\s+OUTCOME\s+CHECK CODE$/m)
  assert.match(table, /^FAIL\s+22\s+Checkout API\s+down\s+HTTP_STATUS$/m)
  assert.match(table, /Gate failed: 1 of 2/)

  const forbidden = capture()
  assert.equal(await run(['--tag', 'x'], {env, out:forbidden.write, err:forbidden.write, fetchImpl:reply(403, {message:'Insufficient workspace permission'})}), 2)
  assert.match(forbidden.lines.join(''), /403: Insufficient workspace permission/)
  assert.equal(await run(['--tag', 'x'], {env, out:() => {}, err:() => {}, fetchImpl:reply(502, '<html>bad gateway</html>')}), 2)
  assert.equal(await run(['--tag', 'x'], {env, out:() => {}, err:() => {}, fetchImpl:async () => { throw new Error('ECONNREFUSED') }}), 2)
  assert.equal(await run([], {env, out:() => {}, err:() => {}, fetchImpl:reply(200, gate(true))}), 2, 'usage errors')
  assert.equal(formatResults({passed:true, failed:0, durationMs:0, results:[]}).split('\n')[0], 'RESULT  ID  MONITOR  OUTCOME  CHECK CODE')
})

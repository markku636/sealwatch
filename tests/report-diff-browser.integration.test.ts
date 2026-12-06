import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {base,user,workspace,cleanup,request,data,prisma,type Identity,type Scope} from './helpers/http'

// P8-C9：監控詳情的報告歷史顯示「與上一份比較」——健檢的改善／退步、安全掃描的新增／修好／嚴重度變化。
test('monitor report history shows what changed since the previous report', {timeout:120000}, async () => {
  let identity: Identity | undefined, scope: Scope | undefined
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    identity = await user('report-diff-ui')
    scope = await workspace(identity, 'Report diff UI')
    const audit = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Audit target',type:'site-audit',active:false}))
    const security = await data(await request('/api/v1/monitors', 'POST', identity, scope, {name:'Security target',type:'security-scan',active:false}))
    const insightIssue = (id: string, title: string, severity: string, category: string) => ({id, title, severity, category, fix:'Add one <h1> that states the main topic of the page.'})
    const insights = (seo: number, issues: any[]) => ({categories:{performance:{score:90,errors:0,warnings:0,notices:0}, seo:{score:seo,errors:0,warnings:0,notices:0}, security:{score:80,errors:0,warnings:0,notices:0}, bestPractices:{score:100,errors:0,warnings:0,notices:0}}, issues})
    const auditReport = (tls: string, headers: string, score: number, extra: Record<string, unknown> = {}) => ({url:'https://a.example/', finalUrl:'https://a.example/', checkedAt:new Date().toISOString(), durationMs:100, score, grade:'B',
      checks:[{id:'tls',label:'TLS certificate',status:tls,summary:''},{id:'headers',label:'Security headers',status:headers,summary:''}], ...extra})
    const finding = (rule: string, title: string, severity: string) => ({key:rule, rule, title, severity, category:'headers', detail:'', recommendation:'', location:{url:'https://a.example/'}, evidence:{}, cwe:[], refs:[], tags:[]})
    const securityReport = (findings: any[], score: number) => ({url:'https://a.example/', finalUrl:'https://a.example/', host:'a.example', profile:'passive', checkedAt:new Date().toISOString(), durationMs:100,
      score, grade:'C', riskLevel:'high', findings, fingerprint:{status:200,title:null,server:null,technologies:[],finalUrl:'https://a.example/',redirects:0}, warnings:[], limits:{maxProbes:6,probesUsed:0,maxFindings:100}})
    const older = new Date(Date.now() - 3600_000), newer = new Date()
    await prisma.visualCheckArtifact.createMany({data:[
      {monitorId:audit.data.id, viewportLabel:'audit-report', checkedAt:older, status:1, metrics:auditReport('fail','pass',60,{insights:insights(60,[insightIssue('h1-missing','The page has no H1 heading','warning','seo')])})},
      {monitorId:audit.data.id, viewportLabel:'audit-report', checkedAt:newer, status:1, metrics:auditReport('pass','warn',75,{insights:insights(85,[insightIssue('noindex','The page asks search engines not to index it','error','seo')])})},
      {monitorId:security.data.id, viewportLabel:'security-report', checkedAt:older, status:1, metrics:securityReport([finding('headers.hsts.missing','HSTS missing','medium'), finding('cookies.secure','Cookie not Secure','high')],70)},
      {monitorId:security.data.id, viewportLabel:'security-report', checkedAt:newer, status:1, metrics:securityReport([finding('cookies.secure','Cookie not Secure','critical'), finding('vuln.jquery','Old jQuery','high')],60)},
    ]})

    const context = await browser.newContext({viewport:{width:1280,height:900}})
    await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return {name:part.slice(0,i),value:part.slice(i+1),url:base} }),
      {name:'workspace_id',value:String(scope.workspaceId),url:base},
      {name:'environment_id',value:String(scope.environmentId),url:base},
    ])
    await context.route('**/*', route => ['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
    const page = await context.newPage(), errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))

    await page.goto(`${base}/monitors/${audit.data.id}`, {waitUntil:'networkidle'})
    const auditDiff = page.getByTestId('audit-report-diff').first()
    await auditDiff.waitFor()
    const auditText = await auditDiff.innerText()
    // 分類問題清單的差異（新出現／已解決／分數升降）
    const insightDiff = page.getByTestId('audit-insight-diff')
    assert.equal(await insightDiff.count(), 1)
    const insightText = await insightDiff.innerText()
    assert.match(insightText, /SEO 60 → 85/)
    assert.match(insightText, /New issues: The page asks search engines not to index it/)
    assert.match(insightText, /Resolved: The page has no H1 heading/)
    assert.equal(await page.getByTestId('audit-insights').count(), 2, 'both reports show category cards')
    assert.equal(await page.getByTestId('insight-issues').count(), 1, 'only the latest report lists issues')
    assert.match(auditText, /Got worse: Security headers \(pass → warn\)/)
    assert.match(auditText, /Improved: TLS certificate \(fail → pass\)/)
    assert.equal(await page.getByTestId('audit-report-diff').count(), 1, 'the oldest report has nothing to compare against')

    await page.goto(`${base}/monitors/${security.data.id}`, {waitUntil:'networkidle'})
    const securityDiff = page.getByTestId('security-report-diff').first()
    await securityDiff.waitFor()
    const securityText = await securityDiff.innerText()
    assert.match(securityText, /1 new: \[high\] Old jQuery/)
    assert.match(securityText, /More severe: Cookie not Secure \(high → critical\)/)
    assert.match(securityText, /1 fixed: \[medium\] HSTS missing/)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (identity && scope) await cleanup([identity], [scope])
  }
})

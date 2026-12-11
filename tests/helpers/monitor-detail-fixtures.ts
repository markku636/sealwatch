// 監控內頁版面測試的資料：有心跳的 http 監控、有健檢＋安全報告的網站安全健檢、剛建好還沒有報告的網站安全健檢。
// 只寫測試資料庫（整合 harness 每次建立的隔離 DB），截圖前後對照與常駐版面測試共用。
import type { Browser, BrowserContext } from 'playwright'
import { base, request, data, prisma, type Identity, type Scope } from './http'

export interface DetailFixtures { http: number; wsa: number; wsaEmpty: number }

export async function seedDetailMonitors(identity: Identity, scope: Scope): Promise<DetailFixtures> {
  // interval 長：新監控的首次排程檢查會錯開，畫面只看到這裡塞的心跳
  const http = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {
    name: 'Checkout API · production', type: 'http', url: 'https://shop.example.com/api/health', active: true, interval: 3600,
  }))).data.id as number
  const now = Date.now()
  const beats = Array.from({ length: 48 }, (_, i) => {
    const down = i === 30 || i === 31
    return {
      monitorId: http, status: down ? 0 : 1, time: new Date(now - (i + 1) * 1800_000), coverageSeconds: 1800,
      ping: down ? null : 90 + ((i * 37) % 120), msg: down ? 'connect ECONNREFUSED' : 'OK', checkCode: down ? 'CONNECTION_REFUSED' : 'OK', important: i === 29 || i === 31,
    }
  })
  await prisma.heartbeat.createMany({ data: beats })
  await prisma.monitorState.create({ data: { monitorId: http, workspaceId: scope.workspaceId, environmentId: scope.environmentId, status: 1, ping: beats[0]!.ping!, checkCode: 'OK', checkedAt: beats[0]!.time, statusChangedAt: beats[29]!.time } })

  const wsa = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {
    name: 'Company website', type: 'website-security-audit', url: 'https://www.example.com/', active: true, interval: 86400,
    body: JSON.stringify({ url: 'https://www.example.com/', audit: { minScore: 70 }, security: { minScore: 60, failOn: 'high' } }),
  }))).data.id as number
  const insights = (seo: number, issues: any[]) => ({ categories: { performance: { score: 88, errors: 0, warnings: 1, notices: 0 }, seo: { score: seo, errors: 0, warnings: 0, notices: 0 }, security: { score: 72, errors: 0, warnings: 1, notices: 0 }, bestPractices: { score: 95, errors: 0, warnings: 0, notices: 0 } }, issues })
  const auditReport = (score: number, grade: string, headers: string, extra: Record<string, unknown> = {}) => ({ url: 'https://www.example.com/', finalUrl: 'https://www.example.com/', checkedAt: new Date().toISOString(), durationMs: 900, score, grade,
    checks: [{ id: 'tls', label: 'TLS certificate', status: 'pass', summary: '' }, { id: 'headers', label: 'Security headers', status: headers, summary: '' }, { id: 'dns', label: 'DNS', status: 'pass', summary: '' }], ...extra })
  const finding = (rule: string, title: string, severity: string) => ({ key: `${rule}|https://www.example.com/|`, rule, title, severity, category: 'headers', detail: `${title}.`, recommendation: 'Set the header at the web server.', location: { url: 'https://www.example.com/' }, evidence: {}, cwe: ['CWE-693'], refs: [], tags: [] })
  const securityReport = (findings: any[], score: number, grade: string, riskLevel: string) => ({ url: 'https://www.example.com/', finalUrl: 'https://www.example.com/', host: 'www.example.com', profile: 'passive', checkedAt: new Date().toISOString(), durationMs: 1200,
    score, grade, riskLevel, findings, fingerprint: { status: 200, title: null, server: null, technologies: [], finalUrl: 'https://www.example.com/', redirects: 0 }, warnings: [], limits: { maxProbes: 6, probesUsed: 0, maxFindings: 100 } })
  const older = new Date(now - 86400_000), newer = new Date(now - 600_000)
  await prisma.visualCheckArtifact.createMany({ data: [
    { monitorId: wsa, viewportLabel: 'audit-report', checkedAt: older, status: 1, metrics: auditReport(78, 'C', 'fail', { insights: insights(70, [{ id: 'h1-missing', title: 'The page has no H1 heading', severity: 'warning', category: 'seo', fix: 'Add one <h1>.' }]) }) },
    { monitorId: wsa, viewportLabel: 'audit-report', checkedAt: newer, status: 1, metrics: auditReport(84, 'B', 'warn', { insights: insights(90, [{ id: 'meta-description', title: 'The page has no meta description', severity: 'notice', category: 'seo', fix: 'Add a meta description.' }]) }) },
    { monitorId: wsa, viewportLabel: 'security-report', checkedAt: older, status: 1, metrics: securityReport([finding('headers.csp.missing', 'Content-Security-Policy is missing', 'medium')], 76, 'C', 'medium') },
    { monitorId: wsa, viewportLabel: 'security-report', checkedAt: newer, status: 1, metrics: securityReport([finding('headers.csp.missing', 'Content-Security-Policy is missing', 'medium'), finding('cookies.attributes', 'Session cookie without Secure', 'high'), finding('headers.hsts.short', 'HSTS max-age is short', 'low')], 64, 'C', 'high') },
  ] })
  await prisma.heartbeat.createMany({ data: [
    { monitorId: wsa, status: 1, time: older, coverageSeconds: 7200, ping: 76, msg: 'Audit 78/100 (C) | Scan 76/100 (C)', checkCode: 'WSA_OK' },
    { monitorId: wsa, status: 1, time: newer, coverageSeconds: 7200, ping: 64, msg: 'Audit 84/100 (B) | Scan 64/100 (C)', checkCode: 'WSA_OK' },
  ] })
  await prisma.monitorState.create({ data: { monitorId: wsa, workspaceId: scope.workspaceId, environmentId: scope.environmentId, status: 1, ping: 64, checkCode: 'WSA_OK', checkedAt: newer, statusChangedAt: older } })

  const wsaEmpty = (await data(await request('/api/v1/monitors', 'POST', identity, scope, {
    name: 'New marketing site', type: 'website-security-audit', url: 'https://new.example.com/', active: true, interval: 86400,
    body: JSON.stringify({ url: 'https://new.example.com/', audit: { minScore: 70 }, security: { minScore: 60 } }),
  }))).data.id as number
  // 排程時間推到之後：截圖期間 worker 不會真的去連這些假網址、多出一筆失敗心跳
  await prisma.monitor.updateMany({ where: { id: { in: [http, wsa, wsaEmpty] } }, data: { nextCheckAt: new Date(now + 6 * 3600_000) } })
  return { http, wsa, wsaEmpty }
}

export async function loginContext(browser: Browser, identity: Identity, scope: Scope, width: number, height = 900): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: { width, height } })
  await context.addCookies([...identity.cookie.split('; ').map(part => { const i = part.indexOf('='); return { name: part.slice(0, i), value: part.slice(i + 1), url: base } }),
    { name: 'workspace_id', value: String(scope.workspaceId), url: base }, { name: 'environment_id', value: String(scope.environmentId), url: base }])
  await context.route('**/*', route => ['localhost', '127.0.0.1'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort())
  return context
}

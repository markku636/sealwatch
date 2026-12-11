import {databaseNow,initialMonitorSchedule} from './monitor-mutation'
import { reserveMonitorId, monitorDbInput, hydrateMonitor } from './monitor-secrets'
import { z } from 'zod'
import { prisma } from './prisma'
import { requireWorkspace } from './workspace'
import { createMonitorSchema } from './monitor-input'
import { toWebsiteSecurityAudit } from '../services/monitor/checkers/website-security-audit-checker'
import { stopMonitorJob } from '../services/monitor/scheduler'
import { redactBrunoSource } from '../services/bruno/redact'
import { BRUNO_SUITE_TYPE, buildBrunoSuiteBody, parseBrunoSuiteConfig } from '../../shared/bruno-suite-monitor'

function safeURL(value: string | null) {
  if (!value) return value
  try { const url = new URL(value); url.username = ''; url.password = ''; for (const key of url.searchParams.keys()) url.searchParams.set(key, '{{redacted}}'); return url.toString() }
  catch { return value.includes('{{') ? value : '' }
}
/** url 是加密欄位（存在 requestSecrets）：解開後再交給 safeURL 去掉帳密與查詢值；解不開就當沒有 */
function sealedUrl(monitor: any): string | null {
  try { return hydrateMonitor(monitor).url ?? null } catch { return null }
}

/**
 * bruno-suite 監控的 collection（計劃書 20261212-0010 P3、§7 Q4）：跟單一 .bru 監控下載同一套去敏感——
 * 請求裡的字面值（網址、標頭、body、認證、斷言值）都換成 {{佔位變數}}，不含套件 secrets 與執行報告。
 * 每個 collection 的形狀就是匯入對話框「匯入 JSON」吃的 {name, collectionId, files}，還原後可以直接貼回去。
 */
async function brunoSuiteCollections(monitors: any[]) {
  const ids = monitors.filter(m => m.type === BRUNO_SUITE_TYPE).map(m => m.id)
  if (!ids.length) return new Map<number, any>()
  const suites = await prisma.brunoTestSuite.findMany({ where: { monitorId: { in: ids } }, orderBy: [{ monitorId: 'asc' }, { position: 'asc' }, { id: 'asc' }],
    select: { monitorId: true, name: true, collectionId: true, definition: true } })
  const byMonitor = new Map<number, any[]>()
  for (const suite of suites) {
    const definition: any = suite.definition || {}
    const secretNames: string[] = []
    const files = (Array.isArray(definition.steps) ? definition.steps : []).map((step: any, index: number) => {
      const content = typeof step.source === 'string' ? redactBrunoSource(step.source, (_value, field) => {
        let name = `step_${index + 1}_${field}`, suffix = 2
        while (secretNames.includes(name)) name = `step_${index + 1}_${field}_${suffix++}`
        secretNames.push(name)
        return `{{${name}}}`
      }) : null
      return { path: String(step.path || `step-${index + 1}.bru`), content: content ?? '' }
    })
    const list = byMonitor.get(suite.monitorId!) || []
    list.push({ name: suite.name, collectionId: suite.collectionId, failFast: definition.failFast !== false, timeoutSec: Number(definition.timeoutSec) || 180,
      placeholders: secretNames, files })
    byMonitor.set(suite.monitorId!, list)
  }
  return byMonitor
}
function brunoSuiteOnFailure(monitor: any): 'continue' | 'stop' {
  let body: unknown = null
  try { body = hydrateMonitor(monitor).body ?? null } catch { body = null }
  const parsed = parseBrunoSuiteConfig(body, { allowEmpty: true })
  return parsed.ok ? parsed.config.onFailure : 'continue'
}

export const exportBackup = defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'owner'), where = { workspaceId: scope.workspaceId }
  const [monitors, tags, notifications, proxies, dockerHosts, statusPages, maintenances] = await Promise.all([
    prisma.monitor.findMany({ where: { ...where, environmentId: scope.environmentId }, include: { tags: true, monitorNotifications: true }, take: 4000 }),
    prisma.tag.findMany({ where, take: 500 }), prisma.notification.findMany({ where, take: 500 }),
    prisma.proxy.findMany({ where, take: 200 }), prisma.dockerHost.findMany({ where, take: 200 }),
    prisma.statusPage.findMany({ where, include: { groups: { include: { monitors: true } } }, take: 100 }),
    prisma.maintenance.findMany({ where, include: { monitors: true, statusPages: true }, take: 500 }),
  ])
  const collections = await brunoSuiteCollections(monitors)
  return { version: '1.1', exportedAt: new Date().toISOString(), redacted: true,
    notice: 'Secrets, headers, bodies and URL query values are omitted. Bruno suite collections are included with every request value replaced by a {{placeholder}}. Restores create paused monitors; configure secrets before activation.', data: {
      monitors: monitors.map(m => ({ id: m.id, name: m.name, type: m.type, description: m.description, url: safeURL(sealedUrl(m)), hostname: m.hostname,
        port: m.port, interval: m.interval, timeout: m.timeout, retryInterval: m.retryInterval, maxretries: m.maxretries, method: m.method,
        assertions: m.assertions, visualConfig: m.visualConfig, jsonPath: m.jsonPath, expectedValue: m.expectedValue, keyword: m.keyword, acceptedStatuscodes: m.acceptedStatuscodes, active: false, ignoreTls: m.ignoreTls, upsideDown: m.upsideDown, tagIds: m.tags.map(x => x.tagId), notificationIds: m.monitorNotifications.map(x => x.notificationId),
        ...(m.type === BRUNO_SUITE_TYPE ? { brunoSuite: { onFailure: brunoSuiteOnFailure(m), collections: collections.get(m.id) || [] } } : {}) })),
      tags: tags.map(t => ({ id: t.id, name: t.name, color: t.color })),
      notifications: notifications.map(n => ({ id: n.id, name: n.name, type: n.type, active: false, isDefault: n.isDefault, config: {} })),
      proxies: proxies.map(p => ({ id: p.id, protocol: p.protocol, host: '', port: p.port, active: false, auth: false })),
      dockerHosts: dockerHosts.map(d => ({ id: d.id, name: d.name, dockerType: d.dockerType, active: false })),
      statusPages: statusPages.map(s => ({ id: s.id, slug: s.slug, title: s.title, description: s.description, published: false,
        groups: s.groups.map(g => ({ name: g.name, weight: g.weight, monitorIds: g.monitors.map(m => m.monitorId) })) })),
      maintenances: maintenances.map(m => ({ id: m.id, title: m.title, description: m.description, strategy: m.strategy, active: false,
        monitorIds: m.monitors.map(x => x.monitorId), statusPageIds: m.statusPages.map(x => x.statusPageId) })),
    } }
})
const objects = (limit: number) => z.array(z.record(z.string(), z.unknown())).max(limit).optional()
const schema = z.object({ data: z.object({ version: z.string().optional(), data: z.object({ monitors: objects(4000), tags: objects(500),
  notifications: objects(500), proxies: objects(200), dockerHosts: objects(200), statusPages: objects(100), maintenances: objects(500) }) }),
  options: z.object({ overwrite: z.boolean().default(false), importMonitors: z.boolean().default(true), importNotifications: z.boolean().default(true),
    importProxies: z.boolean().default(true), importDockerHosts: z.boolean().default(true), importStatusPages: z.boolean().default(true), importMaintenances: z.boolean().default(true) }).prefault({}) })
const text = (x: unknown, fallback = '') => typeof x === 'string' ? x.slice(0, 10000) : fallback
export const importBackup = defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'owner')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, message: parsed.error.issues[0]?.message })
  const { data: { data }, options } = parsed.data
  if (options.overwrite) throw createError({ statusCode: 409, message: 'Restore creates new paused resources. Overwrite is not supported; use individual edits.' })
  const results: Record<string, { imported: number; skipped: number }> = {}
  const monitorIds: number[] = []
  await prisma.$transaction(async tx => {
    const maps: Record<string, Map<unknown, number>> = Object.fromEntries(['tags','notifications','proxies','dockerHosts','monitors','statusPages'].map(key => [key, new Map()]))
    const create = async (kind: keyof typeof data, model: string, records: any[] | undefined, fields: (row: any) => any) => {
      results[kind] = { imported: 0, skipped: 0 }
      for (const row of records || []) {
        const resource = await (tx as any)[model].create({ data: { ...fields(row), userId: scope.user.id, workspaceId: scope.workspaceId } })
        maps[kind]?.set(row.id, resource.id); results[kind]!.imported++
      }
    }
    await create('tags','tag',data.tags, r => ({ name: text(r.name), color: text(r.color, '#999999') }))
    if (options.importNotifications) await create('notifications','notification',data.notifications, r => ({ name: text(r.name), type: text(r.type), config: {}, active: false }))
    if (options.importProxies) await create('proxies','proxy',data.proxies, r => ({ protocol: text(r.protocol, 'http'), host: '', port: Number(r.port) || 80, active: false }))
    if (options.importDockerHosts) await create('dockerHosts','dockerHost',data.dockerHosts, r => ({ name: text(r.name), dockerType: text(r.dockerType, 'tcp'), active: false }))
    const mapped = (kind: string, ids: unknown) => {
      if (ids === undefined) return []
      if (!Array.isArray(ids) || ids.length > 4000) throw createError({ statusCode: 400, message: 'Invalid backup relation IDs' })
      return [...new Set(ids.map(id => { const mapped = maps[kind]?.get(id); if (!mapped) throw createError({ statusCode: 400, message: 'Backup refers to an unimported resource' }); return mapped }))]
    }
    if (options.importMonitors) {
      results.monitors = { imported: 0, skipped: 0 }
      for (const row of data.monitors || []) {
        // bruno-suite：還原成暫停、沒有 collection 的監控（collection 要從備份裡的 brunoSuite.collections 重新匯入，佔位變數補值後才能跑）
        const brunoSuite = row.type === BRUNO_SUITE_TYPE ? (row.brunoSuite && typeof row.brunoSuite === 'object' ? row.brunoSuite as any : {}) : null
        if (brunoSuite) { results.brunoCollections ||= { imported: 0, skipped: 0 }; results.brunoCollections.skipped += Array.isArray(brunoSuite.collections) ? Math.min(brunoSuite.collections.length, 5) : 0 }
        const input = createMonitorSchema.safeParse({ ...row, brunoSuite: undefined, active: false, tags: undefined, notifications: undefined, proxyId: undefined, parent: undefined, remoteBrowserId: undefined,
          ...(brunoSuite ? { body: buildBrunoSuiteBody({ suiteIds: [], onFailure: brunoSuite.onFailure === 'stop' ? 'stop' : 'continue' }) } : {}) })
        if (!input.success) throw createError({ statusCode: 400, message: 'Invalid monitor configuration in backup' })
        const { tags, notifications, clearSecrets, ...fields } = toWebsiteSecurityAudit(input.data)
        const id=await reserveMonitorId(tx)
        const record:any={...fields,...initialMonitorSchedule(id,fields.interval,await databaseNow(tx)),id,workspaceId:scope.workspaceId,environmentId:scope.environmentId,userId:scope.user.id}
        for(const key of ['assertions','acceptedStatuscodes','tlsExpiryDays'])if(record[key]===null)delete record[key]
        const monitor=await tx.monitor.create({data:monitorDbInput(record)})
        maps.monitors!.set(row.id, monitor.id); monitorIds.push(monitor.id)
        for (const tagId of mapped('tags', row.tagIds)) await tx.monitorTag.create({ data: { monitorId: monitor.id, tagId } })
        for (const notificationId of mapped('notifications', row.notificationIds)) await tx.monitorNotification.create({ data: { monitorId: monitor.id, notificationId } })
        results.monitors.imported++
      }
    }
    if (options.importStatusPages) {
      results.statusPages = { imported: 0, skipped: 0 }
      for (const row of data.statusPages || []) {
        const slug = text(row.slug)
        if (!/^[a-z0-9-]{1,100}$/.test(slug)) throw createError({ statusCode: 400, message: 'Invalid status page slug' })
        const page = await tx.statusPage.create({ data: { slug: `${slug}-restored-${Date.now()}-${results.statusPages.imported}`, title: text(row.title), description: text(row.description), published: false, workspaceId: scope.workspaceId, userId: scope.user.id } })
        maps.statusPages!.set(row.id, page.id)
        if (Array.isArray(row.groups)) for (const group of row.groups.slice(0, 100) as any[]) {
          const saved = await tx.statusPageGroup.create({ data: { statusPageId: page.id, name: text(group.name), weight: Number(group.weight) || 1 } })
          for (const monitorId of mapped('monitors', group.monitorIds)) await tx.statusPageMonitor.create({ data: { groupId: saved.id, monitorId } })
        }
        results.statusPages.imported++
      }
    }
    if (options.importMaintenances) await create('maintenances','maintenance',data.maintenances, r => ({ title: text(r.title), description: text(r.description), strategy: 'manual', active: false }))
  }, { timeout: 120000, maxWait: 10000 })
  monitorIds.forEach(stopMonitorJob)
  return { ok: true, results, notice: results.brunoCollections?.skipped
    ? 'Resources restored paused. Reconfigure omitted credentials before activation. Bruno suite monitors were restored without collections: import each collection from the backup file in the monitor form, then fill in its placeholders.'
    : 'Resources restored paused. Reconfigure omitted credentials before activation.' }
})

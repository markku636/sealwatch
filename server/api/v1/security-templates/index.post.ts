import { z } from 'zod'
import { compileTemplate, TemplateError, TEMPLATE_MAX_SOURCE } from '../../../services/security-scan/templates'
import { STARTER_TEMPLATES } from '../../../services/security-scan/starter-templates'

// S6：匯入（或以同 id 更新）一個模板；不在安全子集裡的功能直接 400，訊息說明哪裡不支援。
// body 為 { starter: true } 時一鍵加入內建入門模板（同 id 已存在就更新內容、保留啟用狀態）。
// 入門模板併在這支路由，而不是另開 /starter：多一支路由會讓 Nitro typed routes 的型別推導超過 TS 深度上限（TS2589）。
const bodySchema = z.union([
  z.object({ source: z.string().min(1).max(TEMPLATE_MAX_SOURCE) }).strict(),
  z.object({ starter: z.literal(true) }).strict(),
])
const MAX_TEMPLATES = 200

export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, message: 'Template source is required (max 20 KB)' })
  if ('starter' in parsed.data) return addStarter(scope.workspaceId)

  const source = parsed.data.source
  let compiled
  try { compiled = compileTemplate(source) } catch (error) {
    if (error instanceof TemplateError) throw createError({ statusCode: 400, message: error.message })
    throw error
  }
  const count = await prisma.securityTemplate.count({ where: { workspaceId: scope.workspaceId, NOT: { key: compiled.id } } })
  if (count >= MAX_TEMPLATES) throw createError({ statusCode: 409, message: 'A workspace can keep at most 200 templates' })
  const data = { name: compiled.name, severity: compiled.severity, source, compiled: compiled as any }
  const row = await prisma.securityTemplate.upsert({
    where: { workspaceId_key: { workspaceId: scope.workspaceId, key: compiled.id } },
    create: { workspaceId: scope.workspaceId, key: compiled.id, ...data }, update: data,
    select: { id: true, key: true, name: true, severity: true, active: true },
  })
  return { ok: true, data: row }
})

async function addStarter(workspaceId: number) {
  const compiledAll = STARTER_TEMPLATES.map(source => ({ source, compiled: compileTemplate(source) }))
  const keys = compiledAll.map(item => item.compiled.id)
  const existing = await prisma.securityTemplate.findMany({ where: { workspaceId, key: { in: keys } }, select: { id: true, key: true } })
  const existingByKey = new Map(existing.map(row => [row.key, row.id]))
  const others = await prisma.securityTemplate.count({ where: { workspaceId, key: { notIn: keys } } })
  const newCount = keys.filter(key => !existingByKey.has(key)).length
  if (others + existing.length + newCount > MAX_TEMPLATES) throw createError({ statusCode: 409, message: 'A workspace can keep at most 200 templates' })
  // 連點兩次時兩個請求可能同時新增：createMany＋skipDuplicates 讓重複的那筆被略過，不會 500 或只寫一半
  const created = await prisma.securityTemplate.createMany({
    data: compiledAll.filter(item => !existingByKey.has(item.compiled.id)).map(({ source, compiled }) => ({
      workspaceId, key: compiled.id, name: compiled.name, severity: compiled.severity, source, compiled: compiled as any,
    })),
    skipDuplicates: true,
  })
  for (const { source, compiled } of compiledAll) {
    const id = existingByKey.get(compiled.id)
    if (id) await prisma.securityTemplate.update({ where: { id }, data: { name: compiled.name, severity: compiled.severity, source, compiled: compiled as any } })
  }
  return { ok: true, data: { added: created.count, total: STARTER_TEMPLATES.length } }
}

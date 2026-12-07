import { z } from 'zod'
import { compileTemplate, TemplateError, TEMPLATE_MAX_SOURCE } from '../../../services/security-scan/templates'
import { STARTER_TEMPLATES } from '../../../services/security-scan/starter-templates'

// S6：匯入（或以同 id 更新）一個模板；不在安全子集裡的功能直接 400，訊息說明哪裡不支援。
// body 為 { starter: true } 時一鍵加入內建入門模板（同 id 已存在就更新內容、保留啟用狀態）。
// 入門模板併在這支路由，而不是另開 /starter：多一支路由會讓 Nitro typed routes 的型別推導超過 TS 深度上限（TS2589）。
// 一次可貼多個模板（以 --- 分隔，最多 20 個；每個仍受 20 KB 上限）
const MAX_DOCUMENTS = 20
const bodySchema = z.union([
  z.object({ source: z.string().min(1).max(TEMPLATE_MAX_SOURCE * 5) }).strict(),
  z.object({ starter: z.literal(true) }).strict(),
])
const MAX_TEMPLATES = 200

export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, message: 'Template source is required (max 20 KB)' })
  if ('starter' in parsed.data) return addStarter(scope.workspaceId)

  const documents = splitDocuments(parsed.data.source)
  if (!documents.length) throw createError({ statusCode: 400, message: 'Template source is required (max 20 KB)' })
  if (documents.length > MAX_DOCUMENTS) throw createError({ statusCode: 400, message: `At most ${MAX_DOCUMENTS} templates can be imported at once` })
  const compiledAll = documents.map((source, index) => {
    try { return { source, compiled: compileTemplate(source) } } catch (error) {
      if (error instanceof TemplateError) throw createError({ statusCode: 400, message: documents.length > 1 ? `Template ${index + 1}: ${error.message}` : error.message })
      throw error
    }
  })
  const keys = compiledAll.map(item => item.compiled.id)
  if (new Set(keys).size !== keys.length) throw createError({ statusCode: 400, message: 'The same template id appears more than once' })
  const count = await prisma.securityTemplate.count({ where: { workspaceId: scope.workspaceId, NOT: { key: { in: keys } } } })
  if (count + keys.length > MAX_TEMPLATES) throw createError({ statusCode: 409, message: 'A workspace can keep at most 200 templates' })
  const rows = []
  for (const { source, compiled } of compiledAll) {
    const data = { name: compiled.name, severity: compiled.severity, source, compiled: compiled as any }
    rows.push(await prisma.securityTemplate.upsert({
      where: { workspaceId_key: { workspaceId: scope.workspaceId, key: compiled.id } },
      create: { workspaceId: scope.workspaceId, key: compiled.id, ...data }, update: data,
      select: { id: true, key: true, name: true, severity: true, active: true },
    }))
  }
  const row = rows[0]!
  if (rows.length > 1) return { ok: true, data: row, imported: rows.length, keys: rows.map(item => item.key) }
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

/** 以 YAML 文件分隔線（單獨一行的 ---）切開；空白文件略過。 */
function splitDocuments(source: string): string[] {
  return source.split(/^---[ \t]*$/m).map(part => part.trim()).filter(Boolean)
}

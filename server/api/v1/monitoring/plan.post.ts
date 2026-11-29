import { prisma } from '../../../utils/prisma'
import { requireWorkspace } from '../../../utils/workspace'
import {
  declarativeDocumentSchema,
  exportDeclarative,
  planDeclarative,
  findDuplicateNames,
  listUnmanaged,
  buildPlanDetails,
  documentIssues,
} from '../../../services/monitoring-as-code'

export default defineEventHandler(async event => {
  noStore(event)
  const scope = await requireWorkspace(event, 'editor')
  const parsed = declarativeDocumentSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    const detail = documentIssues(parsed.error)
    throw createError({ statusCode: 400, message: detail.message, data: { code: 'INVALID_DOCUMENT', issues: detail.issues } })
  }
  const duplicates = findDuplicateNames(parsed.data)
  if (duplicates.length) {
    throw createError({
      statusCode: 400,
      message: `Duplicate monitor names in document: ${duplicates.join(', ')}`,
      data: { code: 'DUPLICATE_NAMES', issues: duplicates.map(path => ({ path: `monitors.${path}`, message: 'Duplicate monitor name' })) },
    })
  }
  const current = await exportDeclarative(scope, prisma)
  const plan = planDeclarative(current, parsed.data)
  return {
    ok: true,
    data: {
      plan,
      current,
      desired: parsed.data,
      // 逐欄位 diff 與未宣告清單只供 preview 顯示；apply 永不刪除未宣告的 monitor。
      details: buildPlanDetails(current, parsed.data, plan),
      unmanaged: listUnmanaged(current, parsed.data),
    },
  }
})

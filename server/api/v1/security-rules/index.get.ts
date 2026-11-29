import { prisma } from '~/server/utils/prisma'
import catalog from '~/server/services/security-scan/catalog.json'
import catalogMeta from '~/server/services/security-scan/catalog-meta.json'

export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'viewer')
  const rows = await prisma.securityRule.findMany({
    where: { workspaceId: scope.workspaceId }, orderBy: { id: 'desc' }, take: 300,
  })
  return {
    ok: true,
    data: rows.map(row => ({ ...row,
      refs: Array.isArray(row.refs) ? row.refs : [], cwe: Array.isArray(row.cwe) ? row.cwe : [],
    })),
    catalog: {
      version: catalogMeta.version,
      sources: catalogMeta.sources,
      builtInCount: Array.isArray(catalog) ? catalog.length : 0,
      description: catalogMeta.description,
      lastSyncedAt: rows.reduce<string | null>((latest, row) => {
        const value = row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt)
        return !latest || value > latest ? value : latest
      }, null),
    },
  }
})

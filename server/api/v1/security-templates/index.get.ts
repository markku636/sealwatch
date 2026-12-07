// S6：工作區的 Nuclei 安全子集模板
export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'viewer')
  // ?include=source：匯出用（帶原始 YAML，可匯入到別的工作區）
  const includeSource = getQuery(event).include === 'source'
  const rows = await prisma.securityTemplate.findMany({ where: { workspaceId: scope.workspaceId }, orderBy: { id: 'asc' }, take: 200,
    select: { id: true, key: true, name: true, severity: true, active: true, compiled: true, updatedAt: true, source: includeSource } })
  return { ok: true, data: rows.map(row => {
    const compiled = row.compiled as any
    return { id: row.id, key: row.key, name: row.name, severity: row.severity, active: row.active, updatedAt: row.updatedAt,
      requests: (compiled?.requests || []).reduce((sum: number, request: any) => sum + (request.paths?.length || 0), 0), tags: compiled?.tags || [],
      ...(includeSource ? { source: row.source } : {}) }
  }) }
})

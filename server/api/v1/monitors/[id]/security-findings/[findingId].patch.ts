import { z } from 'zod'
import { FINDING_TRIAGE } from '../../../../../services/security-scan/finding-lifecycle'

// S2：人工分流一筆發現——接受風險／誤報（可設到期，最長一年），或改回未處理。
const bodySchema = z.object({
  triage: z.enum(FINDING_TRIAGE),
  note: z.string().trim().max(500).optional(),
  expiresAt: z.iso.datetime().nullable().optional(),
}).strict()
const MAX_TRIAGE_MS = 366 * 86_400_000

export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const id = Number(getRouterParam(event, 'id')), findingId = Number(getRouterParam(event, 'findingId'))
  if (!Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(findingId) || findingId <= 0) throw createError({ statusCode: 400, message: 'Invalid ID' })
  const parsed = bodySchema.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, message: parsed.error.issues[0]?.message || 'Invalid triage' })
  const body = parsed.data
  const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null
  if (expiresAt && (expiresAt.getTime() <= Date.now() || expiresAt.getTime() - Date.now() > MAX_TRIAGE_MS)) {
    throw createError({ statusCode: 400, message: 'Expiry must be in the future and within one year' })
  }
  if (body.triage !== 'open' && !body.note) throw createError({ statusCode: 400, message: 'A note is required when accepting a risk or marking a false positive' })
  const existing = await prisma.securityFindingState.findFirst({
    where: { id: findingId, monitorId: id, workspaceId: scope.workspaceId, environmentId: scope.environmentId }, select: { id: true },
  })
  if (!existing) throw createError({ statusCode: 404, message: 'Finding not found' })
  const row = await prisma.securityFindingState.update({
    where: { id: findingId },
    data: body.triage === 'open'
      ? { triage: 'open', triageNote: null, triagedBy: scope.user.id, triagedAt: new Date(), triageExpiresAt: null }
      : { triage: body.triage, triageNote: body.note, triagedBy: scope.user.id, triagedAt: new Date(), triageExpiresAt: expiresAt },
  })
  return { ok: true, data: { id: row.id, triage: row.triage, triageNote: row.triageNote, triageExpiresAt: row.triageExpiresAt } }
})

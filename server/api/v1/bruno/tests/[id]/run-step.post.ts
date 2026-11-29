import { runBrunoTestSuite } from '~/server/services/bruno/test-runner'
import { withTestRunCapacity } from '~/server/services/bruno/test-guard'

/** Re-runs one step in isolation; earlier steps' extracted variables stay empty. */
export default defineEventHandler(async event => {
  const scope = await requireWorkspace(event, 'editor')
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isSafeInteger(id) || id < 1) throw createError({ statusCode: 400, message: 'Invalid test suite id' })
  const body = await readBody(event).catch(() => ({}))
  const stepIndex = Number((body as any)?.stepIndex)
  if (!Number.isSafeInteger(stepIndex) || stepIndex < 0) throw createError({ statusCode: 400, message: 'Invalid step index' })
  return withTestRunCapacity(scope.user.id, () => runBrunoTestSuite(scope, id, { onlyStepIndex: stepIndex }))
})

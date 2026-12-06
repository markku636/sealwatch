// D7 CI/CD 部署閘門：立即重跑指定監控、等結果，回 {passed, results}。核心在 server/utils/ci-gate.ts。
import { requireWorkspace } from '../../../utils/workspace'
import { runCiGate } from '../../../utils/ci-gate'
import { parseCiGateRequest, type CiGateRequest } from '../../../../shared/ci-gate'

export default defineEventHandler(async (event) => {
  const scope = await requireWorkspace(event, 'editor')
  const parsed = parseCiGateRequest(await readBody(event).catch(() => null))
  if (!parsed.ok) throw createError({ statusCode: 400, message: (parsed as { error: string }).error })
  return runCiGate(scope, (parsed as { value: CiGateRequest }).value)
})

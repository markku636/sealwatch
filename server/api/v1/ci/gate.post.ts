// D7 CI/CD 部署閘門：立即重跑指定監控、等結果，回 {passed, results}。
// 與 check-now 同一機制（把 nextCheckAt 拉到現在讓 worker 撿走），不新增資料表；
// 以 monitor_states.revision 變大判斷「新結果」（不比時間：worker 與 API 可能在不同主機、時鐘有差）。
import { requireWorkspace } from '../../../utils/workspace'
import { supportedScheduledTypes } from '../../../services/monitor/runtime-config'
import {
  outcomeForStatus, parseCiGateRequest, resultPassed, summarizeGate, CI_GATE_MAX_MONITORS,
  type CiGateResult,
} from '../../../../shared/ci-gate'

const POLL_MS = 500

export default defineEventHandler(async (event) => {
  const scope = await requireWorkspace(event, 'editor')
  const parsed = parseCiGateRequest(await readBody(event).catch(() => null))
  if (!parsed.ok) throw createError({ statusCode: 400, message: (parsed as { error: string }).error })
  const { monitorIds, tag, timeoutSeconds, allowMaintenance } = (parsed as { value: import('../../../../shared/ci-gate').CiGateRequest }).value
  const where = { workspaceId: scope.workspaceId, environmentId: scope.environmentId }

  const monitors = await prisma.monitor.findMany({
    where: monitorIds ? { ...where, id: { in: monitorIds } } : { ...where, tags: { some: { tag: { name: tag, workspaceId: scope.workspaceId } } } },
    select: { id: true, name: true, type: true, active: true, leaseOwner: true, leaseUntil: true },
    orderBy: { id: 'asc' },
    take: CI_GATE_MAX_MONITORS + 1,
  })
  if (monitorIds && monitors.length !== monitorIds.length) throw createError({ statusCode: 404, message: 'Monitor not found' })
  if (!monitors.length) throw createError({ statusCode: 404, message: 'No monitors have this tag' })
  if (monitors.length > CI_GATE_MAX_MONITORS) throw createError({ statusCode: 400, message: `At most ${CI_GATE_MAX_MONITORS} monitors` })
  const unsupported = monitors.find(monitor => !supportedScheduledTypes.includes(monitor.type as any))
  if (unsupported) throw createError({ statusCode: 400, message: `Monitor ${unsupported.id} type is not scheduled in this deployment` })

  const startedAt = Date.now()
  const runnable = monitors.filter(monitor => monitor.active)
  const baseline = new Map((await prisma.monitorState.findMany({
    where: { ...where, monitorId: { in: runnable.map(monitor => monitor.id) } }, select: { monitorId: true, revision: true },
  })).map(state => [state.monitorId, state.revision]))
  // 正在跑的（有租約）不重排：它完成後也會寫出比 startedAt 新的狀態
  const toQueue = runnable.filter(monitor => !(monitor.leaseOwner && monitor.leaseUntil && monitor.leaseUntil.getTime() > startedAt)).map(monitor => monitor.id)
  if (toQueue.length) await prisma.monitor.updateMany({ where: { ...where, id: { in: toQueue } }, data: { nextCheckAt: new Date(startedAt - 1000) } })

  const deadline = Date.now() + timeoutSeconds * 1000
  const fresh = new Map<number, { status: number; checkCode: string; checkedAt: Date }>()
  const waiting = new Set(runnable.map(monitor => monitor.id))
  while (waiting.size && Date.now() < deadline) {
    const states = await prisma.monitorState.findMany({
      where: { ...where, monitorId: { in: [...waiting] } },
      select: { monitorId: true, status: true, checkCode: true, checkedAt: true, revision: true },
    })
    for (const state of states) {
      const previous = baseline.get(state.monitorId)
      if (previous !== undefined && state.revision <= previous) continue
      fresh.set(state.monitorId, state); waiting.delete(state.monitorId)
    }
    if (waiting.size) await new Promise(resolve => setTimeout(resolve, POLL_MS))
  }

  const results: CiGateResult[] = monitors.map((monitor) => {
    const state = fresh.get(monitor.id)
    const outcome = !monitor.active ? 'paused' : state ? outcomeForStatus(state.status) : 'timeout'
    return {
      id: monitor.id, name: monitor.name, outcome,
      status: state?.status ?? null, checkCode: state?.checkCode ?? null,
      checkedAt: state?.checkedAt.toISOString() ?? null,
      passed: resultPassed(outcome, allowMaintenance),
    }
  })
  const summary = summarizeGate(results)
  return { ...summary, durationMs: Date.now() - startedAt, results }
})

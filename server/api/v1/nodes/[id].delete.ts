import { prisma } from '../../../utils/prisma'
import { getCurrentNodeId } from '../../../utils/cluster-config'

export default defineEventHandler(async event => {
  // Require authentication
  await requireRequestSession(event)

  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, message: 'Node ID is required' })
  }

  const nodeId = parseInt(id)
  if (!Number.isSafeInteger(nodeId)) {
    throw createError({ statusCode: 400, message: 'Invalid node ID' })
  }

  const existingNode = await prisma.node.findUnique({ where: { id: nodeId } })
  if (!existingNode) {
    throw createError({ statusCode: 404, message: 'Node not found' })
  }

  // 刪掉目前 node 會讓這台檢查/派發服務失去自己的紀錄，明確擋下。
  if (existingNode.nodeId === getCurrentNodeId()) {
    throw createError({ statusCode: 400, message: 'Cannot delete the current node' })
  }

  await prisma.node.delete({ where: { id: nodeId } })
  return { ok: true, message: 'Node deleted successfully' }
})

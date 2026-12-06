// P3-D8：組合監控的子監控即時狀態（唯讀）。核心在 server/utils/composite-children.ts。
import { compositeChildren } from '../../../../utils/composite-children'

export default defineEventHandler(async event => {
  const scope = await requireRequestSession(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isSafeInteger(id) || id <= 0) throw createError({ statusCode: 400, message: 'Invalid monitor ID' })
  return compositeChildren(scope, id)
})

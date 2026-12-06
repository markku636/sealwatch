// 組合監控（P3-D8）建立／更新時的設定檢查：格式、子監控屬於同一 workspace、不能包含自己。
import { parseCompositeConfig } from '../../shared/composite-monitor'
import { assertWorkspaceIds } from './workspace'

export async function assertCompositeConfig(tx: any, body: unknown, workspaceId: number, selfId?: number): Promise<void> {
  const parsed = parseCompositeConfig(body)
  if (!parsed.ok) throw createError({ statusCode: 400, message: (parsed as { error: string }).error })
  const { config } = parsed as { config: { children: number[] } }
  if (selfId && config.children.includes(selfId)) throw createError({ statusCode: 400, message: 'A composite monitor cannot include itself' })
  await assertWorkspaceIds(tx, 'monitor', config.children, workspaceId)
}

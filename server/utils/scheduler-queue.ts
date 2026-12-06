// 排程佇列快照：/api/metrics（sealwatch_due_now 等）與 MCP get_autoscaling_status 共用同一份 SQL。
// due＝到期且沒有有效租約；條件與 worker 認領 SQL（server/services/monitor/leases.ts）、KEDA 查詢一致。
import { Prisma } from '@prisma/client'
import { SCHEDULED_MONITOR_TYPES } from '../../shared/monitor-types'

export interface SchedulerQueue { due: number; oldestDueSeconds: number; inflight: number }

export async function schedulerQueue(db: any, scope?: { workspaceId: number; environmentId: number }): Promise<SchedulerQueue> {
  const rows: any[] = await db.$queryRaw(Prisma.sql`SELECT count(*) FILTER(WHERE due)::int AS due,COALESCE(EXTRACT(EPOCH FROM (statement_timestamp()-min(next_check_at) FILTER(WHERE due)))::bigint,0)::bigint AS "oldestDue",count(*) FILTER(WHERE lease_until>statement_timestamp())::int AS leased FROM (SELECT next_check_at,lease_until,next_check_at<=statement_timestamp() AND (lease_until IS NULL OR lease_until<=statement_timestamp()) AS due FROM monitors WHERE active AND type IN (${Prisma.join([...SCHEDULED_MONITOR_TYPES])}) ${scope ? Prisma.sql`AND workspace_id=${scope.workspaceId} AND environment_id=${scope.environmentId}` : Prisma.empty}) q`)
  return { due: Number(rows[0]?.due || 0), oldestDueSeconds: Number(rows[0]?.oldestDue || 0), inflight: Number(rows[0]?.leased || 0) }
}

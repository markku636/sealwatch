import {Prisma} from '@prisma/client'
import {workerPrisma} from './worker-prisma'
import {monitorStatusSql} from './monitor-query'
/** Fixed-dimensional current-state metrics; no raw heartbeat scan, URL labels or N+1 queries. */
export async function exportMetrics(scope?:{workspaceId:number;environmentId:number},db:any=workerPrisma){
  const [rows,outbox]:any[]=await Promise.all([
    db.$queryRaw(Prisma.sql`SELECT ${monitorStatusSql} AS status,count(*)::int AS monitors,count(s.ping) FILTER(WHERE s.status=1)::int AS ping_count,COALESCE(sum(s.ping) FILTER(WHERE s.status=1),0)::float8 AS ping_sum FROM monitors m LEFT JOIN monitor_states s ON s.monitor_id=m.id ${scope?Prisma.sql`WHERE m.workspace_id=${scope.workspaceId} AND m.environment_id=${scope.environmentId}`:Prisma.empty} GROUP BY 1`),
    db.$queryRaw(Prisma.sql`SELECT status,count(*)::int AS count FROM notification_outbox ${scope?Prisma.sql`WHERE workspace_id=${scope.workspaceId} AND environment_id=${scope.environmentId}`:Prisma.empty} GROUP BY status`),
  ])
  const oldest:any[]=await db.$queryRaw(Prisma.sql`SELECT COALESCE(EXTRACT(EPOCH FROM (statement_timestamp()-min(created_at)))::bigint,0)::bigint AS seconds FROM notification_outbox WHERE status IN ('pending','processing') ${scope?Prisma.sql`AND workspace_id=${scope.workspaceId} AND environment_id=${scope.environmentId}`:Prisma.empty}`)
  const lines=['# HELP uptime_kuma_monitors Current monitor count by operational status.','# TYPE uptime_kuma_monitors gauge','# HELP uptime_kuma_current_ping_sum Milliseconds across current UP observations.','# TYPE uptime_kuma_current_ping_sum gauge','# HELP uptime_kuma_current_ping_count Current UP observations including valid zero-ms responses.','# TYPE uptime_kuma_current_ping_count gauge','# HELP uptime_kuma_notification_outbox Delivery rows currently retained by status; use max/min, not rate().','# TYPE uptime_kuma_notification_outbox gauge','# HELP uptime_kuma_notification_outbox_oldest_unfinished_seconds Age in seconds of the oldest pending/processing delivery, 0 when empty; includes retry backoff.','# TYPE uptime_kuma_notification_outbox_oldest_unfinished_seconds gauge']
  for(const status of ['up','down','pending','unknown','maintenance','paused','stale']){const row=rows.find((row:any)=>row.status===status);lines.push(`uptime_kuma_monitors{status="${status}"} ${row?.monitors||0}`)}
  lines.push(`uptime_kuma_current_ping_sum ${rows.filter((row:any)=>row.status==='up').reduce((sum:number,row:any)=>sum+Number(row.ping_sum),0)}`,`uptime_kuma_current_ping_count ${rows.filter((row:any)=>row.status==='up').reduce((sum:number,row:any)=>sum+Number(row.ping_count),0)}`)
  for(const status of ['pending','processing','delivered','cancelled','dead']){const row=outbox.find((row:any)=>row.status===status);lines.push(`uptime_kuma_notification_outbox{status="${status}"} ${row?.count||0}`)}
  lines.push(`uptime_kuma_notification_outbox_oldest_unfinished_seconds ${Number(oldest[0]?.seconds||0)}`)
  return lines.join('\n')+'\n'
}

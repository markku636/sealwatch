import {Prisma} from '@prisma/client'
import {monitorStatusSql} from '../../../utils/monitor-query'
import {securityOverview} from '../../../utils/security-overview'
// ?view=security：安全總覽（/security 頁與 dashboard 安全卡）。併在這支路由而不是另開 /security/overview：
// 多一支路由會讓 Nitro typed routes 的型別推導超過 TS 深度上限（TS2589，報在無關的 $fetch 呼叫上）。
export default defineEventHandler(async event=>{
 const scope=await requireRequestSession(event)
 const view=getQuery(event).view
 if(view!==undefined&&view!=='status'&&view!=='security')throw createError({statusCode:400,message:'Invalid query'})
 if(view==='security')return {ok:true,data:await securityOverview(scope)}
 const rows=await prisma.$queryRaw<{status:string;count:number}[]>(Prisma.sql`SELECT ${monitorStatusSql} AS status,count(*)::int AS count FROM monitors m LEFT JOIN monitor_states s ON s.monitor_id=m.id WHERE m.workspace_id=${scope.workspaceId} AND m.environment_id=${scope.environmentId} GROUP BY 1`)
 const summary={total:0,up:0,down:0,pending:0,unknown:0,maintenance:0,paused:0,stale:0}
 for(const row of rows){(summary as any)[row.status]=row.count;summary.total+=row.count}summary.unknown=summary.pending
 return {ok:true,data:summary}
})

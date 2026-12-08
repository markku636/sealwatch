import {Prisma} from '@prisma/client'
import {monitorStatusSql} from '../../../utils/monitor-query'
import {monitorSlos} from '../../../services/uptime/slo'

// D6 延伸：?slo=true 一併回傳「有風險的 SLO」（燒太快、用完、剩不到 25%），給儀表板卡片用；不新增路由（避開 TS2589）
const AT_RISK_LIMIT = 8, SLO_SCAN_LIMIT = 500

export default defineEventHandler(async event=>{
 const scope=await requireRequestSession(event)
 const rows=await prisma.$queryRaw<{status:string;count:number}[]>(Prisma.sql`SELECT ${monitorStatusSql} AS status,count(*)::int AS count FROM monitors m LEFT JOIN monitor_states s ON s.monitor_id=m.id WHERE m.workspace_id=${scope.workspaceId} AND m.environment_id=${scope.environmentId} GROUP BY 1`)
 const summary:any={total:0,up:0,down:0,pending:0,unknown:0,maintenance:0,paused:0,stale:0}
 for(const row of rows){summary[row.status]=row.count;summary.total+=row.count}summary.unknown=summary.pending
 if(getQuery(event).slo==='true'){
  const tracked=await prisma.monitor.findMany({where:{workspaceId:scope.workspaceId,environmentId:scope.environmentId,active:true,sloTarget:{not:null}},select:{id:true,name:true,sloTarget:true,sloWindowDays:true},orderBy:{id:'asc'},take:SLO_SCAN_LIMIT})
  const slos=await monitorSlos(tracked)
  const atRisk=tracked.flatMap(monitor=>{
   const slo=slos.get(monitor.id)
   if(!slo||slo.state==='no-data'||(slo.state==='healthy'&&slo.remainingRatio>=0.25))return []
   return [{id:monitor.id,name:monitor.name,target:slo.target,windowDays:slo.windowDays,state:slo.state,remainingRatio:slo.remainingRatio,remainingMs:slo.remainingMs,burnRate1h:slo.burnRate1h}]
  }).sort((a,b)=>a.remainingRatio-b.remainingRatio).slice(0,AT_RISK_LIMIT)
  summary.slo={tracked:tracked.length,atRisk}
 }
 return {ok:true,data:summary}
})

import {Prisma} from '@prisma/client'
import {createHash} from 'node:crypto'
import type {CheckResult} from './checker'
import {TLS_EXPIRY_SETTING_KEY,parseTlsExpiryDays} from '../../utils/tls-expiry-settings'
import {readAlertDelayMinutes} from '../../utils/alert-delay'
import {syncAutoIncident} from './auto-incident'
function safeCode(code:unknown){return typeof code==='string'&&/^[A-Z0-9_]{1,64}$/.test(code)?code:'CHECK_COMPLETE'}
function msgSafe(value:unknown){return String(value||'').replace(/https?:\/\/[^\s)）"'，,]+/gi,raw=>{try{const u=new URL(raw);return `${u.origin}${u.pathname}`}catch{return '[redacted-url]'}})}
/** bruno-suite 的摘要（collection／步驟名稱＋計數，不含回應內容；shared/bruno-suite-monitor.ts 組）照存，其餘型別心跳只存固定訊息 */
function suiteMsg(code:string,msg:unknown){return /^SUITE_/.test(code)&&typeof msg==='string'&&msg?msgSafe(msg).slice(0,240):undefined}
function safeAssertions(input:any){
  if(!input||!Array.isArray(input.rules))return undefined
  return {passed:!!input.passed,...(input.error&&['INVALID_JSON','JSON_LIMIT'].includes(input.error)?{error:input.error}:{}),rules:input.rules.slice(0,21).map((row:any)=>({ruleId:String(row.ruleId||'').slice(0,100),source:String(row.source||'').slice(0,20),operator:String(row.operator||'').slice(0,30),passed:!!row.passed,reason:/^[a-z_]{1,64}$/.test(row.reason)?row.reason:'evaluated'}))}
}
/** 只收 32 hex 的 W3C trace id。 */
function safeTraceId(value:unknown){return typeof value==='string'&&/^[0-9a-f]{32}$/.test(value)?value:null}
/** 時間分段只收有限、非負的毫秒整數；格式不對就整筆不存。 */
function safeTiming(input:any){
  if(!input||typeof input!=='object')return undefined
  const ms=(value:unknown,nullable=false)=>value===null&&nullable?null:typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=600000?Math.round(value):undefined
  const timing={dns:ms(input.dns),connect:ms(input.connect,true),tls:ms(input.tls,true),ttfb:ms(input.ttfb),download:ms(input.download)}
  return Object.values(timing).some(value=>value===undefined)?undefined:timing
}
export async function commitMonitorResult(tx:any,monitor:any,result:CheckResult){
    const now=(await tx.$queryRaw`SELECT clock_timestamp() AS now`)[0].now as Date
    let previous=await tx.monitorState.findUnique({where:{monitorId:monitor.id}})
    if(!previous){const legacy=await tx.heartbeat.findFirst({where:{monitorId:monitor.id},orderBy:[{time:'desc'},{id:'desc'}]});if(legacy)previous={status:legacy.status,statusChangedAt:legacy.time,checkedAt:legacy.time,revision:0n}}
    const changed=!previous||previous.status!==result.status,code=safeCode(result.code),ping=Math.min(300000,Math.max(0,Math.round(result.ping)))
    // False-positive protection: hold DOWN alerts briefly, cancel on recovery or maintenance.
    const alertDelayMinutes=changed&&[0,1].includes(result.status)?await readAlertDelayMinutes(tx):0
    if(changed&&[1,3].includes(result.status)){
      await tx.notificationOutbox.deleteMany({where:{monitorId:monitor.id,eventType:'status',completedAt:null,nextAttemptAt:{gt:now},payload:{path:['status'],equals:0}}})
    }
    const heartbeat=await tx.heartbeat.create({data:{monitorId:monitor.id,runId:monitor.runId,scheduledFor:monitor.scheduledFor,configVersion:monitor.configVersion,coverageSeconds:Math.min(7200,Math.max(2,monitor.interval*2)),time:now,status:result.status,ping,msg:suiteMsg(code,result.msg)??(result.status===1?'Up':result.status===3?'Under maintenance':result.status===2?'Pending':'Check failed'),checkCode:code,assertionResults:safeAssertions(result.assertionResults)??Prisma.DbNull,traceId:safeTraceId(result.traceId),timing:safeTiming(result.timing)??Prisma.DbNull,important:changed,duration:previous?Math.max(0,Math.floor((now.getTime()-previous.checkedAt.getTime())/1000)):0}})
    const state=await tx.monitorState.upsert({where:{monitorId:monitor.id},create:{monitorId:monitor.id,workspaceId:monitor.workspaceId,environmentId:monitor.environmentId,heartbeatId:heartbeat.id,runId:monitor.runId,traceId:heartbeat.traceId,status:result.status,ping,checkCode:code,assertionResults:safeAssertions(result.assertionResults)??Prisma.DbNull,checkedAt:now,statusChangedAt:now},update:{heartbeatId:heartbeat.id,runId:monitor.runId,traceId:heartbeat.traceId,status:result.status,ping,checkCode:code,assertionResults:safeAssertions(result.assertionResults)??Prisma.DbNull,checkedAt:now,statusChangedAt:changed?now:previous.statusChangedAt,revision:{increment:1}}})
    if(changed)try{await syncAutoIncident(tx,monitor,result.status,now)}catch{/* 事件自動化失敗不影響判定 */}
    const tls=(result as any).tlsInfo
    const tlsWarning=monitor.expiryNotification&&!monitor.ignoreTls&&tls&&Number.isFinite(tls.daysRemaining)&&typeof tls.fingerprint==='string'&&tls.fingerprint.length>0
    const slowThreshold=Number(monitor.responseTimeThreshold)
    const previousPing=Number((previous as any)?.ping)
    const slow=result.status===1&&Number.isInteger(slowThreshold)&&slowThreshold>0&&ping>slowThreshold
      &&(!Number.isFinite(previousPing)||previousPing<=slowThreshold)
    const resendEvery=Number(monitor.resendInterval)
    const downMs=previous?.statusChangedAt instanceof Date ? now.getTime()-previous.statusChangedAt.getTime() : 0
    const resend=result.status===0&&!changed&&Number.isInteger(resendEvery)&&resendEvery>0
      &&downMs>=resendEvery*60_000
    // D13：瀏覽器流程靠備援 selector 才通過：仍是 UP，但每天提醒一次該更新主要 selector
    const healed=result.status===1&&code==='FLOW_FALLBACK_USED'
    if(previous&&changed&&[0,1].includes(result.status)||tlsWarning||slow||resend||healed){
      const channels=await tx.notification.findMany({where:{workspaceId:monitor.workspaceId,active:true,OR:[{isDefault:true},{monitorNotifications:{some:{monitorId:monitor.id,monitor:{workspaceId:monitor.workspaceId}}}}]},select:{id:true,monitorNotifications:{where:{monitorId:monitor.id},select:{delayMinutes:true},take:1}},take:1000})
      if(previous&&changed&&[0,1].includes(result.status)&&channels.length){
        await tx.notificationOutbox.createMany({data:channels.map((channel:any)=>{
          const channelDelay=Number(channel.monitorNotifications?.[0]?.delayMinutes)||0
          const delayMinutes=result.status===0?(channelDelay>0?channelDelay:alertDelayMinutes):0
          const deliverAt=new Date(now.getTime()+delayMinutes*60_000)
          return ({runId:monitor.runId,eventType:'status',notificationId:channel.id,workspaceId:monitor.workspaceId,environmentId:monitor.environmentId,monitorId:monitor.id,payload:{monitorId:monitor.id,name:monitor.name,status:result.status,ping,code,...(/^(AUDIT_|FLOW_|SUITE_)/.test(code)?{detail:String(msgSafe(result.msg)).slice(0,300)}:{}),time:now.toISOString()},nextAttemptAt:deliverAt})}),skipDuplicates:true})
      }
      if(tlsWarning&&channels.length){
        let days=monitor.tlsExpiryDays
        if(!Array.isArray(days)||!days.length){const setting=await tx.setting.findUnique({where:{key:TLS_EXPIRY_SETTING_KEY}});days=parseTlsExpiryDays(setting?.value)}
        const thresholds=parseTlsExpiryDays(days)
        const reached=thresholds.filter(day=>tls.daysRemaining<=day)
        // Send the most urgent crossed threshold once per certificate and channel.
        const threshold=reached.length?Math.min(...reached):undefined
        if(threshold!==undefined){
          const rows=channels.map((channel:any)=>({runId:monitor.runId,eventType:'tls-expiry',notificationId:channel.id,workspaceId:monitor.workspaceId,environmentId:monitor.environmentId,monitorId:monitor.id,dedupeKey:createHash('sha256').update(`tls:${monitor.id}:${channel.id}:${tls.fingerprint}:${threshold}`).digest('hex'),payload:{monitorId:monitor.id,name:monitor.name,status:0,ping,code:'TLS_EXPIRY',certificateDays:Math.floor(tls.daysRemaining),time:now.toISOString()},nextAttemptAt:now}))
          const fresh=await tx.notificationDedupe.createManyAndReturn({data:rows.map((row:any)=>({key:row.dedupeKey,monitorId:monitor.id,workspaceId:monitor.workspaceId,environmentId:monitor.environmentId,notificationId:row.notificationId})),skipDuplicates:true,select:{key:true}})
          const keys=new Set(fresh.map((row:any)=>row.key));if(keys.size)await tx.notificationOutbox.createMany({data:rows.filter((row:any)=>keys.has(row.dedupeKey)),skipDuplicates:true})
        }
      }
      if(slow&&channels.length){
        // One alert per monitor/channel per hour; only on entering the slow state.
        const bucket=Math.floor(now.getTime()/3_600_000)
        const rows=channels.map((channel:any)=>({runId:monitor.runId,eventType:'response-time',notificationId:channel.id,workspaceId:monitor.workspaceId,environmentId:monitor.environmentId,monitorId:monitor.id,dedupeKey:createHash('sha256').update(`slow:${monitor.id}:${channel.id}:${bucket}`).digest('hex'),payload:{monitorId:monitor.id,name:monitor.name,status:1,ping,code:'SLOW_RESPONSE',threshold:slowThreshold,eventType:'response-time',time:now.toISOString()},nextAttemptAt:now}))
        const fresh=await tx.notificationDedupe.createManyAndReturn({data:rows.map((row:any)=>({key:row.dedupeKey,monitorId:monitor.id,workspaceId:monitor.workspaceId,environmentId:monitor.environmentId,notificationId:row.notificationId})),skipDuplicates:true,select:{key:true}})
        const keys=new Set(fresh.map((row:any)=>row.key));if(keys.size)await tx.notificationOutbox.createMany({data:rows.filter((row:any)=>keys.has(row.dedupeKey)),skipDuplicates:true})
      }
      if(healed&&channels.length){
        const bucket=Math.floor(now.getTime()/86_400_000)
        const rows=channels.map((channel:any)=>({runId:monitor.runId,eventType:'flow-fallback',notificationId:channel.id,workspaceId:monitor.workspaceId,environmentId:monitor.environmentId,monitorId:monitor.id,dedupeKey:createHash('sha256').update(`fallback:${monitor.id}:${channel.id}:${bucket}`).digest('hex'),payload:{monitorId:monitor.id,name:monitor.name,status:1,ping,code,eventType:'flow-fallback',detail:String(msgSafe(result.msg)).slice(0,300),time:now.toISOString()},nextAttemptAt:now}))
        const fresh=await tx.notificationDedupe.createManyAndReturn({data:rows.map((row:any)=>({key:row.dedupeKey,monitorId:monitor.id,workspaceId:monitor.workspaceId,environmentId:monitor.environmentId,notificationId:row.notificationId})),skipDuplicates:true,select:{key:true}})
        const keys=new Set(fresh.map((row:any)=>row.key));if(keys.size)await tx.notificationOutbox.createMany({data:rows.filter((row:any)=>keys.has(row.dedupeKey)),skipDuplicates:true})
      }
      if(resend&&channels.length){
        // Repeat reminder every resendInterval minutes while the monitor stays down.
        const bucket=Math.floor(downMs/(resendEvery*60_000))
        // Each continuous DOWN incident gets its own dedupe namespace; a reminder from a
        // previous incident must never suppress the same bucket of a later incident.
        const downStartedAtMs=previous?.statusChangedAt instanceof Date?previous.statusChangedAt.getTime():0
        const rows=channels.map((channel:any)=>({runId:monitor.runId,eventType:'resend',notificationId:channel.id,workspaceId:monitor.workspaceId,environmentId:monitor.environmentId,monitorId:monitor.id,dedupeKey:createHash('sha256').update(`resend:${monitor.id}:${channel.id}:${downStartedAtMs}:${bucket}`).digest('hex'),payload:{monitorId:monitor.id,name:monitor.name,status:0,ping,code:'STILL_DOWN',eventType:'resend',downMinutes:Math.floor(downMs/60_000),time:now.toISOString()},nextAttemptAt:now}))
        const fresh=await tx.notificationDedupe.createManyAndReturn({data:rows.map((row:any)=>({key:row.dedupeKey,monitorId:monitor.id,workspaceId:monitor.workspaceId,environmentId:monitor.environmentId,notificationId:row.notificationId})),skipDuplicates:true,select:{key:true}})
        const keys=new Set(fresh.map((row:any)=>row.key));if(keys.size)await tx.notificationOutbox.createMany({data:rows.filter((row:any)=>keys.has(row.dedupeKey)),skipDuplicates:true})
      }
    }
    return {now,heartbeat,state}
}

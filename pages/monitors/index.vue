<template>
  <div class="page-container">
    <div class="flex flex-wrap justify-between items-start gap-3 mb-6">
      <div class="min-w-0">
        <div class="flex items-center gap-2"><h1 class="text-2xl font-bold text-gray-900 dark:text-gray-100">{{ $t('navMonitors') }}</h1><CommonRuntimeHint /></div>
        <p class="text-gray-600 dark:text-gray-400">{{ $t('Manage your monitors') }}</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button class="btn btn-secondary" :aria-label="$t('Compact monitor list')" :class="density === 'compact' ? 'ring-2 ring-primary' : ''" @click="setDensity('compact')">{{ $t('Compact') }}</button>
        <button class="btn btn-secondary" :aria-label="$t('Comfortable monitor list')" :class="density === 'comfortable' ? 'ring-2 ring-primary' : ''" @click="setDensity('comfortable')">{{ $t('Comfortable') }}</button>
        <NuxtLink to="/monitors/certificates" class="btn btn-secondary">
          <UIcon name="i-heroicons-lock-closed" class="w-4 h-4 mr-2" />
          {{ $t('Certificates') }}
        </NuxtLink>
        <NuxtLink to="/monitors/groups" class="btn btn-secondary">
          <UIcon name="i-heroicons-folder" class="w-4 h-4 mr-2" />
          {{ $t('Groups') }}
        </NuxtLink>
        <!-- 原本是側欄的「As Code」：大量匯入／匯出（JSON／YAML）不是日常功能，收到監控頁 -->
        <NuxtLink to="/monitoring-as-code" class="btn btn-secondary" data-testid="monitors-import-export">
          <UIcon name="i-heroicons-arrows-right-left" class="w-4 h-4 mr-2" />
          {{ $t('Import / export') }}
        </NuxtLink>
        <NuxtLink v-if="canEdit" to="/monitors/add" class="btn btn-primary shrink-0">
          <UIcon name="i-heroicons-plus" class="w-4 h-4 mr-2" />
          {{ $t('Add Monitor') }}
        </NuxtLink>
      </div>
    </div>

    <section class="section-card mb-4">
      <h2 class="section-title">{{ $t('Create monitor') }}</h2>
      <div class="flex flex-wrap gap-2">
        <template v-if="canEdit">
          <NuxtLink v-for="link in createMonitorLinks" :key="link.to" :to="link.to" class="btn btn-secondary">
            <UIcon :name="link.icon" class="w-4 h-4 mr-2" />
            {{ link.label }}
          </NuxtLink>
        </template>
        <p v-else class="text-sm text-secondary">{{ $t('Only editors can create monitors.') }}</p>
      </div>
    </section>

    <section class="mb-4">
      <h2 class="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">{{ $t('Advanced tools') }}</h2>
      <div class="flex flex-wrap gap-x-4 gap-y-1">
        <NuxtLink v-for="link in advancedToolLinks" :key="link.to" :to="link.to" class="text-sm link">{{ link.label }}</NuxtLink>
      </div>
      <p class="text-sm text-secondary mt-1">{{ $t('Advanced tools keep multi-step suites, recording, batch operations and reports.') }}</p>
    </section>

    <div class="flex flex-col sm:flex-row gap-3 mb-4"><input v-model="search" class="input-field" :placeholder="$t('Search monitors...')" :aria-label="$t('Search monitors')" data-search-input maxlength="200"/><CommonAppNativeSelect v-model="status" class="select-field"><option value="all">{{ $t('All statuses') }}</option><option value="up">{{ $t('Up') }}</option><option value="down">{{ $t('Down') }}</option><option value="pending">{{ $t('Pending') }}</option><option value="maintenance">{{ $t('Maintenance') }}</option><option value="paused">{{ $t('Paused') }}</option><option value="stale">{{ $t('Stale') }}</option></CommonAppNativeSelect><CommonAppNativeSelect v-model="type" class="select-field" :aria-label="$t('Monitor type')"><option value="all">{{ $t('All types') }}</option><option v-for="option in MONITOR_FILTER_TYPES" :key="option.value" :value="option.value">{{ $t(option.label) }}</option></CommonAppNativeSelect></div>
    <div v-if="canEdit && monitors.length" class="flex flex-wrap items-center gap-2 mb-4 card card-body">
      <span class="text-sm text-secondary">{{ $t('{count} selected', { count: selected.size }) }}</span>
      <button class="btn btn-secondary" :disabled="!selected.size||bulkBusy" @click="bulkAction('pause')">{{ $t('Pause') }}</button>
      <button class="btn btn-secondary" :disabled="!selected.size||bulkBusy" @click="bulkAction('resume')">{{ $t('Resume') }}</button>
      <button class="btn btn-danger" :disabled="!selected.size||bulkBusy" @click="bulkAction('delete')">{{ $t('Delete') }}</button>
      <label class="ml-auto text-sm">{{ $t('Sort this page') }}
        <CommonAppNativeSelect v-model="pageSort" class="select-field ml-2"><option value="id">ID</option><option value="name">{{ $t('Name') }}</option><option value="type">{{ $t('Type') }}</option><option value="uptime">{{ $t('Uptime') }}</option><option value="response">{{ $t('Response time') }}</option></CommonAppNativeSelect>
      </label>
    </div>
    <p v-if="error" role="alert">{{ $t('Unable to load monitors.') }}</p>
    <MonitorPagination :count="monitors.length" :total="filteredTotal" :page="pageNumber" :page-count="pageCount" :page-size="pageSize"
      :can-back="canBack" :has-more="!!page?.hasMore" :loading="pending" @back="back" @next="next" @first="first" @update:page-size="pageSize = $event" />
    <div class="card card-body">
      <div v-if="pending" class="text-center py-12">
        <div class="spinner w-8 h-8 mx-auto"></div>
        <p class="text-gray-600 dark:text-gray-400 mt-2">{{ $t('Loading monitors...') }}</p>
      </div>

      <div v-else-if="monitors.length === 0" class="text-center py-12">
        <UIcon name="i-heroicons-server" class="w-12 h-12 mx-auto text-gray-500 mb-3" />
        <p class="text-gray-600 dark:text-gray-400 mb-4">{{ $t('No monitors yet') }}</p>
        <NuxtLink v-if="canEdit" to="/monitors/add" class="btn btn-primary shrink-0">
          {{ $t('Add your first monitor') }}
        </NuxtLink>
      </div>

      <div v-else class="space-y-3" :data-density="density">
        <NuxtLink
          v-for="monitor in sortedMonitors"
          :key="monitor.id"
          :to="`/monitors/${monitor.id}`"
          class="block rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
          :class="density === 'compact' ? 'py-1.5 px-3' : 'p-4 bg-gray-100 dark:bg-gray-700/50'"
        >
          <div v-if="canEdit" class="flex items-center gap-2 mb-2" @click.prevent @click.stop>
            <input type="checkbox" :checked="selected.has(monitor.id)" :aria-label="$t('Select {name}', { name: monitor.name })" @change="toggleSelect(monitor.id)">
          </div>
          <div class="flex items-center justify-between gap-3">
            <div class="flex min-w-0 flex-1 items-center gap-3">
              <span :class="getStatusDotClass(monitor)" class="w-3 h-3 rounded-full"></span>
              <span class="min-w-0 truncate font-semibold text-gray-900 dark:text-gray-100">{{ monitor.name }}</span>
              <span
                class="flex shrink-0 items-center gap-1 text-gray-600 dark:text-gray-300"
                :title="$t('Monitor type: {type}', { type: $t(getMonitorTypeMeta(monitor.type).label) })"
              >
                <UIcon :name="getMonitorTypeMeta(monitor.type).icon" class="w-4 h-4 shrink-0" aria-hidden="true" />
                <span class="sr-only">{{ $t('Monitor type: {type}', { type: $t(getMonitorTypeMeta(monitor.type).label) }) }}</span>
                <span class="text-sm uppercase hidden sm:inline">{{ $t(getMonitorTypeMeta(monitor.type).label) }}</span>
              </span>
            </div>
            <span :class="getStatusBadgeClass(monitor)" class="badge">
              {{ getStatusText(monitor) }}
            </span>
          </div>
          <template v-if="density !== 'compact'">
            <div class="mt-1 ml-6 text-xs uppercase text-secondary sm:hidden">{{ $t(getMonitorTypeMeta(monitor.type).label) }}</div>
            <div v-if="monitor.target" class="text-gray-600 dark:text-gray-400 text-sm mt-1 ml-6 truncate font-mono" data-testid="monitor-list-target">
              {{ monitor.target }}
            </div>
          </template>
          <div class="mt-1 ml-6 flex flex-wrap gap-x-4 gap-y-1 text-xs text-secondary">
            <span :class="uptimeTone(uptimeValue(monitor))">{{ $t('24h: {value}', { value: uptimeLabel(monitor.id) }) }}</span>
            <span v-if="pingLabel(monitor)" :data-ping-kind="pingLabel(monitor)!.kind" data-testid="monitor-list-ping">{{ $t(pingLabel(monitor)!.key, pingLabel(monitor)!.params) }}</span>
            <span :title="monitor.heartbeats?.[0]?.time ? String(monitor.heartbeats[0].time) : ''">{{ $t('Last check: {value}', { value: lastCheck(monitor) }) }}</span>
            <span v-if="checkCode(monitor)" class="text-red-400"><CommonCheckCode :code="checkCode(monitor)" :show-description="false" /></span>
          </div>
        </NuxtLink>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { relativeAge, uptimeTone } from '~/utils/monitor-list-density'
import { MONITOR_FILTER_TYPES, getMonitorTypeMeta } from '~/utils/monitor-type-meta'
import { pingLabel } from '#shared/monitor-score'

const { t } = (useI18n as any)()

const createMonitorLinks = computed(() => [
  { label: t('Bruno request'), to: '/monitors/add?type=bruno', icon: getMonitorTypeMeta('bruno').icon },
  { label: t('Bruno suite (multi-step)'), to: '/monitors/add?type=bruno-suite', icon: getMonitorTypeMeta('bruno-suite').icon },
  { label: t('Browser flow'), to: '/monitors/add?type=browser-flow', icon: getMonitorTypeMeta('browser-flow').icon },
  // 網站健檢＋安全掃描是同一種監控（網站安全健檢），表單內兩個勾選決定跑哪一半
  { label: t('Website & security audit'), to: '/monitors/add?type=website-security-audit', icon: getMonitorTypeMeta('website-security-audit').icon },
  { label: t('Compare two sites'), to: '/monitors/add?type=site-compare', icon: getMonitorTypeMeta('site-compare').icon },
])
const advancedToolLinks = computed(() => [
  { label: t('Browser recorder & import'), to: '/browser-flows' },
  // 原本一個連結塞三個概念；拆成三個各自指向的入口（兩站比較在 /site-audit 頁內的區塊，用錨點直達）
  { label: t('Bulk website audit'), to: '/site-audit' },
  { label: t('Security scan'), to: '/security-scan' },
  { label: t('Two-site comparison'), to: '/site-audit#site-compare' },
  // 側欄「安全」移除後，安全總覽從這裡進
  { label: t('Security overview'), to: '/security' },
])
definePageMeta({
  middleware: ['auth']
})

// /monitors?type=bruno-suite（舊的 /bruno-tests 轉址過來）直接帶型別篩選
function initialTypeFilter(){const value=String(useRoute().query.type||'');return MONITOR_FILTER_TYPES.some(option=>option.value===value)?value:undefined}
const {search,status,type,monitors,pending,error,page,summary,filteredTotal,pageNumber,pageCount,pageSize,next,back,first,canBack,refresh}=useMonitorPage({type:initialTypeFilter()})
const {canEdit}=useWorkspace()
const toast=useToast()
const selected=ref<Set<number>>(new Set())
const bulkBusy=ref(false)
const pageSort=ref<'id'|'name'|'type'|'uptime'|'response'>('id')
const density=ref<'comfortable'|'compact'>('comfortable')
const nowTick=ref(Date.now())
let densityTimer:ReturnType<typeof setInterval>|undefined
function setDensity(next:'comfortable'|'compact'){
  density.value=next
  try{localStorage.setItem('uptime-monitor-density',next)}catch{}
}
onMounted(()=>{
  try{const saved=localStorage.getItem('uptime-monitor-density');if(saved==='compact'||saved==='comfortable')density.value=saved}catch{}
  densityTimer=setInterval(()=>{nowTick.value=Date.now()},30000)
})
onUnmounted(()=>{if(densityTimer)clearInterval(densityTimer)})
function lastCheck(monitor:any){return relativeAge(monitor.heartbeats?.[0]?.time,nowTick.value)}
function uptimeValue(monitor:any){const value=uptimeMap[String(monitor.id)]??uptime30Map[String(monitor.id)];return typeof value==='number'?value:null}
function checkCode(monitor:any){return monitor.heartbeats?.[0]?.checkCode||''}
const sortedMonitors=computed(()=>{
  const rows=[...monitors.value]
  if(pageSort.value==='name')rows.sort((a,b)=>String(a.name||'').localeCompare(String(b.name||'')))
  if(pageSort.value==='type')rows.sort((a,b)=>String(a.type||'').localeCompare(String(b.type||''))||Number(a.id)-Number(b.id))
  if(pageSort.value==='uptime')rows.sort((a,b)=>{
    const av=uptimeMap[String(a.id)]??uptime30Map[String(a.id)]
    const bv=uptimeMap[String(b.id)]??uptime30Map[String(b.id)]
    return (typeof bv==='number'?bv:-1)-(typeof av==='number'?av:-1)||Number(a.id)-Number(b.id)
  })
  if(pageSort.value==='response')rows.sort((a,b)=>{
    const av=latestPing(a),bv=latestPing(b)
    return (typeof bv==='number'?bv:-1)-(typeof av==='number'?av:-1)||Number(a.id)-Number(b.id)
  })
  return rows
})
function toggleSelect(id:number){
  const next=new Set(selected.value)
  next.has(id)?next.delete(id):next.add(id)
  selected.value=next
}
async function bulkAction(action:'pause'|'resume'|'delete'){
  const ids=[...selected.value]
  if(!ids.length)return
  if((action==='delete'||ids.length>5)&&!confirm(t('{action} {count} monitor(s)?',{action:t(action==='delete'?'Delete':action==='pause'?'Pause':'Resume'),count:ids.length})))return
  bulkBusy.value=true
  const results=await Promise.allSettled(ids.map(id=>$fetch(`/api/v1/monitors/${id}${action==='delete'?'':'/'+action}`,{method:(action==='delete'?'DELETE':'POST') as any})))
  bulkBusy.value=false
  const ok=results.filter(r=>r.status==='fulfilled').length
  toast.add({title:t('Bulk action'),description:t('{ok}/{total} succeeded',{ok,total:ids.length}),color:ok===ids.length?'success':'error'})
  if(ok){selected.value=new Set();await refresh()}
}
const uptimeMap=reactive<Record<string,number|null>>({}),uptime30Map=reactive<Record<string,number|null>>({})
let uptimeSequence=0
watch(monitors,async rows=>{
  if(import.meta.server||!rows.length)return
  const sequence=++uptimeSequence,ids=rows.map((m:any)=>m.id).join(',')
  const [day,month]=await Promise.allSettled([
    $fetch<any>('/api/v1/monitors/uptime-batch',{query:{ids,period:'24h'}}),
    $fetch<any>('/api/v1/monitors/uptime-batch',{query:{ids,period:'30d'}}),
  ])
  if(sequence!==uptimeSequence)return
  if(day.status==='fulfilled')Object.assign(uptimeMap,day.value?.data||{})
  if(month.status==='fulfilled')Object.assign(uptime30Map,month.value?.data||{})
},{flush:'post',immediate:true})
function uptimeLabel(id:number){
  const day=uptimeMap[String(id)]
  if(typeof day==='number'&&Number.isFinite(day))return `${day.toFixed(2)}%`
  const month=uptime30Map[String(id)]
  return typeof month==='number'&&Number.isFinite(month)?t('{value} (30d)',{value:`${month.toFixed(2)}%`}):'—'
}
function latestPing(monitor:any){return monitor.heartbeats?.[0]?.ping||null}
function getLatestStatus(monitor: any) {
  return monitor.heartbeats?.[0]?.status ?? -1
}

function getStatusText(monitor: any) {
  if (!monitor.active) return t('PAUSED')
  if(monitor.viewStatus==='stale')return t('STALE')
  const status = getLatestStatus(monitor)
  switch (status) {
    case 1: return t('UP')
    case 0: return t('DOWN')
    case 3: return t('MAINTENANCE')
    default: return t('PENDING')
  }
}

function getStatusDotClass(monitor: any) {
  if (!monitor.active) return 'bg-gray-500'
  if (monitor.viewStatus === 'stale') return 'bg-amber-500'
  const status = getLatestStatus(monitor)
  switch (status) {
    case 1: return 'bg-emerald-500'
    case 0: return 'bg-red-500'
    case 3: return 'bg-blue-500'
    default: return 'bg-gray-500'
  }
}

function getStatusBadgeClass(monitor: any) {
  if (!monitor.active) return 'bg-gray-700 text-gray-400'
  if (monitor.viewStatus === 'stale') return 'badge-warning'
  const status = getLatestStatus(monitor)
  switch (status) {
    case 1: return 'badge-success'
    case 0: return 'badge-danger'
    case 3: return 'badge-info'
    default: return 'bg-gray-700 text-gray-400'
  }
}
</script>

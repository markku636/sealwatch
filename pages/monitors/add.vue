<script setup lang="ts">
import { prefillUrlFromQuery, resolveCreateTypeQuery } from '#shared/monitor-form-types'
definePageMeta({middleware:['auth']})
// ?type= 白名單＝可建立的型別（shared/monitor-types.ts）＋網站安全健檢的兩個別名：
// ?type=security-scan → 網站安全健檢、只勾安全掃描；?type=site-audit → 只勾網站健檢（shared/monitor-form-types.ts）。
// ?url= 只接受 http／https，預填網址欄位。
const route=useRoute()
const requested=resolveCreateTypeQuery(route.query.type)
const prefillUrl=prefillUrlFromQuery(route.query.url)
const initialTypeProps=computed(()=>({
  ...(requested?{initialType:requested.type}:{}),
  ...(requested?.wsaParts?{initialWsaParts:requested.wsaParts}:{}),
  ...(prefillUrl?{initialUrl:prefillUrl}:{}),
}))
const loading=ref(false),toast=useToast(),router=useRouter(),store=useMonitorStore()
const { t } = (useI18n as any)()
const provisioning=ref<string|null>(null)
async function handleSubmit(body:any){
  loading.value=true
  try{
    const response=await $fetch<any>('/api/v1/monitors',{method:'POST',body})
    store.updateMonitor(response.data)
    if(response.provisioning?.pushToken){provisioning.value=`${location.origin}/api/push/${response.provisioning.pushToken}`;return}
    toast.add({title:t('Monitor created'),color:'success'});await router.push(`/monitors/${response.data.id}`)
  }catch(error:any){toast.add({title:t('Unable to create monitor'),description:error.data?.message||t('Request failed'),color:'error'})}
  finally{loading.value=false}
}
</script>
<template>
  <div class="max-w-4xl mr-auto space-y-6">
    <h1 class="text-2xl font-bold">{{ $t('Add Monitor') }}</h1>
    <div v-if="provisioning" class="section-card space-y-3"><p>{{ $t('Save this push URL. Editors can view it again on the monitor detail page.') }}</p><code class="break-all">{{ provisioning }}</code><UButton to="/dashboard">{{ $t('Continue to dashboard') }}</UButton></div>
    <MonitorForm v-else v-bind="initialTypeProps" :loading="loading" @submit="handleSubmit" />
  </div>
</template>

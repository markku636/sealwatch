<script setup lang="ts">
import { CREATABLE_MONITOR_TYPES } from '#shared/monitor-types'
definePageMeta({middleware:['auth']})
// Only fully implemented, individually creatable types may be preselected from ?type=.
// 型別清單的唯一來源：shared/monitor-types.ts
const creatableTypes:readonly string[]=CREATABLE_MONITOR_TYPES
const route=useRoute()
const requestedType=typeof route.query.type==='string'?route.query.type:''
const initialTypeProps=computed(()=>creatableTypes.includes(requestedType)?{initialType:requestedType}:{})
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

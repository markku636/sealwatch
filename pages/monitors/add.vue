<script setup lang="ts">
definePageMeta({middleware:['auth']})
// Only fully implemented, individually creatable types may be preselected from ?type=.
// site-compare is intentionally absent until its backend is ready.
const creatableTypes=['http','keyword','json-query','bruno','browser-flow','site-audit','security-scan','visual-diff','push']
const route=useRoute()
const requestedType=typeof route.query.type==='string'?route.query.type:''
const initialTypeProps=computed(()=>creatableTypes.includes(requestedType)?{initialType:requestedType}:{})
const loading=ref(false),toast=useToast(),router=useRouter(),store=useMonitorStore()
const provisioning=ref<string|null>(null)
async function handleSubmit(body:any){
  loading.value=true
  try{
    const response=await $fetch<any>('/api/v1/monitors',{method:'POST',body})
    store.updateMonitor(response.data)
    if(response.provisioning?.pushToken){provisioning.value=`${location.origin}/api/push/${response.provisioning.pushToken}`;return}
    toast.add({title:'Monitor created',color:'success'});await router.push(`/monitors/${response.data.id}`)
  }catch(error:any){toast.add({title:'Unable to create monitor',description:error.data?.message||'Request failed',color:'error'})}
  finally{loading.value=false}
}
</script>
<template>
  <div class="max-w-4xl mr-auto space-y-6">
    <h1 class="text-2xl font-bold">Add Monitor</h1>
    <div v-if="provisioning" class="section-card space-y-3"><p>Save this push URL. Editors can view it again on the monitor detail page.</p><code class="break-all">{{ provisioning }}</code><UButton to="/dashboard">Continue to dashboard</UButton></div>
    <MonitorForm v-else v-bind="initialTypeProps" :loading="loading" @submit="handleSubmit" />
  </div>
</template>

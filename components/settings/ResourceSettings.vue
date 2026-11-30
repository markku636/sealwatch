<script setup lang="ts">
const props=defineProps<{kind:'notification'|'proxy'|'dockerHost'|'remoteBrowser';title:string}>()
const toast = useToast()
const {canEdit}=useWorkspace(),rows=ref<any[]>([]),loading=ref(true),saving=ref(false),editing=ref<any>(),open=ref(false),message=ref(''),lastResults=ref<Record<number,string>>({})
const paths={notification:'notifications',proxy:'proxies',dockerHost:'docker-hosts',remoteBrowser:'remote-browsers'}
async function load(){loading.value=true;try{const response:any=await $fetch(`/api/v1/${paths[props.kind]}`);rows.value=Array.isArray(response)?response:response.data||[]}catch{message.value='Unable to load resources'}finally{loading.value=false}}
onMounted(load)
function edit(row?:any){if(saving.value)return;editing.value=row;open.value=true;message.value=''}
async function save(input:any){saving.value=true;try{await $fetch(`/api/v1/${paths[props.kind]}${editing.value?'/'+editing.value.id:''}`,{method:editing.value?'PUT':'POST',body:input});open.value=false;message.value='Resource saved';toast.add({ title: 'Success', description: 'Resource saved', color: 'success' });await load()}catch(error:any){message.value=error.data?.message||'Unable to save resource';toast.add({ title: 'Error', description: message.value, color: 'error' })}finally{saving.value=false}}
async function remove(id:number){if(!confirm('Delete this resource?'))return;try{await $fetch(`/api/v1/${paths[props.kind]}/${id}`,{method:'DELETE'});await load()}catch{message.value='Unable to delete resource'}}
async function test(id:number,eventStatus?:'up'|'down'){
  try{
    const response:any=await $fetch(`/api/v1/${paths[props.kind]}/test`,{method:'POST',body:eventStatus?{id,eventStatus}:{id}})
    const code=response.code||'CONNECTION_FAILED',label=code+(eventStatus?` (${eventStatus})`:'')
    message.value=label;lastResults.value[id]=label
  }catch(error:any){
    const code=error.data?.message||'CONNECTION_FAILED';message.value=code;lastResults.value[id]=code
  }
}
const search=ref(''),activeFilter=ref('')
const visibleRows=computed(()=>rows.value.filter(row=>{
  const query=search.value.trim().toLowerCase()
  const matchQuery=!query||[row.name,row.type,row.protocol,row.dockerType].some(value=>String(value||'').toLowerCase().includes(query))
  const matchActive=!activeFilter.value||(activeFilter.value==='active')===!!row.active
  return matchQuery&&matchActive
}))
</script>
<template>
<div class="space-y-5">
  <div class="flex justify-between items-center gap-4"><h2 class="text-xl font-semibold">{{title}}</h2><button v-if="canEdit" class="btn btn-primary" @click="edit()">Add resource</button></div>
  <p class="text-sm">Credentials and endpoint settings stay private. Editors can use and replace stored configuration.</p>
  <div class="flex flex-wrap items-center gap-2">
    <input v-model="search" type="search" class="input-field max-w-xs" aria-label="Search resources" placeholder="Search name or type">
    <CommonAppNativeSelect v-model="activeFilter" class="select-field" aria-label="Filter resources by status"><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></CommonAppNativeSelect>
    <span class="text-xs text-secondary">Showing {{ visibleRows.length }} of {{ rows.length }}</span>
  </div>
  <p v-if="message" role="status">{{message}}</p><p v-if="loading">Loading…</p>
  <div v-else class="overflow-auto"><table class="table"><thead><tr><th>Name / ID</th><th>Type</th><th>Status</th><th>Configuration</th><th>Last test</th><th v-if="canEdit">Actions</th></tr></thead><tbody><tr v-for="row in visibleRows" :key="row.id"><td>{{row.name||'Proxy #'+row.id}}</td><td>{{row.type||row.protocol||row.dockerType||'Browser'}}</td><td>{{row.active?'Active':'Inactive'}}</td><td>{{Object.values(row.configured||{}).some(Boolean)?'Configured':'Not configured'}}</td><td class="text-secondary">{{lastResults[row.id]||'—'}}</td><td v-if="canEdit" class="space-x-2"><button class="btn btn-secondary" @click="edit(row)">Edit</button><button v-if="kind!=='proxy'" class="btn btn-secondary" @click="test(row.id)">Test</button><button v-if="kind==='notification'" class="btn btn-secondary" @click="test(row.id,'down')">Test DOWN</button><button class="btn btn-danger" @click="remove(row.id)">Delete</button></td></tr><tr v-if="!visibleRows.length"><td colspan="6" class="text-center text-secondary py-3">{{ rows.length ? 'No resources match this filter.' : 'No resources yet.' }}</td></tr></tbody></table></div>
  <div v-if="open&&canEdit" class="section-card"><h3 class="font-semibold mb-4">{{editing?'Edit resource':'Add resource'}}</h3><SettingsResourceEditor :key="editing?.id||'new'" :kind="kind" :resource="editing" :loading="saving" @save="save" @cancel="open=false" /></div>
</div>
</template>

<script setup lang="ts">
definePageMeta({middleware:['auth']})
const router=useRouter(),{canEdit}=useWorkspace()
</script>
<template><div class="max-w-3xl mr-auto"><h1 class="text-2xl font-semibold mb-2">{{$t('Schedule maintenance')}}</h1><p class="text-gray-400 mb-6">{{$t('Pause checks during a planned window.')}}</p><div class="card p-5 sm:p-7"><MaintenanceForm v-if="canEdit" @saved="router.push('/maintenance')" @cancel="router.push('/maintenance')" /><p v-else>{{$t('Editor access is required.')}}</p></div></div></template>

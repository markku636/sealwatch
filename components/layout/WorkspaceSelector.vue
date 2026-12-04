<template>
  <div v-if="current" class="flex min-w-0 items-center gap-2 text-sm">
    <CommonAppNativeSelect
      aria-label="Workspace"
      class="h-8 min-w-0 flex-none rounded border border-current/20 bg-transparent px-2 text-sm w-40 sm:w-48"
      :model-value="current.id"
      @update:model-value="changeWorkspace"
    >
      <option v-for="workspace in workspaces" :key="workspace.id" :value="workspace.id">{{ workspace.name }}</option>
    </CommonAppNativeSelect>
    <CommonAppNativeSelect
      aria-label="Environment"
      class="h-8 min-w-0 flex-none rounded border border-current/20 bg-transparent px-2 text-sm w-28 sm:w-32"
      :model-value="environment?.id"
      @update:model-value="changeEnvironment"
    >
      <option v-for="item in current.environments" :key="item.id" :value="item.id">{{ item.name }}</option>
    </CommonAppNativeSelect>
    <NuxtLink to="/settings/workspaces" aria-label="Manage workspace" class="shrink-0 text-muted hover:text-primary"><UIcon name="i-heroicons-cog-6-tooth" /></NuxtLink>
  </div>
</template>
<script setup lang="ts">
const { workspaces, current, environment, load, change, syncRouteWithWorkspace } = useWorkspace()

function changeWorkspace(value: unknown) {
  change(Number(value), environment.value?.id)
}
function changeEnvironment(value: unknown) {
  if (current.value) change(current.value.id, Number(value))
}

onMounted(async () => {
  await load().catch(() => {})
  syncRouteWithWorkspace()
})
</script>

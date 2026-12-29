<template>
  <div v-if="current" class="flex min-w-0 items-center gap-2 text-sm">
    <CommonAppNativeSelect
      :aria-label="$t('Workspace')"
      class="h-8 min-w-0 flex-none rounded border border-current/20 bg-transparent px-2 text-sm w-auto max-w-[14rem]"
      :model-value="current.id"
      @update:model-value="changeWorkspace"
    >
      <option v-for="workspace in workspaces" :key="workspace.id" :value="workspace.id">{{ workspace.name }}</option>
    </CommonAppNativeSelect>
    <CommonAppNativeSelect
      :aria-label="$t('Environment')"
      class="h-8 min-w-0 flex-none rounded border border-current/20 bg-transparent px-2 text-sm w-auto max-w-[10rem]"
      :model-value="environment?.id"
      @update:model-value="changeEnvironment"
    >
      <option v-for="item in current.environments" :key="item.id" :value="item.id">{{ item.name }}</option>
    </CommonAppNativeSelect>
    <NuxtLink to="/settings/workspaces" :aria-label="$t('Manage workspace')" class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-muted hover:text-primary hover:bg-[var(--hover-bg)]"><UIcon name="i-heroicons-cog-6-tooth" class="w-4 h-4" /></NuxtLink>
  </div>
</template>
<script setup lang="ts">
const { workspaces, current, environment, load, change } = useWorkspace()

function changeWorkspace(value: unknown) {
  change(Number(value), environment.value?.id)
}
function changeEnvironment(value: unknown) {
  if (current.value) change(current.value.id, Number(value))
}

onMounted(async () => {
  await load().catch(() => {})
})
</script>

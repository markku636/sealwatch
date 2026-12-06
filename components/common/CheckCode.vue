<script setup lang="ts">
/** 檢查碼＋白話說明（utils/check-codes.ts）。未知的碼只顯示碼本身。 */
import { describeCheckCode } from '~/utils/check-codes'

const props = withDefaults(defineProps<{ code?: string | null; showDescription?: boolean }>(), { code: null, showDescription: true })
const { t } = (useI18n as any)()
const description = computed(() => {
  const key = describeCheckCode(props.code)
  return key ? t(key) : ''
})
</script>

<template>
  <span v-if="code" class="check-code" :title="description || undefined" data-testid="check-code">
    <code class="font-mono text-xs">{{ code }}</code><span v-if="showDescription && description" class="check-code-text"> · {{ description }}</span>
  </span>
  <span v-else>—</span>
</template>

<style scoped>
.check-code-text { color: var(--text-secondary, inherit); }
</style>

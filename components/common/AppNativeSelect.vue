<script setup lang="ts">
/**
 * Shared native select shell. Keeps the real select element (so existing
 * labels, keyboard behaviour and automation selectors keep working) while
 * applying the same visual style as the "All statuses" filter everywhere.
 */
const props = defineProps<{ modelValue?: any }>()
const emit = defineEmits<{ 'update:modelValue': [value: any] }>()

function onChange(event: Event) {
  const target = event.target as HTMLSelectElement
  const numeric = !!(props as any).modelModifiers?.number
  if (target.multiple) {
    const values = Array.from(target.selectedOptions, option => option.value)
    emit('update:modelValue', numeric ? values.map(Number) : values)
    return
  }
  let value: string | number = target.value
  if (numeric && value !== '') value = Number(value)
  emit('update:modelValue', value)
}
</script>

<template>
  <select class="app-select" :value="props.modelValue" v-bind="$attrs" @change="onChange">
    <slot />
  </select>
</template>

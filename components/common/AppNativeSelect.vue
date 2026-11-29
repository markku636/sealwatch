<script setup lang="ts">
/**
 * Shared native select shell. Keeps the real select element (so existing
 * labels, keyboard behaviour and automation selectors keep working) while
 * applying the same visual style as the "All statuses" filter everywhere.
 */
const props = defineProps<{ modelValue?: any }>()
const emit = defineEmits<{ 'update:modelValue': [value: any] }>()
const attrs = useAttrs()
const passthrough = computed(() => {
  const { onChange, ...rest } = attrs
  return rest
})

function onChange(event: Event) {
  const target = event.target as HTMLSelectElement
  const numeric = !!(props as any).modelModifiers?.number
  if (target.multiple) {
    const values = Array.from(target.selectedOptions, option => option.value)
    emit('update:modelValue', numeric ? values.map(Number) : values)
  } else {
    let value: string | number = target.value
    if (numeric && value !== '') value = Number(value)
    emit('update:modelValue', value)
  }
  // Caller handlers must see the updated model, not the previous selection.
  const handler = attrs.onChange as ((event: Event) => void) | undefined
  if (handler) void nextTick(() => handler(event))
}
</script>

<template>
  <select class="app-select" :value="props.modelValue" v-bind="passthrough" @change="onChange">
    <slot />
  </select>
</template>

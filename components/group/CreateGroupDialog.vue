<template>
  <UModal 
    :open="isOpen"
    @update:open="isOpen = $event"
    :title="$t('Create Group')"
    :ui="{ footer: 'justify-end' }"
  >
    <template #default>
      <span class="hidden"></span>
    </template>
    
    <template #body>
      <form @submit.prevent="handleSubmit" class="space-y-4">
        <UFormField :label="$t('Group Name')" required>
          <UInput 
            v-model="formData.name" 
            :placeholder="$t('Enter group name')"
            class="w-full"
          />
        </UFormField>

        <UFormField :label="$t('Description')">
          <UTextarea 
            v-model="formData.description" 
            :placeholder="$t('Optional description for this group')"
            :rows="3"
            class="w-full"
          />
        </UFormField>

        <div class="flex justify-end gap-2 pt-4">
          <UButton variant="ghost" @click="close">
            {{ $t('Cancel') }}
          </UButton>
          <UButton type="submit" color="primary" :loading="loading">
            {{ $t('Create Group') }}
          </UButton>
        </div>
      </form>
    </template>
  </UModal>
</template>

<script setup lang="ts">
interface Group {
  id?: number
  name: string
  description?: string
}

const emit = defineEmits<{
  created: [group: Group]
  closed: []
}>()

const isOpen = defineModel<boolean>('open', { default: false })
const toast = useToast()
const { t } = (useI18n as any)()
const loading = ref(false)

const formData = ref({
  name: '',
  description: ''
})

// Reset when opening
watch(isOpen, (newVal) => {
  if (newVal) {
    formData.value = { name: '', description: '' }
  }
})

async function handleSubmit() {
  if (!formData.value.name.trim()) {
    toast.add({
      title: t('Validation Error'),
      description: t('Group name is required'),
      color: 'error'
    })
    return
  }

  loading.value = true
  try {
    // Create a group monitor (type: group)
    const result = await $fetch('/api/v1/monitors', {
      method: 'POST',
      body: {
        name: formData.value.name,
        type: 'group',
        description: formData.value.description || null,
        active: true
      }
    })

    const created = (result as any)?.data || result
    emit('created', {
      id: created.id,
      name: created.name,
      description: created.description
    })
    
    toast.add({
      title: t('Success'),
      description: t('Group created successfully'),
      color: 'success'
    })
    
    close()
  } catch (error: any) {
    toast.add({
      title: t('Error'),
      description: error.message || t('Failed to create group'),
      color: 'error'
    })
  } finally {
    loading.value = false
  }
}

function close() {
  isOpen.value = false
  emit('closed')
}
</script>

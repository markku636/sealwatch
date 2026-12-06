<script setup lang="ts">
interface StatusPage {
  id?: number
  slug: string
  title: string
  description: string | null
  theme: string
  published: boolean
  showTags: boolean
  customCSS: string | null
  googleAnalyticsId: string | null
  noIndex?: boolean
  icon?: string | null
  footerText?: string | null
  showPoweredBy?: boolean
  showCertificateExpiry?: boolean
  perPage?: number
  autoRefreshInterval?: number
  monitorIds?: number[]
}

interface Props {
  statusPage?: StatusPage | null
  loading?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  statusPage: null,
  loading: false
})

const emit = defineEmits<{
  (e: 'submit', data: any): void
  (e: 'cancel'): void
}>()

// Theme options
const themeOptions = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'auto', label: 'Auto (System)' }
]

// Fetch available monitors


// Form data
const form = ref<StatusPage>({
  slug: '',
  title: '',
  description: '',
  theme: 'auto',
  published: false,
  showTags: true,
  customCSS: '',
  googleAnalyticsId: '',
  noIndex: false,
  icon: '',
  footerText: '',
  showPoweredBy: true,
  showCertificateExpiry: false,
  perPage: 5,
  autoRefreshInterval: 300,
  monitorIds: []
})

// Initialize form with existing data
onMounted(() => {
  if (props.statusPage) {
    form.value = {
      slug: props.statusPage.slug,
      title: props.statusPage.title,
      description: props.statusPage.description || '',
      theme: props.statusPage.theme,
      published: props.statusPage.published,
      showTags: props.statusPage.showTags,
      customCSS: props.statusPage.customCSS || '',
      googleAnalyticsId: props.statusPage.googleAnalyticsId || '',
      noIndex: props.statusPage.noIndex ?? false,
      icon: props.statusPage.icon || '',
      footerText: props.statusPage.footerText || '',
      showPoweredBy: props.statusPage.showPoweredBy ?? true,
      showCertificateExpiry: props.statusPage.showCertificateExpiry ?? false,
      perPage: props.statusPage.perPage ?? 5,
      autoRefreshInterval: props.statusPage.autoRefreshInterval ?? 300,
      monitorIds: props.statusPage.monitorIds || []
    }
  }
})

// Auto-generate slug from title
watch(() => form.value.title, (newTitle) => {
  if (!props.statusPage) {
    form.value.slug = newTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
  }
})

function handleSubmit() {
  emit('submit', { ...form.value })
}

</script>

<template>
  <form class="space-y-6" @submit.prevent="handleSubmit">
    <!-- Basic Info -->
    <div class="space-y-4">
      <UFormField label="Page Title" required>
        <UInput
          v-model="form.title"
          placeholder="e.g., Service Status"
          required
        />
      </UFormField>

      <UFormField label="Slug (URL Path)" required>
        <UInput
          v-model="form.slug"
          placeholder="e.g., service-status"
          :disabled="!!statusPage"
          required
        >
          <template #leading>
            <span class="text-gray-400 text-sm">/status/</span>
          </template>
        </UInput>
        <template #hint>
          <span class="text-xs text-gray-500">
            This will be the URL path: /status/{{ form.slug || 'your-slug' }}
          </span>
        </template>
      </UFormField>

      <UFormField label="Description">
        <UTextarea
          v-model="form.description"
          placeholder="Optional description shown on the status page"
          :rows="2"
        />
      </UFormField>
    </div>

    <!-- Monitors Selection -->
    <div class="pt-4 border-t border-gray-200 dark:border-gray-700">
      <h3 class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-4">
        Select Monitors to Display
      </h3>
      
      <StatusPageMonitorSelector :model-value="form.monitorIds||[]" @update:model-value="form.monitorIds=$event" />
    </div>

    <!-- Appearance -->
    <div class="pt-4 border-t border-gray-200 dark:border-gray-700">
      <h3 class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-4">
        Appearance
      </h3>
      
      <div class="space-y-4">
        <UFormField label="Theme">
          <CommonAppSelect
            v-model="form.theme"
            value-key="value"
            :items="themeOptions.map(t => ({ label: t.label, value: t.value }))"
          />
        </UFormField>

        <UCheckbox
          v-model="form.showTags"
          label="Show monitor tags"
        />

        <UFormField label="Custom CSS">
          <UTextarea
            v-model="form.customCSS"
            placeholder="/* Your custom CSS */"
            :rows="3"
            class="font-mono text-sm"
          />
        </UFormField>
      </div>
    </div>

    <!-- Analytics -->
    <div class="pt-4 border-t border-gray-200 dark:border-gray-700">
      <h3 class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-4">
        Analytics
      </h3>
      
      <UFormField label="Google Analytics ID">
        <UInput
          v-model="form.googleAnalyticsId"
          placeholder="e.g., G-XXXXXXXXXX"
        />
      </UFormField>
    </div>

    <!-- Display settings -->
    <div class="space-y-4 pt-4 border-t border-gray-200 dark:border-gray-700">
      <h3 class="font-medium">Display & branding</h3>
      <UFormField label="Icon URL">
        <UInput v-model="form.icon" placeholder="/icon.svg" />
      </UFormField>
      <UFormField label="Footer text">
        <UTextarea v-model="form.footerText" :rows="2" placeholder="Optional footer message" />
      </UFormField>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField label="Monitors per page">
          <UInput v-model.number="form.perPage" type="number" min="1" max="50" />
        </UFormField>
        <UFormField label="Auto refresh (seconds)">
          <UInput v-model.number="form.autoRefreshInterval" type="number" min="0" max="3600" />
        </UFormField>
      </div>
      <div class="flex flex-wrap gap-4">
        <UCheckbox v-model="form.showCertificateExpiry" label="Show certificate expiry" />
        <UCheckbox v-model="form.showPoweredBy" label="Show powered by" />
      </div>
    </div>

    <!-- Publish Status -->
    <div class="pt-4 border-t border-gray-200 dark:border-gray-700">
      <UCheckbox
        v-model="form.published"
        label="Publish this status page (make it publicly accessible)"
      />
      <UCheckbox
        v-model="form.noIndex"
        label="Hide from search engines (noindex, nofollow)"
      />
    </div>

    <!-- Actions -->
    <div class="flex justify-end gap-3 pt-4">
      <UButton variant="ghost" @click="emit('cancel')">
        Cancel
      </UButton>
      <UButton type="submit" :loading="loading">
        {{ statusPage ? 'Update' : 'Create' }}
      </UButton>
    </div>
  </form>
</template>

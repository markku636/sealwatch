<template>
  <div class="section-card">
    <h4 class="text-lg font-semibold text-gray-900 dark:text-white mb-6">{{ $t('Appearance') }}</h4>

    <form @submit.prevent="saveAppearance" class="space-y-6">
      <!-- Theme -->
      <div>
        <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">{{ $t('appearanceTheme') }}</label>
        <div class="flex gap-4">
          <button v-for="t in themeOptions" :key="t.value" type="button"
            class="flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition-all text-gray-900 dark:text-white"
            :class="theme === t.value ? 'border-green-500 bg-gray-200 dark:bg-gray-700' : 'border-gray-300 dark:border-gray-600 hover:border-gray-400 dark:hover:border-gray-500'"
            @click="setTheme(t.value)">
            <span class="text-2xl">{{ t.icon }}</span>
            <span class="text-gray-900 dark:text-white">{{ $t(t.label) }}</span>
          </button>
        </div>
      </div>

      <!-- Primary Color -->
      <div>
        <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">{{ $t('appearancePrimaryColor') }}</label>
        <div class="flex gap-3 flex-wrap">
          <button v-for="color in colorOptions" :key="color.value" type="button"
            class="w-10 h-10 rounded-full border-2 flex items-center justify-center transition-all"
            :class="primaryColor === color.value ? 'border-gray-900 dark:border-white scale-110' : 'border-transparent'"
            :style="{ backgroundColor: color.hex }" :title="$t(color.label)"
            @click="primaryColor = color.value">
            <svg v-if="primaryColor === color.value" class="w-5 h-5 text-white" fill="currentColor" viewBox="0 0 20 20">
              <path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" />
            </svg>
          </button>
        </div>
      </div>

      <!-- Language -->
      <div>
        <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{{ $t('appearanceLanguage') }}</label>
        <CommonLanguageSelector />
        <p class="text-xs text-gray-500 mt-1">{{ $t('appearanceSelectLanguage') }}</p>
      </div>

      <!-- Uptime Display -->
      <div>
        <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">{{ $t('appearanceUptimeStyle') }}</label>
        <div class="space-y-2">
          <label class="flex items-center gap-2 cursor-pointer">
            <input v-model="uptimeDisplayStyle" type="radio" name="uptimeStyle" value="percentage" />
            <span class="text-gray-700 dark:text-gray-300">{{ $t('Percentage (99.99%)') }}</span>
          </label>
          <label class="flex items-center gap-2 cursor-pointer">
            <input v-model="uptimeDisplayStyle" type="radio" name="uptimeStyle" value="nines" />
            <span class="text-gray-700 dark:text-gray-300">{{ $t('Nines (4 nines)') }}</span>
          </label>
        </div>
      </div>

      <!-- Heartbeat Bar Style -->
      <div>
        <p class="text-xs text-secondary mb-2">{{ $t('appearanceCompatNote') }}</p>
        <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">{{ $t('appearanceHeartbeatStyle') }}</label>
        <div class="flex gap-4">
          <button v-for="style in heartbeatBarOptions" :key="style.value" type="button"
            class="flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition-all text-gray-900 dark:text-white"
            :class="heartbeatBarStyle === style.value ? 'border-green-500 bg-gray-200 dark:bg-gray-700' : 'border-gray-300 dark:border-gray-600 hover:border-gray-400 dark:hover:border-gray-500'"
            @click="heartbeatBarStyle = style.value">
            <span class="text-gray-900 dark:text-white">{{ $t(style.label) }}</span>
          </button>
        </div>
      </div>

      <!-- Elapsed Time Style -->
      <div>
        <p class="text-xs text-secondary mb-2">{{ $t('appearanceCompatNote') }}</p>
        <label class="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">{{ $t('appearanceElapsedStyle') }}</label>
        <div class="flex gap-4 flex-wrap">
          <button v-for="style in elapsedTimeOptions" :key="style.value" type="button"
            class="flex flex-col items-center gap-2 p-3 rounded-lg border-2 transition-all text-gray-900 dark:text-white"
            :class="elapsedTimeStyle === style.value ? 'border-green-500 bg-gray-200 dark:bg-gray-700' : 'border-gray-300 dark:border-gray-600 hover:border-gray-400 dark:hover:border-gray-500'"
            @click="elapsedTimeStyle = style.value">
            <span class="text-gray-900 dark:text-white text-sm">{{ $t(style.label) }}</span>
          </button>
        </div>
      </div>

      <!-- Show Certificate Expiry -->
      <div>
        <p class="text-xs text-secondary mb-2">{{ $t('appearancePageNote') }}</p>
        <label class="flex items-center gap-2 cursor-pointer">
          <input v-model="showCertificateExpiry" type="checkbox" />
          <span class="text-gray-700 dark:text-gray-300">{{ $t('appearanceCertificate') }}</span>
        </label>
      </div>

      <div class="pt-4">
        <button type="submit" class="btn btn-primary" :disabled="loading">
          {{ loading ? $t('Saving...') : $t('Save') }}
        </button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
const toast = useToast()
const { appearanceSettings, loadAppearanceSettings, saveAppearanceSettings, applyAppearance } = useAppearanceSettings()
const { locale, t } = (useI18n as any)()

// Local form state so users can edit without immediately persisting
const theme = ref<'light' | 'dark' | 'system' | 'auto'>('system')
const primaryColor = ref('green')
const language = ref('en')
const uptimeDisplayStyle = ref<'percentage' | 'nines'>('percentage')
const heartbeatBarStyle = ref<'normal' | 'bottom' | 'none'>('normal')
const elapsedTimeStyle = ref<'no-line' | 'with-line' | 'none'>('no-line')
const showCertificateExpiry = ref(true)
const loading = ref(false)

// Keep the language field aligned with the current i18n locale
watch(locale, (newLocale) => {
  language.value = newLocale as string
}, { immediate: true })

const syncFromStore = () => {
  theme.value = appearanceSettings.value.theme || 'system'
  primaryColor.value = appearanceSettings.value.primaryColor || 'green'
  language.value = appearanceSettings.value.language || 'en'
  uptimeDisplayStyle.value = appearanceSettings.value.uptimeDisplayStyle || 'percentage'
  heartbeatBarStyle.value = appearanceSettings.value.heartbeatBarStyle || 'normal'
  elapsedTimeStyle.value = appearanceSettings.value.elapsedTimeStyle || 'no-line'
  showCertificateExpiry.value = appearanceSettings.value.showCertificateExpiry ?? true
}

// Load settings on mount
onMounted(async () => {
  await loadAppearanceSettings()
  syncFromStore()
})

// Set theme and apply immediately
const setTheme = (newTheme: 'light' | 'dark' | 'system' | 'auto') => {
  theme.value = newTheme
  applyAppearance({ ...appearanceSettings.value, theme: newTheme })
}

const themeOptions = [
  { value: 'light', label: 'Light', icon: '☀️' },
  { value: 'dark', label: 'Dark', icon: '🌙' },
  { value: 'system', label: 'Auto', icon: '💻' }
] as const

const heartbeatBarOptions = [
  { value: 'normal', label: 'Normal' },
  { value: 'bottom', label: 'Bottom' },
  { value: 'none', label: 'None' }
] as const

const elapsedTimeOptions = [
  { value: 'no-line', label: 'No Line' },
  { value: 'with-line', label: 'With Line' },
  { value: 'none', label: 'None' }
] as const

const colorOptions = [
  { value: 'green', label: 'Green', hex: '#5cdd8b' },
  { value: 'blue', label: 'Blue', hex: '#3b82f6' },
  { value: 'purple', label: 'Purple', hex: '#8b5cf6' },
  { value: 'red', label: 'Red', hex: '#ef4444' },
  { value: 'orange', label: 'Orange', hex: '#f97316' },
  { value: 'pink', label: 'Pink', hex: '#ec4899' }
]

const languageOptions = [
  { value: 'en', label: 'English' },
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'zh-CN', label: '简体中文' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' }
]

const saveAppearance = async () => {
  loading.value = true
  try {
    const result = await saveAppearanceSettings({
      theme: theme.value,
      primaryColor: primaryColor.value,
      uptimeDisplayStyle: uptimeDisplayStyle.value,
      heartbeatBarStyle: heartbeatBarStyle.value,
      elapsedTimeStyle: elapsedTimeStyle.value,
      showCertificateExpiry: showCertificateExpiry.value,
      language: language.value,
    })

    if (result.success) {
      toast.add({ title: t('Success'), description: t('Appearance saved'), color: 'success' })
    } else {
      toast.add({ title: t('Error'), description: result.error || t('Failed to save'), color: 'error' })
    }
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error.data?.message || t('Failed to save'), color: 'error' })
  } finally {
    loading.value = false
  }
}
</script>

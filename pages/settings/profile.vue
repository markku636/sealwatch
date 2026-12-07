<script setup lang="ts">
definePageMeta({ middleware: ['auth'] })
const toast = useToast()
const { t } = (useI18n as any)()
const { data: profile, pending, error, refresh } = await useFetch<any>('/api/auth/profile', { headers: useRequestHeaders(['cookie']) })
const timezone = ref('UTC'), saving = ref(false), saveError = ref(''), saved = ref(false)
watch(profile, value => { if (value) timezone.value = value.timezone || 'UTC' }, { immediate: true })
const createdLabel = ref(''), interactive = ref(false)
onMounted(() => {
  interactive.value = true
  if (profile.value?.createdAt) createdLabel.value = new Date(profile.value.createdAt).toLocaleString()
})
const commonTimezones = ['UTC', 'Asia/Taipei', 'Asia/Tokyo', 'Asia/Shanghai', 'Europe/London', 'America/Los_Angeles', 'America/New_York']

function useBrowserTimezone() {
  try {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (detected) timezone.value = detected
  } catch { /* keep the current value */ }
}

async function save() {
  if (!interactive.value || saving.value) return
  saving.value = true
  saveError.value = ''
  saved.value = false
  try {
    await $fetch('/api/auth/profile', { method: 'PUT', body: { timezone: timezone.value } })
    await refresh()
    saved.value = true
    toast.add({ title: t('Success'), description: t('Profile saved'), color: 'success' })
  } catch (e: any) {
    saveError.value = e.data?.message || t('Unable to save profile')
    toast.add({ title: t('Error'), description: saveError.value, color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="max-w-6xl space-y-6">
    <p v-if="pending" role="status">{{ $t('Loading profile…') }}</p>
    <div v-else-if="error" role="alert" class="section-card space-y-3">
      <p>{{ $t('Unable to load your profile.') }}</p>
      <button class="btn btn-secondary" @click="refresh()">{{ $t('Retry') }}</button>
    </div>
    <template v-else-if="profile">
      <section class="section-card">
        <div class="flex items-center gap-4 mb-6">
          <div class="rounded-full bg-emerald-500/15 text-emerald-400 w-14 h-14 flex items-center justify-center text-xl font-semibold" aria-hidden="true">{{ profile.username.charAt(0).toUpperCase() }}</div>
          <div class="min-w-0">
            <h3 class="text-xl font-semibold break-words">{{ profile.username }}</h3>
            <p class="text-sm text-gray-400">{{ $t('Your account') }}</p>
          </div>
        </div>

        <form class="space-y-6" @submit.prevent="save">
          <div class="grid gap-5 sm:grid-cols-2">
            <div>
              <label for="profile-username" class="block text-sm font-medium mb-1">{{ $t('Username') }}</label>
              <input
                id="profile-username"
                :value="profile.username"
                readonly
                :aria-label="$t('Profile username')"
                class="input-field w-full cursor-default opacity-80"
              />
              <p class="text-xs text-gray-400 mt-1">{{ $t('Username cannot be changed here.') }}</p>
            </div>
            <div>
              <label for="profile-timezone" class="block text-sm font-medium mb-1">{{ $t('Timezone') }} <span class="text-red-400">*</span></label>
              <input
                id="profile-timezone"
                v-model="timezone"
                :disabled="!interactive || saving"
                :aria-label="$t('Profile timezone')"
                class="input-field w-full"
                maxlength="100"
                :placeholder="$t('UTC or Asia/Taipei')"
                required
              />
              <p class="text-xs text-gray-400 mt-1"><i18n-t keypath="Use an IANA timezone name, e.g. {example}." tag="span" scope="global"><template #example><code>Asia/Taipei</code></template></i18n-t></p>
              <button type="button" class="btn btn-secondary btn-sm mt-2" :disabled="!interactive || saving" @click="useBrowserTimezone">{{ $t('Use my browser timezone') }}</button>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-3">
            <button class="btn btn-primary" :disabled="!interactive || saving">{{ saving ? $t('Saving…') : $t('Save profile') }}</button>
            <p v-if="saveError" role="alert" class="text-sm text-red-400">{{ saveError }}</p>
            <p v-else-if="saved" role="status" class="text-sm text-emerald-400">{{ $t('Profile saved.') }}</p>
          </div>
        </form>
      </section>

      <section class="section-card">
        <h3 class="font-semibold mb-2">{{ $t('Member since') }}</h3>
        <time :datetime="profile.createdAt">{{ createdLabel || profile.createdAt.slice(0, 10) }}</time>
      </section>
    </template>

    <section class="section-card">
      <h3 class="font-semibold mb-4">{{ $t('Account settings') }}</h3>
      <div class="grid sm:grid-cols-2 gap-3">
        <NuxtLink
          v-for="link in [
            { to: '/settings/security', name: $t('Security and two-factor authentication') },
            { to: '/settings/appearance', name: $t('Appearance') },
            { to: '/settings/notifications', name: $t('Notifications') },
            { to: '/settings/api-keys', name: $t('API keys') },
          ]"
          :key="link.to"
          :to="link.to"
          class="rounded-lg border border-current/10 p-3 hover:bg-gray-500/10"
        >{{ link.name }}</NuxtLink>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ middleware: ['auth'] })

const toast = useToast()
const { t } = (useI18n as any)()

// Cloudflare Tunnel status
const cloudflaredInstalled = ref<boolean | null>(null)
const cloudflaredRunning = ref(false)
const cloudflareTunnelToken = ref('')
const tokenConfigured = ref(false)
const clearToken = ref(false)
const cloudflaredMessage = ref('')
const currentPassword = ref('')
const loading = ref(false)

// Trust Proxy settings
const trustProxy = ref(false)

// Modal states
const showStopConfirm = ref(false)

onMounted(async () => {
  await fetchCloudflaredStatus()
  await fetchSettings()
})

async function fetchCloudflaredStatus() {
  try {
    const result = await $fetch('/api/cloudflared/status') as any
    cloudflaredInstalled.value = result.installed
    cloudflaredRunning.value = result.running
    cloudflaredMessage.value = result.message || ''
  } catch (error) {
    cloudflaredInstalled.value = false
  }
}

async function fetchSettings() {
  try {
    const result = await $fetch('/api/settings') as any
    tokenConfigured.value = !!result.cloudflareTunnelTokenConfigured
    trustProxy.value = result.trustProxy || false
  } catch (error) {
    console.error('Failed to fetch settings')
  }
}

async function startCloudflared() {
  if (!cloudflareTunnelToken.value && !tokenConfigured.value) {
    toast.add({ title: t('Error'), description: t('Please enter a Cloudflare Tunnel token'), color: 'error' })
    return
  }
  
  loading.value = true
  try {
    await $fetch('/api/cloudflared/start', {
      method: 'POST',
      body: { token: cloudflareTunnelToken.value }
    })
    toast.add({ title: t('Success'), description: t('Cloudflared started successfully'), color: 'success' })
    await fetchCloudflaredStatus()
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error.data?.message || t('Failed to start cloudflared'), color: 'error' })
  } finally {
    loading.value = false
  }
}

async function stopCloudflared() {
  loading.value = true
  try {
    await $fetch('/api/cloudflared/stop', {
      method: 'POST',
      body: { password: currentPassword.value }
    })
    toast.add({ title: t('Success'), description: t('Cloudflared stopped'), color: 'success' })
    showStopConfirm.value = false
    currentPassword.value = ''
    await fetchCloudflaredStatus()
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error.data?.message || t('Failed to stop cloudflared'), color: 'error' })
  } finally {
    loading.value = false
  }
}

async function removeToken() {
  cloudflareTunnelToken.value = ''
  clearToken.value = true
  await saveSettings()
}

async function saveSettings() {
  try {
    await $fetch('/api/settings', {
      method: 'PUT',
      body: {
        ...(clearToken.value || cloudflareTunnelToken.value ? { cloudflareTunnelToken: cloudflareTunnelToken.value } : {}),
        trustProxy: trustProxy.value
      }
    })
    tokenConfigured.value = !!cloudflareTunnelToken.value
    clearToken.value = false
    toast.add({ title: t('Success'), description: t('Settings saved'), color: 'success' })
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error.data?.message || t('Failed to save settings'), color: 'error' })
  }
}
</script>

<template>
  <div class="space-y-8">
    <!-- Cloudflare Tunnel -->
    <div class="section-card">
      <h4 class="text-lg font-semibold text-primary mb-4">Cloudflare Tunnel</h4>
      
      <!-- Status -->
      <div class="space-y-2 mb-4">
        <div class="flex items-center gap-2">
          <span class="text-secondary">cloudflared:</span>
          <span v-if="cloudflaredInstalled === true" class="text-emerald-500">{{ $t('Installed') }}</span>
          <span v-else-if="cloudflaredInstalled === false" class="text-red-500">{{ $t('Not installed') }}</span>
          <span v-else class="text-tertiary">{{ $t('Checking...') }}</span>
        </div>
        
        <div v-if="cloudflaredInstalled" class="flex items-center gap-2">
          <span class="text-secondary">{{ $t('Status:') }}</span>
          <span v-if="cloudflaredRunning" class="text-emerald-500">{{ $t('Running') }}</span>
          <span v-else class="text-red-500">{{ $t('Not running') }}</span>
        </div>

        <div v-if="cloudflaredMessage" class="mt-2">
          <span class="text-secondary">{{ $t('Message:') }}</span>
          <pre class="code-block mt-1">{{ cloudflaredMessage }}</pre>
        </div>
      </div>

      <!-- Installation Guide -->
      <p v-if="cloudflaredInstalled === false" class="text-secondary mb-4">
        {{ $t('To use Cloudflare Tunnel, you need to install cloudflared. Visit') }} 
        <a href="https://developers.cloudflare.com/cloudflare-one/connections/connect-apps/install-and-setup/installation/" 
           target="_blank" class="link">
          {{ $t('Cloudflare\'s website') }}
        </a> {{ $t('for installation instructions.') }}
      </p>

      <!-- Token Input -->
      <div v-if="cloudflaredInstalled" class="space-y-4">
        <UFormField :label="$t('Cloudflare Tunnel Token')">
          <UInput
            v-model="cloudflareTunnelToken"
            type="password"
            :disabled="cloudflaredRunning"
            :placeholder="tokenConfigured ? $t('Configured — leave blank to keep') : $t('Enter your Cloudflare Tunnel token')"
          />
          <template #hint>
            <div class="text-xs text-tertiary mt-1">
              <a v-if="cloudflareTunnelToken && !cloudflaredRunning" 
                 @click.prevent="removeToken" 
                 class="text-red-400 hover:underline cursor-pointer mr-4">
                {{ $t('Remove Token') }}
              </a>
              <span>{{ $t('Don\'t know how to get the token?') }} </span>
              <a href="https://github.com/louislam/uptime-kuma/wiki/Reverse-Proxy-with-Cloudflare-Tunnel" 
                 target="_blank" class="link">
                {{ $t('Read the guide') }}
              </a>
            </div>
          </template>
        </UFormField>

        <!-- Start/Stop Buttons -->
        <div class="flex gap-2">
          <UButton 
            v-if="!cloudflaredRunning" 
            @click="startCloudflared"
            :loading="loading"
            color="primary"
          >
            {{ $t('Start cloudflared') }}
          </UButton>
          
          <UButton 
            v-if="cloudflaredRunning" 
            @click="showStopConfirm = true"
            color="error"
          >
            {{ $t('Stop cloudflared') }}
          </UButton>
        </div>
      </div>
    </div>

    <!-- Other Reverse Proxy -->
    <div class="section-card">
      <h4 class="text-lg font-semibold text-primary mb-4">{{ $t('Other Software') }}</h4>
      <p class="text-secondary">
        {{ $t('For other reverse proxy software like nginx, Apache, and Traefik, please read the') }} 
        <a href="https://github.com/louislam/uptime-kuma/wiki/Reverse-Proxy" 
           target="_blank" class="link">
          {{ $t('Reverse Proxy Wiki') }}
        </a>.
      </p>
    </div>

    <!-- HTTP Headers -->
    <div class="section-card">
      <h4 class="text-lg font-semibold text-primary mb-4">{{ $t('HTTP Headers') }}</h4>
      
      <UFormField :label="$t('Trust Proxy')">
        <p class="text-xs text-amber-500 mb-2">{{ $t('Compatibility setting — stored but not applied by this runtime. Client IP handling is managed by the ingress/proxy configuration.') }}</p>
        <div class="space-y-2">
          <label class="flex items-center gap-2 cursor-pointer">
            <input v-model="trustProxy" type="radio" name="trustProxy" :value="true" class="checkbox" />
            <span class="text-secondary">{{ $t('Yes (Recommended if using a reverse proxy)') }}</span>
          </label>
          <label class="flex items-center gap-2 cursor-pointer">
            <input v-model="trustProxy" type="radio" name="trustProxy" :value="false" class="checkbox" />
            <span class="text-secondary">{{ $t('No') }}</span>
          </label>
        </div>
        <template #hint>
          <p class="text-xs text-tertiary mt-2">
            {{ $t('Legacy preference kept for configuration compatibility; this deployment does not read it when resolving client addresses.') }}
          </p>
        </template>
      </UFormField>

      <div class="mt-4">
        <UButton @click="saveSettings" color="primary">{{ $t('Save') }}</UButton>
      </div>
    </div>

    <!-- Stop Confirmation Modal -->
    <UModal 
      :open="showStopConfirm"
      @update:open="showStopConfirm = $event"
      :title="$t('Stop Cloudflared?')"
      :ui="{ footer: 'justify-end' }"
    >
      <template #default>
        <span class="hidden"></span>
      </template>
      
      <template #body>
        <div class="space-y-4">
          <p class="text-secondary">
            {{ $t('The current connection may be lost if you are currently connecting via Cloudflare Tunnel. Are you sure you want to stop it?') }}
          </p>
          <p class="text-amber-500 text-sm">
            {{ $t('If authentication is disabled, cloudflared cannot be stopped for security reasons.') }}
          </p>
          
          <UFormField :label="$t('Current Password')">
            <UInput
              v-model="currentPassword"
              type="password"
              :placeholder="$t('Enter your password to confirm')"
            />
          </UFormField>
        </div>
      </template>

      <template #footer="{ close }">
        <UButton variant="ghost" @click="close">{{ $t('Cancel') }}</UButton>
        <UButton color="error" @click="stopCloudflared" :loading="loading">
          {{ $t('Stop cloudflared') }}
        </UButton>
      </template>
    </UModal>
  </div>
</template>

<template>
  <UModal 
    :open="isOpen"
    @update:open="isOpen = $event"
    :title="$t('Setup 2FA')"
    :ui="{ footer: 'justify-end' }"
  >
    <template #default>
      <span class="hidden"></span>
    </template>
    
    <template #header>
      <div class="flex items-center gap-2">
        <span>{{ $t('Setup 2FA') }}</span>
        <span v-if="twoFAStatus === true" class="badge badge-success text-xs">{{ $t('Active') }}</span>
        <span v-if="twoFAStatus === false" class="badge bg-gray-600 text-xs">{{ $t('Inactive') }}</span>
      </div>
    </template>

    <template #body>

      <div class="space-y-4">
        <!-- QR Code for setup -->
        <div v-if="uri && !twoFAStatus" class="text-center">
          <div class="bg-white p-4 rounded-lg inline-block mb-4">
            <img :src="qrCodeUrl" :alt="$t('2FA QR Code')" class="w-48 h-48" />
          </div>
          <p class="text-sm text-gray-400 mb-2">{{ $t('Scan this QR code with your authenticator app') }}</p>
          <button 
            v-if="!showUri" 
            @click="showUri = true" 
            class="text-sm text-blue-400 hover:text-blue-300"
          >
            {{ $t('Show setup key') }}
          </button>
          <p v-if="showUri" class="text-xs text-gray-500 break-all bg-gray-800 p-2 rounded mt-2">
            {{ uri }}
          </p>
        </div>

        <!-- Password input (for enable/disable) -->
        <div v-if="!uri || twoFAStatus">
          <label class="block text-sm font-medium text-gray-300 mb-2">{{ $t('Current Password') }}</label>
          <input 
            v-model="currentPassword" 
            type="password" 
            class="input w-full"
            autocomplete="current-password"
            :placeholder="$t('Enter your password')"
          />
        </div>

        <!-- Enable 2FA button -->
        <UButton 
          v-if="!uri && !twoFAStatus" 
          @click="prepare2FA" 
          :disabled="!currentPassword"
          :loading="processing"
          color="primary"
          class="w-full"
        >
          {{ $t('Enable 2FA') }}
        </UButton>

        <!-- Disable 2FA button -->
        <UButton 
          v-if="twoFAStatus" 
          @click="confirmDisable2FA" 
          :disabled="!currentPassword"
          :loading="processing"
          color="error"
          class="w-full"
        >
          {{ $t('Disable 2FA') }}
        </UButton>

        <!-- Token verification -->
        <div v-if="uri && !twoFAStatus" class="mt-6">
          <label class="block text-sm font-medium text-gray-300 mb-2">{{ $t('Verify Token') }}</label>
          <p class="text-xs text-gray-500 mb-2">{{ $t('Enter the 6-digit code from your authenticator app') }}</p>
          <div class="flex gap-2">
            <input 
              v-model="token" 
              type="text" 
              maxlength="6"
              class="input flex-1 text-center text-xl tracking-widest"
              placeholder="000000"
              autocomplete="one-time-code"
            />
            <UButton @click="verifyToken" :disabled="!token || token.length !== 6" variant="outline">
              {{ $t('Verify') }}
            </UButton>
          </div>
          <p v-if="tokenValid" class="text-sm text-emerald-400 mt-2">
            <UIcon name="i-heroicons-check-circle" class="w-4 h-4 inline" />
            {{ $t('Token verified successfully!') }}
          </p>
        </div>

        <!-- Save button (after token verification) -->
        <UButton 
          v-if="uri && !twoFAStatus && tokenValid" 
          @click="save2FA" 
          :loading="processing"
          color="primary"
          class="w-full"
        >
          {{ $t('Save & Enable 2FA') }}
        </UButton>
      </div>
    </template>

    <template #footer="{ close }">
      <UButton variant="ghost" @click="close" :disabled="processing">
        {{ $t('Close') }}
      </UButton>
    </template>
  </UModal>

  <!-- Confirm Disable Modal -->
  <UModal 
    v-model:open="showDisableConfirm" 
    :title="$t('Disable 2FA')"
    :description="$t('Are you sure you want to disable two-factor authentication? This will make your account less secure.')"
    :ui="{ footer: 'justify-end' }"
  >
    <template #footer="{ close }">
      <UButton variant="ghost" @click="close">{{ $t('Cancel') }}</UButton>
      <UButton color="error" @click="disable2FA" :loading="processing">
        {{ $t('Disable 2FA') }}
      </UButton>
    </template>
  </UModal>
</template>

<script setup lang="ts">
const toast = useToast()
const { t } = (useI18n as any)()

const isOpen = defineModel<boolean>({ default: false })

const currentPassword = ref('')
const processing = ref(false)
const uri = ref<string | null>(null)
const token = ref('')
const tokenValid = ref(false)
const twoFAStatus = ref<boolean | null>(null)
const showUri = ref(false)
const showDisableConfirm = ref(false)

// Generate QR code URL using Google Charts API
const qrCodeUrl = computed(() => {
  if (!uri.value) return ''
  return `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(uri.value)}`
})

// Get 2FA status
const getStatus = async () => {
  try {
    const res = await $fetch<{ enabled: boolean }>('/api/auth/2fa/status')
    twoFAStatus.value = res.enabled
  } catch (e: any) {
    console.error('Failed to get 2FA status:', e)
  }
}

// Prepare 2FA (generate secret)
const prepare2FA = async () => {
  processing.value = true
  try {
    const res = await $fetch<{ secret: string; qrCode: string }>('/api/auth/2fa/setup', {
      method: 'POST'
    })
    uri.value = res.qrCode
    currentPassword.value = ''
  } catch (e: any) {
    toast.add({ 
      title: t('Error'), 
      description: e.data?.message || t('Failed to prepare 2FA'), 
      color: 'error' 
    })
  } finally {
    processing.value = false
  }
}

// Verify token
const verifyToken = async () => {
  try {
    const res = await $fetch<{ ok: boolean }>('/api/auth/2fa/verify', {
      method: 'POST',
      body: { token: token.value }
    })
    tokenValid.value = res.ok
    if (res.ok) {
      // 2FA is now enabled
      twoFAStatus.value = true
      toast.add({ title: t('Success'), description: t('2FA enabled successfully'), color: 'success' })
      isOpen.value = false
    } else {
      toast.add({ title: t('Invalid Token'), description: t('Please try again'), color: 'error' })
    }
  } catch (e: any) {
    toast.add({ 
      title: t('Error'), 
      description: e.data?.message || t('Failed to verify token'), 
      color: 'error' 
    })
  }
}

// Save 2FA (no longer needed as verify enables it)
const save2FA = async () => {
  // Verify token will enable 2FA
  await verifyToken()
}

// Confirm disable
const confirmDisable2FA = () => {
  showDisableConfirm.value = true
}

// Disable 2FA
const disable2FA = async () => {
  processing.value = true
  try {
    await $fetch('/api/auth/2fa/disable', {
      method: 'POST',
      body: { password: currentPassword.value }
    })
    toast.add({ title: t('Success'), description: t('2FA disabled successfully'), color: 'success' })
    twoFAStatus.value = false
    currentPassword.value = ''
    showDisableConfirm.value = false
    isOpen.value = false
  } catch (e: any) {
    toast.add({ 
      title: t('Error'), 
      description: e.data?.message || t('Failed to disable 2FA'), 
      color: 'error' 
    })
  } finally {
    processing.value = false
  }
}

// Reset state when modal opens
watch(isOpen, (newVal) => {
  if (newVal) {
    getStatus()
    uri.value = null
    token.value = ''
    tokenValid.value = false
    currentPassword.value = ''
    showUri.value = false
  }
})
</script>

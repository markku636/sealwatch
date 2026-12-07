<template>
  <div class="space-y-4">
    <UFormField :label="$t('Authentication Type')">
      <CommonAppSelect
        v-model="formData.authMethod"
        :items="authMethods"
        value-key="value"
        label-key="label"
        class="w-full"
        @update:model-value="emitUpdate"
      />
    </UFormField>

    <!-- Basic Auth -->
    <template v-if="formData.authMethod === 'basic'">
      <UFormField :label="$t('Username')">
        <UInput 
          v-model="formData.basicAuthUser"
          :placeholder="$t('Username')"
          class="w-full"
          @blur="emitUpdate"
        />
      </UFormField>
      <UFormField :label="$t('Password')">
        <HiddenInput 
          v-model="formData.basicAuthPass"
          :placeholder="$t('Password')"
          @blur="emitUpdate"
        />
      </UFormField>
    </template>

    <!-- NTLM Auth -->
    <template v-if="formData.authMethod === 'ntlm'">
      <UFormField :label="$t('Domain')">
        <UInput 
          v-model="formData.authDomain"
          placeholder="DOMAIN"
          class="w-full"
          @blur="emitUpdate"
        />
      </UFormField>
      <UFormField :label="$t('Workstation')">
        <UInput 
          v-model="formData.authWorkstation"
          placeholder="WORKSTATION"
          class="w-full"
          @blur="emitUpdate"
        />
      </UFormField>
      <UFormField :label="$t('Username')">
        <UInput 
          v-model="formData.basicAuthUser"
          :placeholder="$t('Username')"
          class="w-full"
          @blur="emitUpdate"
        />
      </UFormField>
      <UFormField :label="$t('Password')">
        <HiddenInput 
          v-model="formData.basicAuthPass"
          :placeholder="$t('Password')"
          @blur="emitUpdate"
        />
      </UFormField>
    </template>

    <!-- mTLS -->
    <template v-if="formData.authMethod === 'mtls'">
      <UFormField :label="$t('PFX/P12 Certificate (Base64)')">
        <UTextarea 
          v-model="formData.tlsCert"
          :placeholder="$t('Paste base64-encoded certificate...')"
          :rows="3"
          class="w-full font-mono text-sm"
          @blur="emitUpdate"
        />
      </UFormField>
      <UFormField :label="$t('Certificate Password')">
        <HiddenInput 
          v-model="formData.tlsCertPassword"
          :placeholder="$t('Certificate password (if any)')"
          @blur="emitUpdate"
        />
      </UFormField>
      <p class="text-sm text-gray-500">
        {{ $t('You can also provide PEM certificates:') }}
      </p>
      <UFormField :label="$t('CA Certificate (PEM)')">
        <UTextarea 
          v-model="formData.tlsCa"
          placeholder="-----BEGIN CERTIFICATE-----"
          :rows="3"
          class="w-full font-mono text-sm"
          @blur="emitUpdate"
        />
      </UFormField>
      <UFormField :label="$t('Client Key (PEM)')">
        <UTextarea 
          v-model="formData.tlsKey"
          placeholder="-----BEGIN PRIVATE KEY-----"
          :rows="3"
          class="w-full font-mono text-sm"
          @blur="emitUpdate"
        />
      </UFormField>
    </template>

    <!-- OAuth2 CC -->
    <template v-if="formData.authMethod === 'oauth2-cc'">
      <UFormField :label="$t('OAuth2 Token URL')">
        <UInput 
          v-model="formData.oauth2TokenUrl"
          placeholder="https://auth.example.com/oauth/token"
          class="w-full"
          @blur="emitUpdate"
        />
      </UFormField>
      <UFormField :label="$t('Client ID')">
        <UInput 
          v-model="formData.oauth2ClientId"
          placeholder="client_id"
          class="w-full"
          @blur="emitUpdate"
        />
      </UFormField>
      <UFormField :label="$t('Client Secret')">
        <HiddenInput 
          v-model="formData.oauth2ClientSecret"
          placeholder="client_secret"
          @blur="emitUpdate"
        />
      </UFormField>
      <UFormField :label="$t('Scopes')">
        <UInput 
          v-model="formData.oauth2Scopes"
          placeholder="scope1 scope2"
          class="w-full"
          @blur="emitUpdate"
        />
        <template #hint>
          {{ $t('Space-separated list of scopes') }}
        </template>
      </UFormField>
    </template>
  </div>
</template>

<script setup lang="ts">
interface AuthData {
  authMethod?: string | null
  basicAuthUser?: string
  basicAuthPass?: string
  authDomain?: string
  authWorkstation?: string
  tlsCert?: string
  tlsCertPassword?: string
  tlsCa?: string
  tlsKey?: string
  oauth2TokenUrl?: string
  oauth2ClientId?: string
  oauth2ClientSecret?: string
  oauth2Scopes?: string
}

const props = defineProps<{
  modelValue: AuthData
}>()

const emit = defineEmits<{
  'update:modelValue': [data: AuthData]
}>()

const { t } = (useI18n as any)()

const formData = ref<AuthData>({})

// Sync with props
watch(() => props.modelValue, (newVal) => {
  formData.value = { ...newVal }
}, { immediate: true, deep: true })

const authMethods = computed(() => [
  { value: null, label: t('None') },
  { value: 'basic', label: t('Basic Authentication') },
  { value: 'ntlm', label: 'NTLM' },
  { value: 'mtls', label: t('mTLS (Client Certificate)') },
  { value: 'oauth2-cc', label: t('OAuth2 Client Credentials') }
])

function emitUpdate() {
  emit('update:modelValue', { ...formData.value })
}
</script>

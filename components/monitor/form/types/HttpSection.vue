<template>
  <div class="space-y-6">
    <!-- HTTP Settings -->
    <div class="section-card">
      <h2 class="section-title">{{ $t('HTTP Settings') }}</h2>
      
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group">
          <label class="input-label">{{ $t('Method') }}</label>
          <CommonAppNativeSelect v-model="f.method" :aria-label="$t('Method')" class="select-field" :disabled="loading">
            <option v-for="method in httpMethods" :key="method.value" :value="method.value">
              {{ method.label }}
            </option>
          </CommonAppNativeSelect>
        </div>

        <div v-if="f.type === 'http' || f.type === 'keyword'" class="form-group">
          <label class="input-label">{{ $t('Expected Keyword') }}</label>
          <input 
            v-model="f.keyword" 
            type="text" 
            class="input-field" 
            placeholder="OK"
            :disabled="loading"
          />
        </div>
      </div>

      <div class="mt-4 space-y-3">
        <label class="flex items-center gap-2 cursor-pointer">
          <input 
            v-model="f.invertKeyword" 
            type="checkbox" 
            class="checkbox"
            :disabled="loading"
          />
          <span class="text-gray-700 dark:text-gray-300">{{ $t('Invert Keyword (alert if found)') }}</span>
        </label>

        <label class="flex items-center gap-2 cursor-pointer">
          <input 
            v-model="f.ignoreTls" 
            type="checkbox" 
            class="checkbox"
            :disabled="loading"
          />
          <span class="text-gray-700 dark:text-gray-300">{{ $t('Ignore TLS/SSL Certificate') }}</span>
        </label>

        <label class="flex items-center gap-2 cursor-pointer">
          <input 
            v-model="f.cacheBust" 
            type="checkbox" 
            class="checkbox"
            :disabled="loading"
          />
          <span class="text-gray-700 dark:text-gray-300">{{ $t('Cache Bust (add random query string)') }}</span>
        </label>
      </div>

      <!-- Remote Browser (for Keyword monitoring) -->
      <div v-if="f.type === 'keyword'" class="mt-4">
        <label class="flex items-center gap-2 cursor-pointer mb-2">
          <input 
            v-model="f.useRemoteBrowser" 
            type="checkbox" 
            class="checkbox"
            :disabled="loading"
          />
          <span class="text-gray-700 dark:text-gray-300">{{ $t('Use Remote Browser') }}</span>
        </label>
        <p class="text-xs text-gray-400 mb-2">{{ $t('Use a Chromium-based browser to render JavaScript content before checking for keyword') }}</p>
        <p class="text-xs text-amber-500 mb-2">{{ $t('Compatibility field: this deployment stores the selection but the bounded keyword checker does not execute remote browsers.') }}</p>
        
        <div v-if="f.useRemoteBrowser" class="mt-2">
          <label class="input-label">{{ $t('Remote Browser') }}</label>
          <CommonAppNativeSelect v-model="f.remoteBrowser" class="select-field" :disabled="loading">
            <option :value="null">{{ $t('Auto Select') }}</option>
            <option v-for="browser in remoteBrowsers" :key="browser.id" :value="browser.id">
              {{ browser.name }}
            </option>
          </CommonAppNativeSelect>
          <p class="text-xs text-gray-400 mt-1">
            <NuxtLink to="/settings/remote-browsers" class="text-green-400 hover:underline">{{ $t('Manage Remote Browsers') }}</NuxtLink>
          </p>
        </div>
      </div>

      <!-- Proxy Selection -->
      <div class="mt-4">
        <label class="input-label">{{ $t('Proxy') }}</label>
        <CommonAppNativeSelect v-model="f.proxyId" :aria-label="$t('Proxy')" class="select-field" :disabled="loading">
          <option :value="null">{{ $t('Direct connection') }}</option>
          <option v-if="f.proxyId" :value="f.proxyId" disabled>{{ $t('Previously configured proxy (unsupported)') }}</option>
        </CommonAppNativeSelect>
        <p class="text-xs text-gray-400 mt-1">{{ $t('HTTP proxy transport is unavailable in this checker. Clear any previous proxy before saving.') }}</p>
      </div>

      <!-- Accepted Status Codes -->
      <div class="mt-4">
        <label class="input-label">{{ $t('Accepted Status Codes') }}</label>
        <input 
          v-model="f.acceptedStatuscodes" 
          type="text" 
          class="input-field" 
          placeholder="200-299"
          :disabled="loading"
        />
        <p class="text-xs text-gray-400 mt-1">{{ $t('Select status codes which are considered as a successful response. Use comma to separate multiple codes (e.g., 200-299, 301, 302)') }}</p>
      </div>

      <!-- Max Redirects -->
      <div class="mt-4">
        <label class="input-label">{{ $t('Max Redirects') }}</label>
        <input 
          v-model.number="f.maxRedirects" :aria-label="$t('Max redirects')" 
          type="number" 
          class="input-field w-32" 
          min="0"
          max="10"
          :disabled="loading"
        />
        <p class="text-xs text-gray-400 mt-1">{{ $t('Maximum number of redirects to follow (0–10). Set to 0 to disable.') }}</p>
      </div>

      <!-- HTTP Headers -->
      <div class="mt-4">
        <label class="input-label">{{ $t('HTTP Headers') }}</label>
        <div class="space-y-2">
          <div 
            v-for="(header, index) in headers" 
            :key="index" 
            class="flex gap-2"
          >
            <input 
              :value="header.key" 
              type="text" 
              class="input-field flex-1" 
              :placeholder="$t('Header Name')"
              :disabled="loading"
              @input="setHeader(index, { key: ($event.target as HTMLInputElement).value })"
            />
            <input 
              :value="header.value" 
              type="text" 
              class="input-field flex-1" 
              :placeholder="$t('Header Value')"
              :disabled="loading"
              @input="setHeader(index, { value: ($event.target as HTMLInputElement).value })"
            />
            <button 
              type="button" 
              class="btn btn-outline text-red-400 hover:bg-red-500/20"
              @click="removeHeader(index)"
              :disabled="loading"
            >
              <UIcon name="i-heroicons-trash" class="w-4 h-4" />
            </button>
          </div>
        </div>
        <button 
          type="button" 
          class="btn btn-outline text-sm mt-2"
          @click="addHeader"
          :disabled="loading"
        >
          <UIcon name="i-heroicons-plus" class="w-4 h-4 mr-1" />
          {{ $t('Add Header') }}
        </button>
      </div>

      <!-- Request Body (for POST/PUT/PATCH) -->
      <div v-if="['POST', 'PUT', 'PATCH'].includes(f.method)" class="mt-4">
        <label class="input-label">{{ $t('Request Body') }}</label>
        <textarea 
          v-model="f.body" 
          class="input-field" 
          rows="4" 
          placeholder='{"key": "value"}'
          :disabled="loading"
        ></textarea>
        <p class="text-xs text-gray-400 mt-1">{{ $t('JSON format for the request body') }}</p>
      </div>

      <!-- Authentication Method -->
      <div class="mt-4">
        <label class="input-label">{{ $t('Authentication Method') }}</label>
        <CommonAppNativeSelect v-model="f.authMethod" :aria-label="$t('Authentication method')" class="select-field" :disabled="loading">
          <option value="">{{ $t('None') }}</option>
          <option value="basic">{{ $t('HTTP Basic Auth') }}</option>
          <option v-if="['ntlm','mtls'].includes(f.authMethod)" :value="f.authMethod" disabled>{{ $t('Previously configured authentication (unsupported)') }}</option>
          <option value="oauth2-cc">{{ $t('OAuth2: Client Credentials') }}</option>
        </CommonAppNativeSelect>
      </div>

      <!-- Basic Auth / NTLM -->
      <div v-if="f.authMethod === 'basic' || f.authMethod === 'ntlm'" class="mt-4 grid gap-4 md:grid-cols-2">
        <div class="form-group">
          <label class="input-label">{{ $t('Username') }}</label>
          <input 
            v-model="f.basicAuthUser" 
            type="text" 
            class="input-field" 
            :disabled="loading"
          />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Password') }}</label>
          <input 
            v-model="f.basicAuthPass" 
            type="password" 
            class="input-field" 
            :disabled="loading"
          />
        </div>
        <div v-if="f.authMethod === 'ntlm'" class="form-group">
          <label class="input-label">{{ $t('Domain') }}</label>
          <input 
            v-model="f.authDomain" 
            type="text" 
            class="input-field" 
            :disabled="loading"
          />
        </div>
        <div v-if="f.authMethod === 'ntlm'" class="form-group">
          <label class="input-label">{{ $t('Workstation') }}</label>
          <input 
            v-model="f.authWorkstation" 
            type="text" 
            class="input-field" 
            :disabled="loading"
          />
        </div>
      </div>

      <!-- OAuth2 Client Credentials -->
      <div v-if="f.authMethod === 'oauth2-cc'" class="mt-4 grid gap-4 md:grid-cols-2">
        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('Token URL') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="f.oauthTokenUrl" 
            type="text" 
            class="input-field" 
            placeholder="https://auth.example.com/oauth/token"
            :disabled="loading"
          />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Client ID') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="f.oauthClientId" 
            type="text" 
            class="input-field" 
            :disabled="loading"
          />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Client Secret') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="f.oauthClientSecret" 
            type="password" 
            class="input-field" 
            :disabled="loading"
          />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Scopes') }}</label>
          <input 
            v-model="f.oauthScopes" 
            type="text" 
            class="input-field" 
            :placeholder="$t('read write (space separated)')"
            :disabled="loading"
          />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Audience') }}</label>
          <input 
            v-model="f.oauthAudience" 
            type="text" 
            class="input-field" 
            :disabled="loading"
          />
        </div>
      </div>

      <!-- mTLS -->
      <div v-if="f.authMethod === 'mtls'" class="mt-4 space-y-4">
        <div class="form-group">
          <label class="input-label">{{ $t('Client Certificate') }} <span class="text-red-400">*</span></label>
          <textarea 
            v-model="f.tlsCert" 
            class="input-field" 
            rows="4" 
            placeholder="-----BEGIN CERTIFICATE-----"
            :disabled="loading"
          ></textarea>
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Client Key') }} <span class="text-red-400">*</span></label>
          <textarea 
            v-model="f.tlsKey" 
            class="input-field" 
            rows="4" 
            placeholder="-----BEGIN PRIVATE KEY-----"
            :disabled="loading"
          ></textarea>
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('CA Certificate') }}</label>
          <textarea 
            v-model="f.tlsCa" 
            class="input-field" 
            rows="4" 
            placeholder="-----BEGIN CERTIFICATE-----"
            :disabled="loading"
          ></textarea>
        </div>
      </div>
    </div>

    <!-- JSON Query Settings -->
    <div v-if="f.type === 'json-query'" class="section-card">
      <h2 class="section-title">{{ $t('JSON Query Settings') }}</h2>
      
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('JSON Path') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="f.jsonPath" 
            type="text" 
            class="input-field" 
            placeholder="$.data.status"
            :disabled="loading"
          />
          <p class="text-xs text-gray-500 mt-1">{{ $t('Use JSONPath syntax (e.g., $.data.status)') }}</p>
        </div>

        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('Expected Value') }}</label>
          <input 
            v-model="f.expectedValue" 
            type="text" 
            class="input-field" 
            placeholder="ok"
            :disabled="loading"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
// HTTP 群（http、keyword、json-query、elk）：方法、keyword、TLS、proxy、狀態碼、headers、body、驗證、JSON Query。
// 欄位仍存在外殼的 form；這裡透過 useMonitorFormFields 讀寫（寫入走 update:field）。
// 共用的 URL 類欄位（url、name、間隔、通知…）與斷言編輯器留在外殼。
import type { MonitorFormSectionApi } from '#shared/monitor-form-types'

const props = withDefaults(defineProps<{
  modelValue?: string
  form: Record<string, any>
  loading?: boolean
  mode?: 'create' | 'edit'
  configuredFields?: string[]
}>(), { modelValue: '', loading: false, mode: 'create', configuredFields: () => [] })
const emit = defineEmits<{ 'update:modelValue': [value: string]; 'update:field': [key: string, value: unknown] }>()

const f = useMonitorFormFields(() => props.form, (key, value) => emit('update:field', key, value))
const { remoteBrowsers, fetchRemoteBrowsers } = useRemoteBrowsers()
onMounted(() => { fetchRemoteBrowsers() })

const httpMethods = [
  { value: 'GET', label: 'GET' },
  { value: 'POST', label: 'POST' },
  { value: 'PUT', label: 'PUT' },
  { value: 'PATCH', label: 'PATCH' },
  { value: 'DELETE', label: 'DELETE' },
  { value: 'HEAD', label: 'HEAD' },
  { value: 'OPTIONS', label: 'OPTIONS' },
]

// headers 不直接改 props：每次編輯都換成新陣列再寫回外殼
const headers = computed<Array<{ key: string; value: string }>>(() => props.form.headers || [])
function setHeader(index: number, patch: Partial<{ key: string; value: string }>): void {
  f.headers = headers.value.map((header, position) => (position === index ? { ...header, ...patch } : header))
}
function addHeader(): void {
  f.headers = [...headers.value, { key: '', value: '' }]
}
function removeHeader(index: number): void {
  f.headers = headers.value.filter((_header, position) => position !== index)
}

function serialize(data: Record<string, unknown>): void {
  if (props.form.type === 'json-query') {
    data.jsonPath = props.form.jsonPath
    data.expectedValue = props.form.expectedValue
  }
  // Max redirects／cache bust／remote browser 只有 HTTP 群有
  data.maxRedirects = props.form.maxRedirects
  data.cacheBust = props.form.cacheBust
  // Remote Browser (for keyword monitoring)
  if (props.form.type === 'keyword' && props.form.useRemoteBrowser) {
    data.remoteBrowserId = props.form.remoteBrowser == null ? null : Number(props.form.remoteBrowser)
  }
}

const api: MonitorFormSectionApi = { validate: () => null, serialize }
defineExpose(api)
</script>

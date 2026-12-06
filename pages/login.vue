<template>
  <div class="login-page">
    <div class="w-full max-w-sm">
      <form @submit.prevent="handleLogin" class="space-y-6">
        <!-- Brand -->
        <div class="login-brand">
          <img src="/sealwatch-login.png" alt="SealWatch" class="login-brand-image brand-logo-light" />
          <img src="/sealwatch-login-dark.png" alt="SealWatch" class="login-brand-image brand-logo-dark" />
        </div>

        <!-- Username -->
        <div class="form-group">
          <label for="username" class="input-label">{{ $t('Username') }}</label>
          <input
            id="username"
            v-model="form.username"
            type="text"
            autocomplete="username"
            autocapitalize="none"
            spellcheck="false"
            class="input-field"
            :placeholder="$t('Enter your username')"
            required
            :disabled="loading"
            autofocus
          />
        </div>

        <!-- Password -->
        <div class="form-group">
          <label for="password" class="input-label">{{ $t('Password') }}</label>
          <div class="relative">
            <input
              id="password"
              v-model="form.password"
              :type="showPassword ? 'text' : 'password'"
              autocomplete="current-password"
              class="input-field pr-12"
              :placeholder="$t('Enter your password')"
              required
              :disabled="loading"
            />
            <button
              type="button"
              class="absolute inset-y-0 right-0 flex items-center px-3 text-secondary hover:text-primary"
              :aria-label="showPassword ? $t('Hide password') : $t('Show password')"
              :title="showPassword ? $t('Hide password') : $t('Show password')"
              @click="showPassword = !showPassword"
            >
              <UIcon :name="showPassword ? 'i-heroicons-eye-slash' : 'i-heroicons-eye'" class="w-5 h-5" />
            </button>
          </div>
        </div>

        <!-- Language -->
        <div class="form-group">
          <label class="input-label">{{ $t('Language') }}</label>
          <div class="w-full"><CommonLanguageSelector native /></div>
        </div>

        <!-- Remember me -->
        <label class="flex items-center gap-2 text-sm text-secondary cursor-pointer">
          <input v-model="form.remember" type="checkbox" class="checkbox" />
          {{ $t('Remember me') }}
        </label>

        <!-- 2FA step -->
        <div v-if="requiresTwoFactor" class="form-group">
          <label for="twofa" class="input-label">{{ $t('2FA code or backup code') }}</label>
          <input
            id="twofa"
            v-model="twoFactorCode"
            type="text"
            class="input-field text-center tracking-widest"
            autocomplete="one-time-code"
            maxlength="9"
            :placeholder="$t('000000 or XXXX-XXXX')"
            required
          />
          <p class="text-xs text-secondary mt-1">{{ $t('Enter the 6-digit code from your authenticator app, or a backup code.') }}</p>
        </div>

        <!-- Error -->
        <div v-if="error" class="alert alert-danger">
          {{ error }}
        </div>

        <!-- Submit -->
        <button type="submit" class="btn btn-primary w-full mt-4" :disabled="loading">
          <span v-if="loading" class="spinner w-4 h-4 mr-2"></span>
          {{ $t('Login') }}
        </button>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
definePageMeta({
  layout: false,
})

const { fetch: refreshSession } = useUserSession()
const { t: $t, locale: loginLocale } = (useI18n as any)()
useHead({ htmlAttrs: { lang: loginLocale } })

const form = reactive({
  username: '',
  password: '',
  remember: false,
})

const loading = ref(false)
const error = ref('')
const showPassword = ref(false)
const requiresTwoFactor = ref(false)
const twoFactorCode = ref('')

onMounted(async () => {
  try {
    const entry = await $fetch<{ setupRequired?: boolean }>('/api/entry-page')
    if (entry.setupRequired) {
      navigateTo('/setup')
    }
  } catch {
    // ignore
  }
})

const handleLogin = async () => {
  loading.value = true
  error.value = ''

  try {
    const response = await $fetch('/api/auth/login', {
      method: 'POST',
      body: { ...form, ...(requiresTwoFactor.value ? { token: twoFactorCode.value } : {}) },
    })

    if (response.ok) {
      await refreshSession()
      navigateTo('/dashboard')
    } else if ((response as any)?.tokenRequired) {
      requiresTwoFactor.value = true
      error.value = ''
    }
  } catch (e: any) {
    error.value = e.data?.message || $t('Login failed')
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.login-page {
  position: relative;
  overflow: hidden;
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--bg-primary);
  padding: 1rem;
}
.login-page::before {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(circle at 15% 20%, rgba(92, 221, 139, 0.16), transparent 45%),
              radial-gradient(circle at 85% 85%, rgba(92, 221, 139, 0.1), transparent 40%);
  pointer-events: none;
}
.login-brand {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  margin-bottom: 2rem;
}
.login-brand-image {
  display: block;
  width: 18rem;
  max-width: 100%;
  height: auto;
  margin: 0 auto;
}
/* Dark logo: system preference before hydration, explicit .dark class afterwards. */
.brand-logo-dark { display: none; }
@media (prefers-color-scheme: dark) {
  .brand-logo-dark { display: block; }
  .brand-logo-light { display: none; }
}
html.dark .brand-logo-dark { display: block; }
html.dark .brand-logo-light { display: none; }
html:not(.dark) .brand-logo-dark { display: none; }
html:not(.dark) .brand-logo-light { display: block; }
</style>
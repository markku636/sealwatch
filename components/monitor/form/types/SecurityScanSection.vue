<template>
  <!-- 安全掃描半段（被動掃描；與 /security-scan 的排程設定相同） -->
  <div class="section-card space-y-3" data-testid="wsa-security-settings">
    <h2 class="section-title">{{ $t('Security scan settings') }}</h2>
    <div class="grid gap-4 md:grid-cols-3">
      <div class="form-group">
        <label class="input-label">{{ $t('Minimum score (0–100)') }}</label>
        <input :value="securityConfig.minScore ?? 60" type="number" min="0" max="100" class="input-field" :aria-label="$t('Security minimum score (0-100)')" data-testid="wsa-security-min-score" :disabled="loading"
          @change="setSecurityConfig({ minScore: clampInt(($event.target as HTMLInputElement).value, 0, 100, 60) })" />
      </div>
      <div class="form-group">
        <label class="input-label">{{ $t('Go down on findings at or above') }}</label>
        <CommonAppNativeSelect :model-value="securityConfig.failOn || ''" class="select-field" :aria-label="$t('Go down on findings at or above')" data-testid="wsa-security-fail-on" :disabled="loading"
          @update:model-value="(value: any) => setSecurityConfig({ failOn: value || undefined })">
          <option value="">{{ $t('Score only') }}</option>
          <option v-for="level in SECURITY_FAIL_LEVELS" :key="level" :value="level">{{ $t(sevLabelOf(level)) }}</option>
        </CommonAppNativeSelect>
      </div>
      <div class="form-group">
        <label class="input-label">{{ $t('Crawl pages') }}</label>
        <CommonAppNativeSelect :model-value="String(securityConfig.crawl?.maxPages || 0)" class="select-field" :aria-label="$t('Crawl pages')" :disabled="loading"
          @update:model-value="(value: any) => setSecurityConfig({ crawl: Number(value) >= 2 ? { maxPages: Number(value) } : undefined })">
          <option value="0">{{ $t('Start page only') }}</option>
          <option v-for="pages in [3, 5, 10]" :key="pages" :value="String(pages)">{{ $t('Up to {count} pages', { count: pages }) }}</option>
        </CommonAppNativeSelect>
      </div>
    </div>
    <label class="flex items-center gap-2 text-sm text-toned">
      <input type="checkbox" :checked="securityConfig.alertOnNew === true" :disabled="loading" data-testid="wsa-security-alert-new"
        @change="setSecurityConfig({ alertOnNew: ($event.target as HTMLInputElement).checked || undefined })" />
      {{ $t('Go down when a new high or critical finding appears') }}
    </label>
    <!-- I5：敏感路徑探測，預設關；只對已驗證擁有權的網站（勾了不等於一定會探測，說明要留著） -->
    <label class="flex items-start gap-2 text-sm text-toned">
      <input type="checkbox" class="mt-1" :checked="securityConfig.exposure?.enabled === true" :disabled="loading" data-testid="wsa-security-exposure"
        @change="setSecurityConfig({ exposure: ($event.target as HTMLInputElement).checked ? { enabled: true } : undefined })" />
      <span>
        {{ $t('Check exposed sensitive paths') }}
        <span class="block text-xs text-secondary" data-testid="wsa-security-exposure-help">{{ $t('Only for sites whose ownership is verified: at most 6 HEAD requests every 24 hours to fixed paths (/.env, /.git/config and similar); response bodies are never read. Ownership is checked with the verification code you already placed from the security scan page; without it, or after it expires (90 days), no probe is sent.') }}</span>
      </span>
    </label>
    <p class="text-xs text-secondary">{{ $t('Passive scan only: headers, TLS, cookies, exposed files and known vulnerable libraries. No attack payloads are sent.') }}</p>
  </div>
</template>

<script setup lang="ts">
// 安全掃描半段（WSA 的 security）。設定存在外殼的 form.body（JSON 字串）的 security 鍵；其他鍵原樣保留。
// props 與 shared/monitor-form-types.ts 的 MonitorFormSectionProps 相同
import { clampInt, parseConfigObject, withoutUndefined } from '#shared/monitor-form-types'

interface SecurityFormConfig { minScore?: number; failOn?: string; alertOnNew?: boolean; crawl?: { maxPages: number }; exposure?: { enabled: boolean; maxProbes?: number }; enabled?: boolean; [key: string]: unknown }

const props = withDefaults(defineProps<{
  modelValue: string
  loading?: boolean
  mode?: 'create' | 'edit'
  configuredFields?: string[]
}>(), { loading: false, mode: 'create', configuredFields: () => [] })
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const SECURITY_FAIL_LEVELS = ['critical', 'high', 'medium', 'low'] as const
const sevLabelOf = (level: string) => ({ critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' } as Record<string, string>)[level] || level

const bodyObject = computed(() => parseConfigObject(props.modelValue))
const securityConfig = computed<SecurityFormConfig>(() => bodyObject.value.security || {})
function setSecurityConfig(patch: Partial<SecurityFormConfig>): void {
  emit('update:modelValue', JSON.stringify({ ...bodyObject.value, security: withoutUndefined({ ...securityConfig.value, ...patch }) }, null, 2))
}

defineExpose({ validate: (): string | null => null, serialize: (_data: Record<string, unknown>): void => {} })
</script>

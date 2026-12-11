<template>
  <!-- Declarative scored checkers: browser flow / site audit / security scan -->
  <!-- 有表單欄位的類型（健檢、安全健檢、兩站比較）JSON 只是進階選項，預設收起；其他類型照舊攤開 -->
  <details class="section-card" :open="!collapsed || !!error" data-testid="advanced-config">
    <summary class="section-title cursor-pointer select-none" :class="collapsed ? '!mb-0' : ''">{{ collapsed ? $t('Advanced: configuration JSON') : $t('Checker settings (JSON)') }}</summary>
    <div class="space-y-3">
      <p v-if="type === 'site-compare'" class="text-sm text-secondary">{{ $t('Site A, Site B and the minimum score are set in the fields above. Use this JSON only for optional scoring tweaks (checks, keyword, expectedStatus).') }}</p>
      <p v-else class="text-sm text-secondary">{{ $t('This checker runs on the bounded worker. Keep the JSON small; the target URL above is merged into the config automatically.') }}</p>
      <label class="block text-sm">{{ $t('Configuration') }}
        <textarea :value="modelValue" rows="8" class="input-field mt-1 font-mono text-xs" :disabled="loading" :aria-label="$t('Checker JSON configuration')"
          @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"></textarea>
      </label>
      <p v-if="error" role="alert" data-form-error class="text-sm text-red-400">{{ error }}</p>
      <div class="flex flex-wrap gap-2">
        <button type="button" class="btn btn-secondary btn-sm" @click="loadExample">{{ $t('Load example') }}</button>
        <span class="text-xs text-secondary">{{ examples[type] || '' }}</span>
      </div>
    </div>
  </details>
</template>

<script setup lang="ts">
// 進階設定 JSON（browser-flow、site-compare、網站安全健檢、舊 site-audit／security-scan）。
// 解析與併入 URL 仍在外殼的 handleSubmit（各型別規則不同）；這裡只負責編輯、範例與錯誤顯示。
const props = withDefaults(defineProps<{
  modelValue: string
  type: string
  loading?: boolean
  /** 外殼解析失敗時的訊息；有錯誤時強制展開 */
  error?: string
}>(), { loading: false, error: '' })
const emit = defineEmits<{ 'update:modelValue': [value: string]; 'update:error': [value: string] }>()
const { t } = (useI18n as any)()

/** 有表單欄位可填的型別，JSON 預設收起 */
const COLLAPSED_TYPES = ['website-security-audit', 'site-audit', 'site-compare']
const collapsed = computed(() => COLLAPSED_TYPES.includes(props.type))

const examples = computed<Record<string, string>>(() => ({
  'browser-flow': t('Declarative steps: goto → click → assertVisible'),
  'site-audit': t('minScore + checks (optional)'),
  'site-compare': t('Site A / Site B / minScore; UP only when both sites meet the threshold'),
  'security-scan': t('minScore + categories, failOn, ignoreRules, alertOnNew and crawl (optional)'),
  'website-security-audit': t('audit: minScore + checks; security: minScore, failOn, ignoreRules, alertOnNew, crawl; set enabled: false to skip a part'),
}))
const DEFAULTS: Record<string, string> = {
  'browser-flow': JSON.stringify({ steps: [
    { action: 'goto', value: '{{baseUrl}}' },
    { action: 'assertVisible', selector: 'body' },
  ] }, null, 2),
  'site-audit': JSON.stringify({ minScore: 60 }, null, 2),
  'site-compare': JSON.stringify({ checks: { tls: true, headers: true, meta: true }, expectedStatus: 200 }, null, 2),
  'security-scan': JSON.stringify({ minScore: 60, failOn: 'high', ignoreRules: [], alertOnNew: true, crawl: { maxPages: 5 } }, null, 2),
  'website-security-audit': JSON.stringify({ audit: { minScore: 60 }, security: { minScore: 60, failOn: 'high', ignoreRules: [], alertOnNew: true } }, null, 2),
}
function loadExample(): void {
  emit('update:modelValue', DEFAULTS[props.type] || '{}')
  emit('update:error', '')
}
</script>

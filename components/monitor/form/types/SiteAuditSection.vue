<template>
  <!-- 網站健檢：常用設定用表單填（同步寫回進階 JSON），不必手寫 JSON -->
  <div class="section-card space-y-3" data-testid="site-audit-settings">
    <h2 class="section-title">{{ $t('Website audit settings') }}</h2>
    <div class="grid gap-4 md:grid-cols-3">
      <div class="form-group">
        <label class="input-label">{{ $t('Minimum score (0–100)') }}</label>
        <input :value="auditConfig.minScore ?? 60" type="number" min="0" max="100" class="input-field" :aria-label="$t('Minimum score (0-100)')" data-testid="site-audit-min-score" :disabled="loading"
          @change="setAuditConfig({ minScore: clampInt(($event.target as HTMLInputElement).value, 0, 100, 60) })" />
      </div>
      <div class="form-group">
        <label class="input-label">{{ $t('Expected keyword') }} <span class="text-tertiary">{{ $t('(optional)') }}</span></label>
        <input :value="auditConfig.keyword || ''" type="text" maxlength="200" class="input-field" :aria-label="$t('Expected keyword')" :disabled="loading"
          @change="setAuditConfig({ keyword: ($event.target as HTMLInputElement).value.trim() || undefined })" />
      </div>
      <div class="form-group">
        <label class="input-label">{{ $t('Expected HTTP status') }} <span class="text-tertiary">{{ $t('(optional)') }}</span></label>
        <input :value="auditConfig.expectedStatus ?? ''" type="number" min="100" max="599" placeholder="200" class="input-field" :aria-label="$t('Expected HTTP status')" :disabled="loading"
          @change="setAuditConfig({ expectedStatus: ($event.target as HTMLInputElement).value ? clampInt(($event.target as HTMLInputElement).value, 100, 599, 200) : undefined })" />
      </div>
    </div>
    <div class="flex flex-wrap gap-3 text-sm">
      <label v-for="item in AUDIT_CHECK_OPTIONS" :key="item.id" class="flex items-center gap-1 text-toned">
        <input type="checkbox" :checked="auditConfig.checks?.[item.id] !== false" :disabled="loading" :data-testid="`site-audit-check-${item.id}`"
          @change="setAuditCheck(item.id, ($event.target as HTMLInputElement).checked)" /> {{ $t(item.label) }}
      </label>
    </div>
    <p class="text-xs text-secondary">{{ $t('HTTP is always checked. The monitor goes down when the overall score is below the minimum.') }}</p>
  </div>
</template>

<script setup lang="ts">
// 網站健檢半段（WSA 的 audit，或舊 site-audit 型別的整份設定）。
// 設定存在外殼的 form.body（JSON 字串）；這裡只讀寫自己那一段，其他鍵原樣保留。
// props 與 shared/monitor-form-types.ts 的 MonitorFormSectionProps 相同（SFC 編譯器不解析別名路徑的型別，所以寫在這裡）
import { clampInt, parseConfigObject, withoutUndefined } from '#shared/monitor-form-types'

interface AuditFormConfig { minScore?: number; keyword?: string; expectedStatus?: number; checks?: Record<string, boolean>; [key: string]: unknown }

const props = withDefaults(defineProps<{
  modelValue: string
  /** 外殼的 form（欄位型區塊用；這個區塊只用 modelValue） */
  form?: Record<string, any>
  loading?: boolean
  mode?: 'create' | 'edit'
  configuredFields?: string[]
  /** 'audit'＝WSA 裡的 audit 半段；不給＝舊 site-audit 型別（整份 body 就是健檢設定） */
  part?: 'audit'
}>(), { loading: false, mode: 'create', configuredFields: () => [], part: undefined })
const emit = defineEmits<{ 'update:modelValue': [value: string]; 'update:field': [key: string, value: unknown] }>()

const AUDIT_CHECK_OPTIONS = [
  { id: 'tls', label: 'TLS' }, { id: 'dns', label: 'DNS' }, { id: 'headers', label: 'Headers' }, { id: 'meta', label: 'Metadata' },
  { id: 'links', label: 'Links' }, { id: 'keyword', label: 'Keyword' }, { id: 'crawl', label: 'Robots & sitemap' },
] as const

const bodyObject = computed(() => parseConfigObject(props.modelValue))
const auditConfig = computed<AuditFormConfig>(() => props.part ? (bodyObject.value[props.part] || {}) : bodyObject.value)

function setAuditConfig(patch: Partial<AuditFormConfig>): void {
  const next: AuditFormConfig = withoutUndefined({ ...auditConfig.value, ...patch })
  emit('update:modelValue', JSON.stringify(props.part ? { ...bodyObject.value, [props.part]: next } : next, null, 2))
}
function setAuditCheck(id: string, enabled: boolean): void {
  const checks = { ...(auditConfig.value.checks || {}), [id]: enabled }
  setAuditConfig({ checks: Object.values(checks).every(Boolean) ? undefined : checks })
}

defineExpose({ validate: (): string | null => null, serialize: (_data: Record<string, unknown>): void => {} })
</script>

<template>
  <div class="space-y-6">
    <!-- 網站安全健檢（WSA）：同一個網址跑網站健檢＋被動安全掃描；兩個勾選決定跑哪一半，至少一個 -->
    <div class="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-4 py-3 space-y-2" data-testid="wsa-settings">
      <h2 class="text-sm font-semibold text-primary">{{ $t('Website Security audit settings') }}</h2>
      <p class="text-sm text-secondary">{{ $t('Each run audits the website (HTTP, TLS, headers, SEO, links) and passively scans it for security issues. The monitor is UP only when every enabled part passes; the heartbeat records the lower score.') }}</p>
      <fieldset class="space-y-1" data-testid="wsa-parts">
        <legend class="text-sm font-medium text-toned">{{ $t('Checks to run') }}</legend>
        <div class="flex flex-wrap gap-x-6 gap-y-1">
          <label class="flex items-center gap-2 text-sm text-toned">
            <input type="checkbox" :checked="parts.audit" :disabled="loading" data-testid="wsa-audit-enabled"
              @change="setPart('audit', ($event.target as HTMLInputElement).checked)" /> {{ $t('Include website audit') }}
          </label>
          <label class="flex items-center gap-2 text-sm text-toned">
            <input type="checkbox" :checked="parts.security" :disabled="loading" data-testid="wsa-security-enabled"
              @change="setPart('security', ($event.target as HTMLInputElement).checked)" /> {{ $t('Include security scan') }}
          </label>
        </div>
        <p v-if="partsError" role="alert" data-form-error class="text-sm text-red-500" data-testid="wsa-parts-error">{{ partsError }}</p>
      </fieldset>
    </div>

    <SiteAuditSection v-if="parts.audit" :model-value="modelValue" part="audit" :loading="loading" :mode="mode" :configured-fields="configuredFields" @update:model-value="emitBody" />
    <SecurityScanSection v-if="parts.security" :model-value="modelValue" :loading="loading" :mode="mode" :configured-fields="configuredFields" @update:model-value="emitBody" />
  </div>
</template>

<script setup lang="ts">
// WSA 組合區塊：兩個勾選＋健檢半段＋安全半段。勾選寫進 body 的 `audit.enabled`／`security.enabled`（false 才寫）。
// 兩個都取消時不擋勾選，改在區塊內提示並由 validate() 擋下送出（外殼會捲到提示、聚焦勾選）。
import { buildWsaBody, parseConfigObject, withoutUndefined, wsaPartsFromBody, type WsaParts } from '#shared/monitor-form-types'
import SiteAuditSection from './SiteAuditSection.vue'
import SecurityScanSection from './SecurityScanSection.vue'

const props = withDefaults(defineProps<{
  modelValue: string
  /** 外殼的 form（欄位型區塊用；這個區塊只用 modelValue） */
  form?: Record<string, any>
  loading?: boolean
  mode?: 'create' | 'edit'
  configuredFields?: string[]
}>(), { loading: false, mode: 'create', configuredFields: () => [] })
const emit = defineEmits<{ 'update:modelValue': [value: string]; 'update:field': [key: string, value: unknown] }>()
const { t } = (useI18n as any)()

const parts = computed<WsaParts>(() => wsaPartsFromBody(props.modelValue))
const partsError = computed(() => parts.value.audit || parts.value.security ? '' : t('Choose at least one check: website audit or security scan.'))

function emitBody(value: string): void {
  emit('update:modelValue', value)
}
function setPart(kind: keyof WsaParts, enabled: boolean): void {
  const body = parseConfigObject(props.modelValue)
  const part = withoutUndefined({ ...(body[kind] || {}), enabled: enabled ? undefined : false })
  emit('update:modelValue', JSON.stringify({ ...body, [kind]: part }, null, 2))
}

function validate(): string | null {
  return partsError.value || null
}
/** 外殼已把進階 JSON 解析好、併入 URL（data.body）；這裡用共用的 buildWsaBody 正規化（工具頁排程也用它） */
function serialize(data: Record<string, unknown>): void {
  if (typeof data.body !== 'string') return
  const config = parseConfigObject(data.body)
  data.body = buildWsaBody(config)
}

defineExpose({ validate, serialize })
</script>

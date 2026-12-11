<template>
  <section class="card card-body mb-6 min-w-0" data-testid="vuln-db-panel">
    <div class="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between mb-4">
      <div class="min-w-0">
        <h2 class="section-title !mb-1">{{ $t('Vulnerability database') }}</h2>
        <p class="text-sm text-secondary">{{ $t('Curated rules from NVD, OWASP, CISA KEV and GitHub Advisory. Every rule and finding shows its source.') }}</p>
        <p v-if="catalogInfo" class="text-xs text-tertiary mt-1 break-words" role="status">
          {{ $t('Built-in catalog v{version} · {count} curated rules · {sources}', { version: catalogInfo.version, count: catalogInfo.builtInCount, sources: catalogInfo.sources.join(', ') }) }}
          <span v-if="catalogInfo.lastSyncedAt"> · {{ $t('last synced {time}', { time: new Date(catalogInfo.lastSyncedAt).toLocaleString() }) }}</span>
        </p>
      </div>
      <div class="flex flex-wrap gap-2 lg:shrink-0 lg:justify-end">
        <button type="button" class="btn btn-secondary btn-sm" :disabled="rulesBusy" @click="updateBuiltin">{{ $t('scanUpdateBuiltin') }}</button>
        <button type="button" class="btn btn-secondary btn-sm" :disabled="rulesBusy" @click="exportRules">{{ $t('Export JSON') }}</button>
        <label class="btn btn-secondary btn-sm cursor-pointer">{{ $t('Import JSON') }}<input type="file" accept="application/json,.json" class="hidden" :disabled="rulesBusy" @change="importRulesFile" /></label>
      </div>
    </div>
    <p v-if="ruleMessage" role="status" class="text-sm text-emerald-600 dark:text-emerald-400 mb-3 break-words">{{ ruleMessage }}</p>

    <!-- 開源資料庫更新：預設勾選建議來源；設定頁存過來源就沿用 -->
    <div class="sub-box rounded-lg p-3 sm:p-4 mb-5" data-testid="feed-update">
      <div class="mb-2">
        <strong class="text-sm">{{ $t('Open-source database update') }}</strong>
        <p class="text-xs text-tertiary mt-0.5">{{ $t('Free public feeds · no key required · optional paid keys raise rate limits') }}</p>
        <p class="text-xs text-tertiary mt-0.5" data-testid="feed-default-note">{{ $t('Recommended sources are selected by default. If sources were saved in Settings › Vulnerability database, that choice is used.') }}</p>
      </div>
      <div class="grid gap-2 sm:grid-cols-2 xl:grid-cols-4 mb-3" data-testid="feed-sources">
        <label v-for="source in feedSources" :key="source" class="feed-option flex items-start gap-2 rounded-md px-2.5 py-2 text-sm text-toned cursor-pointer min-w-0" :data-feed="source">
          <input v-model="selectedFeeds" type="checkbox" class="mt-0.5 shrink-0" :value="source" :aria-label="$t('Update from {source}', { source })" @change="feedsTouched = true" />
          <span class="min-w-0">
            <span class="font-medium">{{ source }}</span>
            <span v-if="isRecommendedFeed(source)" class="badge badge-success ms-1.5 align-middle">{{ $t('Recommended') }}</span>
            <span v-if="isPackageFeed(source)" class="block text-xs text-tertiary mt-0.5" data-testid="feed-package-hint">{{ $t('Package advisories matched by package name; of little use for passive website scans.') }}</span>
          </span>
        </label>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="btn btn-secondary btn-sm" :disabled="rulesBusy || !selectedFeeds.length" @click="previewFeeds">
          {{ $t('Preview changes') }}
        </button>
        <button type="button" class="btn btn-primary btn-sm" :disabled="rulesBusy || !selectedFeeds.length" @click="updateFeeds">
          {{ rulesBusy ? $t('Updating…') : $t('Update database from selected sources') }}
        </button>
        <button type="button" class="btn btn-secondary btn-sm" @click="showFeedKeys = !showFeedKeys">
          {{ showFeedKeys ? $t('Hide API keys') : $t('API keys (optional)') }}
          <span v-if="keyStatus.nvdApiKeyConfigured || keyStatus.githubTokenConfigured" class="text-emerald-600 dark:text-emerald-400 ms-1">· {{ $t('configured') }}</span>
        </button>
        <span v-if="feedResult" role="status" class="text-xs text-tertiary">{{ $t('Fetched at {time}', { time: new Date(feedResult.fetchedAt).toLocaleString() }) }}</span>
      </div>
      <p v-if="feedPreview" role="status" class="text-xs text-toned mt-2 break-words">
        {{ $t('Preview: {create} to create · {update} to update', { create: feedPreview.create, update: feedPreview.update }) }}
        <span v-if="feedPreview.samples.length"> · {{ $t('e.g. {samples}', { samples: feedPreview.samples.map(item => item.key).slice(0, 3).join(', ') }) }}</span>
        · {{ $t('nothing was written.') }}
      </p>
      <ul v-if="feedResult" class="mt-2 space-y-1">
        <li v-for="item in feedResult.sources" :key="item.source" class="text-xs break-words"
          :class="item.error ? 'text-red-500 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'">
          {{ item.source }}: {{ item.error ? item.error : $t('{count} rules', { count: item.count }) + (item.cached ? ' ' + $t('(cached)') : '') }}
        </li>
      </ul>
      <div v-if="showFeedKeys" class="grid gap-3 sm:grid-cols-2 mt-3">
        <label class="block min-w-0 text-xs text-toned">{{ $t('NVD API key (optional, write-only)') }}
          <input v-model="nvdKeyInput" type="password" autocomplete="off" class="input-field mt-1 text-sm"
            :placeholder="keyStatus.nvdApiKeyConfigured ? $t('Saved — leave blank to keep') : 'NVD API 2.0 key'" />
        </label>
        <label class="block min-w-0 text-xs text-toned">{{ $t('GitHub token (optional, write-only)') }}
          <input v-model="githubTokenInput" type="password" autocomplete="off" class="input-field mt-1 text-sm"
            :placeholder="keyStatus.githubTokenConfigured ? $t('Saved — leave blank to keep') : 'github_pat_…'" />
        </label>
        <div class="flex flex-wrap items-center gap-2 sm:col-span-2">
          <button type="button" class="btn btn-secondary btn-sm" :disabled="rulesBusy" @click="saveFeedKeys">{{ $t('Save keys') }}</button>
          <span class="text-xs text-tertiary">{{ $t('Encrypted at rest, never returned. Blank fields preserve the saved key.') }}</span>
        </div>
      </div>
    </div>

    <!-- 新增／編輯規則：欄位錯誤等使用者動過表單才顯示 -->
    <div ref="ruleEditor" class="sub-box rounded-lg p-3 sm:p-4 mb-5 scroll-mt-24" data-testid="rule-editor" @input="ruleFormTouched = true">
      <h3 class="text-sm font-semibold mb-3">{{ editingRuleId ? $t('scanUpdateRule') : $t('scanCreateRule') }}</h3>
      <div class="grid gap-3 md:grid-cols-2 mb-3">
        <label class="block min-w-0 text-sm">{{ $t('Rule key') }}
          <input v-model="ruleForm.key" class="input-field mt-1" placeholder="nvd-example-2024" />
          <span v-if="showRuleErrors && ruleErrors.key" class="block text-xs text-red-500 dark:text-red-400 mt-1">{{ ruleErrors.key }}</span>
        </label>
        <label class="block min-w-0 text-sm">{{ $t('Source') }}
          <CommonAppNativeSelect v-model="ruleForm.source" class="input-field mt-1"><option v-for="source in ruleSources" :key="source" :value="source">{{ source }}</option></CommonAppNativeSelect>
        </label>
        <label class="block min-w-0 text-sm">{{ $t('Source URL') }}
          <input v-model="ruleForm.sourceUrl" class="input-field mt-1" placeholder="https://nvd.nist.gov/vuln/detail/CVE-..." />
          <span v-if="showRuleErrors && ruleErrors.sourceUrl" class="block text-xs text-red-500 dark:text-red-400 mt-1">{{ ruleErrors.sourceUrl }}</span>
          <a v-else-if="isWebUrl(ruleForm.sourceUrl)" :href="ruleForm.sourceUrl" target="_blank" rel="noopener noreferrer" class="link text-xs inline-block mt-1">{{ $t('Open source ↗') }}</a>
        </label>
        <label class="block min-w-0 text-sm">{{ $t('Product') }}
          <input v-model="ruleForm.product" class="input-field mt-1" placeholder="jQuery" />
          <span v-if="showRuleErrors && ruleErrors.product" class="block text-xs text-red-500 dark:text-red-400 mt-1">{{ ruleErrors.product }}</span>
        </label>
        <label class="block min-w-0 text-sm">{{ $t('Signature (string, not regex)') }}
          <input v-model="ruleForm.signature" class="input-field mt-1" placeholder="jquery" />
          <span v-if="showRuleErrors && ruleErrors.signature" class="block text-xs text-red-500 dark:text-red-400 mt-1">{{ ruleErrors.signature }}</span>
        </label>
        <label class="block min-w-0 text-sm">{{ $t('Max vulnerable version') }}
          <input v-model="ruleForm.maxVersion" class="input-field mt-1" placeholder="3.5.1" />
          <span v-if="showRuleErrors && ruleErrors.maxVersion" class="block text-xs text-red-500 dark:text-red-400 mt-1">{{ ruleErrors.maxVersion }}</span>
        </label>
        <label class="block min-w-0 text-sm">{{ $t('Severity') }}
          <CommonAppNativeSelect v-model="ruleForm.severity" class="input-field mt-1"><option v-for="level in severityOrder" :key="level" :value="level">{{ sevLabel(level) }}</option></CommonAppNativeSelect>
        </label>
        <label class="block min-w-0 text-sm">{{ $t('Title') }}
          <input v-model="ruleForm.title" class="input-field mt-1" />
          <span v-if="showRuleErrors && ruleErrors.title" class="block text-xs text-red-500 dark:text-red-400 mt-1">{{ ruleErrors.title }}</span>
        </label>
        <label class="block min-w-0 md:col-span-2 text-sm">{{ $t('Detail') }}
          <textarea v-model="ruleForm.detail" rows="2" class="input-field mt-1"></textarea>
          <span v-if="showRuleErrors && ruleErrors.detail" class="block text-xs text-red-500 dark:text-red-400 mt-1">{{ ruleErrors.detail }}</span>
        </label>
        <label class="block min-w-0 md:col-span-2 text-sm">{{ $t('Recommendation') }}
          <textarea v-model="ruleForm.recommendation" rows="2" class="input-field mt-1"></textarea>
        </label>
        <label class="block min-w-0 text-sm">{{ $t('Refs (one URL per line)') }}
          <textarea :value="ruleForm.refs.join('\n')" rows="2" class="input-field mt-1" @input="ruleForm.refs = ($event.target as HTMLTextAreaElement).value.split('\n').filter(Boolean)"></textarea>
          <span v-if="showRuleErrors && ruleErrors.refs" class="block text-xs text-red-500 dark:text-red-400 mt-1">{{ ruleErrors.refs }}</span>
        </label>
        <label class="block min-w-0 text-sm">{{ $t('CWE (comma separated)') }}
          <input :value="ruleForm.cwe.join(', ')" class="input-field mt-1" @input="ruleForm.cwe = ($event.target as HTMLInputElement).value.split(',').map(x=>x.trim()).filter(Boolean)" />
          <span v-if="showRuleErrors && ruleErrors.cwe" class="block text-xs text-red-500 dark:text-red-400 mt-1">{{ ruleErrors.cwe }}</span>
        </label>
      </div>
      <div class="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end mb-3">
        <label class="block min-w-0 text-sm">{{ $t('Test against sample text') }}
          <input v-model="ruleTestSample" class="input-field mt-1" :aria-label="$t('Rule test sample')" placeholder="jquery 3.5.1 detected" />
        </label>
        <button type="button" class="btn btn-secondary" :disabled="rulesBusy || !ruleValid || !ruleTestSample.trim()" @click="testRule">{{ $t('Test match') }}</button>
      </div>
      <p v-if="ruleTestResult" role="status" class="text-sm mb-3 break-words" :class="ruleTestResult.matched ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'">
        {{ ruleTestResult.matched ? $t('MATCH') : $t('NO MATCH') }} · {{ ruleTestResult.reason }}<template v-if="ruleTestResult.version"> · v{{ ruleTestResult.version }}</template>
      </p>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="btn btn-primary" :disabled="rulesBusy || !ruleValid" @click="saveRule">{{ editingRuleId ? $t('scanUpdateRule') : $t('scanCreateRule') }}</button>
        <button v-if="editingRuleId" type="button" class="btn btn-secondary" @click="cancelEdit">{{ $t('Cancel') }}</button>
        <span v-if="showRuleErrors && !ruleValid" class="text-xs text-red-500 dark:text-red-400">{{ $t('Fix the highlighted fields before saving.') }}</span>
      </div>
    </div>

    <!-- 規則列表：篩選緊貼表格 -->
    <div class="grid grid-cols-2 gap-3 lg:grid-cols-5 mb-3" data-testid="rule-filters">
      <label class="block min-w-0 col-span-2 lg:col-span-1 text-xs text-toned">{{ $t('Search') }}
        <input v-model="ruleQuery" :aria-label="$t('Search rules')" class="input-field mt-1 text-sm" :placeholder="$t('key, product, signature, title')" />
      </label>
      <label class="block min-w-0 text-xs text-toned">{{ $t('Source') }}
        <CommonAppNativeSelect v-model="ruleSourceFilter" :aria-label="$t('Filter rules by source')" class="input-field mt-1 text-sm"><option value="all">{{ $t('All sources') }}</option><option v-for="source in ruleSources" :key="source" :value="source">{{ source }}</option></CommonAppNativeSelect>
      </label>
      <label class="block min-w-0 text-xs text-toned">{{ $t('Severity') }}
        <CommonAppNativeSelect v-model="ruleSeverityFilter" :aria-label="$t('Filter rules by severity')" class="input-field mt-1 text-sm"><option value="all">{{ $t('All severities') }}</option><option v-for="level in severityOrder" :key="level" :value="level">{{ sevLabel(level) }}</option></CommonAppNativeSelect>
      </label>
      <label class="block min-w-0 text-xs text-toned">{{ $t('Status') }}
        <CommonAppNativeSelect v-model="ruleActiveFilter" :aria-label="$t('Filter rules by status')" class="input-field mt-1 text-sm"><option value="all">{{ $t('All') }}</option><option value="active">{{ $t('Active') }}</option><option value="inactive">{{ $t('Disabled') }}</option></CommonAppNativeSelect>
      </label>
      <label class="block min-w-0 text-xs text-toned">{{ $t('Sort') }}
        <CommonAppNativeSelect v-model="ruleSort" :aria-label="$t('Sort rules')" class="input-field mt-1 text-sm"><option value="severity">{{ $t('Severity (worst first)') }}</option><option value="key">{{ $t('Rule key') }}</option><option value="source">{{ $t('Source') }}</option><option value="product">{{ $t('Product') }}</option></CommonAppNativeSelect>
      </label>
    </div>
    <div class="flex flex-wrap items-center gap-2 mb-3">
      <span v-for="source in ruleSources" :key="source" class="badge badge-secondary" :title="$t('{source} rules', { source })">{{ source }} {{ sourceCounts[source] || 0 }}</span>
    </div>
    <div class="flex flex-wrap items-center gap-2 mb-2">
      <label class="flex items-center gap-1.5 text-sm text-toned me-1">
        <input type="checkbox" :aria-label="$t('Select all shown rules')" :checked="allVisibleSelected" @change="toggleSelectAllRules" /> {{ $t('Select all shown') }}
      </label>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="rulesBusy || !selectedRuleIds.length" @click="bulkSetActive(true)">{{ $t('Enable selected') }}</button>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="rulesBusy || !selectedRuleIds.length" @click="bulkSetActive(false)">{{ $t('Disable selected') }}</button>
      <span class="text-sm text-tertiary sm:ms-auto">{{ $t('{count} selected', { count: selectedRuleIds.length }) }} · {{ $t('{shown} / {total} rules shown', { shown: filteredRules.length, total: rules.length }) }}</span>
    </div>
    <!-- 規則多：表格自己捲動（標題列固定），長的 key／特徵／產品截斷並以 title 顯示全文 -->
    <div class="table-scroll rules-scroll" data-testid="rules-table-scroll">
      <table class="table rules-table text-sm" data-testid="rules-table">
        <thead>
          <tr>
            <th class="w-8"><span class="sr-only">{{ $t('Select') }}</span></th>
            <th>{{ $t('Rule key') }} / {{ $t('Signature') }}</th><th>{{ $t('Source') }}</th><th>{{ $t('Product') }}</th>
            <th>{{ $t('Max') }}</th><th>{{ $t('Severity') }}</th><th>{{ $t('Active') }}</th><th><span class="sr-only">{{ $t('Actions') }}</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="rule in filteredRules" :key="rule.id || rule.key" data-testid="rule-row">
            <td><input v-if="rule.id" type="checkbox" :aria-label="$t('Select rule {key}', { key: rule.key })" :checked="selectedRuleIds.includes(rule.id!)" @change="toggleRuleSelection(rule.id!, ($event.target as HTMLInputElement).checked)" /></td>
            <td class="font-mono text-xs">
              <span class="cell-clip" :title="rule.key">{{ rule.key }}</span>
              <span class="cell-clip text-tertiary mt-0.5" :title="rule.signature">{{ rule.signature }}</span>
            </td>
            <td class="text-xs whitespace-nowrap"><a v-if="rule.sourceUrl" :href="rule.sourceUrl" target="_blank" rel="noopener noreferrer" class="link" :title="rule.sourceUrl">{{ rule.source }}</a><template v-else>{{ rule.source }}</template></td>
            <td class="product-cell"><span class="cell-clamp" :title="rule.title ? `${rule.product} — ${rule.title}` : rule.product">{{ rule.product }}</span></td>
            <td class="whitespace-nowrap tabular-nums">{{ rule.maxVersion || '—' }}</td>
            <td class="whitespace-nowrap"><span class="badge" :class="severityClass(rule.severity)">{{ sevLabel(rule.severity) }}</span></td>
            <td class="whitespace-nowrap">{{ rule.active ? $t('Yes') : $t('No') }}</td>
            <td class="whitespace-nowrap">
              <div class="flex items-center gap-1.5">
                <button type="button" class="btn btn-secondary btn-sm" @click="editRule(rule)">{{ $t('Edit') }}</button>
                <button type="button" class="btn btn-danger btn-sm" @click="deleteRule(rule.id)">{{ $t('Delete') }}</button>
              </div>
            </td>
          </tr>
          <tr v-if="!filteredRules.length"><td colspan="8" class="text-secondary whitespace-normal">{{ $t('No rules match the current filters. Try {action} to import the curated set.', { action: $t('scanTryBuiltin') }) }}</td></tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
// /security-scan 的「漏洞資料庫」：開源來源更新、規則編輯、規則列表。從頁面抽出（行為不變）。
const { t } = (useI18n as any)()

type Severity = 'info' | 'low' | 'medium' | 'high' | 'critical'
interface VulnRule {
  id?: number; key: string; source: string; sourceUrl: string; product: string; signature: string
  maxVersion?: string; severity: Severity; title: string; detail: string; recommendation: string
  refs: string[]; cwe: string[]; active: boolean
}
interface CatalogInfo { version: string; sources: string[]; builtInCount: number; description: string; lastSyncedAt: string | null }

const severityOrder = ['critical', 'high', 'medium', 'low', 'info'] as const
function sevLabel(severity: string): string {
  const labels: Record<string, string> = { critical: t('Critical'), high: t('High'), medium: t('Medium'), low: t('Low'), info: t('Info'), none: t('None') }
  return labels[severity] || severity
}
function severityClass(severity: string): string {
  return severity === 'critical' || severity === 'high' ? 'badge-danger'
    : severity === 'medium' ? 'badge-warning'
      : severity === 'low' ? 'badge-secondary' : 'badge-success'
}
function isWebUrl(value: string): boolean {
  try { return ['http:', 'https:'].includes(new URL(value).protocol) } catch { return false }
}

const blankRule = (): VulnRule => ({ key: '', source: 'Custom', sourceUrl: 'https://nvd.nist.gov/', product: '', signature: '', severity: 'medium', title: '', detail: '', recommendation: '', refs: [], cwe: [], active: true })
const rules = ref<VulnRule[]>([])
const ruleForm = ref<VulnRule>(blankRule())
const editingRuleId = ref<number | null>(null)
// 空白表單一打開就滿版紅字很吵：動過表單（或正在編輯既有規則）才顯示欄位錯誤；儲存鍵的停用條件不變
const ruleFormTouched = ref(false)
const showRuleErrors = computed(() => ruleFormTouched.value || editingRuleId.value !== null)
const ruleEditor = ref<HTMLElement | null>(null)
const rulesBusy = ref(false)
const ruleMessage = ref('')
const feedSources = [...ALL_FEED_SOURCES] as string[]
// 預設勾選建議來源（SSR 與首次繪製一致用個人模式）；掛載後依瀏覽器記住的模式與設定頁存過的來源調整
const selectedFeeds = ref<string[]>(recommendedSourcesForMode('personal'))
const feedsTouched = ref(false)
const showFeedKeys = ref(false)
const feedResult = ref<{ fetchedAt: string; sources: Array<{ source: string; count: number; cached: boolean; error?: string }> } | null>(null)
const feedPreview = ref<{ create: number; update: number; samples: Array<{ key: string; source: string; title: string }> } | null>(null)
const keyStatus = ref({ nvdApiKeyConfigured: false, githubTokenConfigured: false })
const nvdKeyInput = ref('')
const githubTokenInput = ref('')
const ruleTestSample = ref('')
const ruleTestResult = ref<{ matched: boolean; version?: string; reason: string } | null>(null)
const ruleSources = ['NVD', 'OWASP', 'CISA KEV', 'GitHub Advisory', 'OSV', 'Custom']

const ruleQuery = ref('')
const ruleSourceFilter = ref('all')
const ruleSeverityFilter = ref('all')
const ruleActiveFilter = ref('all')
const ruleSort = ref<'severity' | 'key' | 'source' | 'product'>('severity')
const selectedRuleIds = ref<number[]>([])

const sourceCounts = computed(() => {
  const counts: Record<string, number> = {}
  for (const rule of rules.value) counts[rule.source] = (counts[rule.source] || 0) + 1
  return counts
})
const ruleErrors = computed(() => {
  const form = ruleForm.value
  const errors: Record<string, string> = {}
  if (!/^[a-z0-9._-]{1,120}$/.test(form.key)) errors.key = t('Use 1–120 lowercase letters, digits, ., _ or -.')
  if (!isWebUrl(form.sourceUrl)) errors.sourceUrl = t('Source URL must be a valid http(s) URL.')
  if (!form.product.trim()) errors.product = t('Product is required.')
  if (!form.signature.trim()) errors.signature = t('Signature is required.')
  if (form.maxVersion && !/^\d+(?:\.\d+){1,3}[a-z]?$/.test(form.maxVersion)) errors.maxVersion = t('Use dotted numbers, e.g. 3.5.1.')
  if (!form.title.trim()) errors.title = t('Title is required.')
  if (!form.detail.trim()) errors.detail = t('Detail is required.')
  if (form.refs.some(ref => !isWebUrl(ref))) errors.refs = t('Each reference must be an http(s) URL.')
  if (form.cwe.some(cwe => !/^CWE-\d+$/.test(cwe))) errors.cwe = t('Use CWE-<number>, e.g. CWE-79.')
  return errors
})
const ruleValid = computed(() => Object.keys(ruleErrors.value).length === 0)
const filteredRules = computed(() => {
  const query = ruleQuery.value.trim().toLowerCase()
  const rank: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 }
  return rules.value.filter(rule => {
    if (query && ![rule.key, rule.source, rule.product, rule.signature, rule.title, rule.detail].join(' ').toLowerCase().includes(query)) return false
    if (ruleSourceFilter.value !== 'all' && rule.source !== ruleSourceFilter.value) return false
    if (ruleSeverityFilter.value !== 'all' && rule.severity !== ruleSeverityFilter.value) return false
    if (ruleActiveFilter.value === 'active' && rule.active === false) return false
    if (ruleActiveFilter.value === 'inactive' && rule.active !== false) return false
    return true
  }).sort((a, b) => {
    if (ruleSort.value === 'severity') return rank[b.severity] - rank[a.severity] || a.key.localeCompare(b.key)
    if (ruleSort.value === 'source') return a.source.localeCompare(b.source) || a.key.localeCompare(b.key)
    if (ruleSort.value === 'product') return a.product.localeCompare(b.product) || a.key.localeCompare(b.key)
    return a.key.localeCompare(b.key)
  })
})
const allVisibleSelected = computed(() => {
  const selectable = filteredRules.value.filter(rule => typeof rule.id === 'number')
  return selectable.length > 0 && selectable.every(rule => selectedRuleIds.value.includes(rule.id!))
})
function toggleRuleSelection(id: number, checked: boolean): void {
  selectedRuleIds.value = checked
    ? [...new Set([...selectedRuleIds.value, id])]
    : selectedRuleIds.value.filter(value => value !== id)
}
function toggleSelectAllRules(): void {
  const ids = filteredRules.value.map(rule => rule.id).filter((id): id is number => typeof id === 'number')
  selectedRuleIds.value = allVisibleSelected.value ? [] : ids
}
async function bulkSetActive(active: boolean): Promise<void> {
  const ids = selectedRuleIds.value
  if (!ids.length || rulesBusy.value) return
  rulesBusy.value = true; ruleMessage.value = ''
  try {
    const result = await $fetch<{ updated: number }>('/api/v1/security-rules/bulk', {
      method: 'POST', body: { ids, active },
    })
    ruleMessage.value = t('scanToggled', { action: active ? t('scanActionOn') : t('scanActionOff'), count: result.updated })
    selectedRuleIds.value = []
    await loadRules()
  } catch (caught: any) {
    ruleMessage.value = caught?.data?.message || t('Bulk update failed.')
  } finally { rulesBusy.value = false }
}

const catalogInfo = ref<CatalogInfo | null>(null)

async function loadRules(): Promise<void> {
  try {
    const response = await $fetch<{ data: VulnRule[]; catalog?: CatalogInfo }>('/api/v1/security-rules')
    rules.value = response.data || []
    catalogInfo.value = response.catalog || null
  } catch { rules.value = []; catalogInfo.value = null }
}

async function testRule(): Promise<void> {
  if (!ruleValid.value || rulesBusy.value || !ruleTestSample.value.trim()) return
  rulesBusy.value = true
  ruleTestResult.value = null
  ruleMessage.value = ''
  const form = ruleForm.value
  try {
    const response = await $fetch<{ data: { matched: boolean; version?: string; reason: string } }>('/api/v1/security-rules/test', {
      method: 'POST',
      body: {
        key: form.key, source: form.source, sourceUrl: form.sourceUrl, product: form.product,
        signature: form.signature, ...(form.maxVersion ? { maxVersion: form.maxVersion } : {}),
        severity: form.severity, title: form.title, detail: form.detail, recommendation: form.recommendation,
        refs: form.refs, cwe: form.cwe, active: form.active, sample: ruleTestSample.value,
      },
    })
    ruleTestResult.value = response.data
  } catch (caught: any) {
    ruleMessage.value = caught?.data?.message || caught?.message || t('Rule test failed.')
  } finally { rulesBusy.value = false }
}

function resetRuleForm(): void {
  ruleForm.value = blankRule(); editingRuleId.value = null; ruleFormTouched.value = false
}

async function saveRule(): Promise<void> {
  if (!ruleValid.value || rulesBusy.value) return
  rulesBusy.value = true; ruleMessage.value = ''
  try {
    const body = { ...ruleForm.value }
    if (editingRuleId.value) await $fetch(`/api/v1/security-rules/${editingRuleId.value}`, { method: 'PUT', body })
    else await $fetch('/api/v1/security-rules', { method: 'POST', body })
    resetRuleForm(); ruleMessage.value = t('Rule saved.')
    await loadRules()
  } catch (caught: any) { ruleMessage.value = caught?.data?.message || t('Rule save failed.') }
  finally { rulesBusy.value = false }
}

function cancelEdit(): void { resetRuleForm() }

function editRule(rule: VulnRule): void {
  ruleForm.value = { ...rule }; editingRuleId.value = rule.id || null
  // 表單在列表上方：點「編輯」後帶使用者回到表單
  nextTick(() => ruleEditor.value?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }))
}

async function deleteRule(id?: number): Promise<void> {
  if (!id || !confirm(t('Delete this rule?'))) return
  await $fetch(`/api/v1/security-rules/${id}`, { method: 'DELETE' })
  if (editingRuleId.value === id) resetRuleForm()
  await loadRules()
}

async function loadFeedKeyStatus(): Promise<void> {
  try {
    const response = await $fetch<{ data: { nvdApiKeyConfigured: boolean; githubTokenConfigured: boolean } }>('/api/v1/security-rules/keys')
    keyStatus.value = response.data
  } catch { /* keep defaults */ }
}

/** 設定頁存過來源就沿用；沒存過依個人／企業模式勾選建議來源。使用者已自己勾選就不動。 */
async function loadDefaultFeeds(): Promise<void> {
  const mode = storedFeedMode()
  let saved: string[] | null = null
  try {
    const response = await $fetch<{ data?: { configured?: boolean; config?: { sources?: unknown } } }>('/api/v1/security-rules/auto-update')
    const sources = response.data?.config?.sources
    if (response.data?.configured && Array.isArray(sources)) saved = sources.filter((source): source is string => typeof source === 'string' && feedSources.includes(source))
  } catch { /* 讀不到設定就用建議來源 */ }
  if (feedsTouched.value) return
  selectedFeeds.value = saved?.length ? saved : recommendedSourcesForMode(mode)
}

async function saveFeedKeys(): Promise<void> {
  const body: Record<string, string> = {}
  if (nvdKeyInput.value.trim()) body.nvdApiKey = nvdKeyInput.value.trim()
  if (githubTokenInput.value.trim()) body.githubToken = githubTokenInput.value.trim()
  if (!Object.keys(body).length) { ruleMessage.value = t('Enter at least one key, or leave blank to keep the saved value.'); return }
  rulesBusy.value = true
  ruleMessage.value = ''
  try {
    const response = await $fetch<{ data: { nvdApiKeyConfigured: boolean; githubTokenConfigured: boolean } }>('/api/v1/security-rules/keys', { method: 'PUT', body })
    keyStatus.value = response.data
    nvdKeyInput.value = ''
    githubTokenInput.value = ''
    ruleMessage.value = t('API keys saved (encrypted, write-only).')
  } catch (caught: any) { ruleMessage.value = caught?.data?.message || t('Could not save keys.') }
  finally { rulesBusy.value = false }
}

async function previewFeeds(): Promise<void> {
  if (!selectedFeeds.value.length || rulesBusy.value) return
  rulesBusy.value = true
  ruleMessage.value = ''
  feedPreview.value = null
  try {
    const result = await $fetch<{ preview: { create: number; update: number; samples: Array<{ key: string; source: string; title: string }> } }>(
      '/api/v1/security-rules/update', { method: 'POST', body: { live: true, sources: selectedFeeds.value, dryRun: true } })
    feedPreview.value = result.preview
    ruleMessage.value = t('Preview complete — nothing was written.')
  } catch (caught: any) { ruleMessage.value = caught?.data?.message || t('Preview failed.') }
  finally { rulesBusy.value = false }
}

async function updateFeeds(): Promise<void> {
  if (!selectedFeeds.value.length || rulesBusy.value) return
  rulesBusy.value = true
  ruleMessage.value = ''
  feedResult.value = null
  feedPreview.value = null
  try {
    const result = await $fetch<{
      created: number; updated: number; version: string
      live?: { fetchedAt: string; sources: Array<{ source: string; count: number; cached: boolean; error?: string }> }
    }>('/api/v1/security-rules/update', { method: 'POST', body: { live: true, sources: selectedFeeds.value } })
    feedResult.value = result.live || null
    const failed = result.live?.sources.filter(item => item.error).length || 0
    ruleMessage.value = t('scanDbUpdated', { created: result.created, updated: result.updated, failed: failed ? t('scanFailedSources', { count: failed }) : '' })
    await loadRules()
  } catch (caught: any) { ruleMessage.value = caught?.data?.message || t('Database update failed.') }
  finally { rulesBusy.value = false }
}

async function updateBuiltin(): Promise<void> {
  rulesBusy.value = true; ruleMessage.value = ''
  try {
    const result = await $fetch<{ created: number; updated: number; version: string }>('/api/v1/security-rules/update', { method: 'POST' })
    ruleMessage.value = t('scanBuiltinUpdated', { version: result.version, created: result.created, updated: result.updated })
    await loadRules()
  } catch (caught: any) { ruleMessage.value = caught?.data?.message || t('Update failed.') }
  finally { rulesBusy.value = false }
}

async function importRulesFile(event: Event): Promise<void> {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  rulesBusy.value = true; ruleMessage.value = ''
  try {
    const parsed = JSON.parse(await file.text())
    const list = Array.isArray(parsed) ? parsed : parsed?.rules
    const result = await $fetch<{ imported: number; skipped: number }>('/api/v1/security-rules/import', { method: 'POST', body: { rules: list } })
    ruleMessage.value = t('scanImported', { imported: result.imported, skipped: result.skipped })
    await loadRules()
  } catch (caught: any) { ruleMessage.value = caught?.data?.message || t('Import failed.') }
  finally { rulesBusy.value = false; (event.target as HTMLInputElement).value = '' }
}

function exportRules(): void { window.location.href = '/api/v1/security-rules/export' }

onMounted(async () => {
  await Promise.all([loadRules(), loadFeedKeyStatus(), loadDefaultFeeds()])
})
</script>

<style scoped>
.sub-box { border: 1px solid var(--border-color); background: var(--bg-primary); }
.feed-option { border: 1px solid var(--border-color); background: var(--bg-secondary); }
.feed-option:has(input:checked) { border-color: rgba(16, 185, 129, 0.55); }
.btn { white-space: nowrap; }
.btn-sm { padding: 0.3rem 0.75rem; font-size: 0.8125rem; min-height: 2rem; }
.table-scroll { overflow-x: auto; max-width: 100%; border: 1px solid var(--border-color); border-radius: 0.5rem; }
.table-scroll .table { margin: 0; }
.rules-scroll { max-height: 36rem; overflow-y: auto; }
.rules-table { min-width: 48rem; }
.product-cell { min-width: 11rem; }
.rules-table th { position: sticky; top: 0; z-index: 1; white-space: nowrap; padding: 0.6rem 0.75rem; }
.rules-table td { padding: 0.5rem 0.75rem; vertical-align: middle; }
.cell-clip { display: block; max-width: 16rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cell-clamp { display: -webkit-box; max-width: 16rem; overflow: hidden; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: break-word; }
</style>

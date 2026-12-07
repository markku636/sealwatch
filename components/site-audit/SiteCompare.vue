<script setup lang="ts">
/**
 * 網站比較（P8 第一批：C1 多站、C3 安全比較、C7 技術堆疊）。
 * 2–5 個網站並排，指定一個基準站（通常是「我的網站」）；每列標出最佳（綠）與落後（紅），
 * 和基準站不同的格子加琥珀色點。網站健檢與被動安全掃描都沿用既有 API 與其速率限制。
 */
import {
  buildCompareMatrix, compareCsv, normalizeCompareUrls, winsPerSite, baselineGaps,
  COMPARE_MAX_SITES, COMPARE_MIN_SITES, type CompareRow, type CompareSite,
} from '~/utils/site-compare'

const urls = defineModel<string[]>('urls', { default: () => ['', ''] })
const { t, te } = (useI18n as any)()

const baselineIndex = ref(0)
const includeSecurity = ref(true)
const includeLab = ref(false)
const running = ref(false)
const progress = ref({ done: 0, total: 0 })
const sites = ref<CompareSite[]>([])
const inputErrors = ref<string[]>([])
const copied = ref(false)

const rows = computed<CompareRow[]>(() => buildCompareMatrix(sites.value, baselineIndex.value))
const wins = computed(() => winsPerSite(rows.value, sites.value.length))
const gaps = computed(() => baselineGaps(rows.value, baselineIndex.value))
const sections = computed(() => ([
  { id: 'summary', title: t('Overview') },
  { id: 'uptime', title: t('Monitoring history') },
  { id: 'lab', title: t('Real-browser lab metrics') },
  { id: 'categories', title: t('Category scores') },
  { id: 'composition', title: t('Page composition') },
  { id: 'audit', title: t('Website audit checks') },
  { id: 'seo', title: 'SEO' },
  { id: 'security', title: t('Security findings by category') },
  { id: 'technology', title: t('Technology') },
] as const).map(section => ({ ...section, rows: rows.value.filter(row => row.section === section.id) })).filter(section => section.rows.length))
const filledCount = computed(() => urls.value.filter(value => value.trim()).length)

// 以新陣列回寫 v-model（不就地修改父層陣列）
function setUrl(index: number, value: string): void {
  const next = [...urls.value]
  next[index] = value
  urls.value = next
}
function addSite(): void { if (urls.value.length < COMPARE_MAX_SITES) urls.value = [...urls.value, ''] }
function removeSite(index: number): void {
  if (urls.value.length <= COMPARE_MIN_SITES) return
  urls.value = urls.value.filter((_, i) => i !== index)
  if (baselineIndex.value >= urls.value.length) baselineIndex.value = 0
  else if (baselineIndex.value > index) baselineIndex.value -= 1
}

/** 有界併發，保留順序；單站失敗只標在該站。 */
async function runLimited<T>(items: string[], limit: number, work: (url: string) => Promise<T>): Promise<Array<{ ok: true; value: T } | { ok: false; error: string }>> {
  const out = new Array(items.length)
  let cursor = 0
  const worker = async (): Promise<void> => {
    while (cursor < items.length) {
      const index = cursor++
      try { out[index] = { ok: true, value: await work(items[index]!) } }
      catch (caught: any) { out[index] = { ok: false, error: caught?.data?.message || caught?.message || 'failed' } }
      finally { progress.value = { ...progress.value, done: progress.value.done + 1 } }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

async function compare(): Promise<void> {
  if (running.value) return
  const normalized = normalizeCompareUrls(urls.value)
  inputErrors.value = normalized.errors
  if (normalized.urls.length < COMPARE_MIN_SITES) {
    inputErrors.value = [...inputErrors.value, t('Enter at least two valid http(s) URLs.')]
    return
  }
  running.value = true
  sites.value = normalized.urls.map(url => ({ url }))
  progress.value = { done: 0, total: normalized.urls.length * (includeSecurity.value ? 2 : 1) }
  try {
    // C10：已在監控中的站補上近 30 天可用率（只讀 rollup；失敗就不顯示這一段）
    const uptimeRequest = $fetch<{ data: any[] }>('/api/v1/site-compare/uptime', { method: 'POST', body: { urls: normalized.urls } }).then(r => r.data).catch(() => [] as any[])
    const [audits, scans] = await Promise.all([
      runLimited(normalized.urls, 2, url => $fetch<{ data: any }>('/api/v1/site-audit', { method: 'POST', body: { url, ...(includeLab.value ? { lab: true } : {}) } }).then(r => r.data)),
      includeSecurity.value
        ? runLimited(normalized.urls, 2, url => $fetch<{ data: any }>('/api/v1/security-scan', { method: 'POST', body: { url } }).then(r => r.data))
        : Promise.resolve([] as any[]),
    ])
    const valueOf = (result: any): any => (result?.ok ? result.value : null)
    const errorOf = (result: any): string | null => (result && !result.ok ? String(result.error) : null)
    const uptime = await uptimeRequest
    sites.value = normalized.urls.map((url, index) => ({
      url,
      uptime: uptime[index]?.monitor ? { monitorName: uptime[index].monitor.name, uptime: uptime[index].uptime, avgPing: uptime[index].avgPing, downtimeMs: uptime[index].downtimeMs, coverage: uptime[index].coverage } : null,
      audit: valueOf(audits[index]),
      auditError: errorOf(audits[index]),
      security: valueOf(scans[index]),
      securityError: errorOf(scans[index]),
    }))
    if (baselineIndex.value >= sites.value.length) baselineIndex.value = 0
  } finally {
    running.value = false
  }
}

function cellClass(cell: CompareRow['cells'][number]): string {
  if (cell.isBest) return 'compare-best'
  if (cell.isWorst) return 'compare-worst'
  return ''
}

function hostOf(url: string): string { try { return new URL(url).host } catch { return url } }

async function copyComparison(): Promise<void> {
  const text = rows.value.map(row => `${row.label}: ${row.cells.map((cell, i) => `${hostOf(sites.value[i]!.url)} ${cell.text}`).join(' | ')}`).join('\n')
  try { await navigator.clipboard.writeText(text); copied.value = true; setTimeout(() => { copied.value = false }, 1500) } catch { /* 剪貼簿不可用時忽略 */ }
}

function downloadCsv(): void {
  const blob = new Blob([compareCsv(sites.value, rows.value, baselineIndex.value)], { type: 'text/csv;charset=utf-8' })
  const href = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.download = `site-compare-${Date.now()}.csv`
  anchor.click()
  URL.revokeObjectURL(href)
}
</script>

<template>
  <div class="card card-body mb-6" data-testid="site-compare">
    <h2 class="section-title">{{ $t('Compare sites') }}</h2>
    <p class="text-sm text-toned mb-3">{{ $t('Compare up to 5 sites side by side. Mark your own site as the baseline to see where competitors are ahead.') }}</p>

    <div class="space-y-2">
      <div v-for="(_, index) in urls" :key="index" class="flex flex-wrap items-center gap-2">
        <label class="flex items-center gap-1 text-sm whitespace-nowrap" :title="$t('Baseline (your site)')">
          <input v-model="baselineIndex" type="radio" name="compare-baseline" :value="index" :aria-label="$t('Use site {n} as baseline', { n: index + 1 })" />
          <span>{{ baselineIndex === index ? $t('Baseline') : $t('Site {n}', { n: index + 1 }) }}</span>
        </label>
        <input
          :value="urls[index]"
          type="url"
          maxlength="8192"
          class="input-field flex-1 min-w-[14rem]"
          :aria-label="$t('Compare site {n}', { n: index + 1 })"
          :placeholder="index === 0 ? 'https://your-site.example' : 'https://competitor.example'"
          @input="setUrl(index, ($event.target as HTMLInputElement).value)"
          @keydown.enter.prevent="compare"
        />
        <button v-if="urls.length > 2" type="button" class="btn btn-secondary small-btn" :aria-label="$t('Remove site {n}', { n: index + 1 })" @click="removeSite(index)">✕</button>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-3 mt-3">
      <button v-if="urls.length < COMPARE_MAX_SITES" type="button" class="btn btn-secondary small-btn" @click="addSite">+ {{ $t('Add site') }}</button>
      <label class="flex items-center gap-2 text-sm"><input v-model="includeSecurity" type="checkbox" /> {{ $t('Include passive security scan') }}</label>
      <label class="flex items-center gap-2 text-sm" :title="$t('Loads each page once in headless Chromium to measure LCP, CLS and TBT. Slower — about 5–15 seconds per site.')">
        <input v-model="includeLab" type="checkbox" data-testid="compare-lab" /> {{ $t('Measure Core Web Vitals in a real browser') }}
      </label>
      <button type="button" class="btn btn-primary" :disabled="running || filledCount < 2" data-testid="site-compare-run" @click="compare">
        {{ running ? $t('Comparing… {done}/{total}', progress) : $t('Compare') }}
      </button>
      <template v-if="sites.length && !running">
        <button type="button" class="btn btn-secondary" @click="copyComparison">{{ copied ? $t('Copied') : $t('Copy comparison') }}</button>
        <button type="button" class="btn btn-secondary" @click="downloadCsv">{{ $t('Download CSV') }}</button>
      </template>
    </div>
    <ul v-if="inputErrors.length" role="alert" class="text-sm text-red-500 mt-2 list-disc ps-5">
      <li v-for="error in inputErrors" :key="error">{{ error }}</li>
    </ul>

    <template v-if="sites.length && !running">
      <!-- 分數卡 -->
      <div class="grid gap-3 mt-5" :style="{ gridTemplateColumns: `repeat(${Math.min(sites.length, 5)}, minmax(0, 1fr))` }" data-testid="site-compare-cards">
        <div v-for="(site, index) in sites" :key="site.url" class="compare-card" :class="{ 'compare-card-baseline': index === baselineIndex }">
          <div class="flex items-center gap-2 min-w-0">
            <span class="truncate font-medium" :title="site.url">{{ hostOf(site.url) }}</span>
            <span v-if="index === baselineIndex" class="compare-badge">{{ $t('Baseline') }}</span>
          </div>
          <dl class="grid grid-cols-2 gap-x-2 gap-y-1 mt-2 text-sm">
            <dt class="text-toned">{{ $t('Audit') }}</dt><dd>{{ site.audit ? `${site.audit.score} · ${site.audit.grade}` : (site.auditError ? $t('Error') : '—') }}</dd>
            <dt class="text-toned">{{ $t('Security') }}</dt><dd>{{ site.security ? `${site.security.score} · ${site.security.grade}` : (site.securityError ? $t('Error') : '—') }}</dd>
            <dt class="text-toned">{{ $t('Leads in') }}</dt><dd>{{ $t('{n} rows', { n: wins[index] }) }}</dd>
          </dl>
          <p v-if="site.auditError || site.securityError" class="text-xs text-red-500 mt-1 break-words">{{ site.auditError || site.securityError }}</p>
        </div>
      </div>

      <!-- C8：基準站落後的地方 -->
      <div v-if="sites.length > 1" class="mt-4 p-3 rounded-lg compare-gaps" data-testid="compare-gaps">
        <h3 class="text-sm font-semibold mb-1">{{ $t('Where {site} is behind', { site: hostOf(sites[baselineIndex]!.url) }) }}</h3>
        <p v-if="!gaps.length" class="text-sm text-toned">{{ $t('Your baseline is not last in any compared row.') }}</p>
        <ul v-else class="text-sm space-y-1">
          <li v-for="gap in gaps" :key="gap.rowId" data-testid="compare-gap">
            <span class="font-medium">{{ te(gap.label) ? $t(gap.label) : gap.label }}</span>:
            {{ $t('{yours} vs {best} on {site}', { yours: te(gap.yours) ? $t(gap.yours) : gap.yours, best: te(gap.best) ? $t(gap.best) : gap.best, site: hostOf(sites[gap.bestIndex]!.url) }) }}
          </li>
        </ul>
      </div>

      <!-- 對照表 -->
      <div class="overflow-x-auto mt-5">
        <table class="table compare-table" data-testid="site-compare-table">
          <thead>
            <tr>
              <th class="compare-sticky">{{ $t('Check') }}</th>
              <th v-for="(site, index) in sites" :key="site.url" :title="site.url">{{ hostOf(site.url) }}<span v-if="index === baselineIndex" class="compare-badge ms-1">{{ $t('Baseline') }}</span></th>
            </tr>
          </thead>
          <tbody v-for="section in sections" :key="section.id">
            <tr class="compare-section"><th :colspan="sites.length + 1">{{ section.title }}</th></tr>
            <tr v-for="row in section.rows" :key="row.id">
              <td class="compare-sticky font-medium">{{ te(row.label) ? $t(row.label) : row.label }}</td>
              <td v-for="(cell, index) in row.cells" :key="index" :class="cellClass(cell)">
                <span v-if="cell.differsFromBaseline" class="compare-dot" :title="$t('Differs from baseline')" aria-hidden="true" />
                <span class="break-words">{{ te(cell.text) ? $t(cell.text) : cell.text }}</span>
              </td>
            </tr>
          </tbody>
        </table>
        <p class="text-xs text-toned mt-2">
          <span class="compare-legend compare-best">{{ $t('Best') }}</span>
          <span class="compare-legend compare-worst">{{ $t('Behind') }}</span>
          <span class="inline-flex items-center gap-1"><span class="compare-dot" /> {{ $t('Differs from baseline') }}</span>
        </p>
      </div>
    </template>
    <p v-else-if="!running" class="text-sm text-tertiary mt-4">{{ $t('Enter at least two URLs to compare them side by side.') }}</p>
  </div>
</template>

<style scoped>
.compare-gaps { border: 1px solid var(--ui-border); background: color-mix(in srgb, var(--ui-error) 6%, transparent); }
.small-btn { padding: 0.25rem 0.75rem; font-size: 0.8rem; min-height: 32px; }
.compare-card { border: 1px solid var(--border-color); border-radius: 0.5rem; padding: 0.75rem; background: var(--bg-secondary); min-width: 0; }
.compare-card-baseline { border-color: var(--uk-primary); box-shadow: 0 0 0 1px var(--uk-primary) inset; }
.compare-badge { font-size: 0.7rem; padding: 0.05rem 0.4rem; border-radius: 999px; background: var(--uk-primary-soft); color: var(--uk-primary-text); white-space: nowrap; }
.compare-table td, .compare-table th { vertical-align: top; min-width: 10rem; }
.compare-sticky { position: sticky; left: 0; background: var(--bg-secondary); z-index: 1; min-width: 12rem; }
.compare-section th { text-align: start; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-secondary); background: var(--bg-primary); }
.compare-best, .compare-table td.compare-best { background: rgba(16, 185, 129, 0.12) !important; }
.compare-worst, .compare-table td.compare-worst { background: rgba(225, 29, 72, 0.10) !important; }
.compare-dot { display: inline-block; width: 0.45rem; height: 0.45rem; border-radius: 999px; background: #f59e0b; margin-inline-end: 0.35rem; vertical-align: middle; }
.compare-legend { display: inline-block; padding: 0.05rem 0.5rem; border-radius: 0.25rem; margin-inline-end: 0.5rem; }
</style>

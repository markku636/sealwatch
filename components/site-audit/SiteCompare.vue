<script setup lang="ts">
/**
 * 網站比較（P8 第一批：C1 多站、C3 安全比較、C7 技術堆疊）。
 * 2–5 個網站並排，指定一個基準站（通常是「我的網站」）；每列標出最佳（綠）與落後（紅），
 * 和基準站不同的格子加琥珀色點。網站健檢與被動安全掃描都沿用既有 API 與其速率限制。
 */
import {
  buildCompareMatrix, compareCsv, normalizeCompareUrls,
  COMPARE_MAX_SITES, COMPARE_MIN_SITES, type CompareRow, type CompareSite,
} from '~/utils/site-compare'
import { localizeCompareCell } from '~/utils/audit-summary'

const urls = defineModel<string[]>('urls', { default: () => ['', ''] })
const { t, te } = (useI18n as any)()

const baselineIndex = ref(0)
const includeSecurity = ref(true)
const includeLab = ref(false)
// C11：列印／存成 PDF
const compareRoot = ref<HTMLElement | null>(null)
const { printReport } = usePrintReport()
// C2：手機／桌機、1 次或 3 次取中位數（參考 PageSpeed Insights、WebPageTest）
const labDevice = ref<'desktop' | 'mobile'>('desktop')
const labRuns = ref<1 | 3>(1)
const running = ref(false)
const progress = ref({ done: 0, total: 0 })
const sites = ref<CompareSite[]>([])
const inputErrors = ref<string[]>([])
const copied = ref(false)
// C11：唯讀分享連結
const shareTtl = ref(30)
const sharing = ref(false)
const shareLink = ref<{ token: string; url: string; expires: string } | null>(null)
const shareCopied = ref(false)

const rows = computed<CompareRow[]>(() => buildCompareMatrix(sites.value, baselineIndex.value))
const filledCount = computed(() => urls.value.filter(value => value.trim()).length)

// 以新陣列回寫 v-model（不就地修改父層陣列）
function setUrl(index: number, value: string): void {
  const next = [...urls.value]
  next[index] = value
  urls.value = next
}
function addSite(): void { if (urls.value.length < COMPARE_MAX_SITES) urls.value = [...urls.value, ''] }
// 範例：自己的 eSIM 網站當基準，對兩個同類競品
const COMPARE_EXAMPLE = ['https://esim.226network.com/', 'https://www.airalo.com/', 'https://www.holafly.com/']
function loadExample(): void { urls.value = [...COMPARE_EXAMPLE]; baselineIndex.value = 0; inputErrors.value = [] }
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
      runLimited(normalized.urls, 2, url => $fetch<{ data: any }>('/api/v1/site-audit', { method: 'POST', body: { url, ...(includeLab.value ? { lab: { device: labDevice.value, runs: labRuns.value } } : {}) } }).then(r => r.data)),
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


function hostOf(url: string): string { try { return new URL(url).host } catch { return url } }

// C8：競品基準排程
const localePath = useLocalePath()
const trackTarget = ref('')
const tracking = ref(false)
const trackedId = ref<number | null>(null)
const trackCandidates = computed(() => sites.value.filter((site, index) => index !== baselineIndex.value && !site.auditError))
watch(trackCandidates, candidates => { if (!candidates.some(site => site.url === trackTarget.value)) trackTarget.value = candidates[0]?.url || '' }, { immediate: true })
async function trackDaily(): Promise<void> {
  const baseline = sites.value[baselineIndex.value]
  if (tracking.value || !baseline || !trackTarget.value) return
  tracking.value = true
  try {
    const response = await $fetch<{ data: { id: number } }>('/api/v1/monitors', { method: 'POST', body: {
      name: `${hostOf(baseline.url)} vs ${hostOf(trackTarget.value)}`.slice(0, 200), type: 'site-compare', url: baseline.url, interval: 86400,
      body: JSON.stringify({ urlA: baseline.url, urlB: trackTarget.value, minScore: 60, mode: 'lead', leadMargin: 0 }),
    } })
    trackedId.value = response.data?.id ?? null
  } catch (caught: any) {
    inputErrors.value = [caught?.data?.message || t('Could not create the monitor.')]
  } finally { tracking.value = false }
}

async function copyComparison(): Promise<void> {
  // 複製出來的文字跟畫面一樣翻譯過（CSV 維持原始值，方便程式處理）
  const text = rows.value.map(row => `${te(row.label) ? t(row.label) : row.label}: ${row.cells.map((cell, i) => `${hostOf(sites.value[i]!.url)} ${localizeCompareCell(row.section, cell.text, t, te)}`).join(' | ')}`).join('\n')
  try { await navigator.clipboard.writeText(text); copied.value = true; setTimeout(() => { copied.value = false }, 1500) } catch { /* 剪貼簿不可用時忽略 */ }
}

// 分享快照上限 1 MB：filmstrip 太大時先拿掉（縮圖與數據保留）
function shareableSites(): typeof sites.value {
  if (JSON.stringify(sites.value).length < 900_000) return sites.value
  return sites.value.map(site => site.audit?.lab?.filmstrip
    ? { ...site, audit: { ...site.audit, lab: { ...site.audit.lab, filmstrip: undefined } } }
    : site) as typeof sites.value
}
async function createShare(): Promise<void> {
  if (sharing.value || sites.value.length < 2) return
  sharing.value = true
  try {
    const hosts = sites.value.map(site => hostOf(site.url))
    const response = await $fetch<{ data: { token: string; url: string; expiresAt: string } }>('/api/v1/shares', {
      method: 'POST',
      body: { kind: 'site-compare', title: hosts.join(' vs ').slice(0, 200), ttlDays: shareTtl.value, payload: { baselineIndex: baselineIndex.value, sites: shareableSites() } },
    })
    shareLink.value = { token: response.data.token, url: response.data.url, expires: new Date(response.data.expiresAt).toLocaleDateString() }
  } catch (caught: any) {
    inputErrors.value = [caught?.data?.message || t('Could not create the share link.')]
  } finally {
    sharing.value = false
  }
}
async function copyShare(): Promise<void> {
  if (!shareLink.value) return
  try { await navigator.clipboard.writeText(shareLink.value.url); shareCopied.value = true; setTimeout(() => { shareCopied.value = false }, 1500) } catch { /* 剪貼簿不可用時忽略 */ }
}
const shares = ref<Array<{ token: string; title: string; url: string; expiresAt: string }>>([])
async function loadShares(): Promise<void> {
  try { shares.value = (await $fetch<{ data: typeof shares.value }>('/api/v1/shares')).data.filter(item => item) } catch { shares.value = [] }
}
async function revokeShare(token: string): Promise<void> {
  try {
    await $fetch(`/api/v1/shares/${token}`, { method: 'DELETE' })
    if (shareLink.value?.token === token) shareLink.value = null
    shares.value = shares.value.filter(item => item.token !== token)
  } catch (caught: any) { inputErrors.value = [caught?.data?.message || t('Could not revoke the share link.')] }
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
  <div id="site-compare" class="card card-body mb-6 print-scope scroll-mt-24" data-testid="site-compare">
    <h2 class="section-title print-keep">{{ $t('Compare sites') }}</h2>
    <p class="text-sm text-toned mb-3">{{ $t('Compare up to 5 sites side by side. Mark your own site as the baseline to see where competitors are ahead.') }}</p>

    <div class="space-y-2">
      <div v-for="(_, index) in urls" :key="index" class="flex items-center gap-2">
        <label class="flex items-center gap-1 text-sm whitespace-nowrap" :title="$t('Baseline (your site)')">
          <input v-model="baselineIndex" type="radio" name="compare-baseline" :value="index" :aria-label="$t('Use site {n} as baseline', { n: index + 1 })" />
          <span>{{ baselineIndex === index ? $t('Baseline') : $t('Site {n}', { n: index + 1 }) }}</span>
        </label>
        <input
          :value="urls[index]"
          type="url"
          maxlength="8192"
          class="input-field flex-1 min-w-0"
          :aria-label="$t('Compare site {n}', { n: index + 1 })"
          :placeholder="index === 0 ? 'https://your-site.example' : 'https://competitor.example'"
          @input="setUrl(index, ($event.target as HTMLInputElement).value)"
          @keydown.enter.prevent="compare"
        />
        <button v-if="urls.length > 2" type="button" class="btn btn-secondary small-btn shrink-0" :aria-label="$t('Remove site {n}', { n: index + 1 })" @click="removeSite(index)">✕</button>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-3 mt-3">
      <button v-if="urls.length < COMPARE_MAX_SITES" type="button" class="btn btn-secondary small-btn" @click="addSite">+ {{ $t('Add site') }}</button>
      <button type="button" class="btn btn-secondary small-btn" data-testid="compare-example" @click="loadExample">{{ $t('Load example') }}</button>
      <label class="flex items-center gap-2 text-sm"><input v-model="includeSecurity" type="checkbox" /> {{ $t('Include passive security scan') }}</label>
      <label class="flex items-center gap-2 text-sm" :title="$t('Loads each page once in headless Chromium to measure LCP, CLS and TBT. Slower — about 5–15 seconds per site.')">
        <input v-model="includeLab" type="checkbox" data-testid="compare-lab" /> {{ $t('Measure Core Web Vitals in a real browser') }}
      </label>
      <template v-if="includeLab">
        <CommonAppNativeSelect v-model="labDevice" class="select-field w-auto" data-testid="compare-lab-device" :aria-label="$t('Device')">
          <option value="desktop">{{ $t('Desktop') }}</option>
          <option value="mobile">{{ $t('Mobile (4× CPU, slow 4G)') }}</option>
        </CommonAppNativeSelect>
        <CommonAppNativeSelect v-model.number="labRuns" class="select-field w-auto" data-testid="compare-lab-runs" :aria-label="$t('Runs per site')">
          <option :value="1">{{ $t('1 run') }}</option>
          <option :value="3">{{ $t('Median of 3 runs') }}</option>
        </CommonAppNativeSelect>
      </template>
      <button type="button" class="btn btn-primary" :disabled="running || filledCount < 2" data-testid="site-compare-run" @click="compare">
        {{ running ? $t('Comparing… {done}/{total}', progress) : $t('Compare') }}
      </button>
      <template v-if="sites.length && !running">
        <button type="button" class="btn btn-secondary" @click="copyComparison">{{ copied ? $t('Copied') : $t('Copy comparison') }}</button>
        <button type="button" class="btn btn-secondary" @click="downloadCsv">{{ $t('Download CSV') }}</button>
        <button type="button" class="btn btn-secondary" data-testid="compare-print" :title="$t('Print the comparison or save it as PDF from the print dialog')" @click="printReport(compareRoot)">{{ $t('Print / PDF') }}</button>
        <CommonAppNativeSelect v-model.number="shareTtl" class="select-field w-auto" :aria-label="$t('Link expires after')">
          <option v-for="days in [1, 7, 30, 90]" :key="days" :value="days">{{ $t('{days} days', { days }) }}</option>
        </CommonAppNativeSelect>
        <button type="button" class="btn btn-secondary" :disabled="sharing" data-testid="compare-share" @click="createShare">{{ sharing ? $t('Creating link…') : $t('Share read-only link') }}</button>
      </template>
    </div>
    <div v-if="shareLink" class="mt-3 flex flex-wrap items-center gap-2 text-sm" data-testid="compare-share-link">
      <span class="text-toned">{{ $t('Anyone with this link can view this comparison until {date}:', { date: shareLink.expires }) }}</span>
      <input :value="shareLink.url" readonly class="input-field flex-1 min-w-64 font-mono text-xs" :aria-label="$t('Share link')" @focus="($event.target as HTMLInputElement).select()" />
      <button type="button" class="btn btn-secondary small-btn" @click="copyShare">{{ shareCopied ? $t('Copied') : $t('Copy') }}</button>
      <button type="button" class="btn btn-secondary small-btn" data-testid="compare-share-revoke" @click="revokeShare(shareLink.token)">{{ $t('Revoke link') }}</button>
    </div>
    <details class="mt-3 text-sm" data-testid="share-list" @toggle="($event.target as HTMLDetailsElement).open && loadShares()">
      <summary class="cursor-pointer text-toned">{{ $t('Active share links') }}<span v-if="shares.length"> ({{ shares.length }})</span></summary>
      <p v-if="!shares.length" class="text-xs text-tertiary mt-1">{{ $t('No active share links.') }}</p>
      <ul v-else class="mt-2 space-y-1">
        <li v-for="item in shares" :key="item.token" class="flex flex-wrap items-center gap-2" data-testid="share-item">
          <a :href="item.url" target="_blank" rel="noopener" class="underline">{{ item.title }}</a>
          <span class="text-xs text-tertiary">{{ $t('expires {date}', { date: new Date(item.expiresAt).toLocaleDateString() }) }}</span>
          <button type="button" class="btn btn-secondary small-btn" @click="revokeShare(item.token)">{{ $t('Revoke link') }}</button>
        </li>
      </ul>
    </details>
    <!-- C8：把「基準站 vs 某競品」存成每天跑的排程比較（lead 模式：落後就通知） -->
    <div v-if="sites.length > 1 && !running && trackCandidates.length" class="mt-3 flex flex-wrap items-center gap-2 text-sm" data-testid="compare-track">
      <span class="text-toned">{{ $t('Track daily against') }}</span>
      <CommonAppNativeSelect v-model="trackTarget" class="select-field w-auto" data-testid="compare-track-target" :aria-label="$t('Competitor to track')">
        <option v-for="site in trackCandidates" :key="site.url" :value="site.url">{{ hostOf(site.url) }}</option>
      </CommonAppNativeSelect>
      <button type="button" class="btn btn-secondary small-btn" :disabled="tracking" data-testid="compare-track-create" @click="trackDaily">{{ tracking ? $t('Creating…') : $t('Create benchmark monitor') }}</button>
      <NuxtLink v-if="trackedId" :to="localePath(`/monitors/${trackedId}`)" class="underline" data-testid="compare-track-link">{{ $t('Open monitor #{id}', { id: trackedId }) }}</NuxtLink>
      <span class="text-xs text-tertiary w-full">{{ $t('Runs once a day; the monitor goes down when your site falls behind the competitor (lead mode), so its notification channels alert you.') }}</span>
    </div>
    <ul v-if="inputErrors.length" role="alert" class="text-sm text-red-500 mt-2 list-disc ps-5">
      <li v-for="error in inputErrors" :key="error">{{ error }}</li>
    </ul>

    <div v-if="sites.length && !running" ref="compareRoot" class="print-report-root">
      <SiteAuditCompareResult :sites="sites" :baseline-index="baselineIndex" />
    </div>
    <p v-else-if="!running" class="text-sm text-tertiary mt-4">{{ $t('Enter at least two URLs to compare them side by side.') }}</p>
  </div>
</template>

<style scoped>
.small-btn { padding: 0.25rem 0.75rem; font-size: 0.8rem; min-height: 32px; }
</style>

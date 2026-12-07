<script setup lang="ts">
/** 網站比較結果（分數卡、基準站落後處、對照表）；比較頁與公開分享頁共用。 */
import { localizeCompareCell } from '~/utils/audit-summary'
import { buildCompareMatrix, winsPerSite, baselineGaps, type CompareRow, type CompareSite } from '~/utils/site-compare'

const props = defineProps<{ sites: CompareSite[]; baselineIndex: number }>()
const { t, te } = (useI18n as any)()
const sites = computed(() => props.sites)
const baselineIndex = computed(() => Math.min(Math.max(0, props.baselineIndex), Math.max(0, props.sites.length - 1)))
const rows = computed<CompareRow[]>(() => buildCompareMatrix(sites.value, baselineIndex.value))
const wins = computed(() => winsPerSite(rows.value, sites.value.length))
const gaps = computed(() => baselineGaps(rows.value, baselineIndex.value))
const waterfallSites = computed(() => sites.value.filter(site => Array.isArray(site.audit?.lab?.waterfall) && site.audit!.lab!.waterfall!.length))
const filmstripRows = computed(() => sites.value
  .filter(site => Array.isArray(site.audit?.lab?.filmstrip) && site.audit!.lab!.filmstrip!.length)
  .map(site => ({ label: hostOf(site.url), frames: site.audit!.lab!.filmstrip! })))
const sections = computed(() => ([
  { id: 'summary', title: t('Overview') },
  { id: 'uptime', title: t('Monitoring history') },
  { id: 'lab', title: t('Real-browser lab metrics') },
  { id: 'categories', title: t('Category scores') },
  { id: 'composition', title: t('Page composition') },
  { id: 'audit', title: t('Website audit checks') },
  { id: 'seo', title: 'SEO' },
  { id: 'security', title: t('Security headers and findings') },
  { id: 'technology', title: t('Technology') },
] as const).map(section => ({ ...section, rows: rows.value.filter(row => row.section === section.id) })).filter(section => section.rows.length))

function cellClass(cell: CompareRow['cells'][number]): string {
  if (cell.isBest) return 'compare-best'
  if (cell.isWorst) return 'compare-worst'
  return ''
}

function cellText(row: CompareRow, text: string): string { return localizeCompareCell(row.section, text, t, te) }
function hostOf(url: string): string { try { return new URL(url).host } catch { return url } }
const formatMs = (value: number | null | undefined) => value == null ? '—' : value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${value} ms`
const labScoreClass = (score: number | null | undefined) => score == null ? '' : score >= 90 ? 'lab-good' : score >= 50 ? 'lab-mid' : 'lab-poor'
</script>

<template>
  <div>
      <!-- 分數卡 -->
      <div class="grid gap-3 mt-5" :style="{ gridTemplateColumns: `repeat(${Math.min(sites.length, 5)}, minmax(0, 1fr))` }" data-testid="site-compare-cards">
        <div v-for="(site, index) in sites" :key="site.url" class="compare-card" :class="{ 'compare-card-baseline': index === baselineIndex }">
          <img v-if="site.audit?.lab?.screenshot?.startsWith('data:image/jpeg;base64,')" :src="site.audit.lab.screenshot" :alt="$t('Screenshot of {site}', { site: hostOf(site.url) })"
            class="compare-shot" loading="lazy" data-testid="compare-screenshot" />
          <div class="flex items-center gap-2 min-w-0">
            <span class="truncate font-medium" :title="site.url">{{ hostOf(site.url) }}</span>
            <span v-if="index === baselineIndex" class="compare-badge">{{ $t('Baseline') }}</span>
          </div>
          <dl class="grid grid-cols-2 gap-x-2 gap-y-1 mt-2 text-sm">
            <dt class="text-toned">{{ $t('Audit') }}</dt><dd>{{ site.audit ? `${site.audit.score} · ${site.audit.grade}` : (site.auditError ? $t('Error') : '—') }}</dd>
            <dt class="text-toned">{{ $t('Security') }}</dt><dd>{{ site.security ? `${site.security.score} · ${site.security.grade}` : (site.securityError ? $t('Error') : '—') }}</dd>
            <template v-if="site.audit?.lab">
              <dt class="text-toned">{{ $t('Performance') }}</dt>
              <dd data-testid="compare-card-lab"><span class="compare-lab-score" :class="labScoreClass(site.audit.lab.score)">{{ site.audit.lab.score ?? '—' }}</span>
                <span class="text-xs text-tertiary ms-1">· LCP {{ formatMs(site.audit.lab.lcpMs) }}</span></dd>
            </template>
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

      <!-- C4：並排 filmstrip（WebPageTest／GTmetrix 式） -->
      <SiteAuditFilmstrip v-if="filmstripRows.length" :rows="filmstripRows" class="mt-5" />

      <!-- C5：各站請求 waterfall -->
      <details v-if="waterfallSites.length" class="mt-4" data-testid="compare-waterfalls">
        <summary class="cursor-pointer text-sm font-medium">{{ $t('Request waterfalls') }}</summary>
        <div v-for="site in waterfallSites" :key="site.url" class="mt-3">
          <div class="text-sm font-medium mb-1">{{ hostOf(site.url) }}</div>
          <SiteAuditWaterfall :entries="site.audit!.lab!.waterfall!" :lab="site.audit!.lab!" />
        </div>
      </details>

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
                <span class="break-words">{{ cellText(row, cell.text) }}</span>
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
  </div>
</template>

<style scoped>
.compare-lab-score { display: inline-block; min-width: 2rem; text-align: center; border: 2px solid currentColor; border-radius: 999px; padding: 0 0.35rem; font-size: 0.75rem; font-weight: 600; }
.compare-lab-score.lab-good { color: #059669; }
.compare-lab-score.lab-mid { color: #d97706; }
.compare-lab-score.lab-poor { color: #dc2626; }
.compare-shot { display: block; width: 100%; aspect-ratio: 1350 / 940; object-fit: cover; object-position: top; border-radius: 0.375rem; border: 1px solid var(--border-color); margin-bottom: 0.5rem; }
.compare-gaps { border: 1px solid var(--ui-border); background: color-mix(in srgb, var(--ui-error) 6%, transparent); }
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

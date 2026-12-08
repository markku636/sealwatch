<template>
  <div class="page-container max-w-6xl">
    <!-- Loading -->
    <div v-if="loading" class="flex items-center justify-center min-h-[400px]">
      <div class="spinner w-10 h-10"></div>
    </div>

    <Transition name="slide-fade">
    <div v-if="monitor && !loading">
      <!-- Header -->
      <div class="mb-6">
        <NuxtLink :to="backTarget" class="link inline-flex items-center mb-3 group">
          <UIcon name="i-heroicons-arrow-left" class="w-4 h-4 mr-1 transition-transform group-hover:-translate-x-1" />
          {{ backTarget.startsWith('/reports') ? $t('Back to report') : $t('Back to Dashboard') }}
        </NuxtLink>
        
        <!-- 標題一整列、操作按鈕在下一列：按鈕有 7 個，放同一列時長名稱會被擠成好幾行、還會和按鈕重疊 -->
        <div class="flex flex-col gap-4">
          <div class="min-w-0">
            <div class="flex items-center gap-3 flex-wrap">
              <h1 class="text-2xl font-bold text-gray-900 dark:text-gray-100 break-words [overflow-wrap:anywhere]" data-testid="monitor-title">{{ monitor.name }}</h1>
              <span class="text-gray-500 text-sm">#{{ monitor.id }}</span>
              <span 
                :class="[statusBadgeClass, latestStatus === 1 ? 'status-up' : latestStatus === 0 ? 'status-down' : '']" 
                class="badge text-sm px-3 py-1"
              >
                {{ statusText }}
              </span>
            </div>
            <p v-if="monitor.description" class="text-gray-600 dark:text-gray-400 mt-1">{{ monitor.description }}</p>
            <div class="flex items-center gap-2 mt-2 text-sm text-gray-600 dark:text-gray-400">
              <span class="font-medium text-gray-700 dark:text-gray-300">{{ $t(getMonitorTypeMeta(monitor.type).label) }}</span>
              <span v-if="target" aria-hidden="true">·</span>
              <a v-if="target?.href" :href="target.href" target="_blank" rel="noopener noreferrer" class="link truncate max-w-md">
                {{ target.text }}
              </a>
              <span v-else-if="target" class="font-mono truncate max-w-md" data-testid="monitor-target">{{ target.text }}</span>
            </div>
            <div v-if="monitor.groupId || monitor.bruno" class="flex items-center gap-2 mt-2 text-sm flex-wrap">
              <NuxtLink v-if="monitor.groupId" to="/monitors/groups" class="origin-chip" :title="$t('Group: {path}', { path: pathOf(monitor.groupId) })">
                <UIcon name="i-heroicons-folder" class="w-4 h-4" />{{ pathOf(monitor.groupId) || $t('Group') }}
              </NuxtLink>
              <span v-if="monitor.bruno" class="origin-chip" :title="$t('Imported from Bruno collection {id}', { id: monitor.bruno.collectionId })">
                <UIcon name="i-heroicons-arrow-path-rounded-square" class="w-4 h-4" />{{ $t('Bruno · {path}', { path: monitor.bruno.path }) }}
              </span>
              <span v-if="monitor.bruno?.ignoredBlocks?.length" class="origin-chip warning" role="note">
                <UIcon name="i-heroicons-exclamation-triangle" class="w-4 h-4" />{{ $t('Not executed: {blocks}', { blocks: monitor.bruno.ignoredBlocks.join(', ') }) }}
              </span>
            </div>
          </div>
          
          <!-- Actions -->
          <div v-if="canEdit" class="flex items-center gap-2 flex-wrap">
            <button @click="openInvestigation" :disabled="loadingInvestigation" class="btn btn-secondary">
              <UIcon name="i-heroicons-magnifying-glass-circle" class="w-4 h-4 mr-1" />
              {{ loadingInvestigation ? $t('Loading…') : $t('Investigate') }}
            </button>
            <button @click="checkNow" :disabled="checkingNow" class="btn btn-secondary">
              <UIcon name="i-heroicons-arrow-path" class="w-4 h-4 mr-1" />
              {{ checkingNow ? $t('Queuing…') : $t('Check now') }}
            </button>
            <button v-if="monitor.active" @click="pauseMonitor" class="btn btn-secondary">
              <UIcon name="i-heroicons-pause" class="w-4 h-4 mr-1" />
              {{ $t('Pause') }}
            </button>
            <button v-else @click="resumeMonitor" class="btn btn-primary">
              <UIcon name="i-heroicons-play" class="w-4 h-4 mr-1" />
              {{ $t('Resume') }}
            </button>
            <NuxtLink :to="`/monitors/${monitorId}/edit`" class="btn btn-secondary">
              <UIcon name="i-heroicons-pencil" class="w-4 h-4 mr-1" />
              {{ $t('Edit') }}
            </NuxtLink>
            <button @click="cloneMonitor" class="btn btn-secondary" :disabled="cloning">
              <UIcon name="i-heroicons-document-duplicate" class="w-4 h-4 mr-1" />
              {{ cloning ? $t('Cloning...') : $t('Clone') }}
            </button>
            <button v-if="canManage && ['http', 'keyword', 'json-query'].includes(monitor.type)" class="btn btn-secondary" :disabled="exportingBruno" :title="$t('Download this monitor as a Bruno request')" @click="exportToBruno">
              <UIcon name="i-heroicons-arrow-up-tray" class="w-4 h-4 mr-1" />
              {{ $t('Export .bru') }}
            </button>
            <a :href="`/api/v1/monitors/${monitorId}/export-heartbeats`" class="btn btn-secondary" download>
              <UIcon name="i-heroicons-arrow-down-tray" class="w-4 h-4 mr-1" />
              {{ $t('Export CSV') }}
            </a>
            <!-- Badge Generator -->
            <button @click="showBadgeGenerator = true" class="btn btn-secondary">
              <UIcon name="i-heroicons-rectangle-stack" class="w-4 h-4 mr-1" />
              {{ $t('Badge') }}
            </button>
            <button @click="showDeleteConfirm = true" class="btn btn-danger">
              <UIcon name="i-heroicons-trash" class="w-4 h-4 mr-1" />
              {{ $t('Delete') }}
            </button>
          </div>
        </div>
      </div>

      <!-- Tags -->
      <Transition name="fade">
      <div v-if="monitor.tags?.length" class="flex flex-wrap gap-2 mb-6">
        <span 
          v-for="mt in monitor.tags" 
          :key="mt.tag?.id || mt.id" 
          class="px-2 py-1 rounded text-xs font-medium text-white transition-transform hover:scale-105"
          :style="{ backgroundColor: mt.tag?.color || mt.color }"
        >
          {{ mt.tag?.name || mt.name }}
        </span>
      </div>
      </Transition>

      <div v-if="lastHeartbeat?.assertionResults" class="section-card"><MonitorAssertionResults :result="lastHeartbeat.assertionResults" /></div>

      <!-- P3-D8 組合監控：子監控即時狀態 -->
      <MonitorCompositeChildren v-if="monitor?.type === 'composite'" ref="compositeCard" :monitor-id="monitorId" />

      <!-- Visual diff / browser-flow / site-compare 證據（site-compare 用精簡兩站比較） -->
      <div v-if="showVisualPanel" class="section-card space-y-4">
        <div class="flex items-center justify-between">
          <h3 class="section-title">{{ monitor.type === 'site-compare' ? $t('Site comparison (latest run)') : monitor.type === 'browser-flow' ? $t('Browser flow failure evidence (latest run)') : $t('Layout check (latest run per viewport)') }}</h3>
          <button class="text-sm underline" :disabled="loadingVisual" @click="loadVisualArtifacts">{{ $t('Refresh') }}</button>
        </div>
        <p v-if="loadingVisual" class="text-sm text-secondary">{{ $t('Loading…') }}</p>
        <!-- site-compare：簡潔兩站比較摘要，不顯示截圖／接受基準（那些只給 visual-diff） -->
        <template v-else-if="monitor.type === 'site-compare'">
          <div v-if="compareReport" class="border rounded-lg p-4 space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="font-medium">{{ $t('detailCompareTwoSites') }}</span>
              <span class="ml-2 text-sm" :class="compareReport.status === 1 ? 'text-emerald-400' : 'text-red-400'">
                {{ compareReport.status === 1 ? $t('Normal') : $t('Abnormal') }}
              </span>
            </div>
            <p class="text-sm">{{ $t('A {a}/B {b} · Δ{delta} (min {min})', { a: compareReport.metrics?.scoreA ?? '—', b: compareReport.metrics?.scoreB ?? '—', delta: compareReport.metrics?.scoreDelta ?? '—', min: compareReport.metrics?.minScore ?? '—' }) }}</p>
            <p class="text-xs text-secondary">{{ $t('Differing checks: {count}', { count: compareDiffCount }) }}</p>
          </div>
          <p v-else class="text-sm text-secondary">{{ $t('detailNoResults') }}</p>
          <MonitorCompareTrend :monitor-id="monitorId" class="border rounded-lg p-4 mt-3" />
        </template>
        <!-- 既有 visual-diff / browser-flow 呈現，完全保留 -->
        <template v-else>
          <p v-if="!latestVisualByViewport.length" class="text-sm text-secondary">{{ $t('detailNoResults') }}</p>
          <div v-for="item in latestVisualByViewport" :key="item.viewportLabel" class="border rounded-lg p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span class="font-medium">{{ item.viewportLabel === 'flow-fail' ? $t('Latest failure') : item.viewportLabel === 'flow-trace' ? $t('Latest success') : item.viewportLabel }}</span>
                <span class="ml-2 text-sm" :class="item.status === 1 ? 'text-emerald-400' : 'text-red-400'">
                  {{ item.status === 1 ? $t('Normal') : monitor.type === 'browser-flow' ? $t('Failed') : $t('Layout broken') }}
                  <template v-if="item.diffRatio != null"> · {{ (item.diffRatio * 100).toFixed(2) }}%（{{ item.diffPixels }}px）</template>
                  <template v-if="item.baseline?.stale"> · {{ $t('detailStaleBaseline') }}</template>
                </span>
              </div>
              <button
                v-if="item.currentImage && monitor.type === 'visual-diff'"
                class="btn btn-secondary text-sm"
                :disabled="acceptingViewport === item.viewportLabel"
                @click="acceptBaseline(item.viewportLabel)"
              >
                {{ acceptingViewport === item.viewportLabel ? $t('Processing…') : $t('Accept as new baseline') }}
              </button>
            </div>
            <p v-if="item.metrics" class="text-xs text-secondary break-all">{{ visualMetricsText(item.metrics) }}</p>
            <div class="grid gap-3 md:grid-cols-3">
              <figure v-if="item.baseline?.image">
                <figcaption class="text-xs text-secondary mb-1">{{ $t('detailBaseline') }}</figcaption>
                <img :src="`data:image/png;base64,${item.baseline.image}`" class="w-full border rounded" :alt="$t('baseline')" />
              </figure>
              <figure v-if="item.currentImage">
                <figcaption class="text-xs text-secondary mb-1">{{ $t('detailCurrentImage') }}</figcaption>
                <img :src="`data:image/png;base64,${item.currentImage}`" class="w-full border rounded" :alt="$t('current')" />
              </figure>
              <figure v-if="item.diffImage">
                <figcaption class="text-xs text-secondary mb-1">{{ $t('detailDiff') }}</figcaption>
                <img :src="`data:image/png;base64,${item.diffImage}`" class="w-full border rounded" :alt="$t('diff')" />
              </figure>
            </div>
          </div>
        </template>
      </div>

      <!-- Site audit：最近 20 次去敏感健檢報告 -->
      <div v-if="showAuditReports" class="section-card space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h3 class="section-title">{{ $t('Website audit reports') }}</h3>
          <div class="flex gap-3 whitespace-nowrap">
            <button class="text-sm underline" :disabled="runningAudit" @click="runAuditNow">{{ runningAudit ? $t('Running…') : $t('Run audit now') }}</button>
            <button class="text-sm underline" :disabled="loadingAuditReports" @click="loadAuditReports">{{ $t('Refresh') }}</button>
          </div>
        </div>
        <p v-if="auditTrial" class="text-sm text-secondary">{{ $t('Last trial: {result}', { result: auditTrial }) }}</p>
        <p v-if="loadingAuditReports" class="text-sm text-secondary">{{ $t('Loading…') }}</p>
        <p v-else-if="!auditReports.length" class="text-sm text-secondary">{{ $t('detailNoReports') }}</p>
        <div v-for="(item, index) in auditReports" :key="item.id" class="border rounded-lg p-3 text-sm">
          <div class="flex flex-wrap items-center gap-3 justify-between">
            <div>
              <span class="font-semibold">{{ item.score }}/100</span>
              <span v-if="auditDelta(index) !== null" class="ml-1 text-xs" :class="auditDelta(index)! >= 0 ? 'text-emerald-400' : 'text-red-400'">
                {{ auditDelta(index)! >= 0 ? '▲' : '▼' }} {{ Math.abs(auditDelta(index)!) }}
              </span>
              <span class="badge ml-2" :class="gradeClass(item.grade)">{{ item.grade }}</span>
              <span class="text-secondary ml-2">{{ formatDateTime(item.checkedAt) }}</span>
            </div>
            <button class="text-sm underline" @click="downloadAuditReport(item)">{{ $t('Download JSON') }}</button>
          </div>
          <!-- 與上一份比較（P8-C9） -->
          <div v-if="auditChanges(index)" class="mt-2 text-xs report-diff" data-testid="audit-report-diff">
            <template v-if="diffIsEmpty(auditChanges(index))">{{ $t('No check changed since the previous report.') }}</template>
            <template v-else>
              <p v-if="auditChanges(index)!.regressed.length" class="text-red-500">
                ▼ {{ $t('Got worse') }}: <span v-for="(change, i) in auditChanges(index)!.regressed" :key="change.id">{{ i ? $t(', ') : '' }}{{ change.label }} ({{ change.from }} → {{ change.to }})</span>
              </p>
              <p v-if="auditChanges(index)!.improved.length" class="text-emerald-500">
                ▲ {{ $t('Improved') }}: <span v-for="(change, i) in auditChanges(index)!.improved" :key="change.id">{{ i ? $t(', ') : '' }}{{ change.label }} ({{ change.from }} → {{ change.to }})</span>
              </p>
            </template>
          </div>
          <!-- 分類問題清單與上一份比較：新出現／已解決的問題、分類分數升降 -->
          <div v-if="insightChanges(index) && !diffIsEmpty(insightChanges(index))" class="mt-2 text-xs report-diff" data-testid="audit-insight-diff">
            <p v-if="insightChanges(index)!.scores.length">
              {{ $t('Category scores') }}:
              <span v-for="(change, i) in insightChanges(index)!.scores" :key="change.category" :class="change.to >= change.from ? 'text-emerald-500' : 'text-red-500'">{{ i ? $t(', ') : '' }}{{ $t(insightCategoryLabel(change.category)) }} {{ change.from }} → {{ change.to }}</span>
            </p>
            <p v-if="insightChanges(index)!.added.length" class="text-red-500">
              ▼ {{ $t('New issues') }}: <span v-for="(issue, i) in insightChanges(index)!.added" :key="issue.id">{{ i ? $t(', ') : '' }}{{ $t(issue.title) }}</span>
            </p>
            <p v-if="insightChanges(index)!.resolved.length" class="text-emerald-500">
              ▲ {{ $t('Resolved') }}: <span v-for="(issue, i) in insightChanges(index)!.resolved" :key="issue.id">{{ i ? $t(', ') : '' }}{{ $t(issue.title) }}</span>
            </p>
          </div>
          <!-- 最新一份展開分類分數＋問題清單；較舊的只放分數卡 -->
          <SiteAuditInsights v-if="item.report?.insights" :insights="item.report.insights" :compact="index > 0" class="mt-3" />
          <details class="mt-2">
            <summary class="cursor-pointer text-secondary">{{ $t('Checks ({count})', { count: item.report?.checks?.length || 0 }) }}</summary>
            <ul class="mt-2 space-y-1">
              <li v-for="check in item.report?.checks || []" :key="check.id" class="flex flex-wrap gap-2">
                <span class="font-medium">{{ $t(check.label) }}</span>
                <span class="text-tertiary">{{ auditStatusLabel(check.status) }}</span>
                <span class="text-secondary">{{ localizeAuditSummary(check.summary, t) }}</span>
              </li>
            </ul>
          </details>
        </div>
      </div>

      <!-- Security scan：最近 20 次去敏感弱點報告 -->
      <div v-if="showSecurityReports" class="section-card space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h3 class="section-title">{{ $t('Security scan reports') }}</h3>
          <div class="flex gap-3 whitespace-nowrap">
            <button class="text-sm underline" :disabled="runningSecurityScan" @click="runSecurityNow">{{ runningSecurityScan ? $t('Running…') : $t('Run scan now') }}</button>
            <button class="text-sm underline" :disabled="loadingSecurityReports" @click="loadSecurityReports">{{ $t('Refresh') }}</button>
          </div>
        </div>
        <p v-if="securityTrial" class="text-sm text-secondary">{{ $t('Last trial: {result}', { result: securityTrial }) }}</p>
        <MonitorSecurityFindingLifecycle :monitor-id="monitorId" :can-edit="canEdit" :refresh-key="String(securityReports[0]?.id || '')" />
        <p v-if="loadingSecurityReports" class="text-sm text-secondary">{{ $t('Loading…') }}</p>
        <p v-else-if="!securityReports.length" class="text-sm text-secondary">{{ $t('detailNoReports') }}</p>
        <div v-for="(item, index) in securityReports" :key="item.id" class="border rounded-lg p-3 text-sm">
          <div class="flex flex-wrap items-center gap-3 justify-between">
            <div>
              <span class="font-semibold">{{ item.score }}/100</span>
              <span v-if="securityDelta(index) !== null" class="ml-1 text-xs" :class="securityDelta(index)! >= 0 ? 'text-emerald-400' : 'text-red-400'">
                {{ securityDelta(index)! >= 0 ? '▲' : '▼' }} {{ Math.abs(securityDelta(index)!) }}
              </span>
              <span class="badge ml-2" :class="gradeClass(item.grade)">{{ item.grade }}</span>
              <span class="badge badge-danger ml-2">{{ item.riskLevel }}</span>
              <span class="text-secondary ml-2">{{ formatDateTime(item.checkedAt) }}</span>
            </div>
            <button class="text-sm underline" @click="downloadSecurityReport(item)">{{ $t('Download JSON') }}</button>
          </div>
          <!-- 與上一份比較（P8-C9）：新出現、已修好、嚴重度變化 -->
          <div v-if="securityChanges(index)" class="mt-2 text-xs report-diff" data-testid="security-report-diff">
            <template v-if="diffIsEmpty(securityChanges(index))">{{ $t('No finding changed since the previous report.') }}</template>
            <template v-else>
              <p v-if="securityChanges(index)!.added.length" class="text-red-500">
                ＋ {{ $t('{count} new', { count: securityChanges(index)!.added.length }) }}: <span v-for="(f, i) in securityChanges(index)!.added" :key="f.rule + i">{{ i ? $t(', ') : '' }}[{{ f.severity }}] {{ findingTitle(f) }}</span>
              </p>
              <p v-if="securityChanges(index)!.escalated.length" class="text-red-500">
                ▲ {{ $t('More severe') }}: <span v-for="(f, i) in securityChanges(index)!.escalated" :key="f.rule + i">{{ i ? $t(', ') : '' }}{{ findingTitle(f) }} ({{ f.from }} → {{ f.severity }})</span>
              </p>
              <p v-if="securityChanges(index)!.fixed.length" class="text-emerald-500">
                ✓ {{ $t('{count} fixed', { count: securityChanges(index)!.fixed.length }) }}: <span v-for="(f, i) in securityChanges(index)!.fixed" :key="f.rule + i">{{ i ? $t(', ') : '' }}[{{ f.severity }}] {{ findingTitle(f) }}</span>
              </p>
              <p v-if="securityChanges(index)!.reduced.length" class="text-emerald-500">
                ▼ {{ $t('Less severe') }}: <span v-for="(f, i) in securityChanges(index)!.reduced" :key="f.rule + i">{{ i ? $t(', ') : '' }}{{ findingTitle(f) }} ({{ f.from }} → {{ f.severity }})</span>
              </p>
            </template>
          </div>
          <details class="mt-2">
            <summary class="cursor-pointer text-secondary">{{ $t('Findings ({count})', { count: item.report?.findings?.length || 0 }) }}</summary>
            <ul class="mt-2 space-y-1">
              <li v-for="finding in item.report?.findings || []" :key="finding.key" class="flex flex-wrap gap-2">
                <span class="badge badge-danger">{{ finding.severity }}</span>
                <span class="font-medium">{{ findingTitle(finding) }}</span>
                <span class="text-secondary">{{ findingDetail(finding) }}</span>
              </li>
            </ul>
          </details>
        </div>
      </div>

      <!-- Status & Heartbeat Bar -->
      <div class="card card-body mb-6 card-interactive">
        <div class="flex flex-col lg:flex-row lg:items-center gap-6">
          <div class="flex-1">
            <h3 class="text-sm font-medium text-gray-600 dark:text-gray-400 mb-2">{{ $t('Heartbeat History') }}</h3>
            <div class="flex items-center gap-0.5">
              <button
                v-for="(beat, i) in displayHeartbeats"
                :key="beat ? `beat-${beat.id}` : `empty-${i}`"
                type="button"
                class="heartbeat-bar h-8 w-1.5 rounded-full cursor-pointer"
                :class="[getHeartbeatClass(beat), i === displayHeartbeats.length - 1 && beat?.status === 1 ? 'pulse' : '', beat && selectedBeatId === String(beat.id) ? 'ring-2 ring-blue-400' : '', !beat ? 'cursor-default' : '']"
                :style="{ animationDelay: `${i * 20}ms` }"
                :data-beat-id="beat ? String(beat.id) : undefined"
                :disabled="!beat"
                :aria-hidden="!beat ? 'true' : undefined"
                :aria-pressed="beat ? selectedBeatId === String(beat.id) : undefined"
                :tabindex="beat && focusBeatId === String(beat.id) ? 0 : -1"
                @keydown="onBeatKeydown($event, i)"
                @focus="beat && (focusBeatId = String(beat.id))"
                :title="beat ? `${formatDateTime(beat.time)} - ${isScoreMonitor ? `${beat.ping || 0}/100` : `${beat.ping || 0}ms`}` : $t('No data')"
                :aria-label="beat ? `${describeHeartbeat(beat, isScoreMonitor)?.statusLabel || $t('Beat')} ${beat.time}` : $t('No data')"
                @click="inspectBeat(beat)"
              ></button>
            </div>
            <p class="text-xs text-gray-500 mt-2">{{ $t('Check every {seconds} seconds', { seconds: monitor.interval }) }}</p>
            <div v-if="inspected" class="mt-3 rounded-lg border border-current/15 p-2 text-xs space-y-1" :aria-label="$t('Heartbeat inspector')">
              <div class="flex flex-wrap items-center gap-2">
                <span :class="inspected.tone" class="font-medium">{{ inspected.statusLabel }}</span>
                <span class="text-secondary">{{ $t('{time} (UTC)', { time: inspected.timeUtc }) }}</span>
                <span class="text-secondary">{{ inspected.ping }}</span>
              </div>
              <div class="text-secondary">{{ inspected.msg }} · {{ $t('Check code') }}: <CommonCheckCode :code="inspected.checkCode" /></div>
              <div class="flex items-center gap-2">
                <button v-if="heartbeatEventQuery(inspectedBeat)" class="btn btn-secondary text-xs" @click="showBeatInEvents">{{ $t('Show in important events') }}</button>
                <button type="button" class="btn btn-secondary text-xs" @click="closeInspectorAndFocus">{{ $t('Close') }}</button>
                <span v-if="inspected.hasAssertions" class="text-secondary">{{ $t('Assertions recorded') }}</span>
              </div>
            </div>
            <p v-if="initialHistoryLoading" class="mt-3 text-xs text-secondary">{{ $t('Loading…') }}</p>
            <div v-else-if="!initialHistoryError" class="mt-3 flex flex-wrap items-center gap-2 text-xs" :aria-label="$t('Heartbeat window summary')">
              <span class="badge badge-success">{{ $t('Up') }}: {{ heartbeatWindow.up }}</span>
              <span class="badge badge-danger">{{ $t('Down') }}: {{ heartbeatWindow.down }}</span>
              <span class="badge badge-warning">{{ $t('Maintenance') }}: {{ heartbeatWindow.maintenance }}</span>
              <span class="text-secondary">{{ $t('Uptime') }}: {{ heartbeatWindow.uptimePct === null ? '—' : `${heartbeatWindow.uptimePct}%` }}</span>
              <span class="text-secondary">{{ $t('Coverage') }}: {{ heartbeatCoverage.pct === null ? '—' : `${heartbeatCoverage.pct}% (${heartbeatCoverage.observed}/${heartbeatCoverage.total})` }}</span>
              <span v-if="heartbeatWindow.empty" class="badge badge-secondary">{{ $t('Unknown') }}: {{ heartbeatWindow.empty }}</span>
              <span class="text-secondary">{{ $t('Current up streak') }}: {{ heartbeatWindow.currentUpStreak }}</span>
              <span class="text-secondary">{{ $t('Longest outage') }}: {{ heartbeatWindow.longestDownStreak }}</span>
              <span v-if="heartbeatWindow.windowStart" class="text-secondary">{{ $t('{start} → {end} (UTC)', { start: heartbeatWindow.windowStart, end: heartbeatWindow.windowEnd }) }}</span>
              <span class="text-secondary" :title="monitor?.interval ? `${$t('Configured interval')}: ${monitor.interval}s` : ''">{{ $t('Observed interval') }}: {{ cadence.intervalSec }}s</span>
              <span class="text-secondary">{{ $t('Last check age') }}: {{ cadence.ageText }}</span>
              <span v-if="cadence.delayed" class="badge badge-danger">{{ $t('Delayed checks') }}</span>
            </div>
          </div>
          <div class="text-center lg:text-right">
            <div 
              class="text-5xl font-bold transition-all duration-300" 
              :class="[statusColorClass, latestStatus === 1 ? 'glow-green' : latestStatus === 0 ? 'glow-red' : '']"
            >
              {{ statusText }}
            </div>
            <p v-if="lastHeartbeat" class="text-sm text-gray-600 dark:text-gray-400 mt-1">
              {{ $t('Last check: {time}', { time: formatDateTime(lastHeartbeat.time) }) }}
            </p>
          </div>
        </div>
      </div>

      <!-- Outage episodes -->
      <div class="card card-body mb-6" :aria-label="$t('Outage episodes')">
        <h3 class="text-sm font-medium text-gray-600 dark:text-gray-400 mb-2">{{ $t('Outage episodes') }}</h3>
        <div v-if="!initialHistoryLoading && !initialHistoryError" class="flex flex-wrap items-center gap-2 text-xs">
          <span class="badge badge-danger">{{ $t('Episodes') }}: {{ outageSummary.count }}</span>
          <span class="text-secondary">{{ $t('Longest') }}: {{ formatDuration(outageSummary.longestMs) }}</span>
          <span class="text-secondary">MTTR: {{ formatDuration(outageSummary.mttrMs) }}</span>
          <span v-if="outageSummary.recent.some(episode => episode.ongoing)" class="badge badge-warning">{{ $t('Ongoing') }}</span>
        </div>
        <p v-if="initialHistoryLoading" class="text-xs text-secondary mt-2">{{ $t('Loading…') }}</p>
        <div v-else-if="outageSummary.recent.length" class="overflow-x-auto mt-3">
          <table class="table">
            <thead><tr><th>{{ $t('Start (UTC)') }}</th><th>{{ $t('Duration') }}</th><th>{{ $t('Checks') }}</th><th>{{ $t('Check code') }}</th></tr></thead>
            <tbody>
              <tr v-for="(episode, i) in outageSummary.recent" :key="i">
                <td class="text-secondary">{{ episode.start || '—' }}</td>
                <td>{{ formatDuration(episode.durationMs) }}<span v-if="episode.ongoing" class="badge badge-warning ml-2">{{ $t('Ongoing') }}</span></td>
                <td class="text-red-400">{{ episode.checks }}</td>
                <td class="text-secondary"><CommonCheckCode :code="episode.checkCode" :show-description="false" /></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else-if="!initialHistoryError" class="text-xs text-secondary mt-2">{{ $t('No outage episodes') }}</p>
      </div>

      <!-- Website Security audit：兩半各自最新一份報告的分數（心跳記的是兩者較低分，分開看才知道是哪邊拉低） -->
      <div v-if="wsaConfig" class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4" data-testid="wsa-summary">
        <div v-for="part in wsaParts" :key="part.kind" class="stat-card" :data-testid="`wsa-summary-${part.kind}`">
          <div class="flex items-center justify-between gap-2">
            <div class="stat-label text-sm text-gray-600 dark:text-gray-400">{{ $t(part.label) }}</div>
            <span v-if="part.report?.grade" class="badge" :class="gradeClass(part.report.grade)">{{ part.report.grade }}</span>
          </div>
          <div v-if="!part.enabled" class="text-sm text-secondary mt-2">{{ $t('Not included in this monitor') }}</div>
          <template v-else-if="part.report">
            <div class="stat-value text-2xl font-bold mt-1" :class="(part.report.score ?? 0) >= part.minScore ? 'text-emerald-400' : 'text-red-400'">
              <span class="tabular-nums">{{ part.report.score }}</span><span class="text-lg">/100</span>
            </div>
            <div class="text-xs text-gray-500 mt-1">
              {{ $t('Minimum {score}', { score: part.minScore }) }}<template v-if="part.report.riskLevel"> · {{ part.report.riskLevel }}</template>
              · {{ formatDateTime(part.report.checkedAt || part.report.createdAt) }}
            </div>
          </template>
          <div v-else class="text-sm text-secondary mt-2">{{ $t('No reports yet.') }}</div>
        </div>
      </div>

      <!-- D6：SLO 與錯誤預算 -->
      <div v-if="sloSummary" class="section-card mb-6 space-y-3" data-testid="slo-card">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="section-title !mb-0">{{ $t('SLO {target}% · {days} days', { target: sloSummary.target, days: sloSummary.windowDays }) }}</h3>
          <span class="badge" :class="sloStateMeta.tone" data-testid="slo-state">{{ $t(sloStateMeta.label) }}</span>
        </div>
        <div>
          <div class="flex flex-wrap justify-between gap-2 text-sm">
            <span>{{ $t('Error budget left') }}: <strong class="tabular-nums">{{ formatBudget(sloSummary.remainingMs) }}</strong> / {{ formatBudget(sloSummary.budgetMs) }}</span>
            <span class="text-secondary tabular-nums">{{ Math.round(Math.max(0, sloSummary.remainingRatio) * 100) }}%</span>
          </div>
          <div class="h-2 mt-1 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden" role="meter" :aria-valuenow="Math.round(Math.max(0, sloSummary.remainingRatio) * 100)" aria-valuemin="0" aria-valuemax="100" :aria-label="$t('Error budget left')">
            <div class="h-full rounded-full" :class="sloStateMeta.bar" :style="{ width: `${Math.min(100, Math.max(0, sloSummary.remainingRatio * 100))}%` }" />
          </div>
        </div>
        <div class="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
          <div><div class="text-xs text-secondary">{{ $t('Achieved') }}</div><div class="font-semibold tabular-nums">{{ sloSummary.attainment === null ? '—' : `${sloSummary.attainment}%` }}</div></div>
          <div><div class="text-xs text-secondary">{{ $t('Downtime used') }}</div><div class="font-semibold tabular-nums">{{ formatBudget(sloSummary.usedMs) }}</div></div>
          <div><div class="text-xs text-secondary">{{ $t('Burn rate (1 hour)') }}</div><div class="font-semibold tabular-nums">{{ sloSummary.burnRate1h === null ? '—' : `${sloSummary.burnRate1h}×` }}</div></div>
          <div><div class="text-xs text-secondary">{{ $t('Burn rate (6 hours)') }}</div><div class="font-semibold tabular-nums">{{ sloSummary.burnRate6h === null ? '—' : `${sloSummary.burnRate6h}×` }}</div></div>
        </div>
        <p class="text-xs text-secondary">{{ $t('A burn rate of 1× uses the budget exactly by the end of the window. An alert is sent when the last hour burns at least 14.4× and the last 6 hours at least 6×, and again when the budget runs out.') }}</p>
      </div>

      <!-- Statistics Grid -->
      <div class="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div class="stat-card card-interactive">
          <div class="stat-label text-sm text-gray-600 dark:text-gray-400 mb-1">{{ wsaConfig ? $t('Overall score') : isScoreMonitor ? $t('Audit score') : $t('Response Time') }}</div>
          <div class="stat-value text-2xl font-bold text-emerald-400" :key="lastPing">
            <span class="tabular-nums">{{ lastPing === null ? $t('N/A') : animatedPing }}</span><span v-if="lastPing !== null" class="text-lg">{{ isScoreMonitor ? '/100' : 'ms' }}</span>
          </div>
          <div class="text-xs text-gray-500 mt-1">{{ $t('Current') }}</div>
        </div>
        <div class="stat-card card-interactive">
          <div class="stat-label text-sm text-gray-600 dark:text-gray-400 mb-1">{{ isScoreMonitor ? $t('Avg score') : $t('Avg Response') }}</div>
          <div class="stat-value text-2xl font-bold text-blue-400">
            <span class="tabular-nums">{{ avgPing ?? $t('N/A') }}</span><span v-if="avgPing !== null" class="text-lg">{{ isScoreMonitor ? '/100' : 'ms' }}</span>
          </div>
          <div class="text-xs text-gray-500 mt-1">{{ $t('24-hour') }}</div>
        </div>
        <div class="stat-card card-interactive">
          <div class="stat-label text-sm text-gray-600 dark:text-gray-400 mb-1">{{ $t('Uptime') }}</div>
          <div class="stat-value text-2xl font-bold" :class="uptime24hColor">
            <span class="tabular-nums">{{ uptime24h }}</span><span v-if="uptime24h !== 'N/A'" class="text-lg">%</span>
          </div>
          <div class="text-xs text-gray-500 mt-1">{{ $t('24-hour') }}</div>
        </div>
        <div class="stat-card card-interactive">
          <div class="stat-label text-sm text-gray-600 dark:text-gray-400 mb-1">{{ $t('Uptime') }}</div>
          <div class="stat-value text-2xl font-bold" :class="uptime30dColor">
            <span class="tabular-nums">{{ uptime30d }}</span><span v-if="uptime30d !== 'N/A'" class="text-lg">%</span>
          </div>
          <div class="text-xs text-gray-500 mt-1">{{ $t('30-day') }}</div>
        </div>
      </div>

      <!-- 90-day availability heatmap -->
      <div class="card card-body mb-6 overflow-x-auto">
        <p v-if="uptimeLoading" class="text-sm text-secondary">{{ $t('Loading…') }}</p>
        <p v-else-if="uptimeError" role="alert" class="text-sm text-red-400">
          {{ uptimeError }} <button type="button" class="link ml-2" @click="loadUptime()">{{ $t('Retry') }}</button>
        </p>
        <MonitorUptimeHistory v-else :data="historyData" :default-range="90" :selected-date="selectedDay" @day-selected="onDaySelected" />
      </div>

      <!-- Selected day heartbeats (UTC) -->
      <div v-if="selectedDay" class="card card-body mb-6">
        <div class="flex items-center justify-between gap-3 mb-3">
          <div>
            <h3 class="font-semibold">{{ $t('View heartbeats') }} · {{ $t('{time} (UTC)', { time: selectedDay }) }}</h3>
            <p v-if="dayBeats.length" class="text-xs text-secondary mt-1">{{ $t('Showing latest 200 only') }}</p>
          </div>
          <button type="button" class="btn btn-secondary" :aria-label="$t('Close day details')" @click="closeDayAndFocus">{{ $t('Close day details') }}</button>
        </div>
        <div v-if="dayBeats.length" class="flex flex-wrap items-center gap-2 mb-3 text-xs" :aria-label="$t('Day heartbeat summary')">
          <span class="badge badge-success">{{ $t('Up') }}: {{ daySummary.up }}</span>
          <span class="badge badge-danger">{{ $t('Down') }}: {{ daySummary.down }}</span>
          <span class="badge badge-warning">{{ $t('Maintenance') }}: {{ daySummary.maintenance }}</span>
          <span class="text-secondary">{{ $t('Uptime') }}: {{ daySummary.uptimePct ?? '—' }}%</span>
          <span class="text-secondary">{{ $t('Longest outage') }}: {{ daySummary.longestDownStreak }}</span>
        </div>
        <div v-if="dayBeats.length" class="flex flex-wrap items-center gap-2 mb-3">
          <CommonAppNativeSelect v-model="dayFilter" :aria-label="$t('Filter day heartbeats')" class="select-field w-36">
            <option value="all">{{ $t('All statuses') }}</option><option value="down">{{ $t('Down') }}</option>
            <option value="up">{{ $t('Up') }}</option><option value="maintenance">{{ $t('Maintenance') }}</option>
          </CommonAppNativeSelect>
          <input v-model="dayQuery" type="search" class="input-field max-w-xs" :aria-label="$t('Search day heartbeats')" :placeholder="$t('Search message or code')">
          <span class="text-xs text-secondary">{{ visibleDayBeats.length }} / {{ dayBeats.length }}</span>
        </div>
        <p v-if="dayLoading" class="text-secondary text-sm">{{ $t('Loading…') }}</p>
        <p v-else-if="dayError" role="alert" class="text-red-400 text-sm">
          {{ dayError }}
          <button v-if="selectedDay" type="button" class="link ml-2" @click="onDaySelected({date:selectedDay})">{{ $t('Retry') }}</button>
        </p>
        <p v-else-if="!dayBeats.length" class="text-secondary text-sm">{{ $t('No heartbeats that day') }}</p>
        <p v-else-if="!visibleDayBeats.length" class="text-secondary text-sm">
          {{ $t('No events match these filters') }}
          <button type="button" class="link ml-2" @click="resetDayFilters()">{{ $t('Reset filters') }}</button>
        </p>
        <div v-else class="overflow-x-auto">
          <table class="table" :aria-label="$t('Day heartbeats')">
            <thead><tr><th>UTC</th><th>{{ $t('Status') }}</th><th>{{ $t('Ping') }}</th><th>{{ $t('Message') }}</th><th>{{ $t('Check code') }}</th></tr></thead>
            <tbody>
              <tr v-for="beat in visibleDayBeats" :key="String(beat.id)">
                <td class="text-secondary">{{ String(beat.time).slice(11, 19) }}</td>
                <td><span class="badge" :class="getStatusBadgeClass(beat.status)">{{ getStatusText(beat.status) }}</span></td>
                <td class="text-secondary">{{ beat.ping ?? '—' }}</td>
                <td class="text-secondary">{{ beat.msg || '—' }}</td>
                <td class="text-secondary"><CommonCheckCode :code="beat.checkCode" :show-description="false" /></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Push endpoint -->
      <div v-if="monitor?.type === 'push'" class="card card-body mb-6">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 class="text-lg font-semibold text-gray-900 dark:text-gray-100">{{ $t('Push URL') }}</h3>
            <p class="text-sm text-gray-500 mt-1">{{ $t('Send GET or POST requests here to record a heartbeat. Treat this URL as a secret.') }}</p>
          </div>
          <button v-if="canEdit" class="btn btn-secondary" @click="copyPushUrl">{{ $t('Copy URL') }}</button>
        </div>
        <p v-if="pushUrlLoading" class="text-sm text-secondary mt-3">{{ $t('Loading…') }}</p>
        <code v-else-if="pushUrl" class="block break-all text-sm text-primary mt-3">{{ pushUrl }}</code>
        <p v-else-if="pushUrlError" role="alert" class="text-sm text-red-400 mt-3">{{ pushUrlError }}</p>
      </div>

      <!-- Response Time Chart -->
      <div class="card card-body mb-6">
        <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h3 class="text-lg font-semibold text-gray-900 dark:text-gray-100">{{ isScoreMonitor ? $t('Audit score') : $t('Response Time') }} ({{ chartPeriodLabel }})</h3>
          <div class="rt-periods" role="group" :aria-label="$t('Chart period')">
            <button v-for="p in chartPeriods" :key="p.value" type="button" class="rt-period" :aria-pressed="chartPeriod===p.value" :class="{ 'rt-period-active': chartPeriod===p.value }" @click="selectChartPeriod(p.value)">{{ p.label }}</button>
          </div>
        </div>
        <p v-if="chartLoading" class="text-sm text-secondary">{{ $t('Loading…') }}</p>
        <p v-else-if="chartError" role="alert" class="text-sm text-red-400">
          {{ chartError }} <button type="button" class="link ml-2" @click="loadPingSeries()">{{ $t('Retry') }}</button>
        </p>
        <MonitorResponseTimeChart v-else-if="chartPoints" :points="pingSeries" :period="chartPeriod" :score="isScoreMonitor" :p95="latencyStats.p95" />
        <div v-else class="h-48 flex items-center justify-center text-sm text-secondary">
          {{ $t('No response data in this period.') }}
        </div>
        <div v-if="chartPoints" class="rt-stats flex flex-wrap gap-2 mt-3 text-xs" :aria-label="$t('Response time distribution')">
          <span class="text-secondary">{{ $t('p50') }}: {{ latencyStats.p50 ?? '—' }}{{ isScoreMonitor ? '/100' : 'ms' }}</span>
          <span class="text-yellow-500">{{ $t('p95') }}: {{ latencyStats.p95 ?? '—' }}{{ isScoreMonitor ? '/100' : 'ms' }}</span>
          <span class="text-orange-500">{{ $t('p99') }}: {{ latencyStats.p99 ?? '—' }}{{ isScoreMonitor ? '/100' : 'ms' }}</span>
          <span class="text-secondary">{{ $t('Max') }}: {{ latencyStats.max ?? '—' }}{{ isScoreMonitor ? '/100' : 'ms' }}</span>
          <span class="text-secondary">{{ $t('Slow') }}: {{ latencyStats.slow }}</span>
          <span class="text-red-400">{{ $t('Down') }}: {{ latencyStats.downBuckets }}</span>
          <span class="text-secondary">{{ $t('Checks') }}: {{ latencyStats.totalChecks }}</span>
        </div>
        <p v-if="latencyBaseline && !isScoreMonitor" class="mt-3 text-sm" data-testid="latency-baseline" :data-status="latencyBaseline.status"
          :title="$t('Last hour median compared with the same UTC hours over the past 7 days (healthy checks only).')">
          <span class="font-medium">{{ $t('Latency vs usual') }}:</span>
          <span v-if="latencyBaseline.status === 'insufficient'" class="text-secondary">{{ $t('Not enough data yet') }}</span>
          <span v-else-if="latencyBaseline.status === 'elevated'" class="text-amber-500">{{ $t('Higher than usual ({ratio}× · {recent} ms vs {usual} ms)', { ratio: latencyBaseline.ratio, recent: Math.round(latencyBaseline.recent.median), usual: Math.round(latencyBaseline.baseline.median) }) }}</span>
          <span v-else class="text-emerald-500">{{ $t('Normal ({recent} ms vs {usual} ms)', { recent: Math.round(latencyBaseline.recent.median), usual: Math.round(latencyBaseline.baseline.median) }) }}</span>
          <span class="ml-2 text-xs text-secondary" data-testid="latency-anomaly-state">· {{ monitor?.latencyAnomalyAlert ? $t('Alerts on') : $t('Alerts off') }}</span>
        </p>
        <div v-if="requestPhases && requestPhases.recent.samples > 0 && !isScoreMonitor" class="mt-3" data-testid="request-phases" :data-changed="requestPhases.changed?.phase || ''">
          <p class="text-sm font-medium" :title="$t('Median of each phase over the last 24 hours, compared with the previous 6 days (healthy checks only).')">{{ $t('Request timing (24h median)') }}</p>
          <div class="mt-1 flex h-3 w-full overflow-hidden rounded bg-gray-100 dark:bg-gray-800" role="img" :aria-label="phaseRows.map(row => `${row.label} ${row.recent ?? '—'} ms`).join(', ')">
            <div v-for="row in phaseRows" v-show="row.pct > 0" :key="row.phase" :class="row.color" :style="{ width: `${row.pct}%` }" :title="`${row.label} ${row.recent} ms`" />
          </div>
          <ul class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <li v-for="row in phaseRows" :key="row.phase" :data-phase="row.phase" :class="requestPhases.changed?.phase === row.phase ? 'font-medium text-amber-500' : 'text-secondary'">
              <span class="mr-1 inline-block h-2 w-2 rounded-sm" :class="row.color" aria-hidden="true" />{{ row.label }} {{ row.recent ?? '—' }}<template v-if="row.recent !== null"> ms</template>
              <span v-if="row.usual !== null" class="opacity-75"> ({{ $t('usual {ms} ms', { ms: row.usual }) }})</span>
            </li>
          </ul>
          <p v-if="requestPhases.changed" class="mt-1 text-xs text-amber-500" data-testid="request-phase-hint">
            {{ $t('{phase} is {ratio}× slower than usual (+{delta} ms).', { phase: phaseLabel(requestPhases.changed.phase), ratio: requestPhases.changed.ratio, delta: requestPhases.changed.deltaMs }) }}
            {{ $t(PHASE_HINTS[requestPhases.changed.phase]) }}
          </p>
        </div>
        <details v-if="chartPoints" class="mt-3" :aria-label="$t('Response details')">
          <summary class="cursor-pointer text-xs text-secondary">{{ $t('Response details') }}</summary>
          <div class="overflow-x-auto mt-2">
            <table class="table" :aria-label="$t('Response data table')">
              <thead><tr><th>{{ $t('Time (UTC)') }}</th><th>{{ $t('Status') }}</th><th>{{ $t('Response') }}</th><th>{{ $t('Checks') }}</th><th>{{ $t('Down') }}</th></tr></thead>
              <tbody>
                <tr v-for="(point, i) in pagedPingSeries" :key="i">
                  <td class="text-secondary">{{ point.time }}</td>
                  <td>
                    <span :class="point.down === 0 ? 'text-green-500' : point.down >= point.count ? 'text-red-400' : 'text-amber-500'">
                      {{ point.down === 0 ? $t('Up') : point.down >= point.count ? $t('Down') : $t('Some downtime') }}
                    </span>
                  </td>
                  <td>{{ point.ping }}{{ isScoreMonitor ? '/100' : 'ms' }}</td>
                  <td class="text-secondary">{{ point.count }}</td>
                  <td class="text-secondary">{{ point.down }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="responsePageCount > 1" class="flex flex-wrap items-center justify-between gap-2 mt-3 text-xs" :aria-label="$t('Response data pagination')">
            <button type="button" class="btn btn-secondary btn-sm" :disabled="responsePage <= 1" :aria-label="$t('Previous page')" @click="setResponsePage(responsePage - 1)">{{ $t('Previous page') }}</button>
            <span class="text-secondary">{{ $t('responsePageIndicator', { current: responsePage, total: responsePageCount }) }} · {{ pingSeries.length }} {{ $t('Checks') }}</span>
            <button type="button" class="btn btn-secondary btn-sm" :disabled="responsePage >= responsePageCount" :aria-label="$t('Next page')" @click="setResponsePage(responsePage + 1)">{{ $t('Next page') }}</button>
          </div>
        </details>
      </div>

      <!-- TLS Certificate Info (for HTTPS monitors) -->
      <div v-if="showTlsInfo" class="card card-body mb-6">
        <div class="flex items-center justify-between mb-4">
          <h3 class="text-lg font-semibold text-gray-900 dark:text-gray-100">{{ $t('TLS/SSL Certificate') }}</h3>
          <button @click="refreshCertInfo" class="btn btn-secondary btn-sm" :disabled="loadingCert">
            <UIcon name="i-heroicons-arrow-path" class="w-4 h-4" :class="{ 'animate-spin': loadingCert }" />
          </button>
        </div>
        
        <div v-if="loadingCert" class="flex items-center justify-center py-8">
          <div class="spinner w-6 h-6"></div>
        </div>
        
        <div v-else-if="certInfo && certInfo.hasCertificate" class="space-y-4">
          <!-- Certificate Status -->
          <div class="flex items-center gap-3">
            <div class="p-3 rounded-lg" :class="certStatusClass">
              <UIcon :name="certStatusIcon" class="w-8 h-8" />
            </div>
            <div>
              <div class="font-medium text-gray-900 dark:text-gray-100">
                {{ certInfo.certificate.valid ? $t('Valid Certificate') : $t('Invalid Certificate') }}
              </div>
              <div class="text-sm" :class="certDaysClass">
                {{ certDaysMessage }}
              </div>
            </div>
          </div>

          <!-- Certificate Details -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-gray-700">
            <div>
              <div class="text-xs text-gray-500 uppercase mb-1">{{ $t('Subject') }}</div>
              <div class="text-sm text-gray-700 dark:text-gray-300 font-mono break-all">{{ certInfo.certificate.subject }}</div>
            </div>
            <div>
              <div class="text-xs text-gray-500 uppercase mb-1">{{ $t('Issuer') }}</div>
              <div class="text-sm text-gray-700 dark:text-gray-300 font-mono break-all">{{ certInfo.certificate.issuer }}</div>
            </div>
            <div>
              <div class="text-xs text-gray-500 uppercase mb-1">{{ $t('Valid From') }}</div>
              <div class="text-sm text-gray-700 dark:text-gray-300">{{ formatDate(certInfo.certificate.validFrom) }}</div>
            </div>
            <div>
              <div class="text-xs text-gray-500 uppercase mb-1">{{ $t('Valid To') }}</div>
              <div class="text-sm text-gray-700 dark:text-gray-300">{{ formatDate(certInfo.certificate.validTo) }}</div>
            </div>
            <div>
              <div class="text-xs text-gray-500 uppercase mb-1">{{ $t('Days Remaining') }}</div>
              <div class="text-sm font-bold" :class="certDaysClass">{{ $t('{count} days', { count: certInfo.certificate.daysRemaining }) }}</div>
            </div>
            <div>
              <div class="text-xs text-gray-500 uppercase mb-1">{{ $t('Fingerprint') }}</div>
              <div class="text-sm text-gray-700 dark:text-gray-300 font-mono truncate">{{ certInfo.certificate.fingerprint }}</div>
            </div>
          </div>

          <!-- Subject Alt Names -->
          <div v-if="certInfo.certificate.subjectAltName?.length" class="pt-4 border-t border-gray-700">
            <div class="text-xs text-gray-500 uppercase mb-2">{{ $t('Subject Alternative Names') }}</div>
            <div class="flex flex-wrap gap-2">
              <span 
                v-for="(san, idx) in certInfo.certificate.subjectAltName" 
                :key="idx"
                class="px-2 py-1 bg-gray-100 dark:bg-gray-700 rounded text-xs text-gray-700 dark:text-gray-300 font-mono"
              >
                {{ san }}
              </span>
            </div>
          </div>
        </div>
        
        <div v-else class="text-center py-8 text-gray-500">
          <UIcon name="i-heroicons-shield-exclamation" class="w-8 h-8 mx-auto mb-2" />
          <p>{{ certInfo?.message ? $t(certInfo.message) : $t('Unable to retrieve certificate information') }}</p>
        </div>
      </div>

      <p v-if="initialHistoryError" role="alert" class="text-sm text-red-400 mb-4">
        {{ initialHistoryError }} <button type="button" class="link ml-2" @click="loadInitialHeartbeats()">{{ $t('Retry') }}</button>
      </p>
      <button v-if="historyCursor" class="btn btn-secondary mb-4" :disabled="loadingHistory" @click="loadMoreHistory">{{ $t('Load older heartbeats') }}</button>
      <p v-if="historyError" role="alert" class="text-sm text-red-400 mb-4">
        {{ historyError }} <button type="button" class="link ml-2" @click="loadMoreHistory()">{{ $t('Retry') }}</button>
      </p>
      <!-- Important Events Table -->
      <div class="card mb-6">
        <div class="p-4 border-b border-gray-700 flex flex-wrap items-center justify-between gap-3">
          <h3 class="text-lg font-semibold text-gray-900 dark:text-gray-100">{{ $t('Important Events') }}</h3>
          <div v-if="!initialHistoryLoading && !initialHistoryError" class="flex flex-wrap items-center gap-2 text-xs" :aria-label="$t('Event summary')">
            <span class="badge badge-danger">{{ $t('Down') }}: {{ eventSummary.downCount }}</span>
            <span class="badge badge-warning">{{ $t('Maintenance') }}: {{ eventSummary.maintenanceCount }}</span>
            <span v-if="eventSummary.lastDownAt" class="text-secondary">{{ $t('Last down (UTC)') }}: {{ eventSummary.lastDownAt }}</span>
          </div>
          <div v-if="!initialHistoryLoading && !initialHistoryError" class="flex flex-wrap items-center gap-2">
            <CommonAppNativeSelect v-model="eventFilter" :aria-label="$t('Filter events by status')" class="select-field w-40">
              <option value="all">{{ $t('All statuses') }}</option>
              <option value="down">{{ $t('Down') }}</option>
              <option value="maintenance">{{ $t('Maintenance') }}</option>
              <option value="up">{{ $t('Up') }}</option>
            </CommonAppNativeSelect>
            <input v-model="eventQuery" type="search" class="input-field max-w-xs" :aria-label="$t('Search events')" :placeholder="$t('Search message or code')">
            <span class="text-sm text-gray-400">{{ filteredHeartbeats.length }} / {{ importantHeartbeats.length }} {{ $t('events') }}</span>
          </div>
        </div>
        <div class="overflow-x-auto">
          <table class="table" :aria-label="$t('Important events table')">
            <thead>
              <tr>
                <th>{{ $t('Status') }}</th>
                <th>{{ $t('DateTime') }}</th>
                <th>{{ $t('Response') }}</th>
                <th>{{ $t('Message') }}</th>
                <th>{{ $t('Check code') }}</th>
                <th>{{ $t('Trace') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(beat, index) in paginatedHeartbeats" :key="index" class="hover:bg-gray-100 dark:hover:bg-gray-700/50">
                <td>
                  <span :class="getStatusBadgeClass(beat.status)" class="badge">
                    {{ getStatusText(beat.status) }}
                  </span>
                </td>
                <td class="text-gray-600 dark:text-gray-400">{{ formatDateTime(beat.time) }}</td>
                <td class="text-gray-600 dark:text-gray-400" :title="timingTitle(beat.timing)" :data-testid="beat.timing ? 'event-timing' : undefined">{{ beat.ping ? `${beat.ping}ms` : '-' }}</td>
                <td class="text-gray-600 dark:text-gray-400 max-w-xs truncate">{{ beat.msg || '-' }}</td>
                <td class="text-gray-600 dark:text-gray-400"><CommonCheckCode :code="beat.checkCode" :show-description="false" /></td>
                <td class="text-gray-600 dark:text-gray-400" data-testid="event-trace">
                  <a v-if="beat.traceUrl" :href="String(beat.traceUrl)" target="_blank" rel="noopener noreferrer" class="font-mono text-xs text-green-400 hover:underline" :title="String(beat.traceId)">{{ String(beat.traceId).slice(0, 8) }}…</a>
                  <code v-else-if="beat.traceId" class="font-mono text-xs" :title="String(beat.traceId)">{{ String(beat.traceId).slice(0, 8) }}…</code>
                  <span v-else>-</span>
                </td>
              </tr>
              <tr v-if="initialHistoryLoading"><td colspan="6" class="text-center text-gray-500 py-8">{{ $t('Loading…') }}</td></tr>
              <tr v-else-if="!filteredHeartbeats.length && !initialHistoryError">
                <td colspan="6" class="text-center text-gray-500 py-8">
                  <UIcon name="i-heroicons-check-circle" class="w-8 h-8 mx-auto mb-2 text-emerald-500" />
                  <p>{{ eventFilter !== 'all' || eventQuery.trim() ? $t('No events match these filters') : $t('No important events') }}</p>
                  <button v-if="eventFilter !== 'all' || eventQuery.trim()" type="button" class="link mt-2" @click="resetEventFilters()">{{ $t('Reset filters') }}</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        
        <!-- Pagination -->
        <div v-if="totalPages > 1" class="flex items-center justify-center gap-4 p-4 border-t border-gray-700">
          <button 
            @click="currentPage--" 
            :disabled="currentPage <= 1"
            class="btn btn-secondary btn-sm"
          >
            {{ $t('Previous') }}
          </button>
          <span class="text-sm text-gray-400">{{ $t('Page {current} of {total}', { current: currentPage, total: totalPages }) }}</span>
          <button 
            @click="currentPage++" 
            :disabled="currentPage >= totalPages"
            class="btn btn-secondary btn-sm"
          >
            {{ $t('Next') }}
          </button>
        </div>
      </div>
    </div>
    </Transition>

    <!-- Delete Confirmation Modal -->
    <Transition name="fade">
    <div v-if="showDeleteConfirm" class="fixed inset-0 bg-black/50 flex items-center justify-center z-50" @click.self="showDeleteConfirm = false">
      <Transition name="scale">
      <div class="card card-body max-w-md w-full mx-4">
        <h3 class="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">{{ $t('Delete Monitor') }}</h3>
        <p class="text-gray-400 mb-6">{{ $t('Are you sure you want to delete "{name}"? This action cannot be undone.', { name: monitor?.name }) }}</p>
        <div class="flex justify-end gap-3">
          <button @click="showDeleteConfirm = false" class="btn btn-secondary">{{ $t('Cancel') }}</button>
          <button @click="confirmDelete" :disabled="deleting" class="btn btn-danger">
            {{ deleting ? $t('Deleting...') : $t('Delete') }}
          </button>
        </div>
      </div>
      </Transition>
    </div>
    </Transition>

    <!-- Investigation evidence bundle -->
    <div v-if="investigationOpen" class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" @click.self="investigationOpen = false">
      <div class="card w-full max-w-3xl p-6 max-h-[90vh] overflow-y-auto">
        <div class="flex items-start justify-between gap-4 mb-4">
          <div>
            <h2 class="text-lg font-semibold text-highlighted">{{ $t('Investigation bundle') }}</h2>
            <p class="text-sm text-toned mt-1">{{ $t('Evidence from heartbeats, TLS, audit reports and alert delivery. No secrets included.') }}</p>
          </div>
          <button class="text-toned hover:text-highlighted text-xl leading-none" :aria-label="$t('Close')" @click="investigationOpen = false">&times;</button>
        </div>
        <p v-if="investigationError" role="alert" class="text-sm text-red-400">{{ investigationError }}</p>
        <template v-if="investigation">
          <section class="mb-4" data-testid="investigation-hints" :aria-label="$t('Likely causes')">
            <h3 class="text-sm font-semibold text-highlighted">{{ $t('Likely causes') }}</h3>
            <p class="text-xs text-tertiary">{{ $t('Rule-based suggestions from the evidence below, most likely first. Not a certain diagnosis.') }}</p>
            <p v-if="!investigation.hints?.length" class="text-sm text-secondary mt-2" data-testid="investigation-no-hints">{{ $t('Nothing stands out: no recent failures, slowdowns or certificate problems.') }}</p>
            <ol v-else class="mt-2 space-y-2">
              <li v-for="hint in investigation.hints" :key="hint.id" class="rounded border border-[var(--border-color)] p-2 text-sm" :data-hint="hint.id">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="badge" :class="hint.confidence === 'high' ? 'badge-danger' : hint.confidence === 'medium' ? 'badge-warning' : 'badge-secondary'">{{ $t(confidenceLabel[hint.confidence]) }}</span>
                  <span class="font-medium text-highlighted">{{ $t(hint.title, hintParams(hint)) }}</span>
                </div>
                <p class="text-xs text-toned mt-1">{{ $t(hint.next, hintParams(hint)) }}</p>
              </li>
            </ol>
          </section>
          <pre class="text-xs text-toned whitespace-pre-wrap break-all bg-[var(--bg-secondary)] rounded p-3 max-h-64 overflow-auto">{{ investigation.agentHint }}</pre>
          <div class="grid gap-3 md:grid-cols-3 mt-4 text-sm">
            <div class="card card-body !p-3">
              <div class="text-xs text-tertiary">{{ $t('Latest') }}</div>
              <div class="font-medium text-highlighted"><CommonCheckCode :code="investigation.latest?.checkCode" /></div>
              <div class="text-xs text-toned">{{ investigation.latest?.time || '' }}</div>
            </div>
            <div class="card card-body !p-3">
              <div class="text-xs text-tertiary">{{ $t('Recent DOWN') }}</div>
              <div class="font-medium text-highlighted">{{ investigation.heartbeats.filter((beat: any) => beat.status === 0).length }} / {{ investigation.heartbeats.length }}</div>
            </div>
            <div class="card card-body !p-3">
              <div class="text-xs text-tertiary">{{ $t('TLS days left') }}</div>
              <div class="font-medium text-highlighted">{{ investigation.tls?.daysRemaining ?? '—' }}</div>
            </div>
          </div>
          <div class="flex justify-end gap-2 mt-4">
            <button class="btn btn-secondary" @click="downloadInvestigation">{{ $t('Download JSON') }}</button>
          </div>
        </template>
      </div>
    </div>

    <!-- Badge Generator Modal -->
    <MonitorBadgeGeneratorModal 
      v-if="monitor"
      v-model="showBadgeGenerator" 
      :monitor-id="monitorId" 
      :monitor-name="monitor.name" 
    />

  </div>
</template>

<script setup lang="ts">
import { localizeAuditSummary } from '~/utils/audit-summary'
import { getMonitorTypeMeta } from '~/utils/monitor-type-meta'
import { diffAuditChecks, diffFindings, diffInsights, diffIsEmpty } from '~/utils/report-diff'
import { filterHeartbeatEvents, summarizeHeartbeatEvents, type HeartbeatEventFilter } from '~/utils/heartbeat-events'
import { summarizeHeartbeatWindow } from '~/utils/heartbeat-window-summary'
import { formatBudget } from '#shared/slo'
import { summarizeLatency } from '~/utils/latency-percentiles'
import { summarizeOutages, formatDuration } from '~/utils/outage-episodes'
import { summarizeCadence } from '~/utils/heartbeat-cadence'
import { monitorTarget } from '~/utils/monitor-target'
import { describeHeartbeat, heartbeatEventQuery } from '~/utils/heartbeat-inspector'
const { canEdit, canManage } = useWorkspace()
const { pathOf, load: loadGroups } = useMonitorGroups()

definePageMeta({
  middleware: ['auth']
})

const route = useRoute()
const backTarget = computed(() => {
  const from = typeof route.query.from === 'string' ? route.query.from : ''
  return from.startsWith('/reports') && !from.startsWith('//') ? from : '/dashboard'
})
const router = useRouter()
const toast = useToast()
const { t } = (useI18n as any)()
const { findingTitle, findingDetail } = useFindingText()
// 心跳的請求時間分段 → 滑鼠提示（例：DNS 3 ms · Connect 12 ms · TLS 25 ms · TTFB 80 ms · Download 4 ms）
function timingTitle(timing: any): string | undefined {
  if (!timing) return undefined
  const part = (label: string, value: unknown) => typeof value === 'number' ? `${label} ${value} ms` : null
  return [part('DNS', timing.dns), part(t('Connect'), timing.connect), part('TLS', timing.tls), part('TTFB', timing.ttfb), part(t('Download'), timing.download)].filter(Boolean).join(' · ')
}
// D12：可能原因的信心標籤與參數（時間轉成本地格式、請求分段名稱翻譯）
const confidenceLabel: Record<string, string> = { high: 'Likely', medium: 'Possible', low: 'Context' }
function hintParams(hint: { params?: Record<string, string | number> }): Record<string, string | number> {
  const params = { ...(hint.params || {}) }
  if (typeof params.time === 'string') { const date = new Date(params.time); if (!Number.isNaN(date.getTime())) params.time = date.toLocaleString() }
  if (params.phase === 'Connect' || params.phase === 'Download') params.phase = t(String(params.phase))
  return params
}
const { $socket } = useNuxtApp()

const monitorId = computed(() => Number(route.params.id))
const monitor = ref<any>(null)
// 健檢／比較／瀏覽器流程的網址存在 JSON 設定裡（編輯 DTO 不回 url），沒有 url 時從設定取
const target = computed(() => {
  if (!monitor.value) return null
  const direct = monitorTarget(monitor.value)
  if (direct) return direct
  try {
    const config = JSON.parse(monitor.value.body || '{}') || {}
    const url = config.url || config.urlA || config.startUrl
    return typeof url === 'string' && url ? monitorTarget({ url }) : null
  } catch { return null }
})
const compositeCard = ref<{ load: () => Promise<void> } | null>(null)
const exportingBruno = ref(false)

async function exportToBruno() {
  exportingBruno.value = true
  try {
    const result = await downloadBruno({ ids: monitor.value.id })
    toast.add({ title: t('Downloaded {name}', { name: result.name }), description: result.secretNames.length ? t('Set these secrets in Bruno: {names}.', { names: result.secretNames.join(', ') }) : undefined, color: 'success' })
  } catch (error: any) {
    toast.add({ title: t('Export failed'), description: error.message, color: 'error' })
  } finally {
    exportingBruno.value = false
  }
}

onMounted(() => { loadGroups().catch(() => {}) })
const heartbeats = ref<any[]>([])
const loading = ref(true)
const deleting = ref(false)
const cloning = ref(false)
const checkingNow = ref(false)
const pushUrl = ref('')
const pushUrlLoading = ref(false)
const pushUrlError = ref('')
const showDeleteConfirm = ref(false)
const showBadgeGenerator = ref(false)
const currentPage = ref(1)
const perPage = 25

// Visual diff 證據
const visualArtifacts = ref<any[]>([])
const loadingVisual = ref(false)
const acceptingViewport = ref('')
const investigationOpen = ref(false)
const investigation = ref<any>(null)
const loadingInvestigation = ref(false)
const investigationError = ref('')
async function openInvestigation(): Promise<void> {
  investigationOpen.value = true
  investigation.value = null
  investigationError.value = ''
  loadingInvestigation.value = true
  try {
    const res = await $fetch<any>(`/api/v1/monitors/${monitorId.value}/investigation`)
    investigation.value = res.data
  } catch (error: any) {
    investigationError.value = error?.data?.message || error?.message || t('Failed to load investigation.')
  } finally {
    loadingInvestigation.value = false
  }
}
function downloadInvestigation(): void {
  if (!investigation.value) return
  const blob = new Blob([JSON.stringify(investigation.value, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `investigation-${monitorId.value}-${Date.now()}.json`
  anchor.click()
  URL.revokeObjectURL(url)
}

const showVisualPanel = computed(() => ['visual-diff', 'browser-flow', 'site-compare'].includes(monitor.value?.type))
// site-audit / site-compare 的心跳 ping 是 0–100 分數，不是毫秒。
const latencyBaseline = ref<import('#shared/latency-baseline').LatencyBaselineResult | null>(null)
// 請求時間分段（24 小時中位數 vs 前 6 天），跟 latency-baseline 同一支 API 回來
const requestPhases = ref<import('#shared/request-phases').RequestPhaseSummary | null>(null)
const PHASE_COLORS: Record<string, string> = { dns: 'bg-sky-400', connect: 'bg-indigo-400', tls: 'bg-violet-400', ttfb: 'bg-amber-400', download: 'bg-emerald-400' }
const PHASE_HINTS: Record<string, string> = {
  dns: 'Check the DNS provider or the resolver.',
  connect: 'Look at the network path or the server connection backlog.',
  tls: 'Look at the TLS handshake: certificate chain, OCSP or server CPU.',
  ttfb: 'The server takes longer to answer: application, database or upstream.',
  download: 'The response got larger or bandwidth dropped.',
}
function phaseLabel(phase: string): string {
  return phase === 'dns' ? 'DNS' : phase === 'tls' ? 'TLS' : phase === 'ttfb' ? 'TTFB' : phase === 'connect' ? t('Connect') : t('Download')
}
const phaseRows = computed(() => {
  const summary = requestPhases.value
  if (!summary) return []
  const phases = ['dns', 'connect', 'tls', 'ttfb', 'download'] as const
  const total = phases.reduce((sum, phase) => sum + (summary.recent[phase] ?? 0), 0)
  return phases.map(phase => ({
    phase, label: phaseLabel(phase), color: PHASE_COLORS[phase],
    recent: summary.recent[phase], usual: summary.baseline.samples > 0 ? summary.baseline[phase] : null,
    pct: total > 0 ? Math.round(((summary.recent[phase] ?? 0) / total) * 1000) / 10 : 0,
  }))
})
const isScoreMonitor = computed(() => ['website-security-audit', 'site-audit', 'security-scan', 'site-compare'].includes(monitor.value?.type || ''))
// Website Security audit（合併類型）：設定裡哪一半啟用就顯示哪一半的報告
const wsaConfig = computed<any>(() => {
  if (monitor.value?.type !== 'website-security-audit') return null
  try { return JSON.parse(monitor.value.body || '{}') || {} } catch { return {} }
})
const showAuditReports = computed(() => monitor.value?.type === 'site-audit' || (!!wsaConfig.value && wsaConfig.value.audit?.enabled !== false))
const showSecurityReports = computed(() => monitor.value?.type === 'security-scan' || (!!wsaConfig.value && wsaConfig.value.security?.enabled !== false))
const wsaParts = computed(() => {
  const config = wsaConfig.value || {}
  return [
    { kind: 'audit', label: 'Website audit', enabled: config.audit?.enabled !== false, minScore: Number(config.audit?.minScore ?? 60), report: auditReports.value[0] || null },
    { kind: 'security', label: 'Security scan', enabled: config.security?.enabled !== false, minScore: Number(config.security?.minScore ?? 60), report: securityReports.value[0] || null },
  ]
})
/** 「立即健檢／立即掃描」的試跑設定：合併類型只跑其中一半 */
function partTrialBody(kind: 'audit' | 'security') {
  let config: any = {}
  try { config = JSON.parse(monitor.value?.body || '{}') || {} } catch { config = {} }
  const url = config.url || monitor.value?.url
  if (monitor.value?.type !== 'website-security-audit') return { ...monitor.value, url, type: kind === 'audit' ? 'site-audit' : 'security-scan' }
  const other = kind === 'audit' ? 'security' : 'audit'
  const body = { ...(url ? { url } : {}), [kind]: { ...(config[kind] || {}), enabled: true }, [other]: { enabled: false } }
  return { ...monitor.value, url, type: 'website-security-audit', body: JSON.stringify(body) }
}
const securityReports = ref<any[]>([])
const loadingSecurityReports = ref(false)
const runningSecurityScan = ref(false)
const securityTrial = ref('')
const auditReports = ref<any[]>([])
const loadingAuditReports = ref(false)
const runningAudit = ref(false)
const auditTrial = ref('')
async function runAuditNow() {
  if (!monitor.value || runningAudit.value) return
  runningAudit.value = true
  auditTrial.value = ''
  try {
    const res = await $fetch<any>('/api/v1/monitors/test', {
      method: 'POST',
      body: partTrialBody('audit'),
    })
    auditTrial.value = `${res.data?.msg || 'done'} · ${res.data?.code || ''} (${t('score')} ${res.data?.ping ?? '—'})`
  } catch (error: any) {
    auditTrial.value = error?.data?.message || error?.message || t('Audit failed.')
  } finally {
    runningAudit.value = false
  }
}
async function loadAuditReports() {
  if (!showAuditReports.value) return
  loadingAuditReports.value = true
  try {
    const res = await $fetch<any>(`/api/v1/monitors/${monitorId.value}/audit-reports`, { query: { limit: 20 } })
    auditReports.value = res?.data || []
  } catch {
    auditReports.value = []
  } finally {
    loadingAuditReports.value = false
  }
}
function auditChanges(index: number) {
  return diffAuditChecks(auditReports.value[index]?.report, auditReports.value[index + 1]?.report)
}
function insightChanges(index: number) {
  return diffInsights(auditReports.value[index]?.report, auditReports.value[index + 1]?.report)
}
const insightCategoryLabel = (category: string) => ({ performance: 'Performance', seo: 'SEO', security: 'Security', bestPractices: 'Best practices' } as Record<string, string>)[category] || category
function securityChanges(index: number) {
  return diffFindings(securityReports.value[index]?.report, securityReports.value[index + 1]?.report)
}
function auditDelta(index: number): number | null {
  const current = auditReports.value[index], previous = auditReports.value[index + 1]
  if (!current || !previous || typeof current.score !== 'number' || typeof previous.score !== 'number') return null
  return current.score - previous.score
}
function gradeClass(grade: string | null): string {
  return grade === 'A' ? 'badge-success' : grade === 'B' ? 'badge-info' : grade === 'C' ? 'badge-warning' : 'badge-danger'
}
function downloadAuditReport(item: any) {
  const blob = new Blob([JSON.stringify(item.report ?? item, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `audit-${monitorId.value}-${item.id}.json`
  anchor.click()
  URL.revokeObjectURL(url)
}
async function runSecurityNow() {
  if (!monitor.value || runningSecurityScan.value) return
  runningSecurityScan.value = true
  securityTrial.value = ''
  try {
    const res = await $fetch<any>('/api/v1/monitors/test', {
      method: 'POST',
      body: partTrialBody('security'),
    })
    securityTrial.value = `${res.data?.msg || 'done'} · ${res.data?.code || ''} · ${res.data?.detail || ''}`
    void loadSecurityReports()
  } catch (error: any) {
    securityTrial.value = error?.data?.message || error?.message || t('Scan failed.')
  } finally {
    runningSecurityScan.value = false
  }
}
async function loadSecurityReports() {
  if (!showSecurityReports.value) return
  loadingSecurityReports.value = true
  try {
    const res = await $fetch<any>(`/api/v1/monitors/${monitorId.value}/security-reports`, { query: { limit: 20 } })
    securityReports.value = res?.data || []
  } catch {
    securityReports.value = []
  } finally {
    loadingSecurityReports.value = false
  }
}
function securityDelta(index: number): number | null {
  const current = securityReports.value[index], previous = securityReports.value[index + 1]
  if (!current || !previous || typeof current.score !== 'number' || typeof previous.score !== 'number') return null
  return current.score - previous.score
}
function downloadSecurityReport(item: any) {
  const blob = new Blob([JSON.stringify(item.report ?? item, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `security-${monitorId.value}-${item.id}.json`
  anchor.click()
  URL.revokeObjectURL(url)
}
const latestVisualByViewport = computed(() => {
  const seen = new Set<string>()
  return visualArtifacts.value.filter((item) => {
    const label = String(item.viewportLabel || '')
    if (!label || seen.has(label)) return false
    seen.add(label)
    return true
  })
})
// site-compare 只保留一筆 compare-report 摘要；從既有 visual-artifacts 取出給精簡面板用。
const compareReport = computed(() => latestVisualByViewport.value.find((item) => item.viewportLabel === 'compare-report') || null)
const compareDiffCount = computed(() => {
  const metrics = compareReport.value?.metrics
  const ids = metrics?.differentCheckIds || metrics?.diffCheckIds || []
  return Array.isArray(ids) ? ids.length : 0
})
const visualMetricsText = (metrics: any) => {
  if (!metrics) return ''
  if (Array.isArray(metrics.flowSteps)) {
    const steps = metrics.flowSteps.map((step: any) => `#${step.index} ${step.action}:${step.status}${step.detail ? `(${step.detail})` : ''}`)
    return `${metrics.code || 'FLOW_FAILED'} · ${steps.join(' · ')}`.slice(0, 500)
  }
  const parts = [
    `HTTP ${metrics.httpStatus ?? '?'}`,
    t('Horizontal overflow {value}px', { value: metrics.overflow ?? 0 }),
    ...(metrics.brokenImages?.length ? [t('Broken images {count}', { count: metrics.brokenImages.length })] : []),
    ...(metrics.pageErrors?.length ? [t('JS errors {count}', { count: metrics.pageErrors.length })] : []),
  ]
  const required = (metrics.required || []).map((rule: any) => `${rule.selector}: ${rule.visibleCount}/${rule.count}`)
  if (required.length) parts.push(required.join(', '))
  return parts.join(' · ')
}
async function loadVisualArtifacts() {
  if (!showVisualPanel.value) return
  loadingVisual.value = true
  try {
    const res = await $fetch<any>(`/api/v1/monitors/${monitorId.value}/visual-artifacts`, { query: { limit: 20 } })
    visualArtifacts.value = res?.data || []
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error.data?.message || t('Could not load visual diffs'), color: 'error' })
  } finally {
    loadingVisual.value = false
  }
}
async function acceptBaseline(viewportLabel: string) {
  acceptingViewport.value = viewportLabel
  try {
    await $fetch(`/api/v1/monitors/${monitorId.value}/visual-baselines/accept`, {
      method: 'POST',
      body: { viewportLabel },
    })
    toast.add({ title: t('Baseline accepted'), description: t('Baseline for {viewport} updated', { viewport: viewportLabel }), color: 'success' })
    await loadVisualArtifacts()
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error.data?.message || t('Failed to accept baseline'), color: 'error' })
  } finally {
    acceptingViewport.value = ''
  }
}

// TLS Certificate info
const certInfo = ref<any>(null)
const loadingCert = ref(false)

// Show TLS info only for HTTPS monitors
const showTlsInfo = computed(() => {
  return monitor.value?.tlsConfigured
})

// Cert status classes
const certStatusClass = computed(() => {
  if (!certInfo.value?.certificate) return 'bg-gray-700'
  const days = certInfo.value.certificate.daysRemaining
  if (days < 0) return 'bg-red-600/20 text-red-400'
  if (days <= 7) return 'bg-red-600/20 text-red-400'
  if (days <= 14) return 'bg-orange-600/20 text-orange-400'
  if (days <= 30) return 'bg-yellow-600/20 text-yellow-400'
  return 'bg-emerald-600/20 text-emerald-400'
})

const certStatusIcon = computed(() => {
  if (!certInfo.value?.certificate) return 'i-heroicons-shield-exclamation'
  const days = certInfo.value.certificate.daysRemaining
  if (days < 0 || !certInfo.value.certificate.valid) return 'i-heroicons-x-circle'
  if (days <= 14) return 'i-heroicons-exclamation-triangle'
  return 'i-heroicons-shield-check'
})

const certDaysClass = computed(() => {
  if (!certInfo.value?.certificate) return 'text-gray-400'
  const days = certInfo.value.certificate.daysRemaining
  if (days < 0) return 'text-red-400'
  if (days <= 7) return 'text-red-400'
  if (days <= 14) return 'text-orange-400'
  if (days <= 30) return 'text-yellow-400'
  return 'text-emerald-400'
})

const certDaysMessage = computed(() => {
  if (!certInfo.value?.certificate) return t('Unknown')
  const days = certInfo.value.certificate.daysRemaining
  if (days < 0) return t('Expired {days} days ago', { days: Math.abs(days) })
  if (days === 0) return t('Expires today!')
  if (days === 1) return t('Expires tomorrow')
  return t('Expires in {days} days', { days })
})

const refreshCertInfo = async () => {
  if (!showTlsInfo.value) return
  loadingCert.value = true
  try {
    const res = await $fetch<any>(`/api/v1/monitors/${monitorId.value}/certificate`)
    certInfo.value = res
  } catch (error) {
    console.error('Failed to fetch certificate info:', error)
  } finally {
    loadingCert.value = false
  }
}

const formatDate = (date: string | Date | null) => {
  if (!date) return t('N/A')
  return formatInTimezone(date)
}

const uptimeData=ref<any>(null),historyData=ref<Array<{date:string;uptime:number;incidents?:number}>>([]),historyCursor=ref<string|null>(null),loadingHistory=ref(false),historyError=ref(''),initialHistoryError=ref(''),initialHistoryLoading=ref(false),initialHistoryStarted=ref(false)
const selectedDay=ref<string|null>(null),dayBeats=ref<any[]>([]),dayLoading=ref(false),dayError=ref('')
const dayFilter=ref<'all'|'down'|'up'|'maintenance'>('all'),dayQuery=ref('')
const daySummary=computed(()=>summarizeHeartbeatWindow(dayBeats.value))
const visibleDayBeats=computed(()=>filterHeartbeatEvents(dayBeats.value,dayFilter.value,dayQuery.value))
function resetDayFilters(){dayFilter.value='all';dayQuery.value=''}
let daySeq=0,dayAbort:AbortController|undefined
function cancelDayLoad(){daySeq++;dayAbort?.abort();dayAbort=undefined}
function setDayQuery(date: string | null) {
  const query: Record<string, string> = {}
  for (const [key, val] of Object.entries(route.query)) if (typeof val === 'string') query[key] = val
  if (date) query.day = date
  else delete query.day
  void router.replace({query})
}
function validDay(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const time = Date.parse(`${value}T00:00:00.000Z`)
  return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === value ? value : null
}
async function onDaySelected(day:{date:string}){
  cancelDayLoad()
  const seq=daySeq,controller=new AbortController(),signal=controller.signal
  dayAbort=controller
  const latest=()=>seq===daySeq&&!signal.aborted&&selectedDay.value===day.date
  selectedDay.value=day.date;dayBeats.value=[];dayError.value='';dayLoading.value=true;resetDayFilters();setDayQuery(day.date)
  try{
    const from=`${day.date}T00:00:00.000Z`,next=new Date(from);next.setUTCDate(next.getUTCDate()+1)
    const result=await $fetch<any>(`/api/v1/monitors/${monitorId.value}/heartbeats`,{query:{from,to:next.toISOString(),limit:200},signal})
    if(latest())dayBeats.value=result.data||[]
  }catch(e:any){if(latest())dayError.value=e?.data?.message||t('Unable to load heartbeats')}
  finally{if(latest()){dayLoading.value=false;dayAbort=undefined}}
}
function closeDay(){cancelDayLoad();selectedDay.value=null;dayBeats.value=[];dayError.value='';dayLoading.value=false;resetDayFilters();setDayQuery(null)}
const uptimeHistoryRef = ref<{focusDay:(date:string)=>void} | null>(null)
function closeDayAndFocus() {
  const date = selectedDay.value
  closeDay()
  if (date) setTimeout(() => {
    uptimeHistoryRef.value?.focusDay(date)
    const cell = document.querySelector(`.uptime-history button[title^="${date}"]`) as HTMLElement | null
    cell?.focus()
  }, 0)
}
function onDayEscape(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null
  if (target?.tagName === 'SELECT') return
  if (selectedDay.value) { event.preventDefault(); closeDayAndFocus(); return }
  if (selectedBeatId.value) { event.preventDefault(); closeInspectorAndFocus() }
}
onMounted(() => document.addEventListener('keydown', onDayEscape))
onUnmounted(() => document.removeEventListener('keydown', onDayEscape))
onUnmounted(cancelDayLoad)
async function loadInitialHeartbeats(){
  initialHistoryError.value='';initialHistoryLoading.value=true;initialHistoryStarted.value=true
  try{
    const result=await $fetch<any>(`/api/v1/monitors/${monitorId.value}/heartbeats?limit=50`)
    heartbeats.value=result.data||result||[]
    historyCursor.value=result.page?.nextCursor||null
  }catch(e:any){initialHistoryError.value=e?.data?.message||t('Unable to load heartbeats')}
  finally{initialHistoryLoading.value=false}
}
async function loadMoreHistory(){
  if(!historyCursor.value||loadingHistory.value)return
  loadingHistory.value=true;historyError.value=''
  try{
    const result=await $fetch<any>(`/api/v1/monitors/${monitorId.value}/heartbeats`,{query:{cursor:historyCursor.value}})
    const seen=new Set(heartbeats.value.map((beat:any)=>beat.id))
    heartbeats.value.push(...result.data.filter((beat:any)=>!seen.has(beat.id)))
    historyCursor.value=result.page.nextCursor
  }catch(e:any){historyError.value=e?.data?.message||t('Unable to load older heartbeats')}
  finally{loadingHistory.value=false}
}
const uptimeDataRef = uptimeData
const uptimeLoading = ref(false), uptimeError = ref('')
// D6：SLO 摘要（監控沒設 SLO 時是 null）
const sloSummary = ref<import('#shared/slo').SloSummary | null>(null)
const sloStateMeta = computed(() => {
  const state = sloSummary.value?.state
  return state === 'exhausted' ? { label: 'Budget exhausted', tone: 'badge-danger', bar: 'bg-red-500' }
    : state === 'fast-burn' ? { label: 'Burning fast', tone: 'badge-warning', bar: 'bg-amber-500' }
      : state === 'no-data' ? { label: 'No data yet', tone: 'badge-secondary', bar: 'bg-gray-400' }
        : { label: 'On track', tone: 'badge-success', bar: 'bg-emerald-500' }
})
async function loadUptime() {
  uptimeLoading.value = true; uptimeError.value = ''
  try {
    const result = await $fetch<any>(`/api/v1/monitors/${monitorId.value}/uptime`, {query:{history:'true',historyDays:90,slo:'true'}})
    uptimeDataRef.value = result.data.uptime
    sloSummary.value = result.data.slo ?? null
    historyData.value = (result.data.history||[]).map((day:any)=>({
      date:String(day.date).slice(0,10),
      ...(typeof day.uptime==='number'?{uptime:day.uptime}:{}),
      ...(day.downCount?{incidents:day.downCount}:{}),
    }))
  } catch (e:any) {
    uptimeError.value = e?.data?.message || t('Unable to load availability history')
  } finally {
    uptimeLoading.value = false
  }
}
// Fetch data
onMounted(async () => {
  try {
    const monitorRes=await $fetch<any>(`/api/v1/monitors/${monitorId.value}`)
    monitor.value = monitorRes.data || monitorRes
    void loadUptime()
    const initialDay = validDay(route.query.day)
    if (initialDay) void onDaySelected({date:initialDay})
    void loadInitialHeartbeats()
    void loadPushUrl()
    void loadPingSeries()
    void loadVisualArtifacts()
    void loadAuditReports()
    void loadSecurityReports()

    // Fetch certificate info for HTTPS monitors
    if (monitor.value?.tlsConfigured) {
      refreshCertInfo()
    }
  } catch (error: any) {
    toast.add({ title: t('Error'), description: error.data?.message || t('Failed to load monitor'), color: 'error' })
    router.push('/dashboard')
  } finally {
    loading.value = false
  }
  
  // WebSocket subscription
  if ($socket) {
    const socket = $socket.connect()
    socket?.emit('subscribe_monitor', monitorId.value)
    
    socket?.on('heartbeat', (data: any) => {
      if (data.monitorId === monitorId.value) {
        try{if(heartbeats.value[0]?.id&&BigInt(data.heartbeat.id)<=BigInt(heartbeats.value[0].id))return}catch{}
        // Add new heartbeat with animation flag
        const newHeartbeat = { ...data.heartbeat, isNew: true }
        heartbeats.value.unshift(newHeartbeat)
        // 組合監控：每次新的判斷後重讀子監控狀態
        if (monitor.value?.type === 'composite') void compositeCard.value?.load()
        
        // Remove animation flag after animation completes
        setTimeout(() => {
          if (heartbeats.value[0]?.id === newHeartbeat.id) {
            heartbeats.value[0].isNew = false
          }
        }, 500)
        
        // Keep max 1000 heartbeats
        if (heartbeats.value.length > 1000) {
          heartbeats.value = heartbeats.value.slice(0, 1000)
        }
        
        console.log(`[Socket] Received heartbeat for monitor ${data.monitorId}: status=${data.heartbeat.status}`)
      }
    })
    
    socket?.on('connect', () => {
      console.log('[Socket] Connected, subscribing to monitor', monitorId.value)
      socket?.emit('subscribe_monitor', monitorId.value)
    })
  }
})

onUnmounted(() => {
  if ($socket) {
    const socket = $socket.getSocket()
    socket?.emit('unsubscribe_monitor', monitorId.value)
  }
})

// Computed
const lastHeartbeat = computed(() => heartbeats.value[0])

// Latest status for animation classes
const latestStatus = computed(() => lastHeartbeat.value?.status ?? null)

// Animated ping value with transition effect
const animatedPing = ref(0)
watch(() => lastHeartbeat.value?.ping, (newPing) => {
  if (newPing !== undefined && newPing !== null) {
    // Animate the ping value
    const start = animatedPing.value
    const end = newPing
    const duration = 300
    const startTime = Date.now()
    
    const animate = () => {
      const elapsed = Date.now() - startTime
      const progress = Math.min(elapsed / duration, 1)
      animatedPing.value = Math.round(start + (end - start) * progress)
      
      if (progress < 1) {
        requestAnimationFrame(animate)
      }
    }
    animate()
  }
}, { immediate: true })

const statusText = computed(() => {
  if (!monitor.value?.active) return t('PAUSED')
  if (initialHistoryStarted.value && !lastHeartbeat.value) {
    if (initialHistoryLoading.value) return t('LOADING…')
    if (initialHistoryError.value) return t('UNKNOWN')
  }
  if (!lastHeartbeat.value) return t('PENDING')
  switch (lastHeartbeat.value.status) {
    case 1: return t('UP')
    case 0: return t('DOWN')
    case 3: return t('MAINTENANCE')
    default: return t('UNKNOWN')
  }
})

const statusBadgeClass = computed(() => {
  if (!monitor.value?.active) return 'bg-gray-600 text-white'
  if (initialHistoryStarted.value && !lastHeartbeat.value && (initialHistoryLoading.value || initialHistoryError.value)) return 'bg-gray-600 text-white'
  if (!lastHeartbeat.value) return 'bg-yellow-600 text-white'
  switch (lastHeartbeat.value.status) {
    case 1: return 'badge-success'
    case 0: return 'badge-danger'
    case 3: return 'badge-info'
    default: return 'bg-gray-600 text-white'
  }
})

const statusColorClass = computed(() => {
  if (!monitor.value?.active) return 'text-gray-400'
  if (initialHistoryStarted.value && !lastHeartbeat.value && (initialHistoryLoading.value || initialHistoryError.value)) return 'text-gray-400'
  if (!lastHeartbeat.value) return 'text-yellow-400'
  switch (lastHeartbeat.value.status) {
    case 1: return 'text-emerald-400'
    case 0: return 'text-red-400'
    case 3: return 'text-blue-400'
    default: return 'text-gray-400'
  }
})

const lastPing = computed(() => lastHeartbeat.value?.ping ?? null)
const avgPing = computed(() => uptimeData.value?.['24h']?.avgPing ?? null)

const maxPing = computed(() => {
  const source = pingSeries.value.length ? pingSeries.value : heartbeats.value
  const max = Math.max(...source.map((h: any) => h.ping || 0), 100)
  return Math.ceil(max / 100) * 100
})

const uptime24h=computed(()=>uptimeData.value?.['24h']?.uptime?.toFixed(2)??'N/A')
const uptime30d=computed(()=>uptimeData.value?.['30d']?.uptime?.toFixed(2)??'N/A')
const uptime24hColor = computed(() => {
  const val = parseFloat(uptime24h.value)
  if(!Number.isFinite(val))return 'text-gray-400'
  if (val >= 99) return 'text-emerald-400'
  if (val >= 95) return 'text-yellow-400'
  return 'text-red-400'
})

const uptime30dColor = computed(() => {
  const val = parseFloat(uptime30d.value)
  if(!Number.isFinite(val))return 'text-gray-400'
  if (val >= 99) return 'text-emerald-400'
  if (val >= 95) return 'text-yellow-400'
  return 'text-red-400'
})

const cadenceNow = ref<number|null>(null)
let cadenceTimer:ReturnType<typeof setInterval>|undefined
onMounted(() => {
  cadenceNow.value = Date.now()
  cadenceTimer = setInterval(() => { cadenceNow.value = Date.now() }, 30000)
})
onUnmounted(() => { if (cadenceTimer) clearInterval(cadenceTimer) })
const cadence = computed(() => summarizeCadence(heartbeats.value, monitor.value?.interval || 60, cadenceNow.value))
const heartbeatWindow = computed(() => summarizeHeartbeatWindow(displayHeartbeats.value))
const heartbeatCoverage = computed(() => {
  const summary = heartbeatWindow.value
  return {
    pct: summary.total ? Math.round((summary.total - summary.empty) / summary.total * 100) : null,
    observed: summary.total - summary.empty,
    total: summary.total,
  }
})
const outageSummary = computed(() => summarizeOutages(heartbeats.value, monitor.value?.interval || 60))
const selectedBeatId = ref<string|null>(null)
const focusBeatId = ref<string|null>(null)
function onBeatKeydown(event: KeyboardEvent, index: number) {
  const beats = displayHeartbeats.value
  const valid = beats.map((beat:any, i:number) => beat ? i : -1).filter(i => i >= 0)
  let target = -1
  if (event.key === 'ArrowLeft') target = valid.filter(i => i < index).at(-1) ?? -1
  else if (event.key === 'ArrowRight') target = valid.find(i => i > index) ?? -1
  else if (event.key === 'Home') target = valid[0] ?? -1
  else if (event.key === 'End') target = valid.at(-1) ?? -1
  else if (event.key === 'Enter' || event.key === ' ') return // native button activation toggles the inspector
  else return
  if (target === -1 || target === index) return
  event.preventDefault()
  focusBeatId.value = String(beats[target].id)
  nextTick(() => (document.querySelector(`[data-beat-id="${focusBeatId.value}"]`) as HTMLElement | null)?.focus())
}
function closeInspectorAndFocus() {
  const id = selectedBeatId.value
  selectedBeatId.value = null
  if (id) setTimeout(() => (document.querySelector(`[data-beat-id="${id}"]`) as HTMLElement | null)?.focus(), 0)
}
function inspectBeat(beat:any) {
  if (!beat) return
  const id = String(beat.id)
  selectedBeatId.value = selectedBeatId.value === id ? null : id
}
const inspectedBeat = computed(() => selectedBeatId.value === null ? null
  : (heartbeats.value.find((beat:any) => String(beat.id) === selectedBeatId.value) || null))
const inspected = computed(() => selectedBeatId.value === null ? null : describeHeartbeat(inspectedBeat.value, isScoreMonitor.value))
function showBeatInEvents() {
  eventFilter.value = 'all'
  eventQuery.value = heartbeatEventQuery(inspectedBeat.value)
  currentPage.value = 1
  nextTick(() => document.querySelector(`table[aria-label="${t('Important events table')}"]`)?.scrollIntoView({behavior:'smooth', block:'center'}))
}
const displayHeartbeats = computed(() => {
  const result = []
  for (let i = 0; i < 50; i++) {
    result.push(heartbeats.value[i] || null)
  }
  return result.reverse()
})

watch(displayHeartbeats, beats => {
  const ids = beats.filter((beat:any) => beat).map((beat:any) => String(beat.id))
  if (!ids.includes(focusBeatId.value || '')) focusBeatId.value = ids[0] || null
}, {immediate:true})

const chartHeartbeats = computed(() => {
  if (pingSeries.value.length) {
    return pingSeries.value.map(row => ({ time: row.time, ping: row.ping, status: row.down > 0 ? 0 : 1 }))
  }
  const result = []
  for (let i = 0; i < 100; i++) {
    result.push(heartbeats.value[i] || null)
  }
  return result.reverse()
})

const latencyStats = computed(() => summarizeLatency(pingSeries.value))
function auditStatusLabel(status: string): string {
  return ({ pass: t('PASS'), warn: t('WARN'), fail: t('FAIL'), skip: t('N/A') } as Record<string, string>)[status] || status
}
const chartPeriods = [
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
  { value: '1y', label: '1y' },
] as const
type ChartPeriod = '24h' | '7d' | '30d' | '1y'
const initialChartPeriod = typeof route.query.period === 'string' && ['24h','7d','30d','1y'].includes(route.query.period)
  ? route.query.period as ChartPeriod : '24h'
const chartPeriod = ref<ChartPeriod>(initialChartPeriod)
function selectChartPeriod(value: ChartPeriod) {
  chartPeriod.value = value
  const query: Record<string, string> = {}
  for (const [key, val] of Object.entries(route.query)) {
    if (typeof val === 'string') query[key] = val
  }
  if (value === '24h') delete query.period
  else query.period = value
  delete query.rpage
  responsePage.value = 1
  void router.replace({query})
}
const chartPeriodLabel = computed(() => chartPeriod.value === '24h' ? t('Last 24 Hours') : chartPeriod.value === '7d' ? t('Last 7 Days') : chartPeriod.value === '30d' ? t('Last 30 Days') : t('Last Year'))
const pingSeries = ref<Array<{ time: string; ping: number; count: number; down: number }>>([])
// Response details 分頁：每頁 25 筆，避免 24h 大量資料一次渲染。
// 頁碼寫在 ?rpage=，可分享、重整後保留。
const initialResponsePage = Number(route.query.rpage)
const responsePage = ref(Number.isSafeInteger(initialResponsePage) && initialResponsePage > 0 ? initialResponsePage : 1)
const responsePageSize = 25
function setResponsePage(next: number) {
  const target = Math.max(1, Math.min(next, responsePageCount.value))
  responsePage.value = target
  const query: Record<string, string> = {}
  for (const [key, val] of Object.entries(route.query)) if (typeof val === 'string') query[key] = val
  if (target <= 1) delete query.rpage
  else query.rpage = String(target)
  void router.replace({ query })
}
const responsePageCount = computed(() => Math.max(1, Math.ceil(pingSeries.value.length / responsePageSize)))
const pagedPingSeries = computed(() => {
  const start = (Math.min(responsePage.value, responsePageCount.value) - 1) * responsePageSize
  return pingSeries.value.slice(start, start + responsePageSize)
})
const chartLoading = ref(false), chartError = ref('')
let chartSeq = 0, chartAbort: AbortController | undefined
function cancelChartLoad() { chartSeq++; chartAbort?.abort(); chartAbort = undefined }
async function loadPingSeries() {
  cancelChartLoad()
  const seq = chartSeq, controller = new AbortController(), signal = controller.signal
  chartAbort = controller
  const periodArg = chartPeriod.value
  const latest = () => seq === chartSeq && !signal.aborted && chartPeriod.value === periodArg
  chartLoading.value = true; chartError.value = ''; pingSeries.value = []
  try {
    const result = await $fetch<any>(`/api/v1/monitors/${monitorId.value}/ping-series`, { query: { period: periodArg }, signal })
    if (latest()) pingSeries.value = result?.data || []
    // D9：延遲對比平常（失敗就不顯示，不影響圖表）
    if (latest() && !isScoreMonitor.value) {
      try {
        const data = (await $fetch<any>(`/api/v1/monitors/${monitorId.value}/latency-baseline`, { signal }))?.data ?? null
        latencyBaseline.value = data
        requestPhases.value = data?.phases ?? null
      }
      catch { latencyBaseline.value = null; requestPhases.value = null }
    }
  } catch (e: any) {
    if (latest()) chartError.value = signal.aborted ? '' : (e?.data?.message || t('Unable to load response data'))
  } finally {
    if (latest()) { chartLoading.value = false; chartAbort = undefined }
  }
}
watch(chartPeriod, loadPingSeries)
// 分享連結的 rpage 可能超過實際頁數，載入後收回上限。
watch(responsePageCount, n => { if (responsePage.value > n) responsePage.value = n })
onUnmounted(cancelChartLoad)

const chartPoints = computed(() => {
  const beats = pingSeries.value
  if (!beats.length) return null
  const max = Math.max(1, ...beats.map(beat => Number(beat.ping) || 0))
  const top = 14, bottom = 158
  const xOf = (index: number) => beats.length === 1 ? 400 : (index / (beats.length - 1)) * 800
  const yOf = (value: number) => top + (1 - Math.min(value, max) / max) * (bottom - top)
  const points = beats.map((beat, index) => ({
    x: xOf(index),
    y: yOf(Number(beat.ping)),
    ping: Math.round(Number(beat.ping)),
    down: beat.down > 0,
    label: formatDateTime(beat.time),
  }))
  const line = points.map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ')
  const area = `${line} L800,${bottom} L0,${bottom} Z`
  return {
    points,
    line,
    area,
    startLabel: points[0]?.label || '',
    endLabel: points[points.length - 1]?.label || '',
    max,
  }
})

const importantHeartbeats = computed(() => {
  return heartbeats.value.filter(h => h.important || h.status === 0 || h.status === 3)
})
const eventFilter = ref<HeartbeatEventFilter>('all'), eventQuery = ref('')
function resetEventFilters() { eventFilter.value = 'all'; eventQuery.value = '' }
const filteredHeartbeats = computed(() => filterHeartbeatEvents(importantHeartbeats.value, eventFilter.value, eventQuery.value))
const eventSummary = computed(() => summarizeHeartbeatEvents(importantHeartbeats.value))
watch([eventFilter, eventQuery], () => { currentPage.value = 1 })

const totalPages = computed(() => Math.ceil(filteredHeartbeats.value.length / perPage))

const paginatedHeartbeats = computed(() => {
  const start = (currentPage.value - 1) * perPage
  return filteredHeartbeats.value.slice(start, start + perPage)
})

// Methods
const { format: formatInTimezone } = useDisplayTimezone()
const formatDateTime = (time: string) => formatInTimezone(time)

const getChartHeight = (beat: any) => {
  if (!beat || !beat.ping) return '5%'
  const percentage = Math.min((beat.ping / maxPing.value) * 100, 100)
  return `${Math.max(percentage, 5)}%`
}

const getHeartbeatClass = (beat: any) => {
  if (!beat) return 'bg-gray-700'
  switch (beat.status) {
    case 1: return 'bg-emerald-500'
    case 0: return 'bg-red-500'
    case 3: return 'bg-blue-500'
    default: return 'bg-gray-500'
  }
}

const getStatusBadgeClass = (status: number) => {
  switch (status) {
    case 1: return 'badge-success'
    case 0: return 'badge-danger'
    case 3: return 'badge-info'
    default: return 'bg-gray-600'
  }
}

const getStatusText = (status: number) => {
  switch (status) {
    case 1: return t('UP')
    case 0: return t('DOWN')
    case 3: return t('MAINTENANCE')
    default: return t('UNKNOWN')
  }
}

async function loadPushUrl() {
  if (monitor.value?.type !== 'push' || !canEdit.value) return
  pushUrlLoading.value = true
  pushUrlError.value = ''
  try {
    const result = await $fetch<any>(`/api/v1/monitors/${monitorId.value}/push-url`)
    pushUrl.value = result?.url || ''
  } catch (e: any) {
    pushUrlError.value = e.data?.message || t('Unable to load push URL')
  } finally {
    pushUrlLoading.value = false
  }
}

async function copyPushUrl() {
  if (!pushUrl.value) await loadPushUrl()
  if (!pushUrl.value) return
  try {
    await navigator.clipboard.writeText(pushUrl.value)
    toast.add({ title: t('Push URL copied'), color: 'success' })
  } catch {
    toast.add({ title: t('Copy failed'), description: t('Select the URL and copy it manually.'), color: 'error' })
  }
}

const checkNow = async () => {
  checkingNow.value = true
  try {
    const result = await $fetch<any>(`/api/v1/monitors/${monitorId.value}/check-now`, { method: 'POST' })
    toast.add({ title: result.message === 'Check queued' ? t('Check queued') : (result.message || t('Check queued')), description: result.data?.code, color: 'success' })
  } catch (e: any) {
    toast.add({ title: t('Error'), description: e.data?.message || t('A check is already running for this monitor'), color: 'error' })
  } finally {
    checkingNow.value = false
  }
}

const pauseMonitor = async () => {
  try {
    await $fetch(`/api/v1/monitors/${monitorId.value}/pause`, { method: 'POST' })
    monitor.value.active = false
    toast.add({ title: t('Monitor paused'), color: 'success' })
  } catch (e: any) {
    toast.add({ title: t('Error'), description: e.data?.message || t('Failed to pause'), color: 'error' })
  }
}

const resumeMonitor = async () => {
  try {
    await $fetch(`/api/v1/monitors/${monitorId.value}/resume`, { method: 'POST' })
    monitor.value.active = true
    toast.add({ title: t('Monitor resumed'), color: 'success' })
  } catch (e: any) {
    toast.add({ title: t('Error'), description: e.data?.message || t('Failed to resume'), color: 'error' })
  }
}

const cloneMonitor = async () => {
  cloning.value = true
  try {
    const res = await $fetch<any>(`/api/v1/monitors/${monitorId.value}/clone`, { method: 'POST' })
    toast.add({ title: t('Monitor cloned'), description: t('Redirecting to cloned monitor...'), color: 'success' })
    router.push(`/monitors/${res.data.id}`)
  } catch (e: any) {
    toast.add({ title: t('Error'), description: e.data?.message || t('Failed to clone'), color: 'error' })
  } finally {
    cloning.value = false
  }
}

const confirmDelete = async () => {
  deleting.value = true
  try {
    await $fetch(`/api/v1/monitors/${monitorId.value}`, { method: 'DELETE' })
    toast.add({ title: t('Monitor deleted'), color: 'success' })
    router.push('/dashboard')
  } catch (e: any) {
    toast.add({ title: t('Error'), description: e.data?.message || t('Failed to delete'), color: 'error' })
  } finally {
    deleting.value = false
  }
}
</script>

<style scoped>
/* 圖表期間：分段按鈕 */
.rt-periods { display: inline-flex; border: 1px solid var(--border-color); border-radius: 0.5rem; overflow: hidden; background: var(--bg-tertiary); }
.rt-period { padding: 0.3rem 0.75rem; font-size: 0.75rem; font-weight: 600; color: var(--text-tertiary); font-variant-numeric: tabular-nums; }
.rt-period + .rt-period { border-left: 1px solid var(--border-color); }
.rt-period:hover { color: var(--text-primary); }
.rt-period-active { background: var(--uk-primary); color: var(--uk-on-primary, #fff); }
.rt-period-active:hover { color: var(--uk-on-primary, #fff); }
/* 回應時間分布：小藥丸，跟圖表同一套邊框色 */
.rt-stats > span { padding: 0.15rem 0.6rem; border: 1px solid var(--border-color); border-radius: 999px; background: var(--bg-tertiary); font-variant-numeric: tabular-nums; }
.origin-chip { display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.1rem 0.55rem; border-radius: 999px; border: 1px solid var(--border-color); color: var(--text-secondary); }
.origin-chip.warning { border-color: rgba(245, 159, 11, 0.5); background: rgba(245, 159, 11, 0.1); color: var(--text-primary); }
</style>

<template>
  <div class="page-container">
    <div class="mb-6">
      <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold text-primary">{{ $t('Browser flows') }}</h1>
          <p class="text-secondary mt-1">{{ $t('Synthetic browser checks: ordered steps with visible assertions. No JavaScript is executed.') }}</p>
        </div>
        <NuxtLink to="/dashboard" class="btn btn-secondary shrink-0 whitespace-nowrap">{{ $t('Back to dashboard') }}</NuxtLink>
      </div>
    </div>

    <div class="card card-body mb-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="section-title !mb-0">{{ $t('New flow') }}</h2>
          <button v-if="canEdit" type="button" class="btn btn-secondary" :disabled="busy" @click="recordingOpen = !recordingOpen">
            {{ recordingOpen ? $t('Close recorder') : $t('Record online') }}
          </button>
        </div>
        <label class="flex flex-wrap items-center gap-2 text-sm text-toned">
          <span>{{ $t('Load sample') }}</span>
          <CommonAppNativeSelect v-model="sampleId" class="select-field" :aria-label="$t('Load a sample flow')" @change="applySample">
            <option value="">{{ $t('Choose a template…') }}</option>
            <option v-for="template in templates" :key="template.id" :value="template.id">{{ $t(template.label) }}</option>
          </CommonAppNativeSelect>
        </label>
      </div>
      <p v-if="activeSampleDescription" class="text-xs text-tertiary mt-1">{{ $t(activeSampleDescription) }}</p>

      <div v-if="recordingOpen && canEdit" class="rounded border border-[var(--border-color)] p-3 mt-3">
        <div class="flex flex-wrap items-center gap-2 mb-2">
          <strong class="text-sm">{{ $t('Online recorder') }}</strong>
          <span class="text-xs text-tertiary">{{ $t('Public http(s) targets only · session expires after 5 minutes') }}</span>
        </div>
        <div v-if="!recordSession" class="flex flex-wrap items-end gap-2">
          <label class="flex-1 min-w-64 text-sm text-toned">{{ $t('Target URL') }}
            <input v-model="recordUrl" type="url" maxlength="8192" class="input-field mt-1" :aria-label="$t('Recording target URL')" placeholder="https://example.com" />
          </label>
          <button type="button" class="btn btn-primary" :disabled="recordBusy || !recordUrl" @click="startRecordingSession">{{ $t('Start recording') }}</button>
        </div>
        <template v-else>
          <div class="flex flex-wrap items-center gap-2 mb-2">
            <button v-for="mode in recordModes" :key="mode.value" type="button" class="btn btn-sm"
              :class="recordMode === mode.value ? 'btn-primary' : 'btn-secondary'" @click="recordMode = mode.value">
              {{ $t(mode.label) }}
            </button>
            <input v-if="recordMode === 'fill'" v-model="recordValue" class="input-field w-48 text-sm" :aria-label="$t('Recording fill value')" :placeholder="$t('Text to type')" />
            <input v-if="recordMode === 'assertText'" v-model="recordAssertText" class="input-field w-48 text-sm" :aria-label="$t('Recording expected text')" :placeholder="$t('Expected text')" />
            <button type="button" class="btn btn-secondary btn-sm" :disabled="recordBusy" @click="recordGoto">{{ $t('Go to URL') }}</button>
            <input v-if="recordGotoOpen" v-model="recordGotoUrl" class="input-field w-64 text-sm" :aria-label="$t('Recording navigation URL')" placeholder="https://example.com/next" />
            <span class="text-xs text-tertiary ml-auto">{{ $t('{count} / 20 steps', { count: recordSteps.length }) }}</span>
          </div>
          <p v-if="recordDetail" role="status" class="text-xs text-emerald-400 mb-1">{{ recordDetail }}</p>
          <img v-if="recordScreenshot" :src="`data:image/jpeg;base64,${recordScreenshot}`" class="record-shot" :alt="$t('Recorder live view')" @click="onRecordClick" />
          <ol class="record-steps mt-2">
            <li v-for="(step, index) in recordSteps" :key="index">
              #{{ index + 1 }} · {{ step.action }} <span v-if="step.selector" class="font-mono text-xs">{{ step.selector }}</span>
              <span v-if="step.value" class="text-xs text-secondary">“{{ step.value }}”</span>
            </li>
          </ol>
          <div class="flex flex-wrap gap-2 mt-2">
            <button type="button" class="btn btn-primary" :disabled="recordBusy || recordSteps.length < 2" @click="useRecordedSteps">{{ $t('Use these steps') }}</button>
            <button type="button" class="btn btn-secondary btn-sm" :disabled="recordBusy || recordSteps.length < 2" @click="undoLastRecordedStep">{{ $t('Undo last') }}</button>
            <button type="button" class="btn btn-secondary" :disabled="recordBusy" @click="stopRecordingSession">{{ $t('Stop & discard') }}</button>
          </div>
        </template>
        <p v-if="recordError" role="alert" class="text-sm text-red-400 mt-2">{{ recordError }}</p>
      </div>
      <div class="grid gap-3 md:grid-cols-2">
        <label class="block">
          <span class="text-sm text-toned">{{ $t('Name') }}</span>
          <input v-model="name" type="text" maxlength="200" :aria-label="$t('Flow name')" class="input-field mt-1" :placeholder="$t('Checkout journey')" />
        </label>
        <label class="block">
          <span class="text-sm text-toned">{{ $t('Start URL') }} <span class="text-tertiary">{{ $t('(supports {variable} from workspace environment)', { variable: variableHint }) }}</span></span>
          <input v-model="url" type="url" maxlength="8192" :aria-label="$t('Flow URL')" class="input-field mt-1" placeholder="https://example.com" />
        </label>
        <label class="block">
          <span class="text-sm text-toned">{{ $t('Run interval') }}</span>
          <CommonAppNativeSelect v-model.number="interval" class="select-field mt-1" :aria-label="$t('Flow interval')">
            <option :value="60">{{ $t('Every minute') }}</option>
            <option :value="300">{{ $t('Every 5 minutes') }}</option>
            <option :value="900">{{ $t('Every 15 minutes') }}</option>
            <option :value="3600">{{ $t('Every hour (recommended)') }}</option>
          </CommonAppNativeSelect>
        </label>
      </div>

      <div class="mt-5 flex items-center justify-between flex-wrap gap-2">
        <h3 class="font-semibold text-highlighted">{{ $t('Steps') }} <span class="text-xs text-tertiary font-normal">{{ $t('({count}/20, run in order)', { count: steps.length }) }}</span></h3>
        <button v-if="canEdit" type="button" class="btn btn-secondary" :disabled="steps.length >= 20" @click="addStep">{{ $t('Add step') }}</button>
      </div>
      <div class="space-y-1 mt-2">
        <div v-for="(step, index) in steps" :key="index" class="flow-step">
          <div class="grid gap-2 md:grid-cols-[40px_190px_1fr_1fr_110px_120px] items-center">
            <span class="step-index">#{{ index + 1 }}</span>
            <CommonAppNativeSelect v-model="step.action" class="select-field" :aria-label="$t('Step {n} action', { n: index + 1 })" :title="step.action">
              <option v-for="action in actions" :key="action" :value="action">{{ actionLabel(action) }}</option>
            </CommonAppNativeSelect>
            <input v-model="step.selector" type="text" maxlength="512" class="input-field" :class="{ 'input-invalid': !!stepIssue(index) && usesSelector(step.action) }"
              :aria-label="$t('Step {n} selector', { n: index + 1 })" :placeholder="step.action === 'goto' ? $t('(uses start URL)') : $t('CSS selector')" :disabled="!usesSelector(step.action)" />
            <input v-model="step.value" type="text" maxlength="4096" class="input-field" :class="{ 'input-invalid': !!stepIssue(index) && usesValue(step.action) }"
              :aria-label="$t('Step {n} value', { n: index + 1 })" :placeholder="valuePlaceholder(step.action)" :disabled="!usesValue(step.action)" />
            <input v-model.number="step.timeoutMs" type="number" min="0" max="30000" class="input-field" :aria-label="$t('Step {n} timeout', { n: index + 1 })" :placeholder="$t('default')" />
            <div v-if="canEdit" class="flex items-center gap-1">
              <button type="button" class="action-btn" :aria-label="$t('Move step {n} up', { n: index + 1 })" :disabled="index === 0" @click="moveStep(index, -1)">↑</button>
              <button type="button" class="action-btn" :aria-label="$t('Move step {n} down', { n: index + 1 })" :disabled="index === steps.length - 1" @click="moveStep(index, 1)">↓</button>
              <button type="button" class="action-btn" :aria-label="$t('Duplicate step {n}', { n: index + 1 })" :disabled="steps.length >= 20" @click="duplicateStep(index)">⧉</button>
              <button type="button" class="action-btn" :aria-label="$t('Remove step {n}', { n: index + 1 })" @click="removeStep(index)">&times;</button>
            </div>
          </div>
          <details v-if="usesFallbacks(step.action)" class="fallback-selectors" :open="!!(step.fallbackSelectors || '').trim()" data-testid="step-fallbacks">
            <summary class="text-xs text-secondary cursor-pointer">{{ $t('Fallback selectors ({count})', { count: parseFallbackSelectors(step.fallbackSelectors).length }) }}</summary>
            <textarea v-model="step.fallbackSelectors" rows="2" maxlength="1600" class="input-field mt-1 font-mono text-xs"
              :aria-label="$t('Step {n} fallback selectors', { n: index + 1 })" :placeholder="$t('One per line (up to 3), tried in order when the selector finds nothing')" :disabled="!canEdit" />
          </details>
          <p v-if="stepIssue(index)" class="step-error" role="alert">{{ localizeStepIssue(stepIssue(index)!) }}</p>
        </div>
      </div>
      <p v-if="stepIssueCount" class="text-sm text-red-400 mt-3">{{ $t('{count} step(s) need attention before saving.', { count: stepIssueCount }) }}</p>
      <p class="text-xs text-tertiary mt-2">{{ $t('flowVariablesHint', { hint: baseUrlHint }) }}</p>
      <p v-if="formError" role="alert" class="text-sm text-red-400 mt-3">{{ formError }}</p>
      <p v-if="formNotice" class="text-sm text-emerald-400 mt-3">{{ formNotice }}</p>
      <div v-if="canEdit" class="flex flex-wrap gap-2 mt-4">
        <button type="button" class="btn btn-secondary" :disabled="busy || !url" title="Ctrl/Cmd + Enter" @click="testDraft">{{ $t('Test draft') }} <span class="text-xs opacity-70 ml-1">⌘/Ctrl + Enter</span></button>
        <button type="button" class="btn btn-primary" :disabled="busy || !url || !name || !steps.length || !!stepIssueCount" @click="saveFlow">{{ $t('Save flow') }}</button>
      </div>

      <div v-if="trial" class="mt-5 border-t border-divider pt-4">
        <div class="flow-summary flex flex-wrap items-center gap-3">
          <span class="badge" :class="trial.status === 1 ? 'badge-success' : 'badge-danger'">{{ trial.status === 1 ? $t('PASS') : $t('FAIL') }}</span>
          <div>
            <p class="font-medium">{{ flowCode(trial.code) }}</p>
            <p class="text-xs text-tertiary">{{ trial.code }} · {{ trial.ping }} ms · {{ $t('{count} steps', { count: (trial.flowSteps || []).length }) }}</p>
          </div>
          <p v-if="trial.detail || trial.msg" class="text-sm text-toned truncate ml-auto" :title="flowCode(trial.detail || trial.msg)">
            {{ flowCode(trial.detail || trial.msg) }}
          </p>
        </div>
        <p v-if="!(trial.flowSteps || []).length" class="text-sm text-secondary mt-3">{{ $t('No step details were returned for this run.') }}</p>
        <ol v-else class="flow-timeline mt-3">
          <li v-for="step in trial.flowSteps || []" :key="step.index">
            <span class="flow-dot" :class="step.status" aria-hidden="true"></span>
            <span class="text-tertiary w-8">#{{ step.index }}</span>
            <span class="font-medium">{{ actionLabel(step.action) }}</span>
            <span class="badge" :class="step.status === 'pass' ? 'badge-success' : 'badge-danger'">{{ statusText(step.status) }}</span>
            <span class="text-toned">{{ step.elapsedMs }} ms</span>
            <span v-if="step.detail" class="flow-reason">{{ flowCode(step.detail) }}</span>
          </li>
        </ol>
      </div>
    </div>

    <div class="card card-body mb-6" data-testid="flow-import">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="section-title !mb-0">{{ $t('Import flow') }}</h2>
        <div class="flex gap-1" role="group" :aria-label="$t('Import format')">
          <button type="button" class="btn btn-sm" :class="importMode === 'json' ? 'btn-primary' : 'btn-secondary'" :aria-pressed="importMode === 'json'" @click="importMode = 'json'">{{ $t('Flow JSON') }}</button>
          <button type="button" class="btn btn-sm" :class="importMode === 'codegen' ? 'btn-primary' : 'btn-secondary'" :aria-pressed="importMode === 'codegen'" data-testid="import-mode-codegen" @click="importMode = 'codegen'">{{ $t('Playwright script') }}</button>
        </div>
      </div>
      <template v-if="importMode === 'json'">
        <p class="text-sm text-secondary mt-1">{{ $t('flowImportHint') }}</p>
        <textarea v-model="importJson" rows="5" maxlength="200000" :aria-label="$t('Flow JSON')"
          placeholder='{"name":"Checkout","url":"https://example.com","body":{...}}'
          class="input-field mt-2 font-mono text-sm"></textarea>
        <div class="flex flex-wrap gap-2 mt-3">
          <button type="button" class="btn btn-secondary" :disabled="!importJson.trim()" @click="importFlow">{{ $t('Import as draft') }}</button>
        </div>
      </template>
      <template v-else>
        <p class="text-sm text-secondary mt-1">{{ $t('codegenImportHint') }}</p>
        <textarea v-model="importScript" rows="10" maxlength="200000" :aria-label="$t('Playwright script')" data-testid="codegen-script"
          placeholder="await page.goto('https://example.com/');&#10;await page.getByRole('link', { name: 'Sign in' }).click();"
          class="input-field mt-2 font-mono text-sm"></textarea>
        <div class="flex flex-wrap gap-2 mt-3">
          <button type="button" class="btn btn-secondary" :disabled="!importScript.trim() || !canEdit" data-testid="codegen-convert" @click="importCodegen">{{ $t('Convert to steps') }}</button>
        </div>
        <div v-if="codegenReport" class="mt-3 text-sm" data-testid="codegen-report" role="status">
          <p>{{ $t('Converted {count} steps.', { count: codegenReport.steps.length }) }}
            <span v-if="codegenReport.truncated" class="text-amber-500">{{ $t('{count} more steps were left out (20-step limit).', { count: codegenReport.truncated }) }}</span>
          </p>
          <template v-if="codegenReport.skipped.length">
            <p class="mt-2 font-medium text-amber-500">{{ $t('Skipped lines ({count})', { count: codegenReport.skipped.length }) }}</p>
            <ul class="mt-1 space-y-1">
              <li v-for="item in codegenReport.skipped" :key="item.line" class="text-xs" data-testid="codegen-skipped">
                <span class="text-tertiary">{{ $t('Line {n}', { n: item.line }) }}</span>
                <code class="mx-1 break-all">{{ item.code }}</code>
                <span class="text-secondary">— {{ item.reason }}</span>
              </li>
            </ul>
          </template>
        </div>
      </template>
    </div>

    <div class="card card-body">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="section-title">{{ $t('Saved flows ({count})', { count: flows.length }) }}</h2>
        <input v-model="search" type="search" class="input-field w-56" :aria-label="$t('Search saved flows')" :placeholder="$t('Search name or #id')" />
      </div>
      <p v-if="loading" class="text-secondary py-4">{{ $t('Loading flows…') }}</p>
      <p v-else-if="!flows.length" class="text-secondary py-4">{{ $t('No browser-flow monitors yet. Create one above or load a sample to get started.') }}</p>
      <p v-else-if="!filteredFlows.length" class="text-secondary py-4">{{ $t('No flows match “{query}”.', { query: search }) }}</p>
      <div v-else>
        <div v-for="flow in filteredFlows" :key="flow.id" class="border-b border-divider py-3 last:border-0">
          <div class="flex flex-wrap items-center gap-3">
            <NuxtLink :to="`/monitors/${flow.id}`" class="link font-medium">{{ flow.name }}</NuxtLink>
            <span class="badge" :class="flowBadge(flow).class">{{ $t(flowBadge(flow).label) }}</span>
            <span class="text-xs text-tertiary">#{{ flow.id }} · {{ flow.active ? (flow.scheduleSupported ? $t('scheduled') : $t('unsupported')) : $t('paused') }}</span>
            <template v-if="canEdit">
              <CommonAppNativeSelect
                :key="`${flow.id}-${flowReloadToken}`"
                :model-value="flowScheduleValue(flow)"
                class="input-field w-auto text-xs"
                :aria-label="$t('Schedule for {name}', { name: flow.name })"
                :disabled="scheduleSavingId === flow.id"
                @change="changeFlowSchedule(flow, $event)"
              >
                <option :value="0">{{ $t('Off (manual only)') }}</option>
                <option :value="300">{{ $t('Every 5 minutes') }}</option>
                <option :value="900">{{ $t('Every 15 minutes') }}</option>
                <option :value="3600">{{ $t('Every hour') }}</option>
                <option v-if="flowHasCurrentInterval(flow)" :value="flow.interval">{{ $t('Current (every {seconds}s)', { seconds: flow.interval }) }}</option>
              </CommonAppNativeSelect>
              <span v-if="scheduleSavingId === flow.id" class="text-xs text-tertiary">{{ $t('Saving…') }}</span>
            </template>
            <span v-else class="text-xs text-tertiary">{{ flow.active ? $t('every {seconds}s', { seconds: flow.interval }) : $t('Off (manual only)') }}</span>
            <span v-if="lastRun(flow)" class="text-xs text-tertiary">{{ $t('Last run {time} · {ping} ms', { time: formatRunTime(lastRun(flow)!.time), ping: lastRun(flow)!.ping }) }}</span>
            <div class="ml-auto flex flex-wrap gap-2">
              <button type="button" class="btn btn-secondary" :disabled="resultsLoading === flow.id" @click="toggleResults(flow.id)">
                {{ resultsLoading === flow.id ? $t('Loading…') : expandedFlowId === flow.id ? $t('Hide results') : $t('Results') }}
              </button>
              <template v-if="canEdit">
                <button type="button" class="btn btn-secondary" :disabled="busy" @click="testSaved(flow.id)">{{ $t('Test now') }}</button>
                <button type="button" class="btn btn-secondary" :disabled="busy" @click="duplicateFlow(flow)">{{ $t('Duplicate') }}</button>
                <button type="button" class="btn btn-secondary" @click="exportFlow(flow)">{{ $t('Export JSON') }}</button>
                <button type="button" class="btn btn-secondary" @click="removeFlow(flow.id)">{{ $t('Delete') }}</button>
              </template>
            </div>
          </div>

          <div v-if="expandedFlowId === flow.id" class="flow-results mt-3">
            <p v-if="resultsLoading === flow.id" class="text-sm text-secondary">{{ $t('Loading step traces…') }}</p>
            <p v-else-if="resultsError" role="alert" class="text-sm text-red-400">{{ resultsError }}</p>
            <p v-else-if="!flowEvidence.length" class="text-sm text-secondary">
              {{ $t('No step traces yet. Scheduled runs record evidence after they finish (viewers cannot read flow evidence).') }}
            </p>
            <template v-else>
              <div class="flex flex-wrap items-center gap-2 mb-3">
                <button type="button" class="btn btn-secondary" :disabled="flowEvidence.length < 2" @click="toggleCompare">
                  {{ compareTraces ? $t('Hide comparison') : $t('Compare traces') }}
                </button>
                <button type="button" class="btn btn-secondary" @click="copyFlowSummary(flow)">{{ $t('Copy summary') }}</button>
                <span class="text-xs text-tertiary">
                  {{ $t('{total} traces · {pass} pass · {fail} fail', { total: flowEvidence.length, pass: flowEvidence.filter(item => item.status === 1).length, fail: flowEvidence.filter(item => item.status !== 1).length }) }}
                </span>
                <span v-if="copiedFlowId === flow.id" role="status" class="text-xs text-emerald-400">{{ $t('Copied') }}</span>
                <span v-if="flowEvidence.length < 2" class="text-xs text-tertiary">{{ $t('Need at least two traces to compare.') }}</span>
              </div>
              <div v-if="compareTraces" class="trace-compare">
                <div class="flex flex-wrap items-center gap-3 mb-2">
                  <label class="text-sm text-toned">{{ $t('Older') }}
                    <CommonAppNativeSelect v-model="compareA" :aria-label="$t('Older trace')" class="input-field w-auto text-sm">
                      <option v-for="artifact in flowEvidence" :key="artifact.id" :value="artifact.id">
                        {{ formatRunTime(artifact.checkedAt) }} · {{ artifact.status === 1 ? $t('PASS') : $t('FAIL') }}
                      </option>
                    </CommonAppNativeSelect>
                  </label>
                  <label class="text-sm text-toned">{{ $t('Newer') }}
                    <CommonAppNativeSelect v-model="compareB" :aria-label="$t('Newer trace')" class="input-field w-auto text-sm">
                      <option v-for="artifact in flowEvidence" :key="artifact.id" :value="artifact.id">
                        {{ formatRunTime(artifact.checkedAt) }} · {{ artifact.status === 1 ? $t('PASS') : $t('FAIL') }}
                      </option>
                    </CommonAppNativeSelect>
                  </label>
                  <span class="text-xs text-tertiary">{{ $t('Showing status changes and step timing deltas ≥ 5 ms.') }}</span>
                </div>
                <p v-if="compareA === compareB" class="text-sm text-secondary">{{ $t('Pick two different traces.') }}</p>
                <template v-else>
                  <p class="text-sm mb-2">
                    {{ $t('Overall:') }}
                    <span class="badge" :class="selectedTraceA?.status === 1 ? 'badge-success' : 'badge-danger'">{{ selectedTraceA?.status === 1 ? $t('PASS') : $t('FAIL') }}</span>
                    →
                    <span class="badge" :class="selectedTraceB?.status === 1 ? 'badge-success' : 'badge-danger'">{{ selectedTraceB?.status === 1 ? $t('PASS') : $t('FAIL') }}</span>
                    <span v-if="traceRegressions" class="text-red-400 ml-2">{{ $t('{count} regression(s)', { count: traceRegressions }) }}</span>
                    <span v-if="traceFixes" class="text-emerald-400 ml-2">{{ $t('{count} fixed', { count: traceFixes }) }}</span>
                  </p>
                  <p v-if="!traceDiff.length" class="text-sm text-emerald-400">{{ $t('No meaningful step changes between these traces.') }}</p>
                  <table v-else class="table">
                    <thead><tr><th>#</th><th>{{ $t('Step') }}</th><th>{{ $t('Older') }}</th><th>{{ $t('Newer') }}</th><th>Δ ms</th><th>{{ $t('Change') }}</th></tr></thead>
                    <tbody>
                      <tr v-for="row in traceDiff" :key="row.index">
                        <td>{{ row.index }}</td>
                        <td>{{ actionLabel(row.action) }}</td>
                        <td>{{ row.a }}</td>
                        <td>{{ row.b }}</td>
                        <td>{{ row.delta > 0 ? '+' : '' }}{{ row.delta }}</td>
                        <td>
                          <span v-if="row.change === 'regression'" class="text-red-400">{{ $t('Regression') }}</span>
                          <span v-else-if="row.change === 'fixed'" class="text-emerald-400">{{ $t('Fixed') }}</span>
                          <span v-else-if="row.change === 'changed'" class="text-amber-500">{{ $t('Changed') }}</span>
                          <span v-else class="text-tertiary">{{ $t('Slower/faster') }}</span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </template>
              </div>
              <div v-for="artifact in flowEvidence" :key="artifact.id" class="flow-evidence">
                <div class="flow-summary flex flex-wrap items-center gap-3">
                  <span class="badge" :class="artifact.status === 1 ? 'badge-success' : 'badge-danger'">{{ artifact.status === 1 ? $t('PASS') : $t('FAIL') }}</span>
                  <div>
                    <p class="font-medium">{{ flowCode(artifact.metrics?.code) }}</p>
                    <p class="text-xs text-tertiary">
                      {{ evidenceLabel(artifact.viewportLabel) }} · {{ formatRunTime(artifact.checkedAt) }} ·
                      {{ $t('{ms} ms across {count} steps', { ms: totalStepMs(artifact), count: (artifact.metrics?.flowSteps || []).length }) }}
                    </p>
                  </div>
                  <span v-if="artifact.metrics?.configVersion" class="text-xs text-tertiary ml-auto">{{ $t('config v{version}', { version: artifact.metrics.configVersion }) }}</span>
                </div>
                <p v-if="!(artifact.metrics?.flowSteps || []).length" class="text-sm text-secondary mt-2">{{ $t('No per-step data in this trace.') }}</p>
                <ol v-else class="flow-timeline mt-2">
                  <li v-for="step in artifact.metrics!.flowSteps" :key="step.index">
                    <span class="flow-dot" :class="step.status" aria-hidden="true"></span>
                    <span class="text-tertiary w-8">#{{ step.index }}</span>
                    <span class="font-medium">{{ actionLabel(step.action) }}</span>
                    <span class="badge" :class="step.status === 'pass' ? 'badge-success' : step.status === 'fail' ? 'badge-danger' : ''">{{ statusText(step.status) }}</span>
                    <span class="text-toned">{{ step.elapsedMs }} ms</span>
                    <span v-if="step.detail" class="flow-reason">{{ flowCode(step.detail) }}</span>
                  </li>
                </ol>
                <figure v-if="artifact.currentImage" class="mt-3">
                  <figcaption class="text-xs text-secondary mb-1">{{ $t('Screenshot captured at failure') }}</figcaption>
                  <img :src="`data:image/png;base64,${artifact.currentImage}`" class="flow-shot" :alt="$t('Flow failure screenshot')" />
                </figure>
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useWorkspace } from '../../composables/useWorkspace'
import { convertPlaywrightCodegen, type CodegenResult } from '#shared/playwright-codegen'
import {
  buildBrowserFlowPayload, BROWSER_FLOW_ACTIONS, BROWSER_FLOW_TEMPLATES,
  getBrowserFlowTemplate, validateBrowserFlowStep, describeFlowCode,
  usesValue, usesSelector, usesFallbacks, parseFallbackSelectors, type BrowserFlowEditorStep,
} from '../../utils/browser-flow-editor'

definePageMeta({ middleware: ['auth'] })

type FlowStep = BrowserFlowEditorStep
interface FlowStepTrace { index: number; action: string; status: string; elapsedMs: number; detail?: string }
interface TrialResult {
  status: number
  code: string
  msg: string
  detail?: string
  ping: number
  flowSteps?: FlowStepTrace[]
}
interface FlowHeartbeat { status: number; time: string; ping: number; checkCode?: string; msg?: string }
interface FlowRow {
  id: number
  name: string
  viewStatus: string
  scheduleSupported: boolean
  active: boolean
  interval: number
  heartbeats?: FlowHeartbeat[]
}
interface FlowArtifact {
  id: string
  viewportLabel: string
  checkedAt: string
  status: number
  currentImage?: string | null
  metrics?: { code?: string; flowSteps?: FlowStepTrace[]; url?: string; configVersion?: number }
}

const ACTION_LABELS: Record<string, string> = {
  goto: 'Go to URL', click: 'Click element', fill: 'Fill input', selectOption: 'Select option',
  check: 'Check checkbox', uncheck: 'Uncheck checkbox', waitFor: 'Wait for element',
  assertVisible: 'Assert visible', assertText: 'Assert text', assertValue: 'Assert input value',
  assertChecked: 'Assert checked', assertCount: 'Assert element count', assertUrl: 'Assert URL',
  assertTitle: 'Assert page title', assertHidden: 'Assert hidden', press: 'Press key',
  waitForTimeout: 'Wait (ms)',
}
function actionLabel(action: string): string { return ACTION_LABELS[action] ? t(ACTION_LABELS[action]) : action }
function statusText(status: string): string {
  return status === 'pass' ? t('PASS') : status === 'fail' ? t('FAIL') : status === 'skip' ? t('SKIP') : status
}
// describeFlowCode / 步驟驗證訊息來自純函式（英文），在顯示層翻譯。
function flowCode(code?: string | null): string {
  if (code && /^HTTP_\d{3}$/.test(code)) return t('Page returned HTTP {code}', { code: code.slice(5) })
  if (code && /^COUNT_MISMATCH:/.test(code)) return t('Element count was {count}, not the expected value', { count: code.split(':')[1] })
  const text = describeFlowCode(code)
  return text === code ? text : t(text)
}
function localizeStepIssue(message: string): string {
  const match = /^Step (\d+): (.*)$/.exec(message)
  if (!match) return message
  const n = match[1]
  const rest = match[2]!
  const known: Record<string, string> = {
    'unsupported action': t('unsupported action'),
    'selector is required': t('selector is required'),
    'selector too long': t('selector too long'),
    'value is required': t('value is required'),
    'value too long': t('value too long'),
    'count must be a non-negative integer': t('count must be a non-negative integer'),
    'wait must be 0–30000 ms': t('wait must be 0–30000 ms'),
    'key too long': t('key too long'),
    'timeout must be 1–30000 ms': t('timeout must be 1–30000 ms'),
    'at most 3 fallback selectors': t('at most 3 fallback selectors'),
    'fallback selector too long': t('fallback selector too long'),
    'fallback selectors must differ from each other and from the selector': t('fallback selectors must differ from each other and from the selector'),
  }
  if (known[rest]) return t('Step {n}: {message}', { n, message: known[rest] })
  const url = /^(\w+) URL (is required|must be http\/https|must not contain credentials|invalid)$/.exec(rest)
  if (url) {
    const problems: Record<string, string> = {
      'is required': t('is required'), 'must be http/https': t('must be http/https'),
      'must not contain credentials': t('must not contain credentials'), invalid: t('invalid'),
    }
    return t('Step {n}: {action} URL {problem}', { n, action: url[1], problem: problems[url[2]!] })
  }
  return message
}

const { t } = (useI18n as any)()
const { canEdit } = useWorkspace()
const toast = useToast()
const variableHint = '{{' + 'variable' + '}}'
const baseUrlHint = '{{' + 'baseUrl' + '}}'
const actions = BROWSER_FLOW_ACTIONS
const templates = BROWSER_FLOW_TEMPLATES
const name = ref('')
const url = ref('')
const interval = ref(3600)
const steps = ref<FlowStep[]>([
  { action: 'goto', selector: '', value: '', timeoutMs: null },
  { action: 'assertVisible', selector: 'h1', value: '', timeoutMs: null },
])
const busy = ref(false)
const loading = ref(false)
const formError = ref('')
const formNotice = ref('')
const sampleId = ref('')

const recordingOpen = ref(false)
const recordUrl = ref('')
const recordSession = ref('')
const recordScreenshot = ref('')
const recordSteps = ref<Array<{ action: string; selector?: string; value?: string; fallbackSelectors?: string[] }>>([])
// 'assertText' 只是前端模式判別；送到後端仍用 type:'assert' + value，由 recorder 決定產生 assertText 或 assertVisible。
const recordMode = ref<'click' | 'fill' | 'assert' | 'assertText'>('click')
const recordModes = [
  { value: 'click', label: 'Click' }, { value: 'fill', label: 'Fill' },
  { value: 'assert', label: 'Assert visible' }, { value: 'assertText', label: 'Assert text' },
] as const
const recordValue = ref('')
const recordAssertText = ref('')
const recordGotoOpen = ref(false)
const recordGotoUrl = ref('')
const recordBusy = ref(false)
const recordError = ref('')
const recordDetail = ref('')

async function startRecordingSession(): Promise<void> {
  if (!recordUrl.value || recordBusy.value) return
  recordBusy.value = true
  recordError.value = ''
  try {
    const response = await $fetch<{ data: { sessionId: string; screenshot: string; steps: typeof recordSteps.value } }>(
      '/api/v1/browser-flows/record', { method: 'POST', body: { url: recordUrl.value } })
    recordSession.value = response.data.sessionId
    recordScreenshot.value = response.data.screenshot
    recordSteps.value = response.data.steps
    recordDetail.value = t('Recording started — click the image to add steps.')
  } catch (error: any) {
    recordError.value = error?.data?.message || error?.message || t('Could not start recording.')
  } finally { recordBusy.value = false }
}

async function sendRecordAction(body: Record<string, unknown>): Promise<void> {
  if (!recordSession.value || recordBusy.value) return
  recordBusy.value = true
  recordError.value = ''
  try {
    const response = await $fetch<{ data: { screenshot: string; steps: typeof recordSteps.value; detail: string } }>(
      `/api/v1/browser-flows/record/${encodeURIComponent(recordSession.value)}/action`, { method: 'POST', body })
    recordScreenshot.value = response.data.screenshot
    recordSteps.value = response.data.steps
    recordDetail.value = response.data.detail
  } catch (error: any) {
    recordError.value = error?.data?.message || error?.message || t('Action failed.')
  } finally { recordBusy.value = false }
}

function onRecordClick(event: MouseEvent): void {
  if (recordMode.value === 'assertText' && !recordAssertText.value.trim()) {
    recordError.value = t('Enter expected text before recording an Assert text step.')
    return
  }
  const image = event.currentTarget as HTMLImageElement
  const rect = image.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  const x = Math.round((event.clientX - rect.left) * 1280 / rect.width)
  const y = Math.round((event.clientY - rect.top) * 800 / rect.height)
  const type = recordMode.value === 'assertText' ? 'assert' : recordMode.value
  const value = recordMode.value === 'fill' ? recordValue.value
    : recordMode.value === 'assertText' ? recordAssertText.value
    : undefined
  void sendRecordAction({ type, x, y, ...(value === undefined ? {} : { value }) })
}

async function recordGoto(): Promise<void> {
  if (!recordGotoUrl.value) { recordGotoOpen.value = true; return }
  await sendRecordAction({ type: 'goto', url: recordGotoUrl.value })
  recordGotoOpen.value = false
  recordGotoUrl.value = ''
}

function resetRecorder(): void {
  recordSession.value = ''
  recordScreenshot.value = ''
  recordSteps.value = []
  recordDetail.value = ''
  recordError.value = ''
  recordAssertText.value = ''
  recordGotoOpen.value = false
}

async function stopRecordingSession(): Promise<void> {
  if (!recordSession.value || recordBusy.value) return
  recordBusy.value = true
  try {
    await $fetch(`/api/v1/browser-flows/record/${encodeURIComponent(recordSession.value)}/stop`, { method: 'POST' })
    recordingOpen.value = false
    resetRecorder()
  } catch (error: any) {
    recordError.value = error?.data?.message || t('Could not stop recording.')
  } finally { recordBusy.value = false }
}

async function undoLastRecordedStep(): Promise<void> {
  if (!recordSession.value || recordBusy.value || recordSteps.value.length < 2) return
  recordBusy.value = true
  recordError.value = ''
  try {
    const response = await $fetch<{ data: { steps: typeof recordSteps.value } }>(
      `/api/v1/browser-flows/record/${encodeURIComponent(recordSession.value)}/undo`, { method: 'POST' })
    recordSteps.value = response.data.steps
    recordDetail.value = t('Removed last step.')
  } catch (error: any) {
    recordError.value = error?.data?.message || error?.message || t('Undo failed.')
  } finally { recordBusy.value = false }
}

function useRecordedSteps(): void {
  if (recordSteps.value.length < 2) return
  const sessionId = recordSession.value
  steps.value = recordSteps.value.map(step => ({
    action: step.action as FlowStep['action'],
    selector: step.selector || '',
    value: step.value || '',
    timeoutMs: null,
    // 錄製時一併記下的其他定位方式（id、文字…），主要 selector 失效時備援
    fallbackSelectors: (step.fallbackSelectors || []).join('\n'),
  }))
  url.value = recordUrl.value
  recordingOpen.value = false
  resetRecorder()
  // 釋放 server 端錄製 session，避免留到 TTL 自動過期；不阻塞 UI。
  if (sessionId) {
    void $fetch(`/api/v1/browser-flows/record/${encodeURIComponent(sessionId)}/stop`, { method: 'POST' }).catch(() => {})
  }
  formError.value = ''
  formNotice.value = t('Loaded recorded steps — review selectors before saving.')
}
const trial = ref<TrialResult | null>(null)
const flows = ref<FlowRow[]>([])
const importJson = ref('')
const search = ref('')
const expandedFlowId = ref<number | null>(null)
const resultsByFlow = ref<Record<number, FlowArtifact[]>>({})
const resultsLoading = ref<number | null>(null)
const resultsError = ref('')

const STANDARD_FLOW_INTERVALS: number[] = [0, 300, 900, 3600]
const scheduleSavingId = ref<number | null>(null)
// Bumping this on every load remounts the native selects so a failed PUT cannot
// leave them showing an option the server never accepted.
const flowReloadToken = ref(0)
function flowScheduleValue(flow: FlowRow): number {
  return flow.active ? Number(flow.interval) : 0
}
function flowHasCurrentInterval(flow: FlowRow): boolean {
  return flow.active && !STANDARD_FLOW_INTERVALS.includes(Number(flow.interval))
}

const stepIssues = computed(() => steps.value.map((step, index) => validateBrowserFlowStep(step, index)))
const stepIssueCount = computed(() => stepIssues.value.filter(Boolean).length)
const activeSampleDescription = computed(() => templates.find(template => template.id === sampleId.value)?.description || '')
const filteredFlows = computed(() => {
  const term = search.value.trim().toLowerCase()
  if (!term) return flows.value
  return flows.value.filter(flow => flow.name.toLowerCase().includes(term) || String(flow.id).includes(term) || flow.viewStatus.toLowerCase().includes(term))
})
const flowEvidence = computed<FlowArtifact[]>(() => {
  const id = expandedFlowId.value
  if (id === null) return []
  return [...(resultsByFlow.value[id] || [])].sort((a, b) => String(b.checkedAt).localeCompare(String(a.checkedAt)))
})

watch([name, url, steps], () => { formError.value = '' }, { deep: true })

function stepIssue(index: number): string | null { return stepIssues.value[index] || null }
function valuePlaceholder(action: string): string {
  if (action === 'fill') return t('text to type')
  if (action === 'selectOption') return t('option value')
  if (action === 'assertText') return t('expected text')
  if (action === 'assertValue') return t('expected value')
  if (action === 'assertCount') return t('expected element count')
  if (action === 'goto') return t('optional URL override')
  if (action === 'assertUrl') return t('expected URL fragment')
  if (action === 'assertTitle') return t('expected title fragment')
  if (action === 'press') return t('key, e.g. Enter')
  if (action === 'waitForTimeout') return t('ms (0–30000)')
  return '—'
}
function applySample(): void {
  const sample = getBrowserFlowTemplate(sampleId.value)
  if (!sample) return
  name.value = sample.name
  url.value = sample.url
  interval.value = 3600
  steps.value = sample.steps
  trial.value = null
  formError.value = ''
  formNotice.value = t('Loaded “{name}” — adjust selectors and values for your app.', { name: t(templates.find(tpl => tpl.id === sampleId.value)?.label || '') })
}
function addStep(): void {
  if (steps.value.length >= 20) return
  steps.value.push({ action: 'assertVisible', selector: '', value: '', timeoutMs: null })
}
function removeStep(index: number): void {
  steps.value.splice(index, 1)
  trial.value = null
}
function duplicateStep(index: number): void {
  if (steps.value.length >= 20) return
  const copy = [...steps.value]
  copy.splice(index + 1, 0, { ...copy[index]! })
  steps.value = copy
  trial.value = null
}
function payload(): Record<string, unknown> | null {
  try {
    return buildBrowserFlowPayload({
      name: name.value, url: url.value, steps: steps.value, interval: interval.value,
    })
  } catch (error: any) {
    formError.value = error?.message || t('Invalid browser flow')
    return null
  }
}
async function runTrial(body: Record<string, unknown>): Promise<void> {
  busy.value = true
  formError.value = ''
  trial.value = null
  try {
    const result = await $fetch<{ ok: boolean; data: TrialResult }>('/api/v1/monitors/test', { method: 'POST', body })
    trial.value = result.data
  } catch (error: any) {
    formError.value = error?.data?.message || error?.message || t('Flow test failed.')
  } finally {
    busy.value = false
  }
}
function testDraft(): void {
  const body = payload()
  if (!body) return
  void runTrial(body)
}
async function saveFlow(): Promise<void> {
  const body = payload()
  if (!body) return
  busy.value = true
  formError.value = ''
  formNotice.value = ''
  try {
    await $fetch('/api/v1/monitors', { method: 'POST', body })
    toast.add({ title: t('Browser flow saved'), color: 'success' })
    await load()
  } catch (error: any) {
    formError.value = error?.data?.message || error?.message || t('Could not save flow.')
  } finally {
    busy.value = false
  }
}
function onTrialShortcut(event: KeyboardEvent): void {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && url.value) {
    event.preventDefault()
    testDraft()
  }
}
onMounted(() => window.addEventListener('keydown', onTrialShortcut))
onUnmounted(() => window.removeEventListener('keydown', onTrialShortcut))

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await $fetch<{ ok: boolean; data: FlowRow[] }>('/api/v1/monitors?type=browser-flow&limit=50')
    flows.value = result.data || []
  } catch { flows.value = [] }
  finally { loading.value = false; flowReloadToken.value++ }
}
async function changeFlowSchedule(flow: FlowRow, event: Event): Promise<void> {
  const interval = Number((event.target as HTMLSelectElement).value)
  if (scheduleSavingId.value !== null || !Number.isFinite(interval) || interval === flowScheduleValue(flow)) return
  scheduleSavingId.value = flow.id
  formError.value = ''
  // Off is expressed by active=false only; the backend rejects interval=0.
  const body: Record<string, unknown> = interval === 0 ? { active: false } : { active: true, interval }
  try {
    await $fetch(`/api/v1/monitors/${flow.id}`, { method: 'PUT', body })
    toast.add({ title: interval === 0 ? t('Flow paused') : t('Flow schedule updated'), color: 'success' })
  } catch (error: any) {
    formError.value = error?.data?.message || error?.message || t('Could not update flow schedule.')
  } finally {
    scheduleSavingId.value = null
    await load()
  }
}
async function testSaved(id: number): Promise<void> {
  try {
    const detail = await $fetch<{ ok: boolean; data: Record<string, any> }>(`/api/v1/monitors/${id}`)
    let startUrl = ''
    try { startUrl = JSON.parse(detail.data.body || '{}').startUrl || '' } catch { startUrl = '' }
    await runTrial({ ...detail.data, ...(startUrl ? { url: startUrl } : {}) } as Record<string, unknown>)
  } catch (error: any) {
    formError.value = error?.data?.message || error?.message || t('Could not load flow.')
  }
}
async function removeFlow(id: number): Promise<void> {
  try {
    await $fetch(`/api/v1/monitors/${id}`, { method: 'DELETE' })
    if (expandedFlowId.value === id) expandedFlowId.value = null
    await load()
    toast.add({ title: t('Flow deleted'), color: 'success' })
  } catch (error: any) {
    formError.value = error?.data?.message || error?.message || t('Could not delete flow.')
  }
}
function moveStep(index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= steps.value.length) return
  const copy = [...steps.value]
  const [moved] = copy.splice(index, 1)
  copy.splice(target, 0, moved!)
  steps.value = copy
}
function lastRun(flow: FlowRow): FlowHeartbeat | null {
  return flow.heartbeats?.[0] || null
}
function flowBadge(flow: FlowRow): { label: string; class: string } {
  const heartbeat = lastRun(flow)
  if (heartbeat && heartbeat.status === 0) return { label: 'Down', class: 'badge-danger' }
  if (flow.viewStatus === 'up' || (heartbeat && heartbeat.status === 1)) return { label: 'Up', class: 'badge-success' }
  if (flow.viewStatus === 'down') return { label: 'Down', class: 'badge-danger' }
  return { label: flow.viewStatus || 'Pending', class: 'badge-warning' }
}
function formatRunTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}
function evidenceLabel(label: string): string {
  if (label === 'flow-fail') return t('Latest failure')
  if (label === 'flow-trace') return t('Latest successful run')
  return label
}
function totalStepMs(artifact: FlowArtifact): number {
  return (artifact.metrics?.flowSteps || []).reduce((sum, step) => sum + (Number(step.elapsedMs) || 0), 0)
}

interface TraceDiffRow {
  index: number
  action: string
  a: string
  b: string
  delta: number
  change: 'regression' | 'fixed' | 'changed' | 'same'
}
const compareTraces = ref(false)
const compareA = ref('')
const compareB = ref('')
const selectedTraceA = computed(() => flowEvidence.value.find(item => item.id === compareA.value) || null)
const selectedTraceB = computed(() => flowEvidence.value.find(item => item.id === compareB.value) || null)
const traceDiff = computed<TraceDiffRow[]>(() => {
  const a = selectedTraceA.value?.metrics?.flowSteps || []
  const b = selectedTraceB.value?.metrics?.flowSteps || []
  const rows: TraceDiffRow[] = []
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const left = a[i], right = b[i]
    const aStatus = left?.status || '—'
    const bStatus = right?.status || '—'
    let change: TraceDiffRow['change'] = 'same'
    if (aStatus !== bStatus) {
      if (bStatus === 'fail') change = 'regression'
      else if (aStatus === 'fail' && bStatus === 'pass') change = 'fixed'
      else change = 'changed'
    }
    const delta = (Number(right?.elapsedMs) || 0) - (Number(left?.elapsedMs) || 0)
    if (change === 'same' && Math.abs(delta) < 5) continue
    rows.push({ index: i + 1, action: right?.action || left?.action || '—', a: aStatus, b: bStatus, delta, change })
  }
  return rows
})
const traceRegressions = computed(() => traceDiff.value.filter(row => row.change === 'regression').length)
const traceFixes = computed(() => traceDiff.value.filter(row => row.change === 'fixed').length)

const copiedFlowId = ref<number | null>(null)

async function copyFlowSummary(flow: FlowRow): Promise<void> {
  const traces = resultsByFlow.value[flow.id] || []
  const latest = traces[0]
  const lines = [
    `${flow.name} (#${flow.id})`,
    `${traces.length} traces · ${traces.filter(item => item.status === 1).length} pass · ${traces.filter(item => item.status !== 1).length} fail`,
  ]
  if (latest) {
    lines.push(`Latest: ${latest.status === 1 ? 'PASS' : 'FAIL'} · ${formatRunTime(latest.checkedAt)} · ${totalStepMs(latest)} ms`)
    for (const step of latest.metrics?.flowSteps || []) {
      lines.push(`  #${step.index} ${actionLabel(step.action)} · ${step.status} · ${step.elapsedMs} ms${step.detail ? ` · ${step.detail}` : ''}`)
    }
  }
  try {
    await navigator.clipboard.writeText(lines.join('\n'))
    copiedFlowId.value = flow.id
  } catch {
    copiedFlowId.value = null
  }
}

function toggleCompare(): void {
  compareTraces.value = !compareTraces.value
  if (compareTraces.value && flowEvidence.value.length >= 2) {
    compareA.value = flowEvidence.value[1]?.id || ''
    compareB.value = flowEvidence.value[0]?.id || ''
  }
}

async function toggleResults(id: number): Promise<void> {
  if (expandedFlowId.value === id) { expandedFlowId.value = null; compareTraces.value = false; return }
  expandedFlowId.value = id
  compareTraces.value = false
  compareA.value = ''
  compareB.value = ''
  copiedFlowId.value = null
  resultsError.value = ''
  resultsLoading.value = id
  try {
    const result = await $fetch<{ ok: boolean; data: FlowArtifact[] }>(`/api/v1/monitors/${id}/visual-artifacts`, { query: { limit: 20 } })
    resultsByFlow.value = { ...resultsByFlow.value, [id]: (result.data || []).filter(item => String(item.viewportLabel).startsWith('flow-')) }
  } catch (error: any) {
    resultsByFlow.value = { ...resultsByFlow.value, [id]: [] }
    resultsError.value = error?.data?.message || error?.message || t('Could not load run evidence.')
  } finally {
    resultsLoading.value = null
  }
}

async function flowDefinition(id: number): Promise<{ name: string; url: string; interval: number; body: Record<string, any> } | null> {
  const detail = await $fetch<{ ok: boolean; data: Record<string, any> }>(`/api/v1/monitors/${id}`)
  let body: Record<string, any> = {}
  try { body = JSON.parse(detail.data.body || '{}') } catch { body = {} }
  return {
    name: detail.data.name || '', url: body.startUrl || detail.data.url || '',
    interval: Number(detail.data.interval) || 3600,
    body: { ...body, startUrl: body.startUrl || detail.data.url },
  }
}

async function duplicateFlow(flow: FlowRow): Promise<void> {
  busy.value = true
  formError.value = ''
  try {
    const definition = await flowDefinition(flow.id)
    if (!definition) return
    await $fetch('/api/v1/monitors', { method: 'POST', body: {
      name: `${definition.name} (copy)`.slice(0, 200), type: 'browser-flow',
      url: definition.url, body: JSON.stringify(definition.body),
      interval: definition.interval, timeout: 30, method: 'GET', active: true,
    } })
    toast.add({ title: t('Flow duplicated'), color: 'success' })
    await load()
  } catch (error: any) {
    formError.value = error?.data?.message || error?.message || t('Could not duplicate flow.')
  } finally { busy.value = false }
}

async function exportFlow(flow: FlowRow): Promise<void> {
  try {
    const definition = await flowDefinition(flow.id)
    if (!definition) return
    const blob = new Blob([JSON.stringify(definition, null, 2)], { type: 'application/json' })
    const link = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = link
    anchor.download = `browser-flow-${flow.id}.json`
    anchor.click()
    URL.revokeObjectURL(link)
  } catch (error: any) {
    formError.value = error?.data?.message || error?.message || t('Could not export flow.')
  }
}

// D11：Playwright codegen 腳本 → 步驟（只剖析、不執行；轉不了的行列出原因）
const importMode = ref<'json' | 'codegen'>('json')
const importScript = ref('')
const codegenReport = ref<CodegenResult | null>(null)
function importCodegen(): void {
  try {
    const result = convertPlaywrightCodegen(importScript.value)
    codegenReport.value = result
    if (!result.steps.length) {
      formError.value = t('No steps could be converted from the script.')
      formNotice.value = ''
      return
    }
    steps.value = result.steps.map(step => ({ action: step.action, selector: step.selector || '', value: step.value || '', timeoutMs: null }))
    if (result.startUrl) {
      url.value = result.startUrl.slice(0, 8192)
      if (!name.value) { try { name.value = new URL(result.startUrl).hostname } catch { /* 保留空白 */ } }
    }
    formError.value = ''
    formNotice.value = t('Converted {count} steps from the Playwright script. Review the inline validation, then save.', { count: result.steps.length })
    trial.value = null
  } catch (error: any) {
    codegenReport.value = null
    formError.value = error?.message || t('Could not read the script.')
    formNotice.value = ''
  }
}

function importFlow(): void {
  try {
    const parsed = JSON.parse(importJson.value)
    if (!parsed || typeof parsed !== 'object') throw new Error(t('JSON must be an object'))
    const body = typeof parsed.body === 'string' ? JSON.parse(parsed.body) : parsed.body
    if (!body || !Array.isArray(body.steps)) throw new Error(t('body.steps must be an array'))
    name.value = String(parsed.name || '').slice(0, 200)
    url.value = String(parsed.url || body.startUrl || '').slice(0, 8192)
    const intervalValue = Number(parsed.interval)
    interval.value = [60, 300, 900, 3600].includes(intervalValue) ? intervalValue : 3600
    steps.value = body.steps.slice(0, 20).map((step: Record<string, any>) => ({
      action: String(step.action || 'assertVisible'),
      selector: String(step.selector || ''), value: String(step.value || ''),
      timeoutMs: step.timeoutMs === undefined ? null : Number(step.timeoutMs),
      fallbackSelectors: Array.isArray(step.fallbackSelectors) ? step.fallbackSelectors.map(String).join('\n') : '',
    }))
    formError.value = ''
    formNotice.value = t('Imported {count} steps as a draft. Review the inline validation, then save.', { count: steps.value.length })
    trial.value = null
  } catch (error: any) {
    formError.value = error?.message || t('Invalid flow JSON.')
    formNotice.value = ''
  }
}

onMounted(load)
</script>

<style scoped>
.flow-step { padding: 0.15rem 0; }
.fallback-selectors { margin: 0.15rem 0 0 3rem; }
.step-index {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 2rem; height: 1.75rem; border-radius: 0.375rem;
  background: var(--bg-tertiary); font-size: 0.75rem;
}
.step-error { color: var(--uk-danger); font-size: 0.75rem; margin-top: 0.25rem; }
.input-invalid { border-color: var(--uk-danger) !important; }
.flow-summary {
  position: sticky; top: 0; z-index: 1;
  background: var(--bg-secondary); border: 1px solid var(--border-color);
  border-radius: 0.5rem; padding: 0.5rem;
}
.trace-compare {
  border: 1px solid var(--border-color); border-radius: 0.5rem;
  padding: 0.75rem; margin-bottom: 0.75rem; background: var(--bg-secondary);
  overflow-x: auto;
}
.flow-evidence { border: 1px solid var(--border-color); border-radius: 0.5rem; padding: 0.5rem; margin-bottom: 0.75rem; }
.flow-timeline { list-style: none; margin: 0; padding: 0; }
.flow-timeline li {
  display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem;
  position: relative; padding: 0.4rem 0 0.4rem 0.85rem;
  border-left: 2px solid var(--border-color);
}
.flow-dot {
  position: absolute; left: -5px; width: 8px; height: 8px;
  border-radius: 9999px; background: var(--uk-warning);
}
.flow-dot.pass { background: #10b981; }
.flow-dot.fail { background: var(--uk-danger); }
.flow-dot.skip { background: var(--uk-warning); }
.flow-reason { color: var(--uk-danger); font-size: 0.8125rem; }
.flow-shot {
  max-height: 220px; max-width: 100%; object-fit: contain;
  border: 1px solid var(--border-color); border-radius: 0.375rem;
}
.record-shot {
  display: block; width: 100%; max-width: 1280px; cursor: crosshair;
  border: 1px solid var(--border-color); border-radius: 0.375rem;
}
.record-steps {
  max-height: 140px; overflow-y: auto; font-size: 0.8125rem;
  background: var(--bg-tertiary); border-radius: 0.375rem; padding: 0.5rem 0.75rem 0.5rem 2rem;
}
</style>

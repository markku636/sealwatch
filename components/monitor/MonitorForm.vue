<template>
  <form @submit.prevent="handleSubmit()" class="space-y-6">
    <p v-if="currentWorkspace?.role === 'viewer'" role="status" class="text-muted">{{ $t('This workspace is read-only.') }}</p>
    <div v-if="initialData?.id" class="section-card space-y-2">
      <p>{{ $t('Request values are write-only. Leave blank fields to keep their current values; enter a complete replacement to update them.') }}</p>
      <label v-for="key in configuredFields" :key="key" class="block text-sm"><input v-model="clearSecrets" type="checkbox" :value="key" class="mr-2"> {{ $t('Clear configured {key}', { key }) }}</label>
    </div>
    <!-- Basic Info -->
    <div class="section-card">
      <h2 class="section-title">{{ $t('Basic Information') }}</h2>
      
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('Monitor Type') }} <span class="text-red-400">*</span></label>
          <CommonAppNativeSelect v-model="form.type" :aria-label="$t('Monitor type')" class="select-field" :disabled="loading">
            <option v-for="type in monitorTypes" :key="type.value" :value="type.value">
              {{ RUNTIME_SUPPORTED.includes(type.value) ? type.label : $t('{label} (unsupported)', { label: type.label }) }}
            </option>
          </CommonAppNativeSelect>
          <p v-if="!RUNTIME_SUPPORTED.includes(form.type)" role="status" class="text-sm mt-2">{{ $t('This checker is stored for compatibility but is not scheduled by the bounded PostgreSQL worker yet. HTTP, keyword and JSON query checks are supported.') }}</p>
          <p v-if="form.type === 'bruno'" role="status" class="text-sm mt-2">{{ $t('Bruno request (single .bru). This request is scheduled by the bounded worker; scripts and tests are ignored.') }} <NuxtLink to="/bruno-tests" class="text-green-400 hover:underline">{{ $t('Need multi-step collections & reports? Use Bruno suites') }}</NuxtLink></p>
          <p v-if="form.type === 'visual-diff'" role="status" class="text-sm mt-2">{{ $t('The first check creates a baseline and shows UP; afterwards each viewport is compared against layout rules and screenshot differences. When a baseline becomes stale, accept the new baseline on the monitor detail page.') }}</p>
          <p v-if="form.type === 'push'" role="status" class="text-sm mt-2">{{ $t('A missed-heartbeat alert is raised after twice the check interval (at least 60 seconds) without a push.') }}</p>
        </div>

        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('Friendly Name') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.name" 
            type="text" 
            class="input-field" 
            :placeholder="$t('My Monitor')"
            :disabled="loading"
          />
        </div>

        <!-- URL for HTTP monitors -->
        <div v-if="showUrlField" class="form-group md:col-span-2">
          <label class="input-label">{{ $t('URL') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.url" 
            type="text" 
            class="input-field" 
            :placeholder="configuredFields.includes('url') ? $t('Configured — leave blank to keep') : form.type === 'websocket' ? 'wss://example.com/socket' : 'https://example.com'"
            :disabled="loading"
          />
          <p class="text-xs text-gray-400 mt-1">
            {{ $t('Supports {placeholder} placeholders resolved from the workspace environment variables in Settings → Workspaces.', { placeholder: variableToken }) }}
          </p>
          <p v-if="form.type === 'site-compare'" class="text-xs mt-1 text-emerald-500">{{ $t('This URL is Site A; set Site B and the minimum score in the Compare two sites section below.') }}</p>
          <!-- 網站健檢／兩站比較：一鍵填入範例（esim.226network.com） -->
          <div v-if="form.type === 'site-audit' || form.type === 'site-compare' || isWsa" class="flex flex-wrap items-center gap-2 mt-2" data-testid="audit-example">
            <button type="button" class="btn btn-secondary btn-sm" :disabled="loading" data-testid="audit-example-fill" @click="fillAuditExample">{{ $t('Use example') }}</button>
            <span class="text-xs text-secondary">{{ form.type === 'site-compare' ? $t('{a} vs {b}, daily, alert when Site A falls more than 5 points behind', { a: AUDIT_EXAMPLE.url, b: AUDIT_EXAMPLE.competitor }) : isWsa ? $t('{url}, daily, website audit and security scan, alert below 60 points or on high-severity findings', { url: AUDIT_EXAMPLE.url }) : $t('{url}, daily, alert below 60 points', { url: AUDIT_EXAMPLE.url }) }}</span>
          </div>
          <p v-if="urlVariablePreview" class="text-xs mt-1" :class="urlVariablePreview.missing.length ? 'text-amber-500' : 'text-emerald-500'">
            {{ $t('Resolved:') }} <code class="break-all">{{ urlVariablePreview.preview }}</code>
            <span v-if="urlVariablePreview.missing.length"> · {{ $t('Unknown: {names}', { names: urlVariablePreview.missing.join(', ') }) }}</span>
          </p>
        </div>

        <!-- Hostname for TCP/Ping/DNS monitors -->
        <div v-if="showHostnameField" class="form-group" :class="showPortField ? '' : 'md:col-span-2'">
          <label class="input-label">{{ $t('Hostname') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.hostname" 
            type="text" 
            class="input-field" 
            placeholder="example.com"
            :disabled="loading"
          />
        </div>

        <!-- Port for TCP/Game monitors -->
        <div v-if="showPortField" class="form-group">
          <label class="input-label">{{ $t('Port') }} <span class="text-red-400">*</span></label>
          <input 
            v-model.number="form.port" 
            type="number" 
            class="input-field" 
            placeholder="443"
            :disabled="loading"
          />
        </div>
      </div>
    </div>

    <!-- Environment variables: reachable from every monitor form, not only Bruno's Vars tab -->
    <div class="section-card flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="section-title mb-1">{{ $t('Environment variables') }}</h2>
        <i18n-t keypath="Use {placeholder} in URLs, headers and bodies. Changes apply to every monitor in this environment." tag="p" class="text-sm text-secondary" scope="global"><template #placeholder><code v-pre>{{variableName}}</code></template></i18n-t>
      </div>
      <div class="flex items-center gap-2">
        <span class="text-xs text-secondary">{{ currentEnvironment?.name || 'default' }}</span>
        <button type="button" class="btn btn-outline" :disabled="loading || !canEdit" @click="envDialogOpen = true">{{ $t('Edit environment variables') }}</button>
      </div>
    </div>
    <EnvironmentVariablesDialog
      v-model:open="envDialogOpen"
      :environment-id="brunoEnvironmentId"
      :disabled="loading || !canEdit"
      @insert="insertEnvToken"
    />

    <!-- Bruno declarative request -->
    <div v-if="form.type === 'bruno'" class="section-card space-y-3">
      <h2 class="section-title">{{ $t('Bruno request') }}</h2>
      <p class="text-sm text-secondary">{{ $t('Edit the declarative {file} request as raw text or with Bruno-style tabs. Scripts, tests and post-response variables are ignored. Variables use this environment\'s variables/secrets.', { file: '.bru' }) }}</p>
      <BrunoRequestEditor
        ref="brunoEditor"
        v-model="form.body"
        :environment-id="brunoEnvironmentId"
        :disabled="loading || !canEdit"
        :trial-result="trialResult"
        :trial-loading="trialLoading"
        :trial-error="trialError"
        @send="handleSubmit(true)"
      />
    </div>

    <!-- Website Security audit（合併類型）：同一個網址跑網站健檢＋被動安全掃描，兩半都可關掉其中一個 -->
    <div v-if="isWsa" class="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-4 py-3 space-y-1" data-testid="wsa-settings">
      <h2 class="text-sm font-semibold text-primary">{{ $t('Website Security audit settings') }}</h2>
      <p class="text-sm text-secondary">{{ $t('Each run audits the website (HTTP, TLS, headers, SEO, links) and passively scans it for security issues. The monitor is UP only when every enabled part passes; the heartbeat records the lower score.') }}</p>
    </div>

    <!-- 網站健檢：常用設定用表單填（同步寫回下面的 JSON），不必手寫 JSON -->
    <div v-if="form.type === 'site-audit' || isWsa" class="section-card space-y-3" data-testid="site-audit-settings">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="section-title">{{ $t('Website audit settings') }}</h2>
        <label v-if="isWsa" class="flex items-center gap-2 text-sm text-toned">
          <input type="checkbox" :checked="wsaPartEnabled('audit')" :disabled="loading || (wsaPartEnabled('audit') && !wsaPartEnabled('security'))" data-testid="wsa-audit-enabled"
            @change="setWsaPart('audit', ($event.target as HTMLInputElement).checked)" /> {{ $t('Include website audit') }}
        </label>
      </div>
      <div v-show="!isWsa || wsaPartEnabled('audit')" class="space-y-3">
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
        <label v-for="item in auditCheckOptions" :key="item.id" class="flex items-center gap-1 text-toned">
          <input type="checkbox" :checked="auditConfig.checks?.[item.id] !== false" :disabled="loading" :data-testid="`site-audit-check-${item.id}`"
            @change="setAuditCheck(item.id, ($event.target as HTMLInputElement).checked)" /> {{ $t(item.label) }}
        </label>
      </div>
      <p class="text-xs text-secondary">{{ $t('HTTP is always checked. The monitor goes down when the overall score is below the minimum.') }}</p>
      </div>
    </div>

    <!-- 安全掃描半段（被動掃描；與 /security-scan 的排程設定相同） -->
    <div v-if="isWsa" class="section-card space-y-3" data-testid="wsa-security-settings">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="section-title">{{ $t('Security scan settings') }}</h2>
        <label class="flex items-center gap-2 text-sm text-toned">
          <input type="checkbox" :checked="wsaPartEnabled('security')" :disabled="loading || (wsaPartEnabled('security') && !wsaPartEnabled('audit'))" data-testid="wsa-security-enabled"
            @change="setWsaPart('security', ($event.target as HTMLInputElement).checked)" /> {{ $t('Include security scan') }}
        </label>
      </div>
      <div v-show="wsaPartEnabled('security')" class="space-y-3">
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
        <p class="text-xs text-secondary">{{ $t('Passive scan only: headers, TLS, cookies, exposed files and known vulnerable libraries. No attack payloads are sent.') }}</p>
      </div>
    </div>

    <!-- Declarative scored checkers: browser flow / site audit / security scan -->
    <!-- 有表單欄位的類型（健檢、安全健檢、兩站比較）JSON 只是進階選項，預設收起；其他類型照舊攤開 -->
    <details v-if="showAdvancedConfig" class="section-card" :open="!advancedConfigCollapsed || !!advancedConfigError" data-testid="advanced-config">
      <summary class="section-title cursor-pointer select-none" :class="advancedConfigCollapsed ? '!mb-0' : ''">{{ advancedConfigCollapsed ? $t('Advanced: configuration JSON') : $t('Checker settings (JSON)') }}</summary>
      <div class="space-y-3">
        <p v-if="form.type === 'site-compare'" class="text-sm text-secondary">{{ $t('Site A, Site B and the minimum score are set in the fields above. Use this JSON only for optional scoring tweaks (checks, keyword, expectedStatus).') }}</p>
        <p v-else class="text-sm text-secondary">{{ $t('This checker runs on the bounded worker. Keep the JSON small; the target URL above is merged into the config automatically.') }}</p>
        <label class="block text-sm">{{ $t('Configuration') }}
          <textarea v-model="form.body" rows="8" class="input-field mt-1 font-mono text-xs" :disabled="loading" :aria-label="$t('Checker JSON configuration')"></textarea>
        </label>
        <p v-if="advancedConfigError" role="alert" class="text-sm text-red-400">{{ advancedConfigError }}</p>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn btn-secondary btn-sm" @click="loadAdvancedExample">{{ $t('Load example') }}</button>
          <span class="text-xs text-secondary">{{ advancedExamples[form.type] || '' }}</span>
        </div>
      </div>
    </details>

    <!-- Compare two sites: Site A is the URL field above; Site B + minScore here. -->
    <div v-if="form.type === 'site-compare'" class="section-card space-y-3">
      <h2 class="section-title">{{ $t('Compare two sites') }}</h2>
      <p class="text-sm text-secondary">{{ $t('The URL field above is Site A. Enter Site B below; both are scored on every check.') }}</p>
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('Site B URL') }} <span class="text-red-400">*</span></label>
          <input v-model="compareUrlB" :aria-label="$t('Site B URL')" type="text" class="input-field" placeholder="https://other.example.com" :disabled="loading" />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Minimum score (0–100)') }}</label>
          <input v-model.number="compareMinScore" :aria-label="$t('Minimum score (0-100)')" type="number" min="0" max="100" class="input-field" :disabled="loading" />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Alert when') }}</label>
          <CommonAppNativeSelect v-model="compareMode" :aria-label="$t('Alert when')" class="select-field" data-testid="compare-mode" :disabled="loading">
            <option value="both">{{ $t('Either site drops below the minimum score') }}</option>
            <option value="lead">{{ $t('Site A falls behind Site B (competitor benchmark)') }}</option>
          </CommonAppNativeSelect>
        </div>
        <div v-if="compareMode === 'lead'" class="form-group">
          <label class="input-label">{{ $t('Allowed gap (points)') }}</label>
          <input v-model.number="compareLeadMargin" :aria-label="$t('Allowed gap (points)')" type="number" min="0" max="50" class="input-field" data-testid="compare-lead-margin" :disabled="loading" />
        </div>
      </div>
      <p role="status" class="text-sm">{{ compareMode === 'lead'
        ? $t('UP while Site A meets the minimum score and is not more than the allowed gap behind Site B. Site B scoring low never turns this monitor red.')
        : $t('Both sites must reach the minimum score for the monitor to be UP; content differences are recorded only.') }}</p>
    </div>

    <!-- P3-D8 組合監控：由其他監控的目前狀態決定，不對外送請求 -->
    <div v-if="form.type === 'composite'" class="section-card space-y-3" data-testid="composite-settings">
      <h2 class="section-title">{{ $t('Combine monitors') }}</h2>
      <p class="text-sm text-secondary">{{ $t('This monitor is UP or DOWN based on the current status of the monitors below. It sends no requests of its own; monitors in maintenance or still pending are not counted.') }}</p>
      <div class="form-group">
        <label class="input-label">{{ $t('Monitors') }} <span class="text-red-400">*</span></label>
        <CommonAppSelect
          v-model="compositeChildren"
          :items="compositeOptions"
          multiple
          searchable
          value-key="value"
          :placeholder="$t('Pick monitors to combine…')"
          :search-placeholder="$t('Search monitors…')"
          :virtualize="compositeOptions.length > 50 ? { estimateSize: 36, overscan: 8 } : false"
          :disabled="loading"
          data-testid="composite-children"
        />
        <p class="text-xs text-secondary mt-1">{{ $t('{count} selected', { count: compositeChildren.length }) }}</p>
      </div>
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group">
          <label class="input-label">{{ $t('Rule') }}</label>
          <CommonAppNativeSelect v-model="compositeRule" class="select-field" :aria-label="$t('Rule')" :disabled="loading" data-testid="composite-rule">
            <option value="all">{{ $t('All must be up') }}</option>
            <option value="any">{{ $t('At least one up') }}</option>
            <option value="atLeast">{{ $t('At least N up') }}</option>
          </CommonAppNativeSelect>
        </div>
        <div v-if="compositeRule === 'atLeast'" class="form-group">
          <label class="input-label">N</label>
          <input v-model.number="compositeMin" type="number" min="1" :max="Math.max(1, compositeChildren.length)" class="input-field" aria-label="N" :disabled="loading" data-testid="composite-min" />
        </div>
      </div>
      <p v-if="compositeError" role="alert" class="text-sm text-red-400">{{ compositeError }}</p>
    </div>

    <!-- Visual diff（網頁跑版） -->
    <div v-if="showVisualSettings" class="section-card space-y-4">
      <h2 class="section-title">{{ $t('Visual diff settings') }}</h2>
      <p class="text-sm text-secondary">{{ $t('Each viewport builds its own baseline and comparison; the first check only creates a baseline. Changing settings invalidates old baselines; accept the new baseline on the monitor detail page.') }}</p>
      <p v-if="visualConfigError" role="alert" class="text-sm text-red-400">{{ visualConfigError }}</p>

      <div class="space-y-2">
        <div class="flex items-center justify-between">
          <label class="input-label">{{ $t('Viewports') }}</label>
          <button type="button" class="text-sm underline" :disabled="loading" @click="addVisualViewport">{{ $t('+ Add') }}</button>
        </div>
        <div v-for="(viewport, index) in form.visualViewports" :key="index" class="grid gap-2 md:grid-cols-4 items-end">
          <div class="form-group">
            <label class="input-label">{{ $t('Label') }}</label>
            <input v-model="viewport.label" type="text" class="input-field" :disabled="loading" />
          </div>
          <div class="form-group">
            <label class="input-label">{{ $t('Width (px)') }}</label>
            <input v-model.number="viewport.width" type="number" min="320" max="3840" class="input-field" :disabled="loading" />
          </div>
          <div class="form-group">
            <label class="input-label">{{ $t('Height (px)') }}</label>
            <input v-model.number="viewport.height" type="number" min="400" max="4320" class="input-field" :disabled="loading" />
          </div>
          <button type="button" class="text-sm underline mb-2" :disabled="loading || form.visualViewports.length <= 1" @click="removeVisualViewport(index)">{{ $t('Remove') }}</button>
        </div>
      </div>

      <div class="space-y-2">
        <div class="flex items-center justify-between">
          <label class="input-label">{{ $t('Required elements (selector)') }}</label>
          <button type="button" class="text-sm underline" :disabled="loading" @click="addVisualSelector">{{ $t('+ Add') }}</button>
        </div>
        <div v-for="(item, index) in form.visualRequiredSelectors" :key="index" class="grid gap-2 md:grid-cols-4 items-end">
          <div class="form-group md:col-span-2">
            <label class="input-label">{{ $t('Selector') }}</label>
            <input v-model="item.selector" type="text" class="input-field" placeholder="#hero" :disabled="loading" />
          </div>
          <div class="form-group">
            <label class="input-label">{{ $t('Minimum count') }}</label>
            <input v-model.number="item.minCount" type="number" min="1" class="input-field" :disabled="loading" />
          </div>
          <button type="button" class="text-sm underline mb-2" :disabled="loading" @click="removeVisualSelector(index)">{{ $t('Remove') }}</button>
          <div class="form-group">
            <label class="input-label">{{ $t('Minimum width (optional)') }}</label>
            <input v-model.number="item.minWidth" type="number" min="0" class="input-field" :disabled="loading" />
          </div>
          <div class="form-group md:col-span-3">
            <label class="input-label">{{ $t('Minimum height (optional)') }}</label>
            <input v-model.number="item.minHeight" type="number" min="0" class="input-field" :disabled="loading" />
          </div>
        </div>
      </div>

      <div class="form-group">
        <label class="input-label">{{ $t('Ignored selectors (comma-separated)') }}</label>
        <input v-model="form.visualIgnoreSelectors" type="text" class="input-field" placeholder=".timestamp, #ad" :disabled="loading" />
        <p class="text-xs text-gray-400 mt-1">{{ $t('Dynamic content (time, ads, random ids) can be masked to avoid false alarms.') }}</p>
      </div>

      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group">
          <label class="input-label">{{ $t('Wait-for element selector') }}</label>
          <input v-model="form.visualWaitForSelector" type="text" class="input-field" placeholder='[data-ready="true"]' :disabled="loading" />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Baseline strategy') }}</label>
          <CommonAppNativeSelect v-model="form.visualBaselineStrategy" class="select-field" :disabled="loading">
            <option value="manual">{{ $t('manual (accept manually)') }}</option>
            <option value="auto">{{ $t('auto (auto-update stale baselines)') }}</option>
          </CommonAppNativeSelect>
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Wait timeout (ms)') }}</label>
          <input v-model.number="form.visualWaitTimeoutMs" type="number" min="0" max="60000" class="input-field" :disabled="loading" />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Settle wait before screenshot (ms)') }}</label>
          <input v-model.number="form.visualSettleMs" type="number" min="0" max="10000" class="input-field" :disabled="loading" />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Horizontal overflow tolerance (px)') }}</label>
          <input v-model.number="form.visualMaxOverflow" type="number" min="0" max="500" class="input-field" :disabled="loading" />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Diff ratio threshold (0–1)') }}</label>
          <input v-model.number="form.visualDiffThreshold" type="number" min="0" max="1" step="0.001" class="input-field" :disabled="loading" />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Maximum differing pixels (optional)') }}</label>
          <input v-model.number="form.visualMaxDiffPixels" type="number" min="0" class="input-field" :disabled="loading" />
        </div>
      </div>

      <div class="space-y-3">
        <label class="flex items-center gap-2 cursor-pointer">
          <input v-model="form.visualFullPage" type="checkbox" class="checkbox" :disabled="loading" />
          <span>{{ $t('Capture full page (fullPage)') }}</span>
        </label>
        <label class="flex items-center gap-2 cursor-pointer">
          <input v-model="form.visualDetectBrokenImages" type="checkbox" class="checkbox" :disabled="loading" />
          <span>{{ $t('Check for broken images') }}</span>
        </label>
      </div>
    </div>

    <!-- HTTP Settings -->
    <div v-if="showHttpSettings" class="section-card">
      <h2 class="section-title">{{ $t('HTTP Settings') }}</h2>
      
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group">
          <label class="input-label">{{ $t('Method') }}</label>
          <CommonAppNativeSelect v-model="form.method" :aria-label="$t('Method')" class="select-field" :disabled="loading">
            <option v-for="method in httpMethods" :key="method.value" :value="method.value">
              {{ method.label }}
            </option>
          </CommonAppNativeSelect>
        </div>

        <div v-if="form.type === 'http' || form.type === 'keyword'" class="form-group">
          <label class="input-label">{{ $t('Expected Keyword') }}</label>
          <input 
            v-model="form.keyword" 
            type="text" 
            class="input-field" 
            placeholder="OK"
            :disabled="loading"
          />
        </div>
      </div>

      <div class="mt-4 space-y-3">
        <label class="flex items-center gap-2 cursor-pointer">
          <input 
            v-model="form.invertKeyword" 
            type="checkbox" 
            class="checkbox"
            :disabled="loading"
          />
          <span class="text-gray-700 dark:text-gray-300">{{ $t('Invert Keyword (alert if found)') }}</span>
        </label>

        <label class="flex items-center gap-2 cursor-pointer">
          <input 
            v-model="form.ignoreTls" 
            type="checkbox" 
            class="checkbox"
            :disabled="loading"
          />
          <span class="text-gray-700 dark:text-gray-300">{{ $t('Ignore TLS/SSL Certificate') }}</span>
        </label>

        <label class="flex items-center gap-2 cursor-pointer">
          <input 
            v-model="form.cacheBust" 
            type="checkbox" 
            class="checkbox"
            :disabled="loading"
          />
          <span class="text-gray-700 dark:text-gray-300">{{ $t('Cache Bust (add random query string)') }}</span>
        </label>
      </div>

      <!-- Remote Browser (for Keyword monitoring) -->
      <div v-if="form.type === 'keyword'" class="mt-4">
        <label class="flex items-center gap-2 cursor-pointer mb-2">
          <input 
            v-model="form.useRemoteBrowser" 
            type="checkbox" 
            class="checkbox"
            :disabled="loading"
          />
          <span class="text-gray-700 dark:text-gray-300">{{ $t('Use Remote Browser') }}</span>
        </label>
        <p class="text-xs text-gray-400 mb-2">{{ $t('Use a Chromium-based browser to render JavaScript content before checking for keyword') }}</p>
        <p class="text-xs text-amber-500 mb-2">{{ $t('Compatibility field: this deployment stores the selection but the bounded keyword checker does not execute remote browsers.') }}</p>
        
        <div v-if="form.useRemoteBrowser" class="mt-2">
          <label class="input-label">{{ $t('Remote Browser') }}</label>
          <CommonAppNativeSelect v-model="form.remoteBrowser" class="select-field" :disabled="loading">
            <option :value="null">{{ $t('Auto Select') }}</option>
            <option v-for="browser in remoteBrowsers" :key="browser.id" :value="browser.id">
              {{ browser.name }}
            </option>
          </CommonAppNativeSelect>
          <p class="text-xs text-gray-400 mt-1">
            <NuxtLink to="/settings/remote-browsers" class="text-green-400 hover:underline">{{ $t('Manage Remote Browsers') }}</NuxtLink>
          </p>
        </div>
      </div>

      <!-- Proxy Selection -->
      <div class="mt-4">
        <label class="input-label">{{ $t('Proxy') }}</label>
        <CommonAppNativeSelect v-model="form.proxyId" :aria-label="$t('Proxy')" class="select-field" :disabled="loading">
          <option :value="null">{{ $t('Direct connection') }}</option>
          <option v-if="form.proxyId" :value="form.proxyId" disabled>{{ $t('Previously configured proxy (unsupported)') }}</option>
        </CommonAppNativeSelect>
        <p class="text-xs text-gray-400 mt-1">{{ $t('HTTP proxy transport is unavailable in this checker. Clear any previous proxy before saving.') }}</p>
      </div>

      <!-- Accepted Status Codes -->
      <div class="mt-4">
        <label class="input-label">{{ $t('Accepted Status Codes') }}</label>
        <input 
          v-model="form.acceptedStatuscodes" 
          type="text" 
          class="input-field" 
          placeholder="200-299"
          :disabled="loading"
        />
        <p class="text-xs text-gray-400 mt-1">{{ $t('Select status codes which are considered as a successful response. Use comma to separate multiple codes (e.g., 200-299, 301, 302)') }}</p>
      </div>

      <!-- Max Redirects -->
      <div class="mt-4">
        <label class="input-label">{{ $t('Max Redirects') }}</label>
        <input 
          v-model.number="form.maxRedirects" :aria-label="$t('Max redirects')" 
          type="number" 
          class="input-field w-32" 
          min="0"
          max="10"
          :disabled="loading"
        />
        <p class="text-xs text-gray-400 mt-1">{{ $t('Maximum number of redirects to follow (0–10). Set to 0 to disable.') }}</p>
      </div>

      <!-- HTTP Headers -->
      <div class="mt-4">
        <label class="input-label">{{ $t('HTTP Headers') }}</label>
        <div class="space-y-2">
          <div 
            v-for="(header, index) in form.headers" 
            :key="index" 
            class="flex gap-2"
          >
            <input 
              v-model="header.key" 
              type="text" 
              class="input-field flex-1" 
              :placeholder="$t('Header Name')"
              :disabled="loading"
            />
            <input 
              v-model="header.value" 
              type="text" 
              class="input-field flex-1" 
              :placeholder="$t('Header Value')"
              :disabled="loading"
            />
            <button 
              type="button" 
              class="btn btn-outline text-red-400 hover:bg-red-500/20"
              @click="removeHeader(index)"
              :disabled="loading"
            >
              <UIcon name="i-heroicons-trash" class="w-4 h-4" />
            </button>
          </div>
        </div>
        <button 
          type="button" 
          class="btn btn-outline text-sm mt-2"
          @click="addHeader"
          :disabled="loading"
        >
          <UIcon name="i-heroicons-plus" class="w-4 h-4 mr-1" />
          {{ $t('Add Header') }}
        </button>
      </div>

      <!-- Request Body (for POST/PUT/PATCH) -->
      <div v-if="['POST', 'PUT', 'PATCH'].includes(form.method)" class="mt-4">
        <label class="input-label">{{ $t('Request Body') }}</label>
        <textarea 
          v-model="form.body" 
          class="input-field" 
          rows="4" 
          placeholder='{"key": "value"}'
          :disabled="loading"
        ></textarea>
        <p class="text-xs text-gray-400 mt-1">{{ $t('JSON format for the request body') }}</p>
      </div>

      <!-- Authentication Method -->
      <div class="mt-4">
        <label class="input-label">{{ $t('Authentication Method') }}</label>
        <CommonAppNativeSelect v-model="form.authMethod" :aria-label="$t('Authentication method')" class="select-field" :disabled="loading">
          <option value="">{{ $t('None') }}</option>
          <option value="basic">{{ $t('HTTP Basic Auth') }}</option>
          <option v-if="['ntlm','mtls'].includes(form.authMethod)" :value="form.authMethod" disabled>{{ $t('Previously configured authentication (unsupported)') }}</option>
          <option value="oauth2-cc">{{ $t('OAuth2: Client Credentials') }}</option>
        </CommonAppNativeSelect>
      </div>

      <!-- Basic Auth / NTLM -->
      <div v-if="form.authMethod === 'basic' || form.authMethod === 'ntlm'" class="mt-4 grid gap-4 md:grid-cols-2">
        <div class="form-group">
          <label class="input-label">{{ $t('Username') }}</label>
          <input 
            v-model="form.basicAuthUser" 
            type="text" 
            class="input-field" 
            :disabled="loading"
          />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Password') }}</label>
          <input 
            v-model="form.basicAuthPass" 
            type="password" 
            class="input-field" 
            :disabled="loading"
          />
        </div>
        <div v-if="form.authMethod === 'ntlm'" class="form-group">
          <label class="input-label">{{ $t('Domain') }}</label>
          <input 
            v-model="form.authDomain" 
            type="text" 
            class="input-field" 
            :disabled="loading"
          />
        </div>
        <div v-if="form.authMethod === 'ntlm'" class="form-group">
          <label class="input-label">{{ $t('Workstation') }}</label>
          <input 
            v-model="form.authWorkstation" 
            type="text" 
            class="input-field" 
            :disabled="loading"
          />
        </div>
      </div>

      <!-- OAuth2 Client Credentials -->
      <div v-if="form.authMethod === 'oauth2-cc'" class="mt-4 grid gap-4 md:grid-cols-2">
        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('Token URL') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.oauthTokenUrl" 
            type="text" 
            class="input-field" 
            placeholder="https://auth.example.com/oauth/token"
            :disabled="loading"
          />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Client ID') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.oauthClientId" 
            type="text" 
            class="input-field" 
            :disabled="loading"
          />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Client Secret') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.oauthClientSecret" 
            type="password" 
            class="input-field" 
            :disabled="loading"
          />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Scopes') }}</label>
          <input 
            v-model="form.oauthScopes" 
            type="text" 
            class="input-field" 
            :placeholder="$t('read write (space separated)')"
            :disabled="loading"
          />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Audience') }}</label>
          <input 
            v-model="form.oauthAudience" 
            type="text" 
            class="input-field" 
            :disabled="loading"
          />
        </div>
      </div>

      <!-- mTLS -->
      <div v-if="form.authMethod === 'mtls'" class="mt-4 space-y-4">
        <div class="form-group">
          <label class="input-label">{{ $t('Client Certificate') }} <span class="text-red-400">*</span></label>
          <textarea 
            v-model="form.tlsCert" 
            class="input-field" 
            rows="4" 
            placeholder="-----BEGIN CERTIFICATE-----"
            :disabled="loading"
          ></textarea>
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Client Key') }} <span class="text-red-400">*</span></label>
          <textarea 
            v-model="form.tlsKey" 
            class="input-field" 
            rows="4" 
            placeholder="-----BEGIN PRIVATE KEY-----"
            :disabled="loading"
          ></textarea>
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('CA Certificate') }}</label>
          <textarea 
            v-model="form.tlsCa" 
            class="input-field" 
            rows="4" 
            placeholder="-----BEGIN CERTIFICATE-----"
            :disabled="loading"
          ></textarea>
        </div>
      </div>
    </div>

    <!-- JSON Query Settings -->
    <div v-if="form.type === 'json-query'" class="section-card">
      <h2 class="section-title">{{ $t('JSON Query Settings') }}</h2>
      
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('JSON Path') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.jsonPath" 
            type="text" 
            class="input-field" 
            placeholder="$.data.status"
            :disabled="loading"
          />
          <p class="text-xs text-gray-500 mt-1">{{ $t('Use JSONPath syntax (e.g., $.data.status)') }}</p>
        </div>

        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('Expected Value') }}</label>
          <input 
            v-model="form.expectedValue" 
            type="text" 
            class="input-field" 
            placeholder="ok"
            :disabled="loading"
          />
        </div>
      </div>
    </div>

    <!-- gRPC Settings -->
    <div v-if="form.type === 'grpc-keyword'" class="section-card">
      <h2 class="section-title">{{ $t('gRPC Settings') }}</h2>
      
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('gRPC URL') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.grpcUrl" 
            type="text" 
            class="input-field" 
            placeholder="localhost:50051"
            :disabled="loading"
          />
        </div>

        <div class="form-group">
          <label class="input-label">{{ $t('Service Name') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.grpcServiceName" 
            type="text" 
            class="input-field" 
            placeholder="mypackage.MyService"
            :disabled="loading"
          />
        </div>

        <div class="form-group">
          <label class="input-label">{{ $t('Method') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.grpcMethod" 
            type="text" 
            class="input-field" 
            placeholder="HealthCheck"
            :disabled="loading"
          />
        </div>

        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('Proto Definition') }}</label>
          <textarea 
            v-model="form.grpcProtoContent" 
            class="input-field" 
            rows="6" 
            :placeholder="$t('Paste your .proto file content here')"
            :disabled="loading"
          ></textarea>
        </div>

        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('Request Body (JSON)') }}</label>
          <textarea 
            v-model="form.grpcBody" 
            class="input-field" 
            rows="3" 
            placeholder='{"key": "value"}'
            :disabled="loading"
          ></textarea>
        </div>
      </div>

      <div class="mt-4">
        <label class="flex items-center gap-2 cursor-pointer">
          <input 
            v-model="form.grpcEnableTls" 
            type="checkbox" 
            class="checkbox"
            :disabled="loading"
          />
          <span class="text-gray-700 dark:text-gray-300">{{ $t('Enable TLS') }}</span>
        </label>
      </div>
    </div>

    <!-- Database Settings -->
    <div v-if="showDatabaseSettings" class="section-card">
      <h2 class="section-title">{{ $t('Database Settings') }}</h2>
      
      <div class="grid gap-4">
        <div class="form-group">
          <label class="input-label">{{ $t('Connection String') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.databaseConnectionString" 
            type="text" 
            class="input-field" 
            :placeholder="databasePlaceholder"
            :disabled="loading"
          />
        </div>

        <div class="form-group">
          <label class="input-label">{{ $t('Query (optional)') }}</label>
          <textarea 
            v-model="form.databaseQuery" 
            class="input-field" 
            rows="3" 
            placeholder="SELECT 1"
            :disabled="loading"
          ></textarea>
          <p class="text-xs text-gray-500 mt-1">{{ $t('Optional query to execute for health check') }}</p>
        </div>
      </div>
    </div>

    <!-- Docker Settings -->
    <div v-if="form.type === 'docker'" class="section-card">
      <h2 class="section-title">{{ $t('Docker Settings') }}</h2>
      
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('Container Name/ID') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.dockerContainer" 
            type="text" 
            class="input-field" 
            placeholder="my-container"
            :disabled="loading"
          />
        </div>

        <div class="form-group">
          <label class="input-label">{{ $t('Docker Host') }}</label>
          <input 
            v-model="form.dockerHost" 
            type="text" 
            class="input-field" 
            placeholder="/var/run/docker.sock"
            :disabled="loading"
          />
        </div>

        <div class="form-group">
          <label class="input-label">{{ $t('Connection Type') }}</label>
          <CommonAppNativeSelect v-model="form.dockerDaemon" class="select-field" :disabled="loading">
            <option value="socket">{{ $t('Socket') }}</option>
            <option value="tcp">TCP</option>
            <option value="tls">TCP + TLS</option>
          </CommonAppNativeSelect>
        </div>
      </div>
    </div>

    <!-- MQTT Settings -->
    <div v-if="form.type === 'mqtt'" class="section-card">
      <h2 class="section-title">{{ $t('MQTT Settings') }}</h2>
      
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('Topic') }}</label>
          <input 
            v-model="form.mqttTopic" 
            type="text" 
            class="input-field" 
            placeholder="my/topic"
            :disabled="loading"
          />
        </div>

        <div class="form-group">
          <label class="input-label">{{ $t('Username') }}</label>
          <input 
            v-model="form.mqttUsername" 
            type="text" 
            class="input-field"
            :disabled="loading"
          />
        </div>

        <div class="form-group">
          <label class="input-label">{{ $t('Password') }}</label>
          <input 
            v-model="form.mqttPassword" 
            type="password" 
            class="input-field"
            :disabled="loading"
          />
        </div>

        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('Success Message') }}</label>
          <input 
            v-model="form.mqttSuccessMessage" 
            type="text" 
            class="input-field" 
            :placeholder="$t('Expected message content')"
            :disabled="loading"
          />
        </div>
      </div>
    </div>

    <!-- Kafka Settings -->
    <div v-if="form.type === 'kafka'" class="section-card">
      <h2 class="section-title">{{ $t('Kafka Settings') }}</h2>
      
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('Topic') }}</label>
          <input 
            v-model="form.kafkaTopic" 
            type="text" 
            class="input-field" 
            placeholder="my-topic"
            :disabled="loading"
          />
        </div>

        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('SASL Mechanism') }}</label>
          <CommonAppNativeSelect v-model="form.kafkaSaslMechanism" class="select-field" :disabled="loading">
            <option value="">{{ $t('None') }}</option>
            <option value="plain">PLAIN</option>
            <option value="scram-sha-256">SCRAM-SHA-256</option>
            <option value="scram-sha-512">SCRAM-SHA-512</option>
          </CommonAppNativeSelect>
        </div>

        <template v-if="form.kafkaSaslMechanism">
          <div class="form-group">
            <label class="input-label">{{ $t('Username') }}</label>
            <input v-model="form.kafkaUsername" type="text" class="input-field" :disabled="loading" />
          </div>
          <div class="form-group">
            <label class="input-label">{{ $t('Password') }}</label>
            <input v-model="form.kafkaPassword" type="password" class="input-field" :disabled="loading" />
          </div>
        </template>
      </div>
    </div>

    <!-- Game Server Settings -->
    <div v-if="form.type === 'gamedig'" class="section-card">
      <h2 class="section-title">{{ $t('Game Server Settings') }}</h2>
      
      <div class="form-group">
        <label class="input-label">{{ $t('Game') }} <span class="text-red-400">*</span></label>
        <CommonAppNativeSelect v-model="form.game" class="select-field" :disabled="loading">
          <option v-for="game in gameTypes" :key="game.value" :value="game.value">
            {{ game.label }}
          </option>
        </CommonAppNativeSelect>
      </div>
    </div>

    <!-- SNMP Settings -->
    <div v-if="form.type === 'snmp'" class="section-card">
      <h2 class="section-title">{{ $t('SNMP Settings') }}</h2>
      
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('Community String') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.snmpCommunity" 
            type="password" 
            class="input-field" 
            placeholder="public"
            :disabled="loading"
          />
        </div>

        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('OID') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.snmpOid" 
            type="text" 
            class="input-field" 
            placeholder="1.3.6.1.4.1.9.6.1.101"
            pattern="^([0-2])((\.0)|(\.[1-9][0-9]*))*$"
            :disabled="loading"
          />
          <p class="text-xs text-gray-400 mt-1">{{ $t('Object Identifier (e.g., 1.3.6.1.4.1.9.6.1.101)') }}</p>
        </div>

        <div class="form-group">
          <label class="input-label">{{ $t('SNMP Version') }}</label>
          <CommonAppNativeSelect v-model="form.snmpVersion" class="select-field" :disabled="loading">
            <option value="1">SNMPv1</option>
            <option value="2c">SNMPv2c</option>
          </CommonAppNativeSelect>
        </div>

        <div class="form-group">
          <label class="input-label">{{ $t('Expected Value') }}</label>
          <input 
            v-model="form.expectedValue" 
            type="text" 
            class="input-field" 
            :placeholder="$t('Optional expected value')"
            :disabled="loading"
          />
        </div>
      </div>
    </div>

    <!-- DNS Settings -->
    <div v-if="form.type === 'dns'" class="section-card">
      <h2 class="section-title">{{ $t('DNS Settings') }}</h2>
      
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group">
          <label class="input-label" for="dns-resolver">{{ $t('DNS Server') }}</label>
          <input 
            id="dns-resolver"
            v-model="form.dnsResolveServer" 
            type="text" 
            class="input-field" 
            placeholder="1.1.1.1"
            :disabled="loading"
          />
          <p class="text-xs text-secondary mt-1">{{ $t('IP address of the resolver. Leave empty to use the system resolver.') }}</p>
        </div>

        <div class="form-group">
          <label class="input-label">{{ $t('DNS Server Port') }}</label>
          <input 
            v-model.number="form.dnsPort" 
            type="number" 
            class="input-field" 
            placeholder="53"
            min="1"
            max="65535"
            :disabled="loading"
          />
        </div>

        <div class="form-group">
          <label class="input-label">{{ $t('Record Type') }}</label>
          <CommonAppNativeSelect v-model="form.dnsResolveType" class="select-field" :disabled="loading">
            <option value="A">A</option>
            <option value="AAAA">AAAA</option>
            <option value="CAA">CAA</option>
            <option value="CNAME">CNAME</option>
            <option value="MX">MX</option>
            <option value="NS">NS</option>
            <option value="PTR">PTR</option>
            <option value="SOA">SOA</option>
            <option value="SRV">SRV</option>
            <option value="TXT">TXT</option>
          </CommonAppNativeSelect>
        </div>

        <div class="form-group">
          <label class="input-label" for="dns-expected">{{ $t('Expected values') }}</label>
          <input id="dns-expected" v-model="form.expectedValue" type="text" class="input-field" placeholder="93.184.216.34, 93.184.216.35" :disabled="loading" data-testid="dns-expected" />
          <p class="text-xs text-secondary mt-1">{{ $t('Optional, comma-separated. Every value must match a record (or a field of it, such as the MX host). Case and a trailing dot are ignored.') }}</p>
        </div>
      </div>
      <div class="mt-4 space-y-2" data-testid="dns-settings">
        <button type="button" class="btn btn-outline" :disabled="trialLoading || loading || !canEdit || !form.hostname" @click="handleSubmit(true)">{{ trialLoading ? $t('Checking…') : $t('Test lookup') }}</button>
        <p v-if="trialError" role="alert" class="text-red-400">{{ trialError }}</p>
        <p v-if="trialResult" data-testid="dns-trial-result">{{ trialResult.status===1 ? $t('Check passed') : $t('Check failed') }} · <CommonCheckCode :code="trialResult.code" /> · {{ Math.round(trialResult.ping) }} ms</p>
      </div>
    </div>

    <!-- Radius Settings -->
    <div v-if="form.type === 'radius'" class="section-card">
      <h2 class="section-title">{{ $t('Radius Settings') }}</h2>
      
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group">
          <label class="input-label">{{ $t('Username') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.radiusUsername" 
            type="text" 
            class="input-field" 
            :disabled="loading"
          />
        </div>

        <div class="form-group">
          <label class="input-label">{{ $t('Password') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.radiusPassword" 
            type="password" 
            class="input-field" 
            :disabled="loading"
          />
        </div>

        <div class="form-group md:col-span-2">
          <label class="input-label">{{ $t('Shared Secret') }} <span class="text-red-400">*</span></label>
          <input 
            v-model="form.radiusSecret" 
            type="password" 
            class="input-field" 
            :disabled="loading"
          />
        </div>

        <div class="form-group">
          <label class="input-label">{{ $t('Called Station ID') }}</label>
          <input 
            v-model="form.radiusCalledStationId" 
            type="text" 
            class="input-field" 
            :disabled="loading"
          />
        </div>

        <div class="form-group">
          <label class="input-label">{{ $t('Calling Station ID') }}</label>
          <input 
            v-model="form.radiusCallingStationId" 
            type="text" 
            class="input-field" 
            :disabled="loading"
          />
        </div>
      </div>
    </div>

    <!-- Ping Settings -->
    <div v-if="form.type === 'ping'" class="section-card">
      <h2 class="section-title">{{ $t('Ping Settings') }}</h2>
      <p class="text-sm text-secondary">{{ $t('Packet count, packet size and numeric output are not executed by the distributed worker in this deployment. Use an external probe if you need them.') }}</p>
    </div>

    <div v-if="showHttpSettings" class="section-card space-y-4">
      <MonitorAssertionEditor v-model="assertions" :disabled="loading || !canEdit" @validity="assertionsValid=$event" />
      <button type="button" class="btn btn-outline" :disabled="trialLoading || loading || !canEdit || !assertionsValid" @click="handleSubmit(true)">{{ trialLoading ? $t('Checking…') : $t('Test request and assertions') }}</button>
      <p v-if="trialError" role="alert" class="text-red-400">{{ trialError }}</p>
      <div v-if="trialResult"><p>{{ trialResult.status===1 ? $t('Check passed') : $t('Check failed') }} · {{ trialResult.code }} · {{ Math.round(trialResult.ping) }} ms</p><p v-if="trialResult.traceId" class="text-xs text-secondary" data-testid="trial-trace">{{ $t('Trace ID') }}: <a v-if="trialResult.traceUrl" :href="trialResult.traceUrl" target="_blank" rel="noopener noreferrer" class="font-mono text-green-400 hover:underline">{{ trialResult.traceId }}</a><code v-else class="font-mono">{{ trialResult.traceId }}</code></p><MonitorAssertionResults :result="trialResult.assertionResults" /></div>
    </div>
    <!-- Monitor Conditions are not evaluated by this runtime -->
    <div v-if="form.type === 'tcp'" class="section-card space-y-3" data-testid="tcp-settings">
      <p class="text-sm text-secondary">{{ $t('Opens a TCP connection to the host and port and closes it right away. No data is sent. Use Upside Down Mode to alert when a port that should be closed is open.') }}</p>
      <button type="button" class="btn btn-outline" :disabled="trialLoading || loading || !canEdit || !form.hostname || !form.port" @click="handleSubmit(true)">{{ trialLoading ? $t('Checking…') : $t('Test connection') }}</button>
      <p v-if="trialError" role="alert" class="text-red-400">{{ trialError }}</p>
      <p v-if="trialResult" data-testid="tcp-trial-result">{{ trialResult.status===1 ? $t('Check passed') : $t('Check failed') }} · <CommonCheckCode :code="trialResult.code" /> · {{ Math.round(trialResult.ping) }} ms</p>
    </div>

    <div v-if="form.type === 'websocket'" class="section-card space-y-3" data-testid="websocket-settings">
      <h2 class="section-title">{{ $t('WebSocket') }}</h2>
      <p class="text-sm text-secondary">{{ $t('Connects to the ws:// or wss:// URL and completes the WebSocket handshake. Optionally sends a text message and waits for a reply that contains the expected text.') }}</p>
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group">
          <label class="input-label" for="ws-message">{{ $t('Message to send (optional)') }}</label>
          <textarea id="ws-message" v-model="form.body" rows="3" maxlength="4096" class="input-field font-mono text-xs" :placeholder="configuredFields.includes('body') ? $t('Configured — leave blank to keep') : '{&quot;type&quot;:&quot;ping&quot;}'" :disabled="loading" data-testid="ws-message"></textarea>
        </div>
        <div class="form-group">
          <label class="input-label" for="ws-expect">{{ $t('Reply must contain (optional)') }}</label>
          <input id="ws-expect" v-model="form.keyword" type="text" maxlength="500" class="input-field" placeholder="pong" :disabled="loading" data-testid="ws-expect" />
          <p class="text-xs text-secondary mt-1">{{ $t('Without a message, waits for the server to push a matching message.') }}</p>
        </div>
      </div>
      <label class="flex items-center gap-2 cursor-pointer">
        <input v-model="form.ignoreTls" type="checkbox" class="checkbox" :disabled="loading" />
        <span class="text-gray-700 dark:text-gray-300">{{ $t('Ignore TLS/SSL Certificate') }}</span>
      </label>
      <button type="button" class="btn btn-outline" :disabled="trialLoading || loading || !canEdit || (!form.url && !configuredFields.includes('url'))" data-testid="ws-trial" @click="handleSubmit(true)">{{ trialLoading ? $t('Checking…') : $t('Test connection') }}</button>
      <p v-if="trialError" role="alert" class="text-red-400">{{ trialError }}</p>
      <p v-if="trialResult" data-testid="ws-trial-result">{{ trialResult.status===1 ? $t('Check passed') : $t('Check failed') }} · <CommonCheckCode :code="trialResult.code" /> · {{ Math.round(trialResult.ping) }} ms</p>
    </div>

    <div v-if="form.type === 'grpc'" class="section-card space-y-3" data-testid="grpc-settings">
      <h2 class="section-title">{{ $t('gRPC health') }}</h2>
      <p class="text-sm text-secondary">{{ $t('Calls the standard grpc.health.v1.Health/Check method on the host and port. UP when the service reports SERVING. No .proto file is needed.') }}</p>
      <div class="form-group">
        <label class="input-label" for="grpc-service">{{ $t('Service name (optional)') }}</label>
        <input id="grpc-service" v-model="form.grpcServiceName" type="text" maxlength="200" class="input-field" placeholder="my.package.MyService" :disabled="loading" data-testid="grpc-service" />
        <p class="text-xs text-secondary mt-1">{{ $t('Leave empty to check the overall server health.') }}</p>
      </div>
      <label class="flex items-center gap-2 cursor-pointer">
        <input v-model="form.grpcEnableTls" type="checkbox" class="checkbox" :disabled="loading" data-testid="grpc-tls" />
        <span class="text-gray-700 dark:text-gray-300">{{ $t('Use TLS') }}</span>
      </label>
      <label v-if="form.grpcEnableTls" class="flex items-center gap-2 cursor-pointer">
        <input v-model="form.ignoreTls" type="checkbox" class="checkbox" :disabled="loading" />
        <span class="text-gray-700 dark:text-gray-300">{{ $t('Ignore TLS/SSL Certificate') }}</span>
      </label>
      <button type="button" class="btn btn-outline" :disabled="trialLoading || loading || !canEdit || !form.hostname || !form.port" data-testid="grpc-trial" @click="handleSubmit(true)">{{ trialLoading ? $t('Checking…') : $t('Test connection') }}</button>
      <p v-if="trialError" role="alert" class="text-red-400">{{ trialError }}</p>
      <p v-if="trialResult" data-testid="grpc-trial-result">{{ trialResult.status===1 ? $t('Check passed') : $t('Check failed') }} · <CommonCheckCode :code="trialResult.code" /> · {{ Math.round(trialResult.ping) }} ms</p>
    </div>

    <div v-if="supportsConditions" class="section-card">
      <h2 class="section-title">{{ $t('Monitor Conditions') }}</h2>
      <p class="text-sm text-secondary">{{ $t('Custom conditions are not evaluated for this monitor type in this deployment. Use HTTP response assertions (available for HTTP-based monitors) instead.') }}</p>
    </div>

    <!-- Timing -->
    <div class="section-card">
      <h2 class="section-title">{{ $t('Timing') }}</h2>
      
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group">
          <label class="input-label">{{ $t('Check Interval (seconds)') }}</label>
          <input 
            v-model.number="form.interval" :aria-label="$t('Check interval (seconds)')" 
            type="number" 
            class="input-field"
            :disabled="loading"
          />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Timeout (seconds)') }}</label>
          <input 
            v-model.number="form.timeout" :aria-label="$t('Timeout (seconds)')" 
            type="number" 
            class="input-field"
            :disabled="loading"
          />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Alert if response time exceeds (ms)') }}</label>
          <input
            v-model.number="form.responseTimeThreshold"
            type="number"
            min="1"
            max="300000"
            class="input-field"
            :disabled="loading"
            :placeholder="$t('Off')"
          />
          <p class="text-xs text-secondary mt-1">{{ $t('Optional. Sends one alert per hour when a healthy check is slower than this.') }}</p>
          <!-- D9：不用自己猜門檻——跟同時段的平常比 -->
          <label v-if="supportsLatencyAnomaly" class="flex items-start gap-2 mt-2 text-sm text-toned">
            <input v-model="form.latencyAnomalyAlert" type="checkbox" class="mt-1" :disabled="loading" data-testid="latency-anomaly-alert" />
            <span>{{ $t('Also alert when it is unusually slow for this time of day') }}
              <span class="block text-xs text-secondary">{{ $t('Compares the last hour with the same hours over the past 7 days. At most one alert every 3 hours.') }}</span>
            </span>
          </label>
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Retry Interval (seconds)') }}</label>
          <input 
            v-model.number="form.retryInterval" :aria-label="$t('Retry interval (seconds)')" 
            type="number" 
            class="input-field"
            :disabled="loading"
          />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('Max Retries') }}</label>
          <input 
            v-model.number="form.maxretries" :aria-label="$t('Max retries')" 
            type="number" 
            class="input-field"
            :disabled="loading"
          />
        </div>
      </div>
    </div>

    <!-- D6：SLO 與錯誤預算（push 沒有可用率以外的意義也適用；只有 composite 不算） -->
    <div v-if="form.type !== 'composite'" class="section-card space-y-3" data-testid="slo-settings">
      <h2 class="section-title">{{ $t('SLO and error budget') }}</h2>
      <p class="text-sm text-secondary">{{ $t('Set an availability target to track how much downtime is left in the window. You get one alert when the budget burns too fast and one when it runs out.') }}</p>
      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group">
          <label class="input-label">{{ $t('SLO target (%)') }}</label>
          <input v-model="form.sloTarget" type="number" min="50" max="99.999" step="0.001" inputmode="decimal" class="input-field" :placeholder="$t('Off')" :aria-label="$t('SLO target (%)')" data-testid="slo-target" :disabled="loading" />
        </div>
        <div class="form-group">
          <label class="input-label">{{ $t('SLO window') }}</label>
          <CommonAppNativeSelect v-model="form.sloWindowDays" class="select-field" :aria-label="$t('SLO window')" data-testid="slo-window" :disabled="loading || !sloTargetValue">
            <option v-for="days in SLO_WINDOW_DAYS" :key="days" :value="days">{{ $t('{count} days', { count: days }) }}</option>
          </CommonAppNativeSelect>
        </div>
      </div>
      <p v-if="sloTargetValue" class="text-xs text-secondary" data-testid="slo-budget-preview">{{ $t('Error budget: {budget} of downtime per {days} days', { budget: formatBudget((1 - sloTargetValue / 100) * Number(form.sloWindowDays) * 86400000), days: form.sloWindowDays }) }}</p>
      <p v-else-if="form.sloTarget !== '' && form.sloTarget !== null" role="alert" class="text-xs text-red-400">{{ $t('Enter a target between 50 and 99.999.') }}</p>
    </div>

    <!-- Advanced Options -->
    <div class="section-card">
      <h2 class="section-title">{{ $t('Advanced Options') }}</h2>
      
      <label class="flex items-center gap-2 cursor-pointer">
        <input 
          v-model="form.upsideDown" 
          type="checkbox" 
          class="checkbox"
          :disabled="loading"
        />
        <span class="text-gray-700 dark:text-gray-300">{{ $t('Upside Down Mode (alert when UP)') }}</span>
      </label>

      <!-- Certificate Expiry Notification (for HTTP monitors) -->
      <label v-if="showHttpSettings && !form.ignoreTls" class="flex items-center gap-2 cursor-pointer mt-3">
        <input 
          v-model="form.expiryNotification" 
          type="checkbox" 
          class="checkbox"
          :disabled="loading"
        />
        <span class="text-gray-700 dark:text-gray-300">{{ $t('Certificate Expiry Notification') }}</span>
      </label>

      <!-- Resend Notification Interval -->
      <div class="mt-4">
        <label class="input-label">{{ $t('Resend Notification After N Minutes Still Down') }}</label>
        <input 
          v-model.number="form.resendInterval" :aria-label="$t('Resend notification after N minutes still down')" 
          type="number" 
          class="input-field w-32"
          min="0"
          :disabled="loading"
        />
        <p class="text-xs text-gray-400 mt-1">{{ $t('Repeats every N minutes while the monitor stays down. Set to 0 to disable reminders (range 0–1440).') }}</p>
      </div>
    </div>

    <!-- Notifications -->
    <div class="section-card">
      <h2 class="section-title">{{ $t('Notifications') }}</h2>
      
      <p v-if="!notifications || notifications.length === 0" class="text-gray-600 dark:text-gray-400">
        {{ $t('No notifications configured.') }}
        <NuxtLink to="/settings/notifications" class="text-green-400 hover:underline">{{ $t('Setup Notification') }}</NuxtLink>
      </p>

      <p v-if="unconfiguredNotificationCount" role="status" class="text-xs text-amber-500 mb-2">
        {{ unconfiguredNotificationCount === 1 ? $t('1 channel needs configuration before alerts can be delivered.') : $t('{count} channels need configuration before alerts can be delivered.', { count: unconfiguredNotificationCount }) }}
        <NuxtLink to="/settings/notifications" class="underline">{{ $t('Open Settings') }}</NuxtLink>
      </p>

      <div v-if="notifications && notifications.length" class="space-y-3">
        <label 
          v-for="notification in notifications" 
          :key="notification.id" 
          class="flex items-center gap-3 cursor-pointer p-2 rounded hover:bg-gray-100 dark:hover:bg-gray-700/50"
        >
          <input 
            type="checkbox"
            :checked="isNotificationSelected(notification.id)"
            @change="toggleNotification(notification.id)"
            class="checkbox"
            :disabled="loading"
          />
          <span class="text-gray-300 flex-1">{{ notification.name }}</span>
          <span v-if="!Object.values((notification as any).configured||{}).some(Boolean)" class="text-xs text-amber-500" :aria-label="`${notification.name} not configured`">{{ $t('Not configured') }}</span>
          <label
            v-if="isNotificationSelected(notification.id)"
            class="flex items-center gap-1 text-xs text-gray-400"
            :title="$t('Delay this channel by N minutes after a DOWN state (escalation)')"
            @click.stop
          >
            {{ $t('Delay') }}
            <input
              v-model.number="form.notificationDelays[notification.id]"
              type="number"
              min="0"
              max="1440"
              class="w-16 px-1 py-0.5 text-xs bg-gray-800 border border-gray-600 rounded"
              :aria-label="`Delay for ${notification.name} in minutes`"
              @change="form.notificationDelays[notification.id] = Math.max(0, Math.min(1440, Number(form.notificationDelays[notification.id]) || 0))"
            />
            {{ $t('min') }}
          </label>
          <span v-if="notification.isDefault" class="px-2 py-0.5 text-xs bg-green-600 rounded">{{ $t('Default') }}</span>
        </label>
      </div>

      <div class="mt-4">
        <NuxtLink 
          to="/settings/notifications" 
          class="btn btn-outline text-sm"
        >
          <UIcon name="i-heroicons-plus" class="w-4 h-4 mr-1" />
          {{ $t('Setup Notification') }}
        </NuxtLink>
      </div>
    </div>

    <!-- Tags -->
    <div class="section-card">
      <h2 class="section-title">{{ $t('Tags') }}</h2>
      
      <div v-if="!tags || tags.length === 0" class="text-gray-600 dark:text-gray-400">
        {{ $t('No tags available.') }}
        <NuxtLink to="/settings/tags" class="text-green-400 hover:underline">{{ $t('Create Tags') }}</NuxtLink>
      </div>

      <div v-else class="flex flex-wrap gap-2">
        <label 
          v-for="tag in tags" 
          :key="tag.id" 
          class="flex items-center gap-2 cursor-pointer px-3 py-1.5 rounded-full border transition-colors"
          :class="isTagSelected(tag.id) ? 'border-green-500 bg-green-500/20' : 'border-gray-600 hover:border-gray-500'"
        >
          <input 
            type="checkbox"
            :checked="isTagSelected(tag.id)"
            @change="toggleTag(tag.id)"
            class="sr-only"
            :disabled="loading"
          />
          <span 
            class="w-3 h-3 rounded-full" 
            :style="{ backgroundColor: tag.color || '#6b7280' }"
          ></span>
          <span class="text-sm text-gray-300">{{ tag.name }}</span>
        </label>
      </div>
    </div>

    <!-- Parent Group -->
    <div class="section-card">
      <h2 class="section-title">{{ $t('Parent Group') }}</h2>
      
      <CommonAppNativeSelect v-model="form.parent" :aria-label="$t('Parent group')" class="select-field" :disabled="loading">
        <option :value="null">{{ $t('No Parent (Root)') }}</option>
        <option 
          v-for="group in availableGroups" 
          :key="group.id" 
          :value="group.id"
        >
          {{ group.name }}
        </option>
      </CommonAppNativeSelect>
      <p class="text-xs text-gray-400 mt-1">{{ $t('Assign this monitor to a group') }}</p>
    </div>

    <!-- Node Assignment (Cluster Mode) -->
    <div v-if="clusterNodes.length > 0" class="section-card">
      <h2 class="section-title">{{ $t('Node Assignment') }}</h2>
      <p class="text-xs text-amber-500 dark:text-amber-400 mb-3">
        {{ $t('Compatibility fields only: this deployment schedules checks with a shared work queue, so these values are stored but do not choose the executing node.') }}
      </p>

      <div class="grid gap-4 md:grid-cols-2">
        <div class="form-group">
          <label class="input-label">{{ $t('Primary Node') }}</label>
          <CommonAppNativeSelect v-model="form.nodeId" :aria-label="$t('Primary node')" class="select-field" :disabled="loading">
            <option :value="null">{{ $t('Auto (Current Node)') }}</option>
            <option 
              v-for="node in clusterNodes" 
              :key="node.id" 
              :value="node.id"
            >
              {{ node.name || node.id }}
            </option>
          </CommonAppNativeSelect>
          <p class="text-xs text-gray-400 mt-1">{{ $t('Stored for compatibility; not used for scheduling') }}</p>
        </div>

        <div class="form-group">
          <label class="input-label">{{ $t('Assigned Node (Override)') }}</label>
          <CommonAppNativeSelect v-model="form.assignedNode" :aria-label="$t('Assigned node (override)')" class="select-field" :disabled="loading">
            <option :value="null">{{ $t('Use Primary Node') }}</option>
            <option 
              v-for="node in clusterNodes" 
              :key="node.id" 
              :value="node.id"
            >
              {{ node.name || node.id }}
            </option>
          </CommonAppNativeSelect>
          <p class="text-xs text-gray-400 mt-1">{{ $t('Stored for compatibility; failover is automatic') }}</p>
        </div>
      </div>
    </div>

    <!-- Description -->
    <div class="section-card">
      <h2 class="section-title">{{ $t('Description') }}</h2>
      <textarea 
        v-model="form.description" 
        class="input-field" 
        rows="3" 
        :placeholder="$t('Optional description')"
        :disabled="loading"
      ></textarea>
    </div>

    <!-- Submit -->
    <div class="flex justify-end gap-3">
      <button 
        type="button" 
        class="btn btn-outline"
        @click="navigateTo('/monitors')"
        :disabled="loading"
      >
        {{ $t('Cancel') }}
      </button>
      <button 
        type="submit" 
        class="btn btn-primary"
        :disabled="loading || !canEdit || !assertionsValid"
      >
        <UIcon v-if="loading" name="i-heroicons-arrow-path" class="w-4 h-4 animate-spin mr-2" />
        {{ $t(submitLabel) }}
      </button>
    </div>
  </form>
</template>

<script setup lang="ts">
import type { AssertionSet } from '../../shared/types/assertions'
import { CREATABLE_MONITOR_TYPES, RUNTIME_SUPPORTED_MONITOR_TYPES } from '#shared/monitor-types'
import { parseCompositeConfig } from '#shared/composite-monitor'
import { SLO_WINDOW_DAYS, formatBudget, isValidSloTarget } from '#shared/slo'
import { fetchAllMonitors } from '~/utils/status-page-picker'
import BrunoRequestEditor from './BrunoRequestEditor.vue'
import EnvironmentVariablesDialog from './EnvironmentVariablesDialog.vue'
const { t } = (useI18n as any)()
const variableToken = '{' + '{variable}' + '}'
const { canEdit, current: currentWorkspace, environment: currentEnvironment } = useWorkspace()
// Local whitelist: the shared R1 type list also holds legacy/group/manual entries
// that cannot be created from this form.
// 型別清單的唯一來源：shared/monitor-types.ts（P4 型別註冊表）
const creatableTypes = CREATABLE_MONITOR_TYPES
const RUNTIME_SUPPORTED: readonly string[] = RUNTIME_SUPPORTED_MONITOR_TYPES
const bodyUrlTypes = ['browser-flow','site-audit','security-scan','website-security-audit','visual-diff'] as const
interface Props {
  initialData?: any
  loading?: boolean
  submitLabel?: string
  initialType?: string
}

const props = withDefaults(defineProps<Props>(), {
  loading: false,
  submitLabel: 'Create Monitor'
})
// Only preselect a type that this form can actually create; unknown values keep the default.
const presetType = props.initialType && (creatableTypes as readonly string[]).includes(props.initialType) ? props.initialType : ''

const emit = defineEmits(['submit'])
const brunoEditor = ref<any>(null)
const envDialogOpen = ref(false)

/** Send an inserted {{token}} to the Bruno editor's last focused field; otherwise to the URL field. */
function insertEnvToken(token: string) {
  if (form.type === 'bruno' && brunoEditor.value?.insertVariable) {
    brunoEditor.value.insertVariable(token)
    return
  }
  if (showUrlField.value) form.url += token
}
const assertions=ref<AssertionSet|null>(props.initialData?.assertions||null)
const assertionsValid=ref(true),clearSecrets=ref<string[]>([]),trialLoading=ref(false),trialError=ref(''),trialResult=ref<any>(null)
const configuredFields=computed(()=>Object.keys(props.initialData?.configuredSecrets||{}).filter(key=>props.initialData.configuredSecrets[key]))
const brunoEnvironmentId=computed(()=>Number(props.initialData?.environmentId || currentEnvironment.value?.id || 0)||undefined)
const secretFieldNames=['url','body','headers','basicAuthUser','basicAuthPass','authConfig','grpcUrl','grpcBody','grpcMetadata','databaseConnectionString','databaseQuery','mqttUsername','mqttPassword','kafkaBrokers','kafkaUsername','kafkaPassword','rabbitmqNodes','rabbitmqUsername','rabbitmqPassword','redisConnectionString','radiusSecret','dockerDaemon','dockerHost','queryParams']


// Get composables data
const { notifications, fetchNotifications } = useNotifications()
const unconfiguredNotificationCount = computed(() => (notifications.value || []).filter(item => !Object.values((item as any).configured || {}).some(Boolean)).length)
const { tags, fetchTags } = useTags()
const { proxies, fetchProxies } = useProxies()
const { remoteBrowsers, fetchRemoteBrowsers } = useRemoteBrowsers()

// Cluster nodes state
const nodesData = ref<Array<{ id: string; name?: string; healthy?: boolean }>>([])

// Fetch cluster nodes
async function fetchClusterNodes() {
  try {
    const response = await $fetch<Array<{ id: string; name?: string; healthy?: boolean }>>('/api/cluster/nodes')
    nodesData.value = response || []
  } catch (error) {
    console.warn('Failed to fetch cluster nodes, cluster mode may not be enabled:', error)
    nodesData.value = []
  }
}

// Fetch data on mount
onMounted(() => {
  fetchNotifications()
  fetchTags()
  fetchProxies()
  fetchRemoteBrowsers()
  fetchClusterNodes()
})

// Initialize notification IDs from initial data
const initNotificationIds = (): Record<number, boolean> => {
  const ids: Record<number, boolean> = {}
  if (props.initialData?.notificationIDList) {
    for (const id of Object.keys(props.initialData.notificationIDList)) {
      ids[Number(id)] = true
    }
  }
  for(const id of props.initialData?.notifications||[])ids[id]=true
  return ids
}

// Initialize tag IDs from initial data
const initTagIds = (): number[] => {
  if (props.initialData?.tags) {
    return props.initialData.tags.map((t: any) => t.tagId || t.tag?.id || t.tag_id || t.id)
  }
  return []
}

// Initialize HTTP headers from initial data
const initHeaders = (): Array<{ key: string; value: string }> => {
  if (props.initialData?.headers) {
    try {
      const headersObj = typeof props.initialData.headers === 'string' 
        ? JSON.parse(props.initialData.headers) 
        : props.initialData.headers
      return Object.entries(headersObj).map(([key, value]) => ({ 
        key, 
        value: String(value) 
      }))
    } catch {
      return []
    }
  }
  return []
}

// 安全檢查／網站檢查預設一天一次（86400 秒），其餘類型維持每分鐘（60 秒）。
// 既有 monitor 的 interval 優先，不覆蓋使用者已選的值。
const dailyTypes = ['site-audit', 'security-scan', 'website-security-audit', 'site-compare'] as const
const defaultIntervalFor = (type: string): number =>
  (dailyTypes as readonly string[]).includes(type) ? 86400 : 60

const form = reactive({
  type: presetType || props.initialData?.type || 'http',
  name: props.initialData?.name || '',
  url: props.initialData?.url || '',
  hostname: props.initialData?.hostname || '',
  port: props.initialData?.port || 443,
  method: props.initialData?.method || 'GET',
  keyword: props.initialData?.keyword || '',
  invertKeyword: props.initialData?.invertKeyword || false,
  ignoreTls: props.initialData?.ignoreTls || false,
  upsideDown: props.initialData?.upsideDown || false,
  interval: Number(props.initialData?.interval) || defaultIntervalFor(presetType || props.initialData?.type || 'http'),
  timeout: props.initialData?.timeout || 48,
  responseTimeThreshold: props.initialData?.responseTimeThreshold || null,
  sloTarget: props.initialData?.sloTarget ?? '' as number | string | null,
  sloWindowDays: Number(props.initialData?.sloWindowDays) || 30,
  latencyAnomalyAlert: props.initialData?.latencyAnomalyAlert === true,
  retryInterval: props.initialData?.retryInterval || 60,
  maxretries: props.initialData?.maxretries || 0,
  description: props.initialData?.description || '',
  // Notifications & Tags
  notificationIDList: initNotificationIds(),
  notificationDelays: { ...(props.initialData?.notificationDelays || {}) } as Record<number, number>,
  selectedTags: initTagIds(),
  // Certificate expiry notification
  expiryNotification: props.initialData?.expiryNotification || false,
  // Resend notification interval
  resendInterval: props.initialData?.resendInterval || 0,
  // Parent group
  parent: props.initialData?.parent || null,
  // HTTP Advanced
  proxyId: props.initialData?.proxyId || null,
  acceptedStatuscodes: props.initialData?.acceptedStatuscodes?.join(', ') ?? '200-399',
  headers: initHeaders(),
  body: props.initialData?.body || '',
  // JSON Query
  jsonPath: props.initialData?.jsonPath || '',
  expectedValue: props.initialData?.expectedValue || '',
  // gRPC
  grpcUrl: props.initialData?.grpcUrl || '',
  grpcServiceName: props.initialData?.grpcServiceName || '',
  grpcMethod: props.initialData?.grpcMethod || '',
  grpcProtoContent: props.initialData?.grpcProtoContent || '',
  grpcBody: props.initialData?.grpcBody || '',
  grpcEnableTls: props.initialData?.grpcEnableTls || false,
  // Database
  databaseConnectionString: props.initialData?.databaseConnectionString || '',
  databaseQuery: props.initialData?.databaseQuery || '',
  // Docker
  dockerContainer: props.initialData?.dockerContainer || '',
  dockerHost: props.initialData?.dockerHost || (props.initialData?.id ? '' : '/var/run/docker.sock'),
  dockerDaemon: props.initialData?.dockerDaemon || (props.initialData?.id ? '' : 'socket'),
  // MQTT
  mqttTopic: props.initialData?.mqttTopic || '',
  mqttUsername: props.initialData?.mqttUsername || '',
  mqttPassword: props.initialData?.mqttPassword || '',
  mqttSuccessMessage: props.initialData?.mqttSuccessMessage || '',
  // Kafka
  kafkaTopic: props.initialData?.kafkaTopic || '',
  kafkaSaslMechanism: props.initialData?.kafkaSaslMechanism || '',
  kafkaUsername: props.initialData?.kafkaUsername || '',
  kafkaPassword: props.initialData?.kafkaPassword || '',
  // Game
  game: props.initialData?.game || '',
  // SNMP
  snmpCommunity: props.initialData?.snmpCommunity || props.initialData?.radiusSecret || '',
  snmpOid: props.initialData?.snmpOid || '',
  snmpVersion: props.initialData?.snmpVersion || '2c',
  // DNS
  dnsResolveServer: props.initialData?.dnsResolver ?? props.initialData?.dnsResolveServer ?? '1.1.1.1',
  dnsPort: props.initialData?.type === 'dns' ? (props.initialData?.port || 53) : 53,
  dnsResolveType: props.initialData?.dnsRecordType || props.initialData?.dnsResolveType || 'A',
  // Radius
  radiusUsername: props.initialData?.radiusUsername || '',
  radiusPassword: props.initialData?.radiusSecret || '',
  radiusSecret: props.initialData?.radiusSecret || '',
  radiusCalledStationId: props.initialData?.radiusCalledStationId || '',
  radiusCallingStationId: props.initialData?.radiusCallingStationId || '',
  // Ping
  pingCount: props.initialData?.pingCount || props.initialData?.ping_count || 4,
  packetSize: props.initialData?.packetSize || 56,
  pingNumeric: props.initialData?.pingNumeric || props.initialData?.ping_numeric || false,
  // Max Redirects
  maxRedirects: props.initialData?.maxRedirects ?? props.initialData?.maxredirects ?? 10,
  // Authentication
  authMethod: props.initialData?.authMethod || '',
  basicAuthUser: props.initialData?.basicAuthUser || props.initialData?.basic_auth_user || '',
  basicAuthPass: props.initialData?.basicAuthPass || props.initialData?.basic_auth_pass || '',
  authDomain: props.initialData?.authDomain || '',
  authWorkstation: props.initialData?.authWorkstation || '',
  // OAuth2
  oauthTokenUrl: props.initialData?.oauthTokenUrl || props.initialData?.oauth_token_url || '',
  oauthClientId: props.initialData?.oauthClientId || props.initialData?.oauth_client_id || '',
  oauthClientSecret: props.initialData?.oauthClientSecret || props.initialData?.oauth_client_secret || '',
  oauthScopes: props.initialData?.oauthScopes || props.initialData?.oauth_scopes || '',
  oauthAudience: props.initialData?.oauthAudience || props.initialData?.oauth_audience || '',
  // mTLS
  tlsCert: props.initialData?.tlsCert || '',
  tlsKey: props.initialData?.tlsKey || '',
  tlsCa: props.initialData?.tlsCa || '',
  // Cache Bust
  cacheBust: props.initialData?.cacheBust || false,
  // Visual diff（網頁跑版）
  visualViewports: props.initialData?.visualConfig?.viewports?.length
    ? props.initialData.visualConfig.viewports.map((v: any) => ({ label: String(v.label), width: Number(v.width), height: Number(v.height) }))
    : [{ label: 'desktop', width: 1440, height: 900 }, { label: 'mobile', width: 375, height: 812 }],
  visualRequiredSelectors: (props.initialData?.visualConfig?.requiredSelectors || []).map((s: any) => ({
    selector: String(s.selector || ''),
    minCount: Number(s.minCount ?? 1),
    minWidth: s.minWidth == null ? '' : Number(s.minWidth),
    minHeight: s.minHeight == null ? '' : Number(s.minHeight),
  })),
  visualIgnoreSelectors: (props.initialData?.visualConfig?.ignoreSelectors || []).join(', '),
  visualWaitForSelector: props.initialData?.visualConfig?.waitForSelector || '',
  visualWaitTimeoutMs: props.initialData?.visualConfig?.waitTimeoutMs ?? 5000,
  visualSettleMs: props.initialData?.visualConfig?.settleMs ?? 300,
  visualFullPage: props.initialData?.visualConfig?.fullPage ?? true,
  visualDetectBrokenImages: props.initialData?.visualConfig?.detectBrokenImages ?? true,
  visualMaxOverflow: props.initialData?.visualConfig?.maxHorizontalOverflowPx ?? 2,
  visualDiffThreshold: props.initialData?.visualConfig?.diffThreshold ?? 0.02,
  visualMaxDiffPixels: props.initialData?.visualConfig?.maxDiffPixels ?? '',
  visualBaselineStrategy: props.initialData?.visualConfig?.baselineStrategy || 'manual',
  // Remote Browser
  useRemoteBrowser: !!props.initialData?.remoteBrowserId,
  remoteBrowser: props.initialData?.remoteBrowserId ?? null,
  // Monitor Conditions
  conditions: props.initialData?.conditions || [],
  // Node Assignment (Cluster Mode)
  nodeId: props.initialData?.node_id || props.initialData?.nodeId || null,
  assignedNode: props.initialData?.assigned_node || props.initialData?.assignedNode || null,
})

// site-compare: Site A is the shared URL field; these hold Site B + threshold.
// 網站健檢設定表單 ↔ JSON（form.body）雙向同步；JSON 壞掉時表單用預設值顯示、不覆寫
const auditCheckOptions = [
  { id: 'tls', label: 'TLS' }, { id: 'dns', label: 'DNS' }, { id: 'headers', label: 'Headers' }, { id: 'meta', label: 'Metadata' },
  { id: 'links', label: 'Links' }, { id: 'keyword', label: 'Keyword' }, { id: 'crawl', label: 'Robots & sitemap' },
] as const
interface AuditFormConfig { minScore?: number; keyword?: string; expectedStatus?: number; checks?: Record<string, boolean>; [key: string]: unknown }
const bodyObject = computed<Record<string, any>>(() => {
  try { const parsed = JSON.parse(form.body || '{}'); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {} } catch { return {} }
})
/** 合併類型的設定是 { url?, audit: {...}, security: {...} }；舊 site-audit 是整份就是健檢設定 */
const isWsa = computed(() => form.type === 'website-security-audit')
const auditConfig = computed<AuditFormConfig>(() => isWsa.value ? (bodyObject.value.audit || {}) : bodyObject.value)
function withoutUndefined<T extends Record<string, unknown>>(value: T): T {
  for (const key of Object.keys(value)) if (value[key] === undefined) delete value[key]
  return value
}
function setAuditConfig(patch: Partial<AuditFormConfig>): void {
  const next: AuditFormConfig = withoutUndefined({ ...auditConfig.value, ...patch })
  form.body = JSON.stringify(isWsa.value ? { ...bodyObject.value, audit: next } : next, null, 2)
}
interface SecurityFormConfig { minScore?: number; failOn?: string; alertOnNew?: boolean; crawl?: { maxPages: number }; enabled?: boolean; [key: string]: unknown }
const SECURITY_FAIL_LEVELS = ['critical', 'high', 'medium', 'low'] as const
const sevLabelOf = (level: string) => ({ critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' } as Record<string, string>)[level] || level
const securityConfig = computed<SecurityFormConfig>(() => bodyObject.value.security || {})
function setSecurityConfig(patch: Partial<SecurityFormConfig>): void {
  form.body = JSON.stringify({ ...bodyObject.value, security: withoutUndefined({ ...securityConfig.value, ...patch }) }, null, 2)
}
function wsaPartEnabled(kind: 'audit' | 'security'): boolean {
  return bodyObject.value[kind]?.enabled !== false
}
/** 兩半至少留一個：關掉最後一個開著的會被 UI 擋（checkbox disabled），這裡再保險一次 */
function setWsaPart(kind: 'audit' | 'security', enabled: boolean): void {
  const other = kind === 'audit' ? 'security' : 'audit'
  if (!enabled && !wsaPartEnabled(other)) return
  const part = withoutUndefined({ ...(bodyObject.value[kind] || {}), enabled: enabled ? undefined : false })
  form.body = JSON.stringify({ ...bodyObject.value, [kind]: part }, null, 2)
}
function setAuditCheck(id: string, enabled: boolean): void {
  const checks = { ...(auditConfig.value.checks || {}), [id]: enabled }
  setAuditConfig({ checks: Object.values(checks).every(Boolean) ? undefined : checks })
}
function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const value = Math.round(Number(raw))
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}
// 範例（使用者指定 esim.226network.com；競品用同類型的 eSIM 服務）
const AUDIT_EXAMPLE = { url: 'https://esim.226network.com/', competitor: 'https://www.airalo.com/' } as const
function fillAuditExample(): void {
  form.url = AUDIT_EXAMPLE.url
  form.interval = 86400
  if (form.type === 'site-compare') {
    form.name = form.name || 'esim.226network.com vs airalo.com'
    compareUrlB.value = AUDIT_EXAMPLE.competitor
    compareMinScore.value = 60
    compareMode.value = 'lead'
    compareLeadMargin.value = 5
  } else if (isWsa.value) {
    form.name = form.name || `${t('Website Security audit')} · esim.226network.com`
    form.body = JSON.stringify({
      audit: { minScore: 60, checks: { tls: true, dns: true, headers: true, meta: true, links: true, crawl: true } },
      security: { minScore: 60, failOn: 'high', alertOnNew: true },
    }, null, 2)
  } else {
    form.name = form.name || `${t('Website audit')} · esim.226network.com`
    form.body = JSON.stringify({ minScore: 60, checks: { tls: true, dns: true, headers: true, meta: true, links: true, crawl: true } }, null, 2)
  }
}
const compareUrlB = ref('')
const compareMinScore = ref(60)
const compareMode = ref<'both' | 'lead'>('both')
const compareLeadMargin = ref(0)

// On edit, these checkers keep their target URL inside the JSON body (the editor
// DTO hides `url`). Restore it into the visible field, but never overwrite a
// value the user has already entered. Body content may be sensitive: parse it
// locally, never log it or send it anywhere except the existing editor path.
if (props.initialData && bodyUrlTypes.includes(form.type as typeof bodyUrlTypes[number])) {
  try {
    let body: any = props.initialData.body
    if (typeof body === 'string') body = JSON.parse(body)
    if (body && typeof body === 'object' && !Array.isArray(body) && !form.url) {
      const restored = form.type === 'browser-flow' ? body.startUrl : body.url
      if (typeof restored === 'string' && restored) form.url = restored
    }
  } catch {
    // malformed / non-JSON body: leave the URL field empty
  }
}

// On edit, restore site-compare's Site A/B + threshold from the stored config.
// Body content may be sensitive: parse it locally, never log or transmit it.
if (props.initialData && form.type === 'site-compare') {
  try {
    let body: any = props.initialData.body
    if (typeof body === 'string') body = JSON.parse(body)
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      if (!form.url && typeof body.urlA === 'string' && body.urlA) form.url = body.urlA
      if (typeof body.urlB === 'string') compareUrlB.value = body.urlB
      if (typeof body.minScore === 'number') compareMinScore.value = body.minScore
      if (body.mode === 'lead') compareMode.value = 'lead'
      if (typeof body.leadMargin === 'number') compareLeadMargin.value = body.leadMargin
    }
  } catch {
    // malformed / non-JSON body: keep the defaults
  }
}

// P3-D8 組合監控設定（存在 body JSON）；編輯時從既有設定還原
const compositeChildren = ref<number[]>([])
const compositeRule = ref<'all' | 'any' | 'atLeast'>('all')
const compositeMin = ref(1)
const compositeMonitors = ref<Array<{ id: number; name: string; type?: string | null }>>([])
if (props.initialData && form.type === 'composite') {
  const parsed = parseCompositeConfig(props.initialData.body)
  if (parsed.ok) {
    const { config } = parsed as { config: { children: number[]; rule: 'all' | 'any' | 'atLeast'; min: number } }
    compositeChildren.value = config.children
    compositeRule.value = config.rule
    compositeMin.value = config.min
  }
}
const compositeOptions = computed(() => compositeMonitors.value
  .filter(monitor => monitor.id !== props.initialData?.id && monitor.type !== 'composite')
  .map(monitor => ({ label: monitor.name, value: monitor.id })))
const compositeBody = computed(() => JSON.stringify({ children: compositeChildren.value, rule: compositeRule.value, ...(compositeRule.value === 'atLeast' ? { min: Number(compositeMin.value) } : {}) }))
const compositeError = computed(() => {
  if (form.type !== 'composite') return ''
  const parsed = parseCompositeConfig(compositeBody.value)
  return parsed.ok ? '' : (parsed as { error: string }).error
})
watch(() => form.type, async type => {
  if (type !== 'composite' || compositeMonitors.value.length) return
  try {
    compositeMonitors.value = await fetchAllMonitors(cursor =>
      $fetch<any>('/api/v1/monitors', { query: { limit: 200, ...(cursor ? { cursor } : {}) } })) as any
  } catch {
    compositeMonitors.value = []
  }
}, { immediate: true })

const urlVariablePreview = useEnvironmentVariablePreview(toRef(form, 'url'))

const monitorTypes = computed(() => [
  { value: 'http', label: 'HTTP(s)' },
  { value: 'keyword', label: 'HTTP(s) - Keyword' },
  { value: 'json-query', label: 'HTTP(s) - JSON Query' },
  { value: 'elk', label: 'ELK / Elasticsearch' },
  { value: 'bruno', label: t('Bruno (.bru request)') },
  { value: 'browser-flow', label: t('Browser flow (declarative steps)') },
  { value: 'website-security-audit', label: t('Website Security audit (scored)') },
  { value: 'site-compare', label: t('Compare two sites (scored)') },
  { value: 'composite', label: t('Composite (combine monitors)') },
  { value: 'grpc-keyword', label: 'gRPC(s) - Keyword' },
  { value: 'tcp', label: t('TCP Port') },
  { value: 'ping', label: 'Ping' },
  { value: 'dns', label: 'DNS' },
  { value: 'websocket', label: 'WebSocket' },
  { value: 'grpc', label: t('gRPC health') },
  { value: 'push', label: 'Push' },
  { value: 'snmp', label: 'SNMP' },
  { value: 'docker', label: t('Docker Container') },
  { value: 'mongodb', label: 'MongoDB' },
  { value: 'mysql', label: 'MySQL/MariaDB' },
  { value: 'postgres', label: 'PostgreSQL' },
  { value: 'sqlserver', label: 'SQL Server' },
  { value: 'redis', label: 'Redis' },
  { value: 'mqtt', label: 'MQTT' },
  { value: 'kafka', label: t('Kafka Producer') },
  { value: 'rabbitmq', label: 'RabbitMQ' },
  { value: 'steam', label: t('Steam Game Server') },
  { value: 'gamedig', label: t('Game Server (GameDig)') },
  { value: 'radius', label: 'Radius' },
  { value: 'tailscale-ping', label: 'Tailscale Ping' },
])

const httpMethods = [
  { value: 'GET', label: 'GET' },
  { value: 'POST', label: 'POST' },
  { value: 'PUT', label: 'PUT' },
  { value: 'PATCH', label: 'PATCH' },
  { value: 'DELETE', label: 'DELETE' },
  { value: 'HEAD', label: 'HEAD' },
  { value: 'OPTIONS', label: 'OPTIONS' },
]

const gameTypes = [
  { value: 'minecraft', label: 'Minecraft' },
  { value: 'csgo', label: 'CS:GO / CS2' },
  { value: 'tf2', label: 'Team Fortress 2' },
  { value: 'arkse', label: 'ARK: Survival Evolved' },
  { value: 'rust', label: 'Rust' },
  { value: 'valheim', label: 'Valheim' },
  { value: 'terraria', label: 'Terraria' },
  { value: 'garrysmod', label: "Garry's Mod" },
  { value: 'dayz', label: 'DayZ' },
  { value: '7d2d', label: '7 Days to Die' },
]

// Computed properties for conditional fields
const showUrlField = computed(() => 
  ['http', 'keyword', 'json-query', 'elk', 'visual-diff', 'browser-flow', 'site-audit', 'site-compare', 'security-scan', 'website-security-audit', 'websocket'].includes(form.type)
)

const showHostnameField = computed(() => 
  ['tcp', 'ping', 'dns', 'grpc', 'mqtt', 'kafka', 'rabbitmq', 'steam', 'gamedig', 'radius', 'tailscale-ping'].includes(form.type)
)

const showPortField = computed(() => 
  ['tcp', 'grpc', 'mqtt', 'kafka', 'rabbitmq', 'steam', 'gamedig', 'radius'].includes(form.type)
)

const showHttpSettings = computed(() => 
  ['http', 'keyword', 'json-query', 'elk'].includes(form.type)
)

const showDatabaseSettings = computed(() => 
  ['mongodb', 'mysql', 'postgres', 'sqlserver', 'redis'].includes(form.type)
)

// Monitor types that support conditions
const supportsConditions = computed(() => 
  ['grpc-keyword', 'tcp', 'dns', 'mqtt', 'snmp', 'visual-diff'].includes(form.type)
)

// D9：延遲異常告警只對 ping 是毫秒的類型有意義（分數型、push、組合監控不適用）
const supportsLatencyAnomaly = computed(() => !['website-security-audit', 'site-audit', 'security-scan', 'site-compare', 'push', 'composite'].includes(form.type))
// D6：SLO 目標（空白＝關閉）
const sloTargetValue = computed<number | null>(() => {
  if (form.sloTarget === '' || form.sloTarget === null || form.sloTarget === undefined) return null
  const value = Number(form.sloTarget)
  return isValidSloTarget(value) ? value : null
})
const advancedConfigTypes = ['browser-flow', 'site-audit', 'site-compare', 'security-scan', 'website-security-audit'] as const
const showAdvancedConfig = computed(() => advancedConfigTypes.includes(form.type as typeof advancedConfigTypes[number]))
const advancedConfigCollapsed = computed(() => ['website-security-audit', 'site-audit', 'site-compare'].includes(form.type))
const advancedConfigError = ref('')
const advancedExamples = computed<Record<string, string>>(() => ({
  'browser-flow': t('Declarative steps: goto → click → assertVisible'),
  'site-audit': t('minScore + checks (optional)'),
  'site-compare': t('Site A / Site B / minScore; UP only when both sites meet the threshold'),
  'security-scan': t('minScore + categories, failOn, ignoreRules, alertOnNew and crawl (optional)'),
  'website-security-audit': t('audit: minScore + checks; security: minScore, failOn, ignoreRules, alertOnNew, crawl; set enabled: false to skip a part'),
}))
const advancedDefaults: Record<string, string> = {
  'browser-flow': JSON.stringify({ steps: [
    { action: 'goto', value: '{{baseUrl}}' },
    { action: 'assertVisible', selector: 'body' },
  ] }, null, 2),
  'site-audit': JSON.stringify({ minScore: 60 }, null, 2),
  'site-compare': JSON.stringify({ checks: { tls: true, headers: true, meta: true }, expectedStatus: 200 }, null, 2),
  'security-scan': JSON.stringify({ minScore: 60, failOn: 'high', ignoreRules: [], alertOnNew: true, crawl: { maxPages: 5 } }, null, 2),
  'website-security-audit': JSON.stringify({ audit: { minScore: 60 }, security: { minScore: 60, failOn: 'high', ignoreRules: [], alertOnNew: true } }, null, 2),
}
function loadAdvancedExample() {
  form.body = advancedDefaults[form.type] || '{}'
  advancedConfigError.value = ''
}

const showVisualSettings = computed(() => form.type === 'visual-diff')
const visualConfigError = ref('')
const addVisualViewport = () => form.visualViewports.push({ label: `v${form.visualViewports.length + 1}`, width: 800, height: 600 })
const removeVisualViewport = (index: number | string) => {
  if (form.visualViewports.length > 1) form.visualViewports.splice(Number(index), 1)
}
const addVisualSelector = () => form.visualRequiredSelectors.push({ selector: '', minCount: 1, minWidth: '', minHeight: '' })
const removeVisualSelector = (index: number | string) => form.visualRequiredSelectors.splice(Number(index), 1)

const databasePlaceholder = computed(() => {
  switch (form.type) {
    case 'mongodb': return 'mongodb://user:pass@localhost:27017/db'
    case 'mysql': return 'mysql://user:pass@localhost:3306/db'
    case 'postgres': return 'postgresql://user:pass@localhost:5432/db'
    case 'sqlserver': return 'Server=localhost;Database=db;User Id=user;Password=pass;'
    case 'redis': return 'redis://user:pass@localhost:6379'
    default: return ''
  }
})

// Notification selection methods
const isNotificationSelected = (id: number) => {
  return !!form.notificationIDList[id]
}

const toggleNotification = (id: number) => {
  if (form.notificationIDList[id]) {
    delete form.notificationIDList[id]
  } else {
    form.notificationIDList[id] = true
  }
}

// Tag selection methods
const isTagSelected = (id: number) => {
  return form.selectedTags.includes(id)
}

const toggleTag = (id: number) => {
  const index = form.selectedTags.indexOf(id)
  if (index > -1) {
    form.selectedTags.splice(index, 1)
  } else {
    form.selectedTags.push(id)
  }
}

// HTTP Headers management
const addHeader = () => {
  form.headers.push({ key: '', value: '' })
}

const removeHeader = (index: number) => {
  form.headers.splice(index, 1)
}

// Available groups for parent selection
const availableGroups = ref<{ id: number; name: string }[]>([])
onMounted(async () => {
  try {
    const result = await $fetch<any>('/api/v1/groups')
    availableGroups.value = (result?.data || []).map((group: any) => ({ id: Number(group.id), name: String(group.name || group.id) }))
  } catch {
    availableGroups.value = []
  }
})

// Cluster nodes for node assignment
const clusterNodes = computed(() => {
  // Return nodes fetched from /api/cluster/nodes
  return nodesData.value
})

const handleSubmit = async (trial=false) => {
  if (!canEdit.value || !assertionsValid.value) return
  // SLO 目標填了但不合法：不送出（錯誤訊息已在 SLO 區塊顯示）
  if (form.sloTarget !== '' && form.sloTarget !== null && form.sloTarget !== undefined && !sloTargetValue.value && form.type !== 'composite') return
  // UI-mode edits only live in the child component until serialized back to .bru.
  if (form.type === 'bruno' && brunoEditor.value?.sync) {
    try { await brunoEditor.value.sync() }
    catch (failure: any) { trialError.value = failure?.message || t('Unable to serialize the Bruno request'); return }
  }
  const data: any = {
    type: form.type,
    name: form.name,
    interval: form.interval,
    timeout: form.timeout,
    responseTimeThreshold: form.responseTimeThreshold && form.responseTimeThreshold > 0 ? Number(form.responseTimeThreshold) : null,
    // 空白＝不追蹤 SLO；不合法的值在畫面上就擋（下面 submit 檢查）
    sloTarget: form.type === 'composite' ? null : sloTargetValue.value,
    sloWindowDays: form.type !== 'composite' && sloTargetValue.value ? Number(form.sloWindowDays) : null,
    latencyAnomalyAlert: supportsLatencyAnomaly.value && form.latencyAnomalyAlert === true,
    retryInterval: form.retryInterval,
    maxretries: form.maxretries,
    description: form.description || null,
    upsideDown: form.upsideDown,
  }

  // Bruno monitors keep the declarative .bru request in body even though they
  // have no URL field; assign it unconditionally so create + trial both work.
  if (form.type === 'bruno') data.body = form.body
  // WebSocket：body 是連上後要送的文字（空白＝只做握手）。body 是加密欄位：編輯時空白＝保留原值（下方 secretFieldNames 會刪掉空字串），要清除用「Clear configured body」
  if (form.type === 'websocket') data.body = form.body
  if (form.type === 'composite') {
    if (compositeError.value) return // 錯誤已顯示在組合監控區塊
    data.body = compositeBody.value
  }
  if (showAdvancedConfig.value) {
    try {
      const config = JSON.parse(form.body || '{}')
      if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error(t('root must be an object'))
      if (form.type === 'site-compare') {
        // site-compare's strict schema accepts only urlA/urlB/minScore plus the
        // optional scoring tweaks; keep those and drop any stray editor keys.
        const { checks, keyword, expectedStatus } = config
        data.body = JSON.stringify({
          urlA: form.url,
          urlB: compareUrlB.value,
          minScore: Number(compareMinScore.value),
          ...(compareMode.value === 'lead' ? { mode: 'lead', leadMargin: Math.max(0, Math.min(50, Math.round(Number(compareLeadMargin.value) || 0))) } : {}),
          ...(checks !== undefined ? { checks } : {}),
          ...(keyword !== undefined ? { keyword } : {}),
          ...(expectedStatus !== undefined ? { expectedStatus } : {}),
        })
      } else {
        // browser-flow's schema is .strict() and only accepts startUrl; a stray
        // `url` key is rejected as CONFIG_ERROR. Other advanced checkers keep `url`.
        const urlKey = form.type === 'browser-flow' ? 'startUrl' : 'url'
        // Keep a startUrl/url already stored in the config when no URL is entered.
        data.body = JSON.stringify(form.url ? { ...config, [urlKey]: form.url } : config)
      }
      advancedConfigError.value = ''
    } catch (error: any) {
      advancedConfigError.value = t('Invalid JSON config: {error}', { error: error?.message || String(error) })
      return
    }
  }

  // HTTP-based monitors
  if (showUrlField.value) {
    data.url = form.url
    data.method = form.method
    data.keyword = form.keyword || null
    data.invertKeyword = form.invertKeyword
    data.ignoreTls = form.ignoreTls
    
    // Proxy
    data.proxyId = form.proxyId
    
    // Accepted status codes - parse the comma-separated string
    {
      data.acceptedStatuscodes = form.acceptedStatuscodes
        .split(',')
        .map((s: string) => s.trim())
        .filter((s: string) => s)
    }
    
    // HTTP Headers - convert array to object
    if (form.headers.length > 0) {
      const headersObj: Record<string, string> = {}
      form.headers.forEach((h: { key: string; value: string }) => {
        if (h.key) {
          headersObj[h.key] = h.value
        }
      })
      if (Object.keys(headersObj).length > 0) {
        data.headers = headersObj
      }
    }
    
    // Request body for HTTP-based monitors. Bruno stores its .bru request in
    // body too, but Bruno is not in showUrlField, so it is assigned below.
    if (form.body && ['POST', 'PUT', 'PATCH'].includes(form.method)) {
      data.body = form.body
    }

    // An explicit None selection must disable existing credentials.
    data.authMethod=form.authMethod||'none'
    if (form.authMethod) {
      data.authMethod = form.authMethod
      
      // Basic Auth / NTLM
      if (form.authMethod === 'basic' || form.authMethod === 'ntlm') {
        data.basicAuthUser = form.basicAuthUser || undefined
        data.basicAuthPass = form.basicAuthPass || undefined
        
        if (form.authMethod === 'ntlm') {
          data.authDomain = form.authDomain || undefined
          data.authWorkstation = form.authWorkstation || undefined
        }
      }
      
      // OAuth2
      if (form.authMethod === 'oauth2-cc') {
        if(form.oauthTokenUrl || form.oauthClientId || form.oauthClientSecret) data.authConfig={tokenUrl:form.oauthTokenUrl,clientId:form.oauthClientId,clientSecret:form.oauthClientSecret,scopes:form.oauthScopes||undefined,audience:form.oauthAudience||undefined}
      }
      
      // mTLS
      if (form.authMethod === 'mtls') {
        data.tlsCert = form.tlsCert
        data.tlsKey = form.tlsKey
        data.tlsCa = form.tlsCa || undefined
      }
    }
  }

  // JSON Query specific
  if (form.type === 'json-query') {
    data.jsonPath = form.jsonPath
    data.expectedValue = form.expectedValue
  }

  // gRPC specific
  if (form.type === 'grpc') {
    data.grpcServiceName = form.grpcServiceName.trim() || null
    data.grpcEnableTls = form.grpcEnableTls === true
    data.ignoreTls = form.grpcEnableTls === true && form.ignoreTls === true
  }
  if (form.type === 'grpc-keyword') {
    data.grpcUrl = form.grpcUrl
    data.grpcServiceName = form.grpcServiceName
    data.grpcMethod = form.grpcMethod
    data.grpcProtoContent = form.grpcProtoContent || undefined
    data.grpcBody = form.grpcBody || undefined
    data.grpcEnableTls = form.grpcEnableTls
    data.keyword = form.keyword || null
    data.invertKeyword = form.invertKeyword
  }

  // Hostname-based monitors
  if (showHostnameField.value) {
    data.hostname = form.hostname
  }

  // Port-based monitors
  if (showPortField.value) {
    data.port = form.port
  }

  // Database monitors
  if (showDatabaseSettings.value) {
    data.databaseConnectionString = form.databaseConnectionString
    data.databaseQuery = form.databaseQuery || undefined
  }

  // Docker specific
  if (form.type === 'docker') {
    data.dockerContainer = form.dockerContainer
    data.dockerHost = form.dockerHost
    data.dockerDaemon = form.dockerDaemon
  }

  // MQTT specific
  if (form.type === 'mqtt') {
    data.mqttTopic = form.mqttTopic || undefined
    data.mqttUsername = form.mqttUsername || undefined
    data.mqttPassword = form.mqttPassword || undefined
    data.mqttSuccessMessage = form.mqttSuccessMessage || undefined
  }

  // Kafka specific
  if (form.type === 'kafka') {
    data.kafkaTopic = form.kafkaTopic || undefined
    data.kafkaSaslMechanism = form.kafkaSaslMechanism || undefined
    data.kafkaUsername = form.kafkaUsername || undefined
    data.kafkaPassword = form.kafkaPassword || undefined
  }

  // Game server specific
  if (form.type === 'gamedig') {
    data.game = form.game
  }

  // SNMP specific
  if (form.type === 'snmp') {
    data.radiusSecret = form.snmpCommunity // Community string uses the sealed secret field
    data.snmpOid = form.snmpOid
    data.snmpVersion = form.snmpVersion
    data.expectedValue = form.expectedValue
  }

  // DNS specific
  if (form.type === 'dns') {
    data.dnsResolver = form.dnsResolveServer.trim() || null
    data.port = form.dnsPort
    data.dnsRecordType = form.dnsResolveType
    data.expectedValue = form.expectedValue.trim() || null
  }

  // Radius specific
  if (form.type === 'radius') {
    data.radiusUsername = form.radiusUsername
    data.radiusSecret = form.radiusSecret || form.radiusPassword
    data.radiusCalledStationId = form.radiusCalledStationId || undefined
    data.radiusCallingStationId = form.radiusCallingStationId || undefined
  }

  // Visual diff（網頁跑版）
  if (showVisualSettings.value) {
    const viewports = form.visualViewports.map((v) => ({
      label: String(v.label || '').trim(),
      width: Number(v.width),
      height: Number(v.height),
    }))
    const requiredSelectors = form.visualRequiredSelectors
      .filter((s) => String(s.selector || '').trim())
      .map((s) => ({
        selector: String(s.selector).trim(),
        minCount: Number(s.minCount) || 1,
        ...(s.minWidth !== '' && s.minWidth != null ? { minWidth: Number(s.minWidth) } : {}),
        ...(s.minHeight !== '' && s.minHeight != null ? { minHeight: Number(s.minHeight) } : {}),
      }))
    const ignoreSelectors = form.visualIgnoreSelectors.split(',').map((s) => s.trim()).filter(Boolean)
    const candidate: any = {
      viewports,
      requiredSelectors,
      ignoreSelectors,
      waitForSelector: String(form.visualWaitForSelector || '').trim() || null,
      waitTimeoutMs: Number(form.visualWaitTimeoutMs),
      settleMs: Number(form.visualSettleMs),
      fullPage: form.visualFullPage,
      detectBrokenImages: form.visualDetectBrokenImages,
      maxHorizontalOverflowPx: Number(form.visualMaxOverflow),
      diffThreshold: Number(form.visualDiffThreshold),
      baselineStrategy: form.visualBaselineStrategy,
    }
    if (form.visualMaxDiffPixels !== '' && form.visualMaxDiffPixels != null) {
      candidate.maxDiffPixels = Number(form.visualMaxDiffPixels)
    }
    // 基本的客戶端檢查；完整驗證由 createMonitorSchema 在 server 端做。
    if (!viewports.length || viewports.some((v) => !v.label || !v.width || !v.height) || new Set(viewports.map((v) => v.label)).size !== viewports.length) {
      visualConfigError.value = t('Add at least one viewport; labels must be unique and width/height must not be empty.')
      return
    }
    if (candidate.diffThreshold < 0 || candidate.diffThreshold > 1) {
      visualConfigError.value = t('Diff threshold must be between 0 and 1.')
      return
    }
    visualConfigError.value = ''
    data.visualConfig = candidate
  }

  // Max redirects for HTTP
  if (showHttpSettings.value) {
    data.maxRedirects = form.maxRedirects
    data.cacheBust = form.cacheBust
    
    // Remote Browser (for keyword monitoring)
    if (form.type === 'keyword' && form.useRemoteBrowser) {
      data.remoteBrowserId = form.remoteBrowser == null ? null : Number(form.remoteBrowser)
    }
  }

  data.notifications=Object.keys(form.notificationIDList).filter(id=>form.notificationIDList[Number(id)]).map(Number)
  data.notificationDelays=Object.fromEntries(Object.entries(form.notificationDelays).filter(([id,value])=>data.notifications.includes(Number(id))&&Number(value)>0).map(([id,value])=>[String(id),Number(value)]))
  data.tags=[...form.selectedTags]

  // Certificate expiry notification
  if (showHttpSettings.value && !form.ignoreTls) {
    data.expiryNotification = form.expiryNotification
  }

  // Resend notification interval
  data.resendInterval = form.resendInterval || 0

  // Parent group
  if (form.parent) {
    data.parent = form.parent
  }

  // Node assignment (Cluster Mode)
  if (form.nodeId) {
    data.nodeId = form.nodeId
  }
  if (form.assignedNode) {
    data.assignedNode = form.assignedNode
  }

  if(showHttpSettings.value)data.assertions=assertions.value
  if(props.initialData?.id){
    data.clearSecrets=[...clearSecrets.value]
    for(const key of secretFieldNames)if(data[key]===''||data[key]===undefined)delete data[key]
  }
  if(trial){
    trialLoading.value=true;trialError.value='';trialResult.value=null
    try{const response=await $fetch<any>(props.initialData?.id?`/api/v1/monitors/${props.initialData.id}/test`:'/api/v1/monitors/test',{method:'POST',body:data});trialResult.value=response.data}
    catch(error:any){trialError.value=error.data?.message||t('Trial failed')}
    finally{trialLoading.value=false}
    return
  }
  emit('submit', data)
}

// 切換監控類型時，若使用者還沒手動改過間隔，就跟著新類型的預設調整。
// 一旦 interval 偏離預設（60 / 86400），視為使用者已選，不再自動覆蓋。
watch(() => form.type, (next) => {
  if (form.interval === 60 || form.interval === 86400) form.interval = defaultIntervalFor(next)
})
</script>

<style scoped>
.section-title {
  font-size: 1.125rem;
  font-weight: 600;
  margin-bottom: 1rem;
  color: var(--text-primary);
}

.form-group {
  margin-bottom: 0;
}

.input-label {
  display: block;
  font-weight: 500;
  margin-bottom: 0.5rem;
  color: var(--text-secondary);
  font-size: 0.875rem;
}

.checkbox {
  width: 1rem;
  height: 1rem;
  background-color: rgb(31 41 55);
  border: 1px solid rgb(75 85 99);
  border-radius: 0.25rem;
  cursor: pointer;
}

.checkbox:checked {
  background-color: rgb(16 185 129);
  border-color: rgb(16 185 129);
}

.checkbox:focus {
  outline: none;
  box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.3);
}
</style>

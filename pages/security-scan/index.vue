<template>
  <div class="page-container security-scan-page">
    <NuxtLink :to="localePath('/security')" class="link inline-flex items-center gap-1 text-sm mb-2" data-testid="back-to-security-overview">
      <UIcon name="i-heroicons-arrow-left" class="w-4 h-4" aria-hidden="true" />{{ $t('Security overview') }}
    </NuxtLink>
    <div class="mb-5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div class="min-w-0">
        <h1 class="text-2xl font-bold text-primary">{{ $t('Security scan') }}</h1>
        <p class="text-secondary mt-1">{{ riskHint }}</p>
      </div>
      <NuxtLink :to="localePath('/dashboard')" class="btn btn-secondary btn-sm shrink-0 whitespace-nowrap self-start">{{ $t('Back to dashboard') }}</NuxtLink>
    </div>

    <!-- 三個模式：分段切換，目前這頁標成主要色；手機上三顆平分一列 -->
    <nav class="mode-nav grid grid-cols-3 gap-1 p-1 mb-6 rounded-lg sm:inline-grid" :aria-label="$t('Audit and security modes')" data-testid="scan-mode-nav">
      <NuxtLink v-for="link in auditNavLinks" :key="link.key" :to="localePath(link.to)"
        class="btn btn-sm justify-center text-center"
        :class="activeMode === link.key ? 'btn-primary' : 'btn-ghost-mode'"
        :aria-current="activeMode === link.key ? 'page' : undefined">
        {{ $t(link.label) }}
      </NuxtLink>
    </nav>

    <section class="card card-body mb-6 min-w-0" data-testid="scan-form">
      <div class="grid gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label class="block min-w-0">
          <span class="text-sm text-toned">{{ $t('Target URL') }}</span>
          <input v-model="url" type="url" maxlength="8192" :aria-label="$t('Target URL')" class="input-field mt-1 font-mono text-sm" placeholder="https://esim.226network.com/" />
        </label>
        <button type="button" class="btn btn-secondary justify-self-start" @click="useSampleTarget">{{ $t('Use sample') }}</button>
        <span v-if="urlError" role="alert" class="sm:col-span-2 block text-xs text-red-500 dark:text-red-400">{{ urlError }}</span>
        <span v-else class="sm:col-span-2 block text-xs text-tertiary">{{ $t('Only http(s) targets. Private, loopback and metadata addresses are always blocked.') }}</span>
      </div>

      <fieldset class="mt-5">
        <legend class="text-sm text-toned mb-1.5">{{ $t('Scan profile') }}</legend>
        <div class="flex flex-wrap gap-x-6 gap-y-2">
          <label class="flex items-center gap-1.5 text-sm text-toned">
            <input v-model="profile" type="radio" value="passive" :aria-label="$t('Passive profile')" /> {{ $t('Passive') }}
            <span class="text-tertiary">{{ $t('(browser-like requests)') }}</span>
          </label>
          <label class="flex items-center gap-1.5 text-sm text-toned">
            <input v-model="profile" type="radio" value="active_light" :aria-label="$t('Active light profile')" :disabled="usageMode === 'personal'" /> {{ $t('Active light') }}
            <span class="text-tertiary">{{ $t('(needs ownership proof)') }}</span>
          </label>
        </div>
        <p class="text-xs text-tertiary mt-1.5">
          {{ usageMode === 'personal'
            ? $t('Personal mode keeps scans passive. Active light is available in company mode after ownership verification.')
            : $t('Company mode allows a small, bounded set of HEAD probes once ownership is verified.') }}
        </p>
      </fieldset>

      <div v-if="profile === 'active_light'" class="mt-4 p-3 rounded-lg border border-amber-500/40 bg-amber-500/5">
        <p class="text-sm text-toned mb-2">{{ $t('Prove ownership once (valid 90 days). Do not scan systems you do not own or have written permission to test.') }}</p>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" class="btn btn-secondary" :disabled="issuing || !urlValid" @click="issueToken">
            {{ issuing ? $t('Issuing…') : $t('Get verification code') }}
          </button>
          <CommonAppNativeSelect v-model="verifyMethod" :aria-label="$t('Verification method')" class="input-field w-auto">
            <option value="dns-txt">DNS TXT</option>
            <option value="well-known">{{ $t('Well-known file') }}</option>
          </CommonAppNativeSelect>
        </div>
        <div v-if="issued" class="mt-3 text-sm font-mono space-y-1">
          <p v-for="(line, index) in issued.instructions" :key="index" class="text-secondary break-all">{{ line }}</p>
        </div>
        <label class="block mt-3">
          <span class="text-sm text-toned">{{ $t('Verification token') }}</span>
          <input v-model="token" type="text" maxlength="128" :aria-label="$t('Verification token')" class="input-field mt-1 font-mono text-sm" placeholder="sealscan-…" />
        </label>
      </div>

      <fieldset class="mt-5">
        <legend class="text-sm text-toned mb-1.5">{{ $t('Checks to run') }}</legend>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2" data-testid="scan-categories">
          <label v-for="item in categories" :key="item.id" class="flex items-center gap-1.5 text-sm text-toned min-w-0">
            <input v-model="enabled[item.id]" type="checkbox" :aria-label="$t('Enable {name} check', { name: item.id })" /> <span class="truncate">{{ $t(item.label) }}</span>
          </label>
        </div>
      </fieldset>

      <div class="mt-5 grid gap-4 md:grid-cols-2">
        <div class="option-box rounded-lg p-3 min-w-0" data-testid="crawl-options">
          <label class="flex items-center gap-2 text-sm text-toned">
            <input v-model="crawlEnabled" type="checkbox" data-testid="crawl-enabled" /> {{ $t('Also scan same-site pages') }}
          </label>
          <label v-if="crawlEnabled" class="block text-sm text-toned mt-2">
            {{ $t('Max pages (2–25)') }}
            <span class="block w-28 mt-1"><input v-model.number="crawlPages" type="number" min="2" max="25" :aria-label="$t('Max pages to crawl')" class="input-field" data-testid="crawl-pages" /></span>
          </label>
          <span class="block text-xs text-tertiary mt-2">{{ $t('Follows links on the same origin (GET only, up to depth 2, 30 seconds), honours robots.txt and skips logout or delete links. Each page gets the passive header, cookie, mixed-content and form checks.') }}</span>
        </div>
        <!-- S8：登入後掃描（參考 ZAP 的已驗證掃描）：憑證取自目前環境的機密，只附加在同 origin 的請求 -->
        <div class="option-box rounded-lg p-3 min-w-0" data-testid="auth-options">
          <label class="flex items-center gap-2 text-sm text-toned">
            <input v-model="authEnabled" type="checkbox" data-testid="auth-enabled" @change="authEnabled && loadSecretNames()" /> {{ $t('Scan as a signed-in user') }}
          </label>
          <template v-if="authEnabled">
            <div class="grid gap-3 sm:grid-cols-2 mt-2">
              <label class="block min-w-0 text-sm text-toned">
                {{ $t('Send as') }}
                <CommonAppNativeSelect v-model="authHeader" class="select-field mt-1" data-testid="auth-header" :aria-label="$t('Send as')">
                  <option value="cookie">Cookie</option>
                  <option value="authorization">Authorization</option>
                </CommonAppNativeSelect>
              </label>
              <label class="block min-w-0 text-sm text-toned">
                {{ $t('Environment secret') }}
                <CommonAppNativeSelect v-model="authSecret" class="select-field mt-1" data-testid="auth-secret" :aria-label="$t('Environment secret')">
                  <option value="">{{ $t('Choose a secret…') }}</option>
                  <option v-for="name in secretNames" :key="name" :value="name">{{ name }}</option>
                </CommonAppNativeSelect>
              </label>
            </div>
            <span v-if="!secretNames.length" class="block text-xs text-amber-600 dark:text-amber-400 mt-2">{{ $t('This environment has no secrets yet. Add one (for example SESSION_COOKIE) under environment variables.') }}</span>
          </template>
          <span class="block text-xs text-tertiary mt-2">{{ $t('The value is read on the server and sent only to the scanned origin — never to other sites, redirects to other origins, or the report. Use a dedicated low-privilege test account.') }}</span>
        </div>
      </div>

      <div class="mt-4 grid gap-4 sm:grid-cols-2">
        <label class="block min-w-0">
          <span class="text-sm text-toned">{{ $t('Active probe limit (0–6)') }}</span>
          <span class="block w-32 mt-1"><input v-model.number="maxProbes" type="number" min="0" max="6" :aria-label="$t('Active probe limit')" class="input-field" /></span>
          <span class="block text-xs text-tertiary mt-1">{{ $t('Each probe is one HEAD request to a well-known path; only sent after ownership is verified.') }}</span>
        </label>
        <label class="block min-w-0">
          <span class="text-sm text-toned">{{ $t('Schedule threshold (0–100)') }}</span>
          <span class="block w-32 mt-1"><input v-model.number="minScore" type="number" min="0" max="100" :aria-label="$t('Schedule threshold')" class="input-field" /></span>
          <span class="block text-xs text-tertiary mt-1">{{ $t('Scheduled passive runs turn the monitor DOWN when the score is below {score}; the score itself becomes the heartbeat.', { score: clampedMinScore }) }}</span>
        </label>
      </div>

      <p v-if="error" role="alert" class="text-sm text-red-500 dark:text-red-400 mt-4 break-words">{{ error }}</p>
      <div class="scan-actions flex flex-wrap items-center gap-2 mt-5 pt-4">
        <button type="button" class="btn btn-primary" :disabled="!canRun" title="Ctrl/Cmd + Enter" @click="run">
          {{ busy ? $t('Scanning…') : $t('Run scan') }}
          <span class="text-xs opacity-70 ml-1 hidden sm:inline">⌘/Ctrl + Enter</span>
        </button>
        <template v-if="report && (profile === 'passive' || verifiedActive)">
          <label class="flex items-center gap-1.5 text-sm text-toned">{{ $t('Schedule') }}
            <CommonAppNativeSelect :model-value="scheduleInterval" :aria-label="$t('Schedule interval')" class="input-field w-auto text-sm" @change="changeScheduleInterval">
              <option :value="0">{{ $t('Off (manual only)') }}</option>
              <option :value="300">{{ $t('Every 5 minutes') }}</option>
              <option :value="900">{{ $t('Every 15 minutes') }}</option>
              <option :value="3600">{{ $t('Every hour') }}</option>
              <option :value="86400">{{ $t('Once a day') }}</option>
            </CommonAppNativeSelect>
          </label>
          <button type="button" class="btn btn-secondary" :disabled="!canSchedule" @click="schedule">
            {{ scheduling ? $t('Scheduling…') : $t('Schedule') }}
          </button>
          <span v-if="verifiedActive" class="basis-full text-xs text-tertiary" data-testid="schedule-exposure-note">{{ $t('Scheduled runs re-check ownership with the saved verification code and probe these paths at most once every 24 hours.') }}</span>
        </template>
        <!-- 不必先掃描：帶網址開「新增監控」（網站安全健檢、只勾安全掃描），在表單裡調整後再建立 -->
        <NuxtLink v-if="urlValid" :to="monitorFormLinkFor('security-scan', url)" class="btn btn-secondary" data-testid="schedule-in-form"
          :title="$t('Open the monitor form with this URL to adjust the settings before creating it')">{{ $t('Adjust in the monitor form') }}</NuxtLink>
      </div>
    </section>
    <section v-if="report" ref="reportRoot" class="card card-body mb-6 print-report-root min-w-0" data-testid="scan-report">
      <div class="flex flex-col gap-4 sm:flex-row sm:items-start mb-3">
        <div class="gauge" :style="{ '--gauge-value': `${report.score * 3.6}deg`, '--gauge-color': gradeColor(report.grade) }"
          role="img" :aria-label="$t('Security score {score} out of 100, grade {grade}', { score: report.score, grade: report.grade })">
          <div class="gauge-inner"><strong>{{ report.score }}</strong><span>/ 100</span></div>
        </div>
        <div class="flex-1 min-w-0">
          <div class="flex flex-wrap items-center gap-2 mb-1">
            <h2 class="section-title !mb-0">{{ $t('Report') }}</h2>
            <span class="badge" :class="gradeClass(report.grade)">{{ report.grade }}</span>
            <span class="badge" :class="severityClass(report.riskLevel)">{{ $t('Risk: {level}', { level: sevLabel(report.riskLevel) }) }}</span>
            <span class="badge badge-secondary">{{ report.profile === 'active_light' ? $t('Active light') : $t('Passive') }}</span>
            <span v-if="report.authenticated" class="badge badge-info" data-testid="report-authenticated">{{ $t('Signed-in scan') }}</span>
          </div>
          <p class="text-sm text-secondary font-mono truncate" :title="report.url" data-testid="report-url">{{ report.url }}</p>
          <p class="text-xs text-tertiary">{{ $t('Checked {time} · {ms} ms · {count} findings', { time: formatCheckedAt(report.checkedAt), ms: report.durationMs, count: report.findings.length }) }}</p>
          <div class="mt-2 flex h-2 max-w-xl overflow-hidden rounded-full" style="background-color: var(--bg-tertiary)"
            role="img" :aria-label="$t('Findings distribution by severity')">
            <div v-for="severity in severityOrder" :key="severity" :style="{ width: `${severityPercent(severity)}%`, backgroundColor: severityBarColor(severity) }"
              :title="`${sevLabel(severity)}: ${severityCounts[severity] || 0}`"></div>
          </div>
          <div class="flex flex-wrap gap-x-3 gap-y-1 mt-1">
            <span v-for="severity in severityOrder" :key="severity" class="text-xs text-tertiary">{{ sevLabel(severity) }} {{ severityCounts[severity] || 0 }}</span>
          </div>
        </div>
      </div>
      <!-- 匯出與分享獨立一列，不再和網址搶寬度 -->
      <div class="flex flex-wrap gap-2 mb-4 print-hide" data-testid="report-actions">
        <button type="button" class="btn btn-secondary btn-sm" @click="copySummary">{{ copyState || $t('Copy summary') }}</button>
        <button type="button" class="btn btn-secondary btn-sm" @click="downloadJson">JSON</button>
        <button type="button" class="btn btn-secondary btn-sm" @click="downloadFindingsCsv">CSV</button>
        <button type="button" class="btn btn-secondary btn-sm" title="SARIF 2.1.0 (GitHub code scanning, CI)" data-testid="download-sarif" @click="downloadSarif">SARIF</button>
        <button type="button" class="btn btn-secondary btn-sm" data-testid="print-report" :title="$t('Print the report or save it as PDF from the print dialog')" @click="printReport">{{ $t('Print / PDF') }}</button>
        <button type="button" class="btn btn-secondary btn-sm" :disabled="sharingReport" data-testid="share-report" @click="shareReport">{{ sharingReport ? $t('Creating link…') : $t('Share read-only link') }}</button>
      </div>
      <div v-if="reportShareUrl" class="grid gap-1 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-2 text-sm mb-4" data-testid="report-share-link">
        <span class="text-toned">{{ $t('Anyone with this link can view this report for 30 days:') }}</span>
        <input :value="reportShareUrl" readonly class="input-field font-mono text-xs" :aria-label="$t('Share link')" />
      </div>

      <div class="grid gap-3 md:grid-cols-2 mb-4">
        <div class="text-sm text-secondary min-w-0">
          <p>{{ $t('Target:') }} <span class="font-mono break-all">{{ report.url }}</span></p>
          <p>{{ $t('Final:') }} <span class="font-mono break-all">{{ report.finalUrl }}</span></p>
          <p>HTTP {{ report.fingerprint.status ?? '—' }} · <span v-for="(tech, index) in report.fingerprint.technologies" :key="tech">{{ index ? ', ' : '' }}{{ tech }}</span><span v-if="!report.fingerprint.technologies.length">{{ $t('no technology fingerprint') }}</span></p>
          <p v-if="report.fingerprint.title" class="text-xs text-tertiary">{{ $t('Page title: {title}', { title: report.fingerprint.title }) }}</p>
        </div>
        <div class="text-sm text-secondary min-w-0">
          <p v-for="(warning, index) in report.warnings" :key="index" class="text-amber-600 dark:text-amber-400 break-words">{{ warningLabel(warning) }}</p>
          <p v-if="!report.warnings.length">{{ $t('No warnings.') }}</p>
          <p class="text-tertiary">{{ $t('Probes used {used}/{max} · capped at {cap} findings', { used: report.limits.probesUsed, max: report.limits.maxProbes, cap: report.limits.maxFindings }) }}</p>
        </div>
      </div>

      <details v-if="report.crawl" class="mt-4" open data-testid="crawl-summary">
        <summary class="cursor-pointer text-sm font-medium">
          {{ $t('Pages scanned: {crawled} of up to {max}', { crawled: report.crawl.pagesCrawled, max: report.crawl.maxPages }) }}
          <span class="text-xs text-tertiary ml-2">{{ $t('robots.txt {state} · skipped {robots} by robots, {nonHtml} non-HTML, {errors} errors', { state: report.crawl.robotsFound ? $t('found') : $t('not found'), robots: report.crawl.skipped.robots, nonHtml: report.crawl.skipped.nonHtml, errors: report.crawl.skipped.error }) }}</span>
        </summary>
        <div class="table-scroll mt-2"><table class="table text-sm">
          <thead><tr><th>{{ $t('Page') }}</th><th>{{ $t('Depth') }}</th><th>{{ $t('Status') }}</th><th>{{ $t('Findings') }}</th></tr></thead>
          <tbody>
            <tr v-for="item in report.crawl.pages" :key="item.url" data-testid="crawl-page">
              <td class="font-mono text-xs break-all">{{ item.url }}</td>
              <td>{{ item.depth }}</td>
              <td>{{ item.status }}</td>
              <td>{{ item.findings === null ? $t('start page') : item.findings }}</td>
            </tr>
          </tbody>
        </table></div>
        <p class="text-xs text-tertiary mt-1">{{ $t('A rule found on several pages is listed once; its evidence shows how many pages are affected.') }}</p>
      </details>

      <!-- S5：攻擊面摘要（只用已抓到的頁面與憑證，不多送請求） -->
      <details v-if="report.surface" class="mt-4 mb-5" data-testid="attack-surface">
        <summary class="cursor-pointer text-sm font-medium">
          {{ $t('Attack surface') }}
          <span class="text-xs text-tertiary ml-2">{{ $t('{hosts} related hosts · {third} third-party domains · {forms} forms · {pages} pages analysed', { hosts: report.surface.sameSiteHosts.length + report.surface.certificateOnlyNames.length, third: report.surface.thirdParty.length, forms: report.surface.forms.length, pages: report.surface.pagesAnalyzed }) }}</span>
        </summary>
        <p class="text-xs text-tertiary mt-2">{{ $t('Built from the pages and certificate this scan already fetched — nothing extra is requested. Review hosts you do not recognise and forms that accept passwords or uploads.') }}</p>
        <div class="grid gap-4 md:grid-cols-2 mt-3 text-sm">
          <div>
            <h4 class="font-semibold mb-1">{{ $t('Hosts on the same site') }}</h4>
            <ul v-if="report.surface.sameSiteHosts.length || report.surface.certificateOnlyNames.length" class="space-y-0.5">
              <li v-for="host in report.surface.sameSiteHosts" :key="host" class="font-mono text-xs break-all">{{ host }}</li>
              <li v-for="host in report.surface.certificateOnlyNames" :key="'cert-' + host" class="font-mono text-xs break-all" data-testid="surface-cert-only">
                {{ host }} <span class="badge badge-warning ms-1">{{ $t('only in certificate') }}</span>
              </li>
            </ul>
            <p v-else class="text-xs text-secondary">{{ $t('None found.') }}</p>
          </div>
          <div>
            <h4 class="font-semibold mb-1">{{ $t('Third-party domains') }}</h4>
            <ul v-if="report.surface.thirdParty.length" class="space-y-0.5">
              <li v-for="item in report.surface.thirdParty" :key="item.host" class="text-xs flex flex-wrap gap-1 items-center" data-testid="surface-third-party">
                <span class="font-mono break-all">{{ item.host }}</span>
                <span v-for="use in item.uses" :key="use" class="badge" :class="use === 'script' || use === 'frame' ? 'badge-warning' : 'badge-secondary'">{{ surfaceUseLabel(use) }}</span>
              </li>
            </ul>
            <p v-else class="text-xs text-secondary">{{ $t('None found.') }}</p>
            <p class="text-xs text-tertiary mt-1">{{ $t('{cross} of {total} scripts load from another origin; {missing} without Subresource Integrity.', { cross: report.surface.scripts.crossOrigin, total: report.surface.scripts.external, missing: report.surface.scripts.withoutIntegrity.length }) }}</p>
          </div>
        </div>
        <div class="mt-3">
          <h4 class="text-sm font-semibold mb-1">{{ $t('Forms (entry points)') }}</h4>
          <div v-if="report.surface.forms.length" class="table-scroll"><table class="table text-sm">
            <thead><tr><th>{{ $t('Page') }}</th><th>{{ $t('Submits to') }}</th><th>{{ $t('Method') }}</th><th>{{ $t('Accepts') }}</th></tr></thead>
            <tbody>
              <tr v-for="(form, index) in report.surface.forms" :key="index" data-testid="surface-form">
                <td class="font-mono text-xs break-all">{{ form.page }}</td>
                <td class="font-mono text-xs break-all">{{ form.action }} <span v-if="form.crossSite" class="badge badge-warning ms-1">{{ $t('another site') }}</span></td>
                <td class="uppercase text-xs">{{ form.method }}</td>
                <td class="text-xs">
                  <span v-if="form.password" class="badge badge-danger me-1">{{ $t('password') }}</span>
                  <span v-if="form.fileUpload" class="badge badge-warning me-1">{{ $t('file upload') }}</span>
                  <span v-if="!form.password && !form.fileUpload">—</span>
                </td>
              </tr>
            </tbody>
          </table></div>
          <p v-else class="text-xs text-secondary">{{ $t('None found.') }}</p>
        </div>
      </details>

      <!-- TLS 深度檢查（P7-S4，參考 SSL Labs 分級） -->
      <div v-if="report.tls" class="mb-5 p-3 rounded-lg tls-card" data-testid="security-tls-summary">
        <div class="flex flex-wrap items-center gap-2 mb-2">
          <h3 class="text-sm font-semibold !mb-0">{{ $t('TLS configuration') }}</h3>
          <span class="badge" :class="gradeClass(report.tls.grade === 'A+' ? 'A' : report.tls.grade)">{{ report.tls.grade }}</span>
        </div>
        <dl class="tls-grid text-sm">
          <dt>{{ $t('Protocol') }}</dt><dd>{{ report.tls.protocol || '—' }}</dd>
          <dt>{{ $t('Cipher suite') }}</dt><dd class="font-mono break-all">{{ report.tls.cipher || '—' }}</dd>
          <dt>{{ $t('Forward secrecy') }}</dt><dd>{{ report.tls.forwardSecrecy == null ? '—' : report.tls.forwardSecrecy ? $t('Yes') : $t('No') }}</dd>
          <dt>TLS 1.3</dt><dd>{{ report.tls.tls13 == null ? '—' : report.tls.tls13 ? $t('Yes') : $t('No') }}</dd>
          <dt>TLS 1.0 / 1.1</dt><dd :class="report.tls.legacyProtocols ? 'text-red-500' : ''">{{ report.tls.legacyProtocols ? $t('Accepted') : $t('Disabled') }}</dd>
          <dt>{{ $t('Certificate chain') }}</dt><dd>{{ report.tls.chainComplete == null ? '—' : report.tls.chainComplete ? $t('Complete') : $t('Missing intermediate') }}</dd>
          <dt>{{ $t('Trusted') }}</dt><dd>{{ report.tls.trusted == null ? '—' : report.tls.trusted ? $t('Yes') : $t('No') }}</dd>
          <dt>{{ $t('Key') }}</dt><dd>{{ report.tls.keyType || '—' }}{{ report.tls.keyBits ? ` ${report.tls.keyBits} bits` : '' }}</dd>
          <dt>HSTS</dt><dd>{{ report.tls.hstsMaxAge == null ? $t('Not set') : `max-age=${report.tls.hstsMaxAge}` }}</dd>
        </dl>
      </div>

      <!-- OWASP Top 10 2021 對照（P7-S10）：依 CWE 對到類別，對不到的依發現類別推定並標 * -->
      <div v-if="report.findings.length" class="mb-5 p-3 rounded-lg tls-card" data-testid="security-owasp-summary">
        <h3 class="text-sm font-semibold mb-2">OWASP Top 10 (2021)</h3>
        <table class="w-full text-sm owasp-table">
          <tbody>
            <tr v-for="row in owaspRows" :key="row.id" :class="row.count ? '' : 'text-tertiary'">
              <td class="font-mono pr-3 whitespace-nowrap">{{ row.id }}</td>
              <td class="pr-3">{{ $t(row.name) }}<span v-if="row.inferredOnly" :title="$t('Mapped from the finding category, not a CWE')"> *</span></td>
              <td class="text-right tabular-nums pr-3">{{ row.count || '—' }}</td>
              <td class="text-right"><span v-if="row.maxSeverity" class="badge" :class="severityClass(row.maxSeverity)">{{ sevLabel(row.maxSeverity) }}</span></td>
            </tr>
          </tbody>
        </table>
        <p v-if="owaspRows.some(row => row.inferredOnly)" class="text-xs text-tertiary mt-2">* {{ $t('Mapped from the finding category, not a CWE') }}</p>
      </div>

      <div v-if="remediation.length" class="mb-5 p-3 rounded-lg next-steps">
        <h3 class="text-sm font-semibold mb-2">{{ $t('Next steps') }} <span class="text-tertiary font-normal">· {{ $t('highest priority first') }}</span></h3>
        <ol class="list-decimal list-inside space-y-2 text-sm text-secondary">
          <li v-for="item in remediation" :key="item.key" class="break-words">
            <span class="badge" :class="severityClass(item.severity)">{{ sevLabel(item.severity) }}</span>
            <span v-if="item.tags?.includes('known-exploited')" class="badge badge-kev" :title="$t('Listed in CISA Known Exploited Vulnerabilities')">{{ $t('Known exploited') }}</span>
            <span class="font-medium">{{ findingTitle(item) }}</span> — {{ findingRecommendation(item) }}
            <a v-if="item.refs.length" :href="item.refs[0]" target="_blank" rel="noopener noreferrer" class="link text-xs">{{ $t('reference ↗') }}</a>
          </li>
        </ol>
      </div>

      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4 mb-3" data-testid="finding-filters">
        <label class="block min-w-0 text-xs text-toned">{{ $t('Severity') }}
          <CommonAppNativeSelect v-model="findingSeverity" :aria-label="$t('Filter findings by severity')" class="input-field mt-1 text-sm"><option value="all">{{ $t('All') }}</option><option v-for="severity in severityOrder" :key="severity" :value="severity">{{ sevLabel(severity) }}</option></CommonAppNativeSelect>
        </label>
        <label class="block min-w-0 text-xs text-toned">{{ $t('Category') }}
          <CommonAppNativeSelect v-model="findingCategory" :aria-label="$t('Filter findings by category')" class="input-field mt-1 text-sm"><option value="all">{{ $t('All') }}</option><option v-for="category in categories" :key="category.id" :value="category.id">{{ $t(category.label) }}</option></CommonAppNativeSelect>
        </label>
        <label class="block min-w-0 text-xs text-toned">{{ $t('Source') }}
          <CommonAppNativeSelect v-model="findingSource" :aria-label="$t('Filter findings by source')" class="input-field mt-1 text-sm"><option value="all">{{ $t('All') }}</option><option v-for="source in findingSourceOptions" :key="source" :value="source">{{ sourceLabel(source) }}</option></CommonAppNativeSelect>
        </label>
        <label class="block min-w-0 text-xs text-toned">{{ $t('Sort') }}
          <CommonAppNativeSelect v-model="findingSort" :aria-label="$t('Sort findings')" class="input-field mt-1 text-sm"><option value="severity">{{ $t('Severity (worst first)') }}</option><option value="category">{{ $t('Category') }}</option><option value="source">{{ $t('Source') }}</option><option value="title">{{ $t('Title') }}</option></CommonAppNativeSelect>
        </label>
      </div>
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3">
        <span class="block w-full sm:w-72"><input v-model="findingQuery" :aria-label="$t('Search findings')" class="input-field text-sm" :placeholder="$t('Search findings')" /></span>
        <label class="flex items-center gap-1 text-sm text-toned"><input v-model="showInfo" type="checkbox" :aria-label="$t('Show info findings')" /> {{ $t('Info') }}</label>
        <label class="flex items-center gap-1 text-sm text-toned"><input v-model="showLow" type="checkbox" :aria-label="$t('Show low findings')" /> {{ $t('Low') }}</label>
        <span class="text-sm text-tertiary sm:ms-auto">{{ $t('{shown} / {total} shown', { shown: visibleFindings.length, total: report.findings.length }) }}</span>
      </div>

      <!-- S11：工單整合（只存在這個瀏覽器，不保存任何 token） -->
      <details class="mb-3 text-sm print-hide" data-testid="issue-tracker-settings" :open="issueSettingsOpen" @toggle="issueSettingsOpen = ($event.target as HTMLDetailsElement).open">
        <summary class="cursor-pointer text-toned">{{ issueRepo ? $t('Issue tracker: {repo}', { repo: issueRepo }) : $t('Issue tracker (GitHub or GitLab)') }}</summary>
        <div class="flex flex-wrap items-center gap-2 mt-2">
          <input ref="issueRepoInput" v-model="issueRepoDraft" class="input-field flex-1 min-w-0 sm:min-w-64 font-mono text-xs" data-testid="issue-repo"
            :aria-label="$t('GitHub or GitLab project URL')" placeholder="https://gitlab.example.com/group/project" />
          <button type="button" class="btn btn-secondary small-btn" data-testid="issue-repo-save" @click="saveIssueRepo">{{ $t('Save') }}</button>
          <span v-if="issueRepoError" class="text-xs text-error">{{ issueRepoError }}</span>
        </div>
        <p class="text-xs text-tertiary mt-1">{{ $t('“Open issue” opens a prefilled new-issue page in your project; nothing is sent until you submit it there. The URL is kept in this browser only.') }}</p>
      </details>

      <p v-if="!visibleFindings.length" class="text-sm text-secondary py-4">{{ $t('No findings match the current filters.') }}</p>
      <div v-for="group in groupedFindings" :key="group.severity" class="mb-3 rounded-lg" style="border: 1px solid var(--border-color)">
        <details :open="group.severity !== 'info' && group.severity !== 'low'">
          <summary class="cursor-pointer p-3 flex flex-wrap items-center gap-2 min-w-0">
            <span class="badge" :class="severityClass(group.severity)">{{ sevLabel(group.severity) }}</span>
            <span class="font-medium">{{ group.label }}</span>
            <span class="text-sm text-tertiary">{{ $t('{count} finding(s)', { count: group.findings.length }) }}</span>
          </summary>
          <div class="px-3 pb-3 space-y-2">
            <details v-for="finding in group.findings" :key="finding.key" class="rounded-lg p-2" style="background-color: var(--bg-tertiary)">
              <summary class="cursor-pointer flex flex-wrap items-center gap-x-2 gap-y-1 text-sm min-w-0">
                <span v-if="finding.tags?.includes('known-exploited')" class="badge badge-kev" :title="$t('Listed in CISA Known Exploited Vulnerabilities')">{{ $t('Known exploited') }}</span>
                <span class="font-medium break-words min-w-0">{{ findingTitle(finding) }}</span>
                <span v-if="Number(finding.evidence?.affectedPages) > 1" class="badge badge-warning" data-testid="finding-pages">{{ $t('{count} pages', { count: finding.evidence.affectedPages }) }}</span>
                <span class="text-xs text-tertiary">{{ categoryLabelOf(finding.category) }}</span>
                <span class="text-xs text-tertiary">· {{ sourceLabel(findingSourceOf(finding)) }}</span>
              </summary>
              <div class="pt-2 text-sm space-y-1 min-w-0">
                <p class="text-secondary break-words">{{ findingDetail(finding) }}</p>
                <p v-if="finding.recommendation" class="text-emerald-600 dark:text-emerald-400 break-words">{{ $t('Fix: {text}', { text: findingRecommendation(finding) }) }}</p>
                <p class="text-xs text-tertiary">{{ $t('Location:') }} <span class="font-mono break-all">{{ finding.location.url || finding.location.host || '—' }}{{ finding.location.param ? ` #${finding.location.param}` : '' }}</span></p>
                <p v-if="finding.cwe.length" class="text-xs text-tertiary">CWE: {{ finding.cwe.join(', ') }}</p>
                <p v-if="Object.keys(finding.evidence || {}).length" class="text-xs text-tertiary">{{ $t('Evidence:') }} <code class="font-mono break-all">{{ formatEvidence(finding.evidence) }}</code></p>
                <p v-if="finding.refs.length" class="text-xs text-tertiary">{{ $t('Refs:') }} <a v-for="ref in finding.refs" :key="ref" :href="ref" target="_blank" rel="noopener noreferrer" class="link mr-2 break-all">{{ ref }}</a></p>
                <SecurityScanFindingIssueActions :finding="issueFindingOf(finding)" :target="report.finalUrl" :repo-url="issueRepo" @need-repo="focusIssueRepo" />
              </div>
            </details>
          </div>
        </details>
      </div>
    </section>

    <section class="card card-body mb-6 min-w-0" data-testid="batch-scan">
      <h2 class="section-title">{{ $t('Batch scan (passive)') }}</h2>
      <label class="block">
        <span class="text-sm text-toned">{{ $t('URLs (one per line, max 20)') }}</span>
        <textarea v-model="batchRaw" rows="6" maxlength="20000" :aria-label="$t('URLs to scan')"
          placeholder="https://esim.226network.com/&#10;https://www.airalo.com/" class="input-field mt-1 font-mono text-sm"></textarea>
      </label>
      <div class="flex flex-wrap gap-2 mt-3">
        <button type="button" class="btn btn-secondary" :disabled="batchBusy || !batchUrls.length" @click="runBatch">
          {{ batchBusy ? $t('Scanning {count} sites…', { count: batchUrls.length }) : (batchUrls.length ? $t('Scan {count} sites', { count: batchUrls.length }) : $t('Scan sites')) }}
        </button>
        <button v-if="batchResult" type="button" class="btn btn-secondary" @click="downloadBatchCsv">{{ $t('Download CSV') }}</button>
        <button type="button" class="btn btn-secondary" :disabled="!batchUrls.length"
          :aria-label="$t('Website audit these URLs')" @click="openInSiteAudit">{{ $t('Website audit these URLs →') }}</button>
        <button type="button" class="btn btn-primary" :disabled="!batchUrls.length"
          :aria-label="$t('Open combined audit')" @click="openCombined">{{ $t('Combined audit & scan →') }}</button>
      </div>
      <div v-if="batchResult" class="mt-4">
        <div class="flex flex-wrap items-center gap-3 mb-2">
          <label class="flex items-center gap-1 text-sm text-toned">{{ $t('Sort') }}
            <CommonAppNativeSelect v-model="batchSort" :aria-label="$t('Sort batch results')" class="input-field w-auto text-sm">
              <option value="input">{{ $t('Input order') }}</option>
              <option value="worst">{{ $t('Worst first') }}</option>
            </CommonAppNativeSelect>
          </label>
          <label class="flex items-center gap-1 text-sm text-toned">
            <CommonAppNativeSelect v-model="batchStatusFilter" :aria-label="$t('Filter batch results')" class="input-field w-auto text-sm">
              <option value="all">{{ $t('All results') }}</option>
              <option value="low">{{ $t('Low score (<60)') }}</option>
              <option value="healthy">{{ $t('Healthy (≥60)') }}</option>
              <option value="error">{{ $t('Errors') }}</option>
            </CommonAppNativeSelect>
          </label>
          <span class="block w-full sm:w-56"><input v-model="batchQuery" :aria-label="$t('Search batch results')" class="input-field text-sm" :placeholder="$t('Search URL')" /></span>
          <span class="text-sm text-tertiary">{{ $t('{shown} / {total} shown', { shown: visibleBatchRows.length, total: batchResult.results.length }) }}</span>
          <button type="button" class="btn btn-secondary small-btn" :disabled="!sortedBatchRows.length" @click="copyBatchSummary">{{ batchCopyState || $t('Copy summary') }}</button>
          <button type="button" class="btn btn-secondary small-btn" :disabled="batchScheduling || !schedulableBatchRows.length || profile !== 'passive'"
            :aria-label="$t('Schedule {count} security scans', { count: schedulableBatchRows.length })" @click="scheduleBatchAll">
            {{ batchScheduling ? $t('Scheduling…') : $t('Schedule all ({count})', { count: schedulableBatchRows.length }) }}
          </button>
        </div>
        <p v-if="profile !== 'passive'" role="status" class="text-sm text-amber-600 dark:text-amber-400 mb-2">{{ $t('Company mode: schedule scans from the single-target form so probe settings are reviewed explicitly.') }}</p>
        <p v-if="batchScheduleNotice" role="status" class="text-sm text-emerald-600 dark:text-emerald-400 mb-2">{{ batchScheduleNotice }}</p>
        <div class="table-scroll">
          <table class="table batch-table text-sm">
            <thead><tr><th>URL</th><th>{{ $t('Score') }}</th><th>{{ $t('Grade') }}</th><th>{{ $t('Risk') }}</th><th>{{ $t('Findings') }}</th><th>{{ $t('Time') }}</th><th>{{ $t('Schedule') }}</th></tr></thead>
            <tbody>
              <tr v-for="row in sortedBatchRows" :key="row.url">
                <td class="font-mono text-xs"><span class="cell-clip" :title="row.url">{{ row.url }}</span></td>
                <td>{{ row.score ?? '—' }}</td>
                <td>{{ row.grade || row.status }}</td>
                <td><span class="cell-clip" :title="row.riskLevel || row.error || undefined">{{ row.riskLevel || row.error || '—' }}</span></td>
                <td>{{ row.findings }}</td>
                <td>{{ row.durationMs }} ms</td>
                <td>
                  <NuxtLink v-if="batchScheduled[row.url]" :to="`/monitors/${batchScheduled[row.url]}`" class="text-emerald-600 dark:text-emerald-400 hover:underline">
                    #{{ batchScheduled[row.url] }}
                  </NuxtLink>
                  <button v-else-if="row.status !== 'error' && profile === 'passive'" type="button" class="btn btn-secondary small-btn"
                    :disabled="batchScheduling" :aria-label="$t('Schedule security scan for {url}', { url: row.url })" @click="scheduleBatchRow(row)">
                    {{ $t('Schedule') }}
                  </button>
                  <span v-else class="text-tertiary">—</span>
                </td>
              </tr>
              <tr v-if="!visibleBatchRows.length"><td colspan="7" class="text-secondary whitespace-normal">{{ $t('No results match the current filters.') }}</td></tr>
            </tbody>
          </table>
        </div>
        <p class="text-sm text-secondary mt-2">{{ $t('{passed} healthy · {failed} low score · {errors} errors · scans run hourly when scheduled', { passed: batchResult.passed, failed: batchResult.failed, errors: batchResult.errors }) }}</p>
      </div>
    </section>

    <SecurityScanHistoryPanel ref="historyPanel" />

    <SecurityScanVulnDbPanel />

    <SecurityScanTemplatesPanel />
  </div>
</template>

<script setup lang="ts">
import type { SecurityTlsSummary } from '../../shared/types/security-scan'
import { toSarif } from '#shared/security-gate'
import { owaspFor, owaspSummary } from '#shared/owasp-top10'
import { buildWsaBody, monitorFormLinkFor } from '#shared/monitor-form-types'
import { issueTrackerUrl, type IssueFinding } from '~/utils/finding-issue'
// 舊寫法用 useNuxtApp().$t，執行時不存在（規則切換／更新成功後的訊息會丟 TypeError）；改用 useI18n
const { t } = (useI18n as any)()
const { findingTitle, findingDetail, findingRecommendation } = useFindingText()
const route = useRoute()
const router = useRouter()
const localePath = useLocalePath()
const { localeCodes } = (useI18n as any)()
// 掃描歷史抽成子元件；排程後請它重新載入監控清單
const historyPanel = ref<{ reload: () => Promise<void> } | null>(null)
definePageMeta({ middleware: ['auth'] })

// Same three-mode navigation as /site-audit; Security scan is active on this page.
const sharedUrls = computed(() => {
  const value = route.query.urls
  return typeof value === 'string' && value.trim() ? value : ''
})
const auditNavLinks = computed(() => {
  const base = sharedUrls.value ? { urls: sharedUrls.value } : {}
  return [
    { key: 'audit', label: 'Website audit', to: { path: '/site-audit', query: { ...base } } },
    { key: 'security', label: 'Security scan', to: { path: '/security-scan', query: { ...base } } },
    { key: 'combined', label: 'Audit & security', to: { path: '/site-audit', query: { ...base, combined: '1' } } },
  ]
})
// 去掉語系前綴（/zh-TW/security-scan → /security-scan）再比對，否則非英文介面沒有任何模式被標成目前頁
const barePath = computed(() => {
  const first = route.path.split('/')[1] || ''
  return (localeCodes?.value || []).includes(first) ? route.path.slice(first.length + 1) || '/' : route.path
})
const activeMode = computed(() => {
  if (barePath.value === '/security-scan') return 'security'
  if (barePath.value === '/site-audit') return route.query.combined === '1' ? 'combined' : 'audit'
  return ''
})

interface Finding {
  key: string
  rule: string
  category: string
  severity: 'info' | 'low' | 'medium' | 'high' | 'critical'
  title: string
  detail: string
  recommendation: string
  location: { url?: string; host?: string; param?: string }
  evidence: Record<string, unknown>
  cwe: string[]
  refs: string[]
  tags: string[]
}
interface Report {
  url: string
  finalUrl: string
  host: string
  profile: string
  checkedAt: string
  durationMs: number
  score: number
  grade: string
  riskLevel: Finding['severity'] | 'none'
  findings: Finding[]
  fingerprint: { status: number | null; title: string | null; server: string | null; technologies: string[]; finalUrl: string; redirects: number }
  tls?: SecurityTlsSummary
  warnings: string[]
  limits: { maxProbes: number; probesUsed: number; maxFindings: number }
  authenticated?: boolean
  surface?: { pagesAnalyzed: number; sameSiteHosts: string[]; certificateOnlyNames: string[]; thirdParty: Array<{ host: string; uses: string[] }>; forms: Array<{ page: string; action: string; method: string; password: boolean; fileUpload: boolean; crossSite: boolean }>; scripts: { external: number; crossOrigin: number; withoutIntegrity: string[] } }
  crawl?: { maxPages: number; pagesCrawled: number; robotsFound: boolean; timedOut: boolean; skipped: { robots: number; error: number; nonHtml: number }; pages: Array<{ url: string; depth: number; status: number; findings: number | null }> }
}

const categories = [
  { id: 'fingerprint', label: 'Fingerprint' }, { id: 'headers', label: 'Headers' },
  { id: 'cookies', label: 'Cookies' }, { id: 'tls', label: 'TLS' },
  { id: 'dns', label: 'DNS' }, { id: 'redirect', label: 'Redirect' },
  { id: 'exposure', label: 'Exposure' },
  { id: 'vulnerabilities', label: 'Vuln DB' },
] as const
type CategoryId = typeof categories[number]['id']

const url = ref('')
const profile = ref<'passive' | 'active_light'>('passive')
const verifyMethod = ref<'dns-txt' | 'well-known'>('dns-txt')
const token = ref('')
const issued = ref<{ token: string; dnsName: string; dnsValue: string; wellKnownUrl: string; expiresAt: string; instructions: string[] } | null>(null)
const enabled = ref<Record<CategoryId, boolean>>({
  fingerprint: true, headers: true, cookies: true, tls: true, dns: true, redirect: true, exposure: true, vulnerabilities: true,
})
const maxProbes = ref(3)
// P7-S1：同網域爬蟲
const crawlEnabled = ref(false)
// S8：登入後掃描
const authEnabled = ref(false)
const authHeader = ref<'cookie' | 'authorization'>('cookie')
const authSecret = ref('')
const secretNames = ref<string[]>([])
const { current: currentWorkspace, environment: currentEnvironment } = useWorkspace()
async function loadSecretNames(): Promise<void> {
  if (!currentWorkspace.value) return
  try {
    const response = await $fetch<{ data: Array<{ id: number; secretNames: string[] }> }>(`/api/v1/workspaces/${currentWorkspace.value.id}/environments`)
    secretNames.value = response.data.find(item => item.id === currentEnvironment.value?.id)?.secretNames || []
  } catch { secretNames.value = [] }
}
const crawlPages = ref(10)
const minScore = ref(60)
const usageMode = ref<'personal' | 'company'>('personal')
const riskHint = computed(() => usageMode.value === 'company'
  ? t('Company mode: verified light probes are available and recommendations include enterprise risk context.')
  : t('Personal mode: scans stay passive and focus on sites you own; no active probes are sent.'))

const urlError = computed(() => {
  const value = url.value.trim()
  if (!value) return ''
  if (value.length > 8192) return t('Target URL is too long (max 8192 characters).')
  let parsed: URL
  try { parsed = new URL(value) } catch { return t('Enter a full URL, e.g. https://example.com') }
  if (!['http:', 'https:'].includes(parsed.protocol)) return t('Only http and https targets are supported.')
  if (parsed.username || parsed.password) return t('Do not include credentials in the target URL.')
  if (!parsed.hostname) return t('Enter a valid hostname.')
  return ''
})
const urlValid = computed(() => !!url.value.trim() && !urlError.value)
const canRun = computed(() => urlValid.value && !busy.value)
// I5：Active light 且這次確實以驗證過的身分掃描（報告 profile 也是 active_light、同一個 host）時也能排程，並預設帶上路徑探測
const hostOfUrl = (value: string) => { try { return new URL(value).hostname.toLowerCase() } catch { return '' } }
const verifiedActive = computed(() => profile.value === 'active_light' && report.value?.profile === 'active_light'
  && !!hostOfUrl(url.value.trim()) && hostOfUrl(report.value.url) === hostOfUrl(url.value.trim()))
const canSchedule = computed(() => urlValid.value && (profile.value === 'passive' || verifiedActive.value) && !scheduling.value)
const clampedMinScore = computed(() => Math.max(0, Math.min(100, Number(minScore.value) || 60)))
// 範例：使用者的 eSIM 網站（被動掃描，不需驗證擁有權）
function useSampleTarget(): void { url.value = 'https://esim.226network.com/' }

const severityOrder = ['critical', 'high', 'medium', 'low', 'info'] as const
const severityCounts = computed(() => {
  const counts: Record<string, number> = {}
  for (const finding of report.value?.findings || []) counts[finding.severity] = (counts[finding.severity] || 0) + 1
  return counts
})
const batchRaw = ref('')
type BatchRow = { url: string; status: string; score: number | null; grade: string | null; riskLevel: string | null; findings: number; durationMs: number; error: string | null }
const batchResult = ref<{ results: BatchRow[]; passed: number; failed: number; errors: number } | null>(null)
const batchScheduled = ref<Record<string, number>>({})
const batchScheduling = ref(false)
const batchScheduleNotice = ref('')
const schedulableBatchRows = computed(() => (batchResult.value?.results || []).filter(row => row.status !== 'error' && !batchScheduled.value[row.url]))
const batchBusy = ref(false)
const batchSort = ref<'input' | 'worst'>('worst')
const batchStatusFilter = ref('all')
const batchQuery = ref('')
const batchCopyState = ref('')
const batchUrls = computed(() => batchRaw.value.split('\n').map(line => line.trim()).filter(Boolean).slice(0, 20))
const visibleBatchRows = computed(() => {
  const query = batchQuery.value.trim().toLowerCase()
  return (batchResult.value?.results || []).filter(row => {
    if (batchStatusFilter.value === 'error' && row.status !== 'error') return false
    if (batchStatusFilter.value === 'low' && !(row.status === 'ok' && (row.score ?? 0) < 60)) return false
    if (batchStatusFilter.value === 'healthy' && !(row.status === 'ok' && (row.score ?? 0) >= 60)) return false
    return !query || row.url.toLowerCase().includes(query)
  })
})
const sortedBatchRows = computed(() => {
  if (batchSort.value === 'input') return visibleBatchRows.value
  return [...visibleBatchRows.value].sort((a, b) => {
    // 與原本 worst-first 行為一致：錯誤列在前，再依分數由低到高；同分保留原順序。
    if (a.status !== b.status) return a.status === 'error' ? -1 : b.status === 'error' ? 1 : 0
    return (a.score ?? 101) - (b.score ?? 101)
  })
})
const busy = ref(false)
const scheduling = ref(false)
const scheduleInterval = ref(86400)
function changeScheduleInterval(event: Event): void {
  scheduleInterval.value = Number((event.target as HTMLSelectElement).value)
}
const issuing = ref(false)
const error = ref('')
const report = ref<Report | null>(null)
// C11：把這份報告分享成唯讀連結（30 天）
const sharingReport = ref(false)
const reportShareUrl = ref('')
async function shareReport(): Promise<void> {
  if (!report.value || sharingReport.value) return
  sharingReport.value = true
  try {
    let host = report.value.url
    try { host = new URL(report.value.url).host } catch { /* 用原字串 */ }
    const response = await $fetch<{ data: { url: string } }>('/api/v1/shares', {
      method: 'POST', body: { kind: 'security-scan', title: t('Security scan · {host}', { host }).slice(0, 200), ttlDays: 30, payload: { report: { ...report.value, findings: report.value.findings.slice(0, 200) } } },
    })
    reportShareUrl.value = response.data.url
  } catch (caught: any) {
    error.value = caught?.data?.message || t('Could not create the share link.')
  } finally {
    sharingReport.value = false
  }
}
const showInfo = ref(false)
const showLow = ref(true)
const findingSeverity = ref<'all' | Finding['severity']>('all')
const findingCategory = ref('all')
const findingSource = ref('all')
const findingSort = ref<'severity' | 'category' | 'source' | 'title'>('severity')
const findingQuery = ref('')
const copyState = ref('')
const severityRank: Record<Finding['severity'], number> = { info: 0, low: 1, medium: 2, high: 3, critical: 4 }
const severityGroupLabels = computed<Record<Finding['severity'], string>>(() => ({
  critical: t('Critical · fix immediately'), high: t('High · fix this week'),
  medium: t('Medium · plan a fix'), low: t('Low · hygiene'), info: t('Info · no action required'),
}))
function sevLabel(severity: string): string {
  const labels: Record<string, string> = { critical: t('Critical'), high: t('High'), medium: t('Medium'), low: t('Low'), info: t('Info'), none: t('None') }
  return labels[severity] || severity
}

function sourceLabel(source: string): string { return source === 'built-in' ? t('Built-in') : source }
function categoryLabelOf(id: string): string { const found = categories.find(category => category.id === id); return found ? t(found.label) : id }
function findingSourceOf(finding: Finding): string {
  const source = finding.evidence?.source
  return typeof source === 'string' && source ? source : 'built-in'
}
const findingSourceOptions = computed(() => {
  const sources = new Set<string>()
  for (const finding of report.value?.findings || []) sources.add(findingSourceOf(finding))
  return [...sources].sort()
})

const visibleFindings = computed(() => {
  const query = findingQuery.value.trim().toLowerCase()
  const list = (report.value?.findings || []).filter(finding => {
    if (finding.severity === 'info' && !showInfo.value) return false
    if (finding.severity === 'low' && !showLow.value) return false
    if (findingSeverity.value !== 'all' && finding.severity !== findingSeverity.value) return false
    if (findingCategory.value !== 'all' && finding.category !== findingCategory.value) return false
    if (findingSource.value !== 'all' && findingSourceOf(finding) !== findingSource.value) return false
    if (query && ![finding.title, finding.detail, finding.rule, finding.category, finding.recommendation, findingSourceOf(finding)]
      .join(' ').toLowerCase().includes(query)) return false
    return true
  })
  return list.sort((a, b) => {
    if (findingSort.value === 'category') return a.category.localeCompare(b.category) || severityRank[b.severity] - severityRank[a.severity]
    if (findingSort.value === 'source') return findingSourceOf(a).localeCompare(findingSourceOf(b)) || severityRank[b.severity] - severityRank[a.severity]
    if (findingSort.value === 'title') return a.title.localeCompare(b.title)
    return severityRank[b.severity] - severityRank[a.severity] || a.key.localeCompare(b.key)
  })
})
interface FindingGroup { severity: Finding['severity']; label: string; findings: Finding[] }
const groupedFindings = computed<FindingGroup[]>(() => {
  const groups: FindingGroup[] = []
  for (const severity of severityOrder) {
    const items = visibleFindings.value.filter(finding => finding.severity === severity)
    if (items.length) groups.push({ severity, label: severityGroupLabels.value[severity], findings: items })
  }
  return groups
})
const remediation = computed(() => {
  const seen = new Set<string>()
  const actions: Finding[] = []
  for (const finding of visibleFindings.value) {
    if (finding.severity === 'info' || !finding.recommendation) continue
    const identity = `${finding.rule}|${finding.recommendation}`
    if (seen.has(identity)) continue
    seen.add(identity)
    actions.push(finding)
    if (actions.length === 5) break
  }
  return actions
})

function severityPercent(severity: string): number {
  const total = report.value?.findings.length || 0
  return total ? ((severityCounts.value[severity] || 0) / total) * 100 : 0
}
function severityBarColor(severity: string): string {
  return severity === 'critical' ? '#ef4444' : severity === 'high' ? '#f97316'
    : severity === 'medium' ? '#f59e0b' : severity === 'low' ? '#38bdf8' : '#94a3b8'
}
function gradeColor(grade: string): string {
  return grade === 'A' ? '#22c55e' : grade === 'B' ? '#a3e635' : grade === 'C' ? '#f59e0b'
    : grade === 'D' ? '#f97316' : '#ef4444'
}
function formatCheckedAt(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}
// S10：列印／存成 PDF（參考商用掃描器的 PDF 報告）
const reportRoot = ref<HTMLElement | null>(null)
const { printReport: printRoot } = usePrintReport()
function printReport(): void { printRoot(reportRoot.value) }
// S11：工單整合
const ISSUE_REPO_KEY = 'sealwatch.issueRepo'
const issueRepo = ref('')
const issueRepoDraft = ref('')
const issueRepoError = ref('')
const issueSettingsOpen = ref(false)
const issueRepoInput = ref<HTMLInputElement | null>(null)
onMounted(() => { try { issueRepo.value = localStorage.getItem(ISSUE_REPO_KEY) || ''; issueRepoDraft.value = issueRepo.value } catch { /* 不能用 storage 就每次輸入 */ } })
function saveIssueRepo(): void {
  const value = issueRepoDraft.value.trim()
  if (value && !issueTrackerUrl(value, { title: 'x', body: 'x' })) { issueRepoError.value = t('Use the https URL of a project, e.g. https://github.com/owner/repo'); return }
  issueRepoError.value = ''
  issueRepo.value = value
  try { if (value) localStorage.setItem(ISSUE_REPO_KEY, value); else localStorage.removeItem(ISSUE_REPO_KEY) } catch { /* 只在這次頁面有效 */ }
}
function focusIssueRepo(): void { issueSettingsOpen.value = true; nextTick(() => issueRepoInput.value?.focus()) }
function issueFindingOf(finding: Finding): IssueFinding {
  return { title: findingTitle(finding), detail: findingDetail(finding), recommendation: finding.recommendation ? findingRecommendation(finding) : '', severity: finding.severity,
    category: finding.category, location: finding.location, cwe: finding.cwe, refs: finding.refs, evidence: finding.evidence, key: finding.key }
}
function formatEvidence(evidence: Record<string, unknown>): string {
  const text = JSON.stringify(evidence)
  return text.length > 400 ? `${text.slice(0, 400)}…` : text
}
const warningHints = computed<Record<string, string>>(() => ({
  OWNERSHIP_UNVERIFIED: t('Ownership was not verified, so the scan ran in passive mode and no probes were sent.'),
  OWNERSHIP_EXPIRED: t('The ownership verification is older than 90 days, so path probes were skipped. Get a new verification code to resume them.'),
  EXPOSURE_CARRIED: t('Path probes run at most once every 24 hours; this report reuses the last probe results.'),
  EXPOSURE_SKIPPED: t('Passive mode never sends probe requests; verify ownership to unlock active light.'),
  FETCH_FAILED: t('The target could not be fetched; only the available DNS/TLS metadata is included.'),
  TLS_PROBE_FAILED: t('TLS version probing failed; certificate findings still use data from the page fetch.'),
  DNS_FAILED: t('DNS checks failed, so no DNS findings are included.'),
  PROBE_FAILED: t('An exposure probe failed and was skipped.'),
}))
function warningLabel(warning: string): string {
  const code = warning.split(':')[0] || warning
  const hint = warningHints.value[code]
  return hint ? `${hint} (${code})` : warning
}
async function copySummary(): Promise<void> {
  const current = report.value
  if (!current) return
  const lines = [
    `Security scan · ${current.url}`,
    `Score ${current.score}/100 (${current.grade}) · risk ${current.riskLevel} · ${current.profile}`,
    `Checked ${formatCheckedAt(current.checkedAt)} · ${current.findings.length} findings`,
    `Severity: ${severityOrder.map(severity => `${severity} ${severityCounts.value[severity] || 0}`).join(', ')}`,
    '',
    'Next steps:',
    ...(remediation.value.length
      ? remediation.value.map((finding, index) => `${index + 1}. [${finding.severity}] ${finding.title} — ${finding.recommendation}`)
      : ['No actionable findings.']),
    '',
    'Findings:',
    ...(current.findings.length
      ? current.findings.map(finding => `- [${finding.severity}] ${finding.title} (${finding.category} · ${findingSourceOf(finding)})`)
      : ['None.']),
  ]
  try {
    await navigator.clipboard.writeText(lines.join('\n'))
    copyState.value = t('Copied!')
  } catch { copyState.value = t('Copy failed') }
  window.setTimeout(() => { copyState.value = '' }, 2000)
}

function severityClass(severity: string): string {
  return severity === 'critical' || severity === 'high' ? 'badge-danger'
    : severity === 'medium' ? 'badge-warning'
      : severity === 'low' ? 'badge-secondary' : 'badge-success'
}
function surfaceUseLabel(use: string): string {
  const labels: Record<string, string> = { script: t('script'), style: t('stylesheet'), frame: t('iframe'), form: t('form'), link: t('link'), media: t('media'), csp: 'CSP' }
  return labels[use] || use
}
function gradeClass(grade: string): string {
  return grade === 'A' ? 'badge-success' : grade === 'B' ? 'badge-secondary' : 'badge-warning'
}

async function issueToken(): Promise<void> {
  if (!urlValid.value || issuing.value) return
  issuing.value = true
  error.value = ''
  try {
    const response = await $fetch<{ ok: boolean; data: typeof issued.value }>('/api/v1/security-scan/verify-token', {
      query: { url: url.value },
    })
    issued.value = response.data
    token.value = response.data?.token || ''
  } catch (caught: any) {
    error.value = caught?.data?.message || caught?.message || t('Could not issue verification code.')
  } finally {
    issuing.value = false
  }
}

function onScanShortcut(event: KeyboardEvent): void {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    void run()
  }
}
function openInSiteAudit(): void {
  if (!batchUrls.value.length) return
  void router.push(localePath({ path: '/site-audit', query: { urls: batchUrls.value.join('\n') } }))
}

function openCombined(): void {
  if (!batchUrls.value.length) return
  void router.push(localePath({ path: '/site-audit', query: { urls: batchUrls.value.join('\n'), combined: '1' } }))
}

onMounted(() => {
  window.addEventListener('keydown', onScanShortcut)
  const shared = route.query.urls
  if (typeof shared === 'string' && shared.trim()) batchRaw.value = shared.slice(0, 20000)
})
onUnmounted(() => window.removeEventListener('keydown', onScanShortcut))

async function run(): Promise<void> {
  if (!urlValid.value || busy.value) return
  busy.value = true
  error.value = ''
  report.value = null
  reportShareUrl.value = ''
  try {
    const body: Record<string, unknown> = {
      url: url.value,
      profile: profile.value,
      maxProbes: Math.max(0, Math.min(6, Number(maxProbes.value) || 0)),
      categories: Object.fromEntries(categories.map(category => [category.id, enabled.value[category.id] !== false])),
    }
    if (crawlEnabled.value) body.crawl = { maxPages: Math.max(2, Math.min(25, Math.floor(Number(crawlPages.value) || 10))) }
    if (authEnabled.value && authSecret.value) body.auth = { header: authHeader.value, secret: authSecret.value }
    if (profile.value === 'active_light' && token.value.trim()) {
      body.verify = { method: verifyMethod.value, token: token.value.trim() }
    }
    const response = await $fetch<{ ok: boolean; data: Report }>('/api/v1/security-scan', { method: 'POST', body })
    report.value = response.data
  } catch (caught: any) {
    error.value = caught?.data?.message || caught?.message || t('Security scan failed.')
  } finally {
    busy.value = false
  }
}

function batchMonitorPayload(row: BatchRow) {
  let name = row.url
  try { name = new URL(name).hostname.replace(/^www\./, '') } catch { /* keep raw URL */ }
  return {
    name: `Website Security audit · ${name.slice(0, 160)}`,
    type: 'website-security-audit',
    url: row.url,
    // WSA 設定的唯一組法（與監控表單共用）：shared/monitor-form-types.ts
    body: buildWsaBody({
      url: row.url, audit: { minScore: 60 },
      security: { minScore: clampedMinScore.value, categories: Object.fromEntries(categories.map(category => [category.id, enabled.value[category.id] !== false])) },
    }),
    interval: 86400, timeout: 60, method: 'GET', active: true,
  }
}

async function scheduleBatchRow(row: BatchRow): Promise<void> {
  if (batchScheduling.value || batchScheduled.value[row.url] || profile.value !== 'passive' || row.status === 'error') return
  batchScheduling.value = true
  error.value = ''
  try {
    const response = await $fetch<{ ok: boolean; data: { id: number } }>('/api/v1/monitors', {
      method: 'POST', body: batchMonitorPayload(row),
    })
    const id = response.data?.id
    if (id) { batchScheduled.value = { ...batchScheduled.value, [row.url]: id }; batchScheduleNotice.value = t('Scheduled hourly scan #{id}.', { id }) }
  } catch (caught: any) {
    error.value = caught?.data?.message || caught?.message || t('Could not schedule the scan.')
  } finally {
    batchScheduling.value = false
  }
}

async function scheduleBatchAll(): Promise<void> {
  if (batchScheduling.value || !schedulableBatchRows.value.length || profile.value !== 'passive') return
  batchScheduling.value = true
  error.value = ''
  batchScheduleNotice.value = ''
  let created = 0
  try {
    for (const row of schedulableBatchRows.value) {
      const response = await $fetch<{ ok: boolean; data: { id: number } }>('/api/v1/monitors', {
        method: 'POST', body: batchMonitorPayload(row),
      })
      const id = response.data?.id
      if (id) { batchScheduled.value = { ...batchScheduled.value, [row.url]: id }; created++ }
    }
    batchScheduleNotice.value = t('Scheduled {count} hourly scan(s).', { count: created })
  } catch (caught: any) {
    error.value = caught?.data?.message || caught?.message || t('Could not schedule all scans.')
    if (created) batchScheduleNotice.value = t('Scheduled {count} scan(s) before the error.', { count: created })
  } finally {
    batchScheduling.value = false
  }
}

async function runBatch(): Promise<void> {
  if (!batchUrls.value.length || batchBusy.value) return
  batchBusy.value = true
  error.value = ''
  batchResult.value = null
  batchScheduled.value = {}
  batchScheduleNotice.value = ''
  try {
    const response = await $fetch<{ ok: boolean; data: NonNullable<typeof batchResult.value> }>('/api/v1/security-scan/batch', {
      method: 'POST', body: { urls: batchUrls.value },
    })
    batchResult.value = response.data
  } catch (caught: any) {
    error.value = caught?.data?.message || caught?.message || t('Batch scan failed.')
  } finally {
    batchBusy.value = false
  }
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}
function downloadBatchCsv(): void {
  if (!batchResult.value) return
  const lines = [
    ['url', 'status', 'score', 'grade', 'risk', 'findings', 'durationMs'].join(','),
    ...batchResult.value.results.map(row => [
      csvCell(row.url), csvCell(row.status), csvCell(row.score), csvCell(row.grade),
      csvCell(row.riskLevel || row.error), csvCell(row.findings), csvCell(row.durationMs),
    ].join(',')),
  ]
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const link = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = link
  anchor.download = `security-scan-batch-${Date.now()}.csv`
  anchor.click()
  URL.revokeObjectURL(link)
}
async function copyBatchSummary(): Promise<void> {
  const rows = sortedBatchRows.value
  if (!rows.length) return
  const healthy = rows.filter(row => row.status === 'ok' && (row.score ?? 0) >= 60).length
  const low = rows.filter(row => row.status === 'ok' && (row.score ?? 0) < 60).length
  const errors = rows.filter(row => row.status === 'error').length
  const lines = [
    ...rows.map(row => `${row.url} — ${row.score ?? '—'}/${row.grade || row.status} — ${row.riskLevel || row.error || '—'} — ${row.findings} findings`),
    '',
    `Totals: ${healthy} healthy · ${low} low score · ${errors} errors`,
  ]
  try {
    await navigator.clipboard.writeText(lines.join('\n'))
    batchCopyState.value = t('Copied!')
  } catch { batchCopyState.value = t('Copy failed') }
  window.setTimeout(() => { batchCopyState.value = '' }, 2000)
}

function intervalLabel(seconds: number): string {
  if (seconds === 300) return t('5 minutes')
  if (seconds === 900) return t('15 minutes')
  if (seconds === 3600) return t('hour')
  if (seconds === 86400) return t('day')
  return t('{seconds} seconds', { seconds })
}

async function schedule(): Promise<void> {
  if (!urlValid.value || scheduling.value || (profile.value !== 'passive' && !verifiedActive.value)) return
  scheduling.value = true
  error.value = ''
  try {
    // Website Security audit：這裡設定的是安全掃描那一半；網站健檢用預設門檻一起跑（body 由共用的 buildWsaBody 組）
    const body = buildWsaBody({
      url: url.value.trim(),
      audit: { minScore: 60 },
      security: {
        minScore: clampedMinScore.value,
        categories: Object.fromEntries(categories.map(category => [category.id, enabled.value[category.id] !== false])),
        // 有勾爬蟲就一起排程（排程上限 10 頁）
        ...(crawlEnabled.value ? { crawl: { maxPages: Math.min(10, Math.max(2, Number(crawlPages.value) || 10)) } } : {}),
        // I5：已驗證擁有權的 Active light 掃描排程時，預設開啟路徑探測（每 24 小時最多一次）
        ...(verifiedActive.value ? { exposure: { enabled: true, maxProbes: Math.min(6, Math.max(0, Math.round(Number(maxProbes.value) || 0))) } } : {}),
      },
    })
    let name = url.value.trim()
    try { name = new URL(name).hostname.replace(/^www\./, '') } catch { /* keep raw input */ }
    const interval = scheduleInterval.value
    await $fetch('/api/v1/monitors', {
      method: 'POST',
      body: {
        name: `Website Security audit · ${name.slice(0, 160)}`, type: 'website-security-audit',
        url: url.value.trim(), body,
        // Off creates a paused monitor; interval=0 is rejected by the backend.
        interval: interval === 0 ? 86400 : interval, timeout: 60, method: 'GET',
        active: interval !== 0,
      },
    })
    error.value = interval === 0
      ? t('Scheduled monitor is paused; pick a schedule in Scan history to enable it.')
      : t('Scheduled: runs every {interval}; the score becomes the monitor heartbeat.', { interval: intervalLabel(interval) })
    await historyPanel.value?.reload()
  } catch (caught: any) {
    error.value = caught?.data?.message || caught?.message || t('Could not schedule scan.')
  } finally {
    scheduling.value = false
  }
}

function owaspCsv(finding: any): string {
  const mapping = owaspFor(finding)
  return mapping ? `${mapping.id} ${mapping.name}${mapping.inferred ? ' (inferred)' : ''}` : ''
}
function downloadFindingsCsv(): void {
  if (!report.value) return
  const lines = [
    ['severity', 'category', 'rule', 'title', 'detail', 'recommendation', 'cwe', 'owasp_2021', 'refs'].join(','),
    ...report.value.findings.map(finding => [
      csvCell(finding.severity), csvCell(finding.category), csvCell(finding.rule),
      csvCell(finding.title), csvCell(finding.detail), csvCell(finding.recommendation),
      csvCell(finding.cwe.join(' ')), csvCell(owaspCsv(finding)), csvCell(finding.refs.join(' ')),
    ].join(',')),
  ]
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const link = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = link
  anchor.download = `security-scan-findings-${Date.now()}.csv`
  anchor.click()
  URL.revokeObjectURL(link)
}

function downloadJson(): void {
  if (!report.value) return
  const blob = new Blob([JSON.stringify(report.value, null, 2)], { type: 'application/json' })
  const link = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = link
  anchor.download = `security-scan-${Date.now()}.json`
  anchor.click()
  URL.revokeObjectURL(link)
}
// P7-S10：OWASP Top 10 2021 對照
const owaspRows = computed(() => owaspSummary((report.value?.findings || []) as any[]))

// P7-S7：SARIF 2.1.0，可上傳 GitHub code scanning 或給 CI 工具讀
function downloadSarif(): void {
  if (!report.value) return
  const blob = new Blob([JSON.stringify(toSarif(report.value as any), null, 2)], { type: 'application/sarif+json' })
  const link = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = link
  anchor.download = `security-scan-${Date.now()}.sarif`
  anchor.click()
  URL.revokeObjectURL(link)
}
onMounted(async () => {
  try {
    const settings = await $fetch<any>('/api/settings/general')
    usageMode.value = settings?.usageMode === 'company' ? 'company' : 'personal'
    if (usageMode.value === 'personal') profile.value = 'passive'
  } catch { /* keep personal defaults */ }
})
</script>

<style scoped>
.gauge {
  width: 96px;
  height: 96px;
  flex: none;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: conic-gradient(var(--gauge-color) var(--gauge-value), var(--bg-tertiary, #eef2f8) 0);
}
.gauge-inner {
  width: 76px;
  height: 76px;
  border-radius: 50%;
  background: var(--bg-card, #fff);
  display: grid;
  place-content: center;
  text-align: center;
}
.gauge-inner strong { font-size: 1.6rem; line-height: 1; }
.gauge-inner span { font-size: .7rem; color: var(--text-muted, #94a3b8); }
summary::-webkit-details-marker { color: var(--text-muted, #94a3b8); }
.badge-kev { background: rgba(225, 29, 72, 0.15); color: #e11d48; font-weight: 600; }
.tls-card { border: 1px solid var(--border-color); background: var(--bg-secondary); }
.owasp-table td { padding-top: 0.2rem; padding-bottom: 0.2rem; border-bottom: 1px solid var(--border-color); }
.tls-grid { display: grid; grid-template-columns: max-content 1fr; gap: 0.25rem 1rem; }
.tls-grid dt { color: var(--text-secondary); }
.btn-sm, .small-btn { padding: 0.3rem 0.75rem; font-size: 0.8125rem; min-height: 2rem; }
.table-scroll { overflow-x: auto; max-width: 100%; border: 1px solid var(--border-color); border-radius: 0.5rem; }
.table-scroll .table { margin: 0; }
.table-scroll th { white-space: nowrap; }
.batch-table td { white-space: nowrap; }
.cell-clip { display: block; max-width: 22rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.option-box { border: 1px solid var(--border-color); background: var(--bg-primary); }
.scan-actions { border-top: 1px solid var(--border-color); }
.next-steps { border: 1px solid rgba(56, 189, 248, .3); background: rgba(56, 189, 248, .05); }
/* 模式切換：分段按鈕，未選的透明底 */
.mode-nav { border: 1px solid var(--border-color); background: var(--bg-primary); }
.btn-ghost-mode { background: transparent; color: var(--text-secondary); border: 1px solid transparent; }
.btn-ghost-mode:hover { background: var(--bg-tertiary); color: var(--text-primary); }
/* 整頁不得被長字串撐寬：卡片內容可縮 */
.security-scan-page { min-width: 0; }
.security-scan-page .btn { white-space: nowrap; }
.mode-nav .btn { white-space: normal; }
.security-scan-page :deep(.card) { min-width: 0; }
</style>

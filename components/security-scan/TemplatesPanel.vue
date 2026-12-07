<template>
  <div class="card card-body mb-6" data-testid="templates-panel">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="section-title !mb-0">{{ $t('Detection templates') }}</h2>
      <div class="flex items-center gap-2">
        <span class="text-xs text-tertiary">{{ $t('{count} templates', { count: templates.length }) }}</span>
        <button v-if="templates.length" type="button" class="btn btn-secondary btn-sm" data-testid="template-export" @click="exportTemplates">{{ $t('Export YAML') }}</button>
        <button v-if="canEdit" type="button" class="btn btn-secondary btn-sm" :disabled="saving" data-testid="template-starter" @click="addStarter">{{ $t('Add starter templates') }}</button>
      </div>
    </div>
    <i18n-t keypath="Import Nuclei-style YAML templates (safe subset): GET or HEAD on fixed paths under {base}, matched by status, words or regex. They run only in verified active-light scans, at most 30 requests per scan." tag="p" class="text-sm text-secondary mt-1" scope="global">
      <template #base><code>{{ baseToken }}</code></template>
    </i18n-t>
    <details class="mt-3" :open="!templates.length">
      <summary class="cursor-pointer text-sm font-medium">{{ $t('Import a template') }}</summary>
      <textarea v-model="source" rows="10" class="input-field font-mono text-xs mt-2" :placeholder="example" :aria-label="$t('Template YAML')" data-testid="template-source" />
      <div class="flex flex-wrap items-center gap-2 mt-2">
        <button type="button" class="btn btn-primary btn-sm" :disabled="saving || !source.trim() || !canEdit" data-testid="template-import" @click="importTemplate">{{ saving ? $t('Importing…') : $t('Import') }}</button>
        <button type="button" class="btn btn-secondary btn-sm" @click="source = example">{{ $t('Use example') }}</button>
      </div>
    </details>
    <p v-if="message" class="text-sm mt-2" :class="messageError ? 'text-red-500' : 'text-emerald-500'" role="status" data-testid="template-message">{{ message }}</p>
    <table v-if="templates.length" class="table text-sm mt-3">
      <thead><tr><th>{{ $t('Template') }}</th><th>{{ $t('Severity') }}</th><th>{{ $t('Requests') }}</th><th>{{ $t('Active') }}</th><th /></tr></thead>
      <tbody>
        <tr v-for="item in templates" :key="item.id" data-testid="template-row">
          <td><div class="font-medium">{{ item.name }}</div><div class="text-xs text-tertiary font-mono">{{ item.key }}</div></td>
          <td><span class="badge" :class="item.severity === 'critical' || item.severity === 'high' ? 'badge-danger' : item.severity === 'medium' ? 'badge-warning' : 'badge-secondary'">{{ sevLabel(item.severity) }}</span></td>
          <td>{{ item.requests }}</td>
          <td><input type="checkbox" :checked="item.active" :disabled="!canEdit" :aria-label="$t('Enable {name}', { name: item.key })" @change="toggle(item, ($event.target as HTMLInputElement).checked)" /></td>
          <td class="text-right"><button v-if="canEdit" type="button" class="text-xs underline" @click="remove(item)">{{ $t('Delete') }}</button></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script setup lang="ts">
/** S6：Nuclei 相容安全子集模板的匯入與管理。 */
interface TemplateRow { id: number; key: string; name: string; severity: string; active: boolean; requests: number }
const { t } = (useI18n as any)()
const { canEdit } = useWorkspace()
const baseToken = '{' + '{BaseURL}' + '}'
const templates = ref<TemplateRow[]>([])
const source = ref('')
const saving = ref(false)
const message = ref('')
const messageError = ref(false)
const example = `id: env-file-exposure
info:
  name: Environment file exposed
  severity: high
  description: A .env file is publicly readable and may contain credentials.
  tags: exposure,config
http:
  - method: GET
    path:
      - "{{BaseURL}}/.env"
    matchers-condition: and
    matchers:
      - type: status
        status: [200]
      - type: regex
        regex: ["^[A-Z_]+=.+"]
      - type: word
        part: header
        words: ["text/html"]
        negative: true`

async function load(): Promise<void> {
  try { templates.value = (await $fetch<{ data: TemplateRow[] }>('/api/v1/security-templates')).data } catch { templates.value = [] }
}
async function importTemplate(): Promise<void> {
  saving.value = true
  message.value = ''
  try {
    const response = await $fetch<{ data: TemplateRow; imported?: number }>('/api/v1/security-templates', { method: 'POST', body: { source: source.value } })
    source.value = ''
    await load()
    message.value = response.imported && response.imported > 1 ? t('Imported {count} templates.', { count: response.imported }) : t('Imported {name}.', { name: response.data.key }); messageError.value = false
  } catch (caught: any) {
    message.value = caught?.data?.message || t('Could not import the template.'); messageError.value = true
  } finally { saving.value = false }
}
function sevLabel(severity: string): string {
  const labels: Record<string, string> = { critical: t('Critical'), high: t('High'), medium: t('Medium'), low: t('Low'), info: t('Info') }
  return labels[severity] || severity
}
// 匯出成多文件 YAML（--- 分隔），可整份貼到別的工作區匯入
async function exportTemplates(): Promise<void> {
  try {
    const rows = (await $fetch<{ data: Array<TemplateRow & { source?: string }> }>('/api/v1/security-templates', { query: { include: 'source' } })).data
    const text = rows.map(row => (row.source || '').trim()).filter(Boolean).join('\n---\n') + '\n'
    const url = URL.createObjectURL(new Blob([text], { type: 'application/yaml' }))
    const link = document.createElement('a'); link.href = url; link.download = 'sealwatch-templates.yaml'; link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch { message.value = t('Could not export the templates.'); messageError.value = true }
}
async function addStarter(): Promise<void> {
  saving.value = true
  message.value = ''
  try {
    const response = await $fetch<{ data: { added: number; total: number } }>('/api/v1/security-templates', { method: 'POST', body: { starter: true } })
    await load()
    message.value = t('Added {added} of {total} starter templates.', response.data); messageError.value = false
  } catch (caught: any) {
    message.value = caught?.data?.message || t('Could not import the template.'); messageError.value = true
  } finally { saving.value = false }
}
async function toggle(item: TemplateRow, active: boolean): Promise<void> {
  try { await $fetch(`/api/v1/security-templates/${item.id}`, { method: 'PATCH', body: { active } }); item.active = active } catch { await load() }
}
async function remove(item: TemplateRow): Promise<void> {
  if (!confirm(t('Delete template {name}?', { name: item.key }))) return
  try { await $fetch(`/api/v1/security-templates/${item.id}`, { method: 'DELETE' }); await load() } catch { /* 保持原狀 */ }
}
onMounted(load)
</script>

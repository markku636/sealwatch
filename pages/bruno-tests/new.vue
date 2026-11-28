<script setup lang="ts">
import type { BrunoFile } from '../../shared/types/bruno'
import { readBrunoZip } from '../../composables/useBruno'

definePageMeta({ middleware: ['auth'] })
const router = useRouter()
const toast = useToast()
const { canManage } = useWorkspace()
const source = ref<'files' | 'zip' | 'paste' | 'import'>('files')
const files = ref<BrunoFile[]>([])
const pasted = ref('')
const importText = ref('')
const zipName = ref('')
const advanced = ref(false)
const collectionId = ref('collection')
const name = ref('')
const variablesText = ref('')
const secretsText = ref('')
const busy = ref(false)
const error = ref('')
const preview = ref<any>(null)

function setSource(value: string) { source.value = value as 'files' | 'zip' | 'paste' | 'import'; preview.value = null }

function applyImport(): void {
  try {
    const data = JSON.parse(importText.value)
    if (!data || !Array.isArray(data.files) || !data.files.length) throw new Error('JSON must contain a non-empty files array')
    const normalized = data.files.map((file: any) => {
      if (!file || typeof file.path !== 'string' || typeof file.content !== 'string') throw new Error('Each file needs path and content')
      return { path: file.path, content: file.content } as BrunoFile
    })
    name.value = String(data.name || '').slice(0, 200)
    collectionId.value = String(data.collectionId || 'collection').slice(0, 100)
    files.value = normalized
    source.value = 'files'
    preview.value = null
    error.value = `Imported ${normalized.length} file(s). Review and preview to create.`
  } catch (e: any) {
    error.value = e?.message || 'Invalid collection JSON'
  }
}

function loadExample() {
  const example = brunoTestExample()
  name.value = example.name
  collectionId.value = example.collectionId
  variablesText.value = ''
  secretsText.value = ''
  files.value = example.files
  pasted.value = ''
  source.value = 'files'
  preview.value = null
}

const fileInput = ref<HTMLInputElement | null>(null)
const zipInput = ref<HTMLInputElement | null>(null)

const manifestFiles = computed<BrunoFile[]>(() => {
  if (source.value === 'paste') {
    return pasted.value.trim() ? [{ path: 'request.bru', content: pasted.value.trimEnd() + '\n' }] : []
  }
  return files.value
})

function parseLines(text: string): Record<string, string> {
  const result: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const match = /^\s*([A-Za-z_][\w.-]*)\s*:\s*(.*?)\s*$/.exec(line)
    if (match && match[1]) result[match[1]] = match[2] || ''
  }
  return result
}

function payload(digest?: string) {
  return {
    collectionId: collectionId.value, name: name.value, files: manifestFiles.value,
    variables: parseLines(variablesText.value),
    ...(canManage.value && secretsText.value.trim() ? { secrets: parseLines(secretsText.value) } : {}),
    ...(digest ? { digest } : {}),
  }
}

async function onFiles(event: Event) {
  const input = event.target as HTMLInputElement
  files.value = []
  for (const file of Array.from(input.files || [])) {
    files.value.push({ path: file.name, content: await file.text() })
  }
  preview.value = null
}

async function onZip(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  zipName.value = file.name
  files.value = (await readBrunoZip(file)).files
  preview.value = null
}

watch([source, collectionId, name, variablesText, secretsText, manifestFiles], () => { preview.value = null }, { deep: true })

async function doPreview() {
  busy.value = true
  error.value = ''
  try {
    if (!manifestFiles.value.length) throw new Error('Add at least one .bru file')
    preview.value = await $fetch('/api/v1/bruno/tests/preview', { method: 'POST', body: payload() })
  } catch (e: any) { error.value = e.data?.message || e.message || 'Preview failed' }
  finally { busy.value = false }
}

async function create(andRun = false) {
  if (!preview.value?.digest) return
  busy.value = true
  error.value = ''
  try {
    const result = await $fetch<any>('/api/v1/bruno/tests', { method: 'POST', body: payload(preview.value.digest) })
    if (andRun) {
      const run = await $fetch<any>(`/api/v1/bruno/tests/${result.data.id}/run`, { method: 'POST' })
      toast.add({ title: `Test ${run.data.status}`, description: `${result.data.steps} steps executed`, color: run.data.status === 'pass' ? 'success' : 'error' })
    } else {
      toast.add({ title: 'Bruno test created', description: `${result.data.steps} steps ready`, color: 'success' })
    }
    router.push(`/bruno-tests/${result.data.id}`)
  } catch (e: any) { error.value = e.data?.message || 'Create failed' }
  finally { busy.value = false }
}
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-semibold">New Bruno test</h1>
      <p class="text-sm text-secondary">Upload .bru files (or paste one), preview, create, then press Run. No scripts—only simple JSON/header/response extraction is supported.</p>
    </div>
    <section class="card p-5 space-y-4">
      <div class="grid sm:grid-cols-2 gap-4">
        <label class="block text-sm">Name
          <input v-model="name" class="input-field mt-1" placeholder="Checkout flow" />
        </label>
        <label class="block text-sm">Collection ID
          <input v-model="collectionId" class="input-field mt-1" />
        </label>
      </div>
      <div class="flex flex-wrap gap-3 items-center">
        <button v-for="item in [{v:'files',l:'.bru files'},{v:'zip',l:'ZIP collection'},{v:'paste',l:'Paste request'},{v:'import',l:'Import JSON'}]" :key="item.v"
          class="btn btn-sm" :class="source === item.v ? 'btn-primary' : 'btn-secondary'" @click="setSource(item.v)">{{ item.l }}</button>
        <button class="btn btn-secondary btn-sm" @click="loadExample">Load example</button>
      </div>
      <div v-if="source === 'files'">
        <input ref="fileInput" type="file" multiple accept=".bru,.json" class="block text-sm" @change="onFiles" />
        <p class="text-xs text-secondary mt-1">{{ manifestFiles.length }} file(s) loaded. Alphabetical order is the run order.</p>
      </div>
      <div v-else-if="source === 'zip'">
        <input ref="zipInput" type="file" accept=".zip" class="block text-sm" @change="onZip" />
        <p class="text-xs text-secondary mt-1">{{ zipName || 'No ZIP selected' }} · {{ manifestFiles.length }} file(s)</p>
      </div>
      <div v-else-if="source === 'paste'">
        <textarea v-model="pasted" rows="12" class="input-field w-full font-mono text-xs" placeholder="Paste one .bru request"></textarea>
      </div>
      <div v-else>
        <textarea v-model="importText" rows="12" class="input-field w-full font-mono text-xs" placeholder='{"name":"Checkout","collectionId":"collection","files":[{"path":"01-health.bru","content":"..."}]}'></textarea>
        <button class="btn btn-secondary btn-sm mt-2" :disabled="!importText.trim()" @click="applyImport">Load collection</button>
        <p class="text-xs text-secondary mt-1">貼上由 Bruno test 詳情頁「Export collection」産出的 JSON。</p>
      </div>
      <details class="text-sm" :open="advanced">
        <summary class="cursor-pointer text-secondary">Advanced: variables &amp; secrets</summary>
        <div class="space-y-3 mt-3">
          <label class="block">Extra variables (one <code>name: value</code> per line)
            <textarea v-model="variablesText" rows="3" class="input-field w-full mt-1" placeholder="baseUrl: https://api.example.com"></textarea>
          </label>
          <label v-if="canManage" class="block">Secrets (stored encrypted, never returned)
            <textarea v-model="secretsText" rows="3" class="input-field w-full mt-1" placeholder="token: abc123"></textarea>
          </label>
        </div>
      </details>
      <div class="flex gap-3">
        <button class="btn btn-secondary" :disabled="busy || !manifestFiles.length" @click="doPreview">{{ busy ? 'Working…' : 'Preview' }}</button>
        <button class="btn btn-primary" :disabled="busy || !preview?.ok || !name.trim()" @click="create()">Create test</button>
        <button class="btn btn-secondary" :disabled="busy || !preview?.ok || !name.trim()" @click="create(true)">Create &amp; run</button>
      </div>
      <p v-if="error" role="alert" class="text-red-400">{{ error }}</p>
    </section>
    <section v-if="preview" class="card p-5">
      <h2 class="font-semibold mb-3">Preview</h2>
      <p v-if="preview.issues?.length" class="text-red-400 text-sm">{{ preview.issues.map((i: any) => `${i.file || 'manifest'}: ${i.code}`).join(' · ') }}</p>
      <table v-else class="table">
        <thead><tr><th>#</th><th>Name</th><th>Method</th><th>Path</th><th>Extract</th></tr></thead>
        <tbody>
          <tr v-for="(step, index) in preview.steps" :key="step.path">
            <td>{{ Number(index) + 1 }}</td><td>{{ step.name }}</td><td>{{ step.method }}</td>
            <td class="font-mono text-xs">{{ step.path }}</td>
            <td class="text-xs">{{ step.extract.map((rule: any) => rule.name).join(', ') || '—' }}</td>
          </tr>
        </tbody>
      </table>
    </section>
  </div>
</template>

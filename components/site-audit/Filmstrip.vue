<script setup lang="ts">
/**
 * C4：載入過程 filmstrip（參考 WebPageTest／GTmetrix 的並排 filmstrip）。
 * 每列一個網站，欄位是固定間隔的時間點；每格顯示當時畫面，畫面有變的那一格加框。
 */
import { FILMSTRIP_STEP_MS, filmstripAt, type FilmstripFrame } from '#shared/lab-metrics'

const props = defineProps<{ rows: Array<{ label: string; frames: FilmstripFrame[] }> }>()
const { t } = (useI18n as any)()

const MAX_COLUMNS = 20
const hasLabels = computed(() => props.rows.some(row => row.label))
const step = computed(() => {
  const last = Math.max(0, ...props.rows.flatMap(row => row.frames.map(frame => frame.ms)))
  let value = FILMSTRIP_STEP_MS
  while (Math.ceil(last / value) + 1 > MAX_COLUMNS) value *= 2
  return value
})
const columns = computed(() => {
  const last = Math.max(0, ...props.rows.flatMap(row => row.frames.map(frame => frame.ms)))
  return Array.from({ length: Math.ceil(last / step.value) + 1 }, (_, index) => index * step.value)
})
function cell(frames: FilmstripFrame[], ms: number, index: number): { frame: FilmstripFrame | null; changed: boolean } {
  const frame = filmstripAt(frames, ms)
  const previous = index > 0 ? filmstripAt(frames, ms - step.value) : null
  return { frame, changed: !!frame && frame !== previous }
}
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`
const safe = (image: string) => image.startsWith('data:image/jpeg;base64,')
</script>

<template>
  <div class="filmstrip" data-testid="filmstrip">
    <div class="text-sm font-medium mb-2">{{ t('Loading filmstrip') }}
      <span class="text-xs text-tertiary font-normal ms-2">{{ t('Frames every {step}; a highlighted frame means the screen changed.', { step: seconds(step) }) }}</span>
    </div>
    <div class="overflow-x-auto">
      <table class="filmstrip-table">
        <thead>
          <tr>
            <th v-if="hasLabels" scope="col"><span class="sr-only">{{ t('Site') }}</span></th>
            <th v-for="ms in columns" :key="ms" scope="col" class="text-xs text-tertiary font-normal">{{ seconds(ms) }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.label" data-testid="filmstrip-row">
            <th v-if="hasLabels" scope="row" class="text-xs font-medium text-start pe-2 whitespace-nowrap">{{ row.label }}</th>
            <td v-for="(ms, index) in columns" :key="ms">
              <template v-for="current in [cell(row.frames, ms, index)]" :key="ms">
                <img v-if="current.frame && safe(current.frame.image)" :src="current.frame.image" class="filmstrip-frame" :class="{ 'filmstrip-changed': current.changed }"
                  :alt="t('{site} at {time}', { site: row.label, time: seconds(ms) })" loading="lazy" data-testid="filmstrip-frame" />
                <div v-else class="filmstrip-frame filmstrip-blank" :aria-label="t('Nothing painted yet')" />
              </template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.filmstrip-table { border-collapse: separate; border-spacing: 0.35rem 0.25rem; }
.filmstrip-frame { display: block; width: 6rem; max-height: 7.5rem; object-fit: cover; object-position: top; border: 2px solid var(--ui-border); border-radius: 0.25rem; background: var(--ui-bg-elevated); }
.filmstrip-blank { height: 4.5rem; }
.filmstrip-changed { border-color: var(--ui-warning); }
</style>

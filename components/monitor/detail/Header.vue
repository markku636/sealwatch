<template>
  <header class="mb-6" data-testid="monitor-detail-header">
    <NuxtLink :to="backTarget" class="link inline-flex items-center mb-3 text-sm group">
      <UIcon name="i-heroicons-arrow-left" class="w-4 h-4 mr-1 transition-transform group-hover:-translate-x-1" />
      {{ backTarget.startsWith('/reports') ? $t('Back to report') : $t('Back to Dashboard') }}
    </NuxtLink>

    <!-- 名稱與操作同一列（寬螢幕）；操作只留 4 個常用的，其餘收進「更多」，長名稱不再被 9 顆按鈕擠成好幾行 -->
    <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-x-3 gap-y-1 flex-wrap">
          <h1 class="text-2xl font-bold text-gray-900 dark:text-gray-100 break-words [overflow-wrap:anywhere]" data-testid="monitor-title">{{ monitor.name }}</h1>
          <span :class="statusBadgeClass" class="badge text-sm px-3 py-1" data-testid="monitor-status-badge">{{ statusText }}</span>
          <span class="text-gray-500 dark:text-gray-400 text-sm">#{{ monitor.id }}</span>
        </div>
        <p v-if="monitor.description" class="text-gray-600 dark:text-gray-400 mt-1">{{ monitor.description }}</p>
        <div class="flex items-center gap-x-3 gap-y-1.5 mt-2 text-sm text-gray-600 dark:text-gray-400 flex-wrap min-w-0" data-testid="monitor-meta">
          <!-- 型別、目標、間隔：用圖示分隔而不是「·」，換行時不會有掛在行首的分隔點 -->
          <span class="inline-flex items-center gap-1.5">
            <UIcon :name="getMonitorTypeMeta(monitor.type).icon || 'i-heroicons-signal'" class="w-4 h-4 text-gray-400 dark:text-gray-500" aria-hidden="true" />
            <span class="font-medium text-gray-700 dark:text-gray-300">{{ $t(getMonitorTypeMeta(monitor.type).label) }}</span>
          </span>
          <span v-if="target" class="inline-flex items-center gap-1.5 min-w-0 max-w-full">
            <UIcon name="i-heroicons-link" class="w-4 h-4 shrink-0 text-gray-400 dark:text-gray-500" aria-hidden="true" />
            <a v-if="target.href" :href="target.href" target="_blank" rel="noopener noreferrer" class="link truncate max-w-full sm:max-w-md">{{ target.text }}</a>
            <span v-else class="font-mono truncate max-w-full sm:max-w-md" data-testid="monitor-target">{{ target.text }}</span>
          </span>
          <span v-if="intervalText" class="inline-flex items-center gap-1.5 whitespace-nowrap">
            <UIcon name="i-heroicons-clock" class="w-4 h-4 text-gray-400 dark:text-gray-500" aria-hidden="true" />
            <span data-testid="monitor-interval">{{ intervalText }}</span>
          </span>
        </div>
        <div v-if="groupId || monitor.bruno || monitor.tags?.length" class="flex items-center gap-2 mt-3 text-sm flex-wrap">
          <NuxtLink v-if="groupId" to="/monitors/groups" class="origin-chip" :title="$t('Group: {path}', { path: groupPath })">
            <UIcon name="i-heroicons-folder" class="w-4 h-4" />{{ groupPath || $t('Group') }}
          </NuxtLink>
          <span v-if="monitor.bruno" class="origin-chip" :title="$t('Imported from Bruno collection {id}', { id: monitor.bruno.collectionId })">
            <UIcon name="i-heroicons-arrow-path-rounded-square" class="w-4 h-4" />{{ $t('Bruno · {path}', { path: monitor.bruno.path }) }}
          </span>
          <span v-if="monitor.bruno?.ignoredBlocks?.length" class="origin-chip warning" role="note">
            <UIcon name="i-heroicons-exclamation-triangle" class="w-4 h-4" />{{ $t('Not executed: {blocks}', { blocks: monitor.bruno.ignoredBlocks.join(', ') }) }}
          </span>
          <span
            v-for="mt in monitor.tags || []"
            :key="mt.tag?.id || mt.id"
            class="px-2 py-0.5 rounded text-xs font-medium text-white"
            :style="{ backgroundColor: mt.tag?.color || mt.color }"
          >{{ mt.tag?.name || mt.name }}</span>
        </div>
      </div>

      <!-- 主要操作：立即檢查／編輯／暫停（恢復）／調查；手機上次要按鈕只留圖示 -->
      <div v-if="canEdit" class="flex items-center gap-1.5 sm:gap-2 flex-wrap lg:flex-nowrap lg:shrink-0" data-testid="monitor-actions">
        <button v-if="monitor.active" :disabled="checkingNow" class="btn btn-primary !px-3 sm:!px-4" data-testid="monitor-check-now" @click="emit('check-now')">
          <UIcon name="i-heroicons-arrow-path" class="w-4 h-4 mr-1" :class="{ 'animate-spin': checkingNow }" />
          {{ checkingNow ? $t('Queuing…') : $t('Check now') }}
        </button>
        <button v-else class="btn btn-primary !px-3 sm:!px-4" @click="emit('resume')">
          <UIcon name="i-heroicons-play" class="w-4 h-4 mr-1" />{{ $t('Resume') }}
        </button>
        <NuxtLink :to="`/monitors/${monitor.id}/edit`" class="btn btn-secondary !px-3 sm:!px-4" :aria-label="$t('Edit')">
          <UIcon name="i-heroicons-pencil" class="w-4 h-4 sm:mr-1" /><span class="hidden sm:inline">{{ $t('Edit') }}</span>
        </NuxtLink>
        <button v-if="monitor.active" class="btn btn-secondary !px-3 sm:!px-4" :aria-label="$t('Pause')" @click="emit('pause')">
          <UIcon name="i-heroicons-pause" class="w-4 h-4 sm:mr-1" /><span class="hidden sm:inline">{{ $t('Pause') }}</span>
        </button>
        <button v-else :disabled="checkingNow" class="btn btn-secondary !px-3 sm:!px-4" :aria-label="$t('Check now')" data-testid="monitor-check-now" @click="emit('check-now')">
          <UIcon name="i-heroicons-arrow-path" class="w-4 h-4 sm:mr-1" /><span class="hidden sm:inline">{{ checkingNow ? $t('Queuing…') : $t('Check now') }}</span>
        </button>
        <button :disabled="loadingInvestigation" class="btn btn-secondary !px-3 sm:!px-4" :aria-label="$t('Investigate')" @click="emit('investigate')">
          <UIcon name="i-heroicons-magnifying-glass-circle" class="w-4 h-4 sm:mr-1" /><span class="hidden sm:inline">{{ loadingInvestigation ? $t('Loading…') : $t('Investigate') }}</span>
        </button>

        <div ref="menuRoot" class="relative">
          <button
            ref="menuButton"
            type="button"
            class="btn btn-secondary !px-3 sm:!px-4"
            aria-haspopup="menu"
            :aria-expanded="menuOpen"
            :aria-label="$t('detailMoreActions')"
            data-testid="monitor-more-actions"
            @click="toggleMenu"
          >
            <UIcon name="i-heroicons-ellipsis-horizontal" class="w-4 h-4 sm:mr-1" /><span class="hidden sm:inline">{{ $t('detailMoreActions') }}</span>
          </button>
          <div v-if="menuOpen" class="detail-menu" role="menu" data-testid="monitor-more-menu" @keydown="onMenuKeydown">
            <button role="menuitem" type="button" :disabled="cloning" @click="pick('clone')">
              <UIcon name="i-heroicons-document-duplicate" class="w-4 h-4" />{{ cloning ? $t('Cloning...') : $t('Clone') }}
            </button>
            <button v-if="canExportBruno" role="menuitem" type="button" :disabled="exportingBruno" :title="$t('Download this monitor as a Bruno request')" @click="pick('export-bruno')">
              <UIcon name="i-heroicons-arrow-up-tray" class="w-4 h-4" />{{ $t('Export .bru') }}
            </button>
            <a role="menuitem" :href="`/api/v1/monitors/${monitor.id}/export-heartbeats`" download @click="menuOpen = false">
              <UIcon name="i-heroicons-arrow-down-tray" class="w-4 h-4" />{{ $t('Export CSV') }}
            </a>
            <button role="menuitem" type="button" @click="pick('badge')">
              <UIcon name="i-heroicons-rectangle-stack" class="w-4 h-4" />{{ $t('Badge') }}
            </button>
            <div class="detail-menu-sep" role="separator" />
            <button role="menuitem" type="button" class="danger" @click="pick('delete')">
              <UIcon name="i-heroicons-trash" class="w-4 h-4" />{{ $t('Delete') }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
import { getMonitorTypeMeta } from '~/utils/monitor-type-meta'
import { intervalParts } from '~/utils/monitor-detail'
import type { MonitorTarget } from '~/utils/monitor-target'

type MenuAction = 'clone' | 'export-bruno' | 'badge' | 'delete'

const props = defineProps<{
  monitor: any
  backTarget: string
  statusText: string
  statusBadgeClass: string
  target: MonitorTarget | null
  groupId: number | null
  groupPath: string
  canEdit: boolean
  canManage: boolean
  checkingNow: boolean
  cloning: boolean
  exportingBruno: boolean
  loadingInvestigation: boolean
}>()
const emit = defineEmits<{
  (e: 'check-now' | 'pause' | 'resume' | 'investigate' | MenuAction): void
}>()
const { t } = (useI18n as any)()

const menuOpen = ref(false)
const menuRoot = ref<HTMLElement | null>(null)
const menuButton = ref<HTMLButtonElement | null>(null)

const canExportBruno = computed(() => props.canManage && ['http', 'keyword', 'json-query'].includes(props.monitor.type))
const intervalText = computed(() => {
  const seconds = Number(props.monitor.interval)
  if (!seconds || props.monitor.type === 'push') return ''
  const { unit, count } = intervalParts(seconds)
  return t(unit === 'day' ? 'detailEveryDay' : unit === 'hour' ? 'detailEveryHour' : unit === 'minute' ? 'detailEveryMinute' : 'detailEverySecond', { count })
})

function menuItems(): HTMLElement[] {
  return [...(menuRoot.value?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') || [])]
}
function toggleMenu(): void {
  menuOpen.value = !menuOpen.value
  if (menuOpen.value) nextTick(() => menuItems()[0]?.focus())
}
function closeMenu(focusButton = false): void {
  menuOpen.value = false
  if (focusButton) nextTick(() => menuButton.value?.focus())
}
function pick(action: MenuAction): void {
  closeMenu()
  emit(action)
}
function onMenuKeydown(event: KeyboardEvent): void {
  const items = menuItems()
  const index = items.indexOf(document.activeElement as HTMLElement)
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(true) }
  else if (event.key === 'ArrowDown') { event.preventDefault(); items[(index + 1) % items.length]?.focus() }
  else if (event.key === 'ArrowUp') { event.preventDefault(); items[(index - 1 + items.length) % items.length]?.focus() }
  else if (event.key === 'Home') { event.preventDefault(); items[0]?.focus() }
  else if (event.key === 'End') { event.preventDefault(); items.at(-1)?.focus() }
  else if (event.key === 'Tab') closeMenu()
}
function onDocumentClick(event: MouseEvent): void {
  if (menuOpen.value && !menuRoot.value?.contains(event.target as Node)) closeMenu()
}
onMounted(() => document.addEventListener('click', onDocumentClick))
onUnmounted(() => document.removeEventListener('click', onDocumentClick))
</script>

<style scoped>
.origin-chip { display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.1rem 0.55rem; border-radius: 999px; border: 1px solid var(--border-color); color: var(--text-secondary); }
.origin-chip.warning { border-color: rgba(245, 159, 11, 0.5); background: rgba(245, 159, 11, 0.1); color: var(--text-primary); }
.detail-menu { position: absolute; right: 0; top: calc(100% + 0.35rem); z-index: 30; min-width: 12rem; padding: 0.35rem; border: 1px solid var(--border-color); border-radius: 0.5rem; background: var(--bg-secondary); box-shadow: 0 12px 24px -8px var(--shadow-color); display: flex; flex-direction: column; }
.detail-menu > [role="menuitem"] { display: flex; align-items: center; gap: 0.5rem; text-align: left; padding: 0.45rem 0.65rem; border-radius: 0.35rem; font-size: 0.875rem; color: var(--text-primary); }
.detail-menu > [role="menuitem"]:hover, .detail-menu > [role="menuitem"]:focus-visible { background: var(--hover-bg); outline: none; }
.detail-menu > [role="menuitem"]:disabled { opacity: 0.5; cursor: not-allowed; }
.detail-menu > .danger { color: var(--uk-danger); }
.detail-menu-sep { height: 1px; margin: 0.25rem 0.35rem; background: var(--border-color); }
</style>

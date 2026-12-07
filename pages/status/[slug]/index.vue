<script setup lang="ts">
/**
 * Public Status Page - Nuxt.js Implementation
 * Migrated from Vue+Node StatusPage.vue (2338 lines)
 * 
 * Features:
 * - Real-time WebSocket updates
 * - Edit mode with sidebar
 * - Draggable groups and monitors
 * - Pagination support
 * - Incident management
 * - Maintenance display
 * - Custom CSS support
 * - Theme switching (auto/light/dark)
 */

// Public status page - no auth required for viewing
definePageMeta({
  layout: false
})

import { marked } from 'marked'
import DOMPurify from 'dompurify'
import dayjs from 'dayjs'
import { buildStatusPageQuery, parseStatusPageQuery, sameQuery, STATUS_PAGE_SIZES } from '~/utils/status-page-url'
import { statusPageSummary } from '~/utils/status-page-summary'
import { readDensity, writeDensity, type StatusDensity } from '~/utils/status-page-prefs'
import { parseMonth } from '#shared/incident-month'
import { buildMonitorOptions, fetchAllMonitors, idsForTag, normalizeSelectedIds, pickerShouldVirtualize, statusDotClass, tagOptions } from '~/utils/status-page-picker'

function incidentContentHtml(item: any) {
  return item?.content ? DOMPurify.sanitize(marked(String(item.content)) as string) : ''
}

function impactLabel(impact: string): string {
  const labels: Record<string, string> = {
    major: 'Major outage', partial: 'Partial outage', degraded: 'Degraded performance',
    maintenance: 'Under maintenance', none: 'Informational',
  }
  // 標籤在模板裡用 $t() 翻譯（見 impactLabel 的呼叫處）
  return labels[impact] || impact
}

function incidentDate(item: any) {
  const value = item?.createdDate || item?.lastUpdatedDate
  if (!value) return ''
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? dayjs(date).format('YYYY-MM-DD HH:mm') : ''
}

const route = useRoute()
const { t, locale } = (useI18n as any)()
const router = useRouter()
const slug = computed(() => route.params.slug as string)

// Use the composable for all status page functionality
const {
  // State
  config: statusPage,
  groups: publicGroupList,
  groupTabs,
  incident,
  incidents,
  maintenanceList,
  lastUpdateTime: lastUpdated,
  updateCountdownText: countdown,
  pagination,
  page,
  search,
  problemsOnly,
  perPage,
  setPerPage,
  
  // UI State
  loading,
  error,
  passwordRequired,
  passwordError,
  unlockStatusPage,
  
  // Computed
  overallStatus,
  overallStatusType,
  
  // Methods
  init,
  loadData,
  loadHeartbeat,
  changePage,
  
  // Edit Mode State
  editMode,
  saving,
  unsavedChanges,
  draftConfig,
  draftGroups,
  
  // Edit Mode Methods
  enableEditMode,
  disableEditMode,
  updateDraftConfig,
  saveStatusPage: saveStatusPageApi,
  deleteStatusPage,
  postIncident,
  unpinIncident,
  addGroup,
  removeGroup,
  updateGroupName,
  reorderGroups,
  addMonitorToGroup,
  removeMonitorFromGroup,
  uploadLogo
} = usePublicStatusPage(slug, { problemsOnly: parseStatusPageQuery(route.query as any, []).problems, perPage: parseStatusPageQuery(route.query as any, []).perPage })

// Other state
const showEditSidebar = ref(false)
const showDeleteConfirm = ref(false)
const statusPassword = ref('')
const unlocking = ref(false)
async function submitPassword() {
  unlocking.value = true
  try {
    await unlockStatusPage(statusPassword.value)
    statusPassword.value = ''
  } finally {
    unlocking.value = false
  }
}

// Active group tab - use group ID instead of index for proper API calls
const activeGroupId = ref<number | null>(null)

// Source of groups (draft when editing, public when viewing)
const groupSource = computed(() => editMode.value ? draftGroups.value : publicGroupList.value)

// Active group index (derived from activeGroupId for UI purposes)
const activeGroupIndex = computed(() => {
  if (!activeGroupId.value || publicGroupList.value.length === 0) return 0
  const index = publicGroupList.value.findIndex(g => g.id === activeGroupId.value)
  return index >= 0 ? index : 0
})

// Monitor selection state for edit mode
const allMonitors = ref<any[]>([])
const selectedGroupForMonitor = ref<number | null>(null)
// 可一次多選（P9-U4）；值是 monitor id 陣列
const selectedMonitorIds = ref<number[]>([])
const selectedTagToAdd = ref<number | null>(null)

// Edit permission is decided by the server for this status page's workspace.
const canEdit = computed(() => !!statusPage.value?.canEdit)

const connected = ref(true)
const hasLoaded = computed(() => !loading.value)

// Email subscription (double opt-in through the public API)
const subscribeEmail = ref('')
const subscribeWebsite = ref('')
const subscribing = ref(false)
const subscribeMessage = ref('')
async function subscribe(): Promise<void> {
  if (!subscribeEmail.value || subscribing.value) return
  subscribing.value = true
  subscribeMessage.value = ''
  try {
    const result = await $fetch<any>(`/api/status/${slug.value}/subscribers`, {
      method: 'POST', body: { email: subscribeEmail.value, website: subscribeWebsite.value },
    })
    subscribeMessage.value = result?.data?.alreadySubscribed
      ? t('This email is already subscribed.')
      : result?.data?.mail === 'unavailable'
        ? t('Subscription saved. Email delivery is not configured; ask the operator to confirm it.')
        : t('Check your inbox to confirm the subscription.')
    subscribeEmail.value = ''
  } catch (error: any) {
    subscribeMessage.value = error?.data?.message || error?.message || t('Could not subscribe.')
  } finally {
    subscribing.value = false
  }
}
onMounted(() => {
  const query = useRoute().query
  if (query.subscribed === '1') subscribeMessage.value = t('Subscription confirmed. You will receive incident updates.')
  else if (query.unsubscribed === '1') subscribeMessage.value = t('You have been unsubscribed from updates.')
})

// Markdown rendering for description and footer
const { renderMarkdown } = useMarkdown()
const descriptionHtml = computed(() => renderMarkdown(statusPage.value?.description))
const footerHtml = computed(() => renderMarkdown(statusPage.value?.footerText))

// Logo URL - use draft in edit mode, otherwise use original
const currentLogoUrl = computed({
  get: () => editMode.value ? (draftConfig.value?.icon ?? statusPage.value?.icon) : statusPage.value?.icon,
  set: (val: string | undefined) => {
    if (editMode.value && draftConfig.value) {
      draftConfig.value.icon = val
    }
  }
})

// Available monitors (not already in any group)
const availableMonitors = computed(() => {
  const usedMonitorIds = new Set<number>()
  for (const group of displayedGroups.value) {
    for (const monitor of group.monitorList || []) {
      usedMonitorIds.add(monitor.id)
    }
  }
  return allMonitors.value.filter(m => !usedMonitorIds.has(m.id))
})

// 加入監控選擇器的選項：帶狀態、類型、標籤，名稱自然排序（P9-U3）
const availableMonitorOptions = computed(() => buildMonitorOptions(availableMonitors.value, []))
const availableTagOptions = computed(() => tagOptions(availableMonitorOptions.value))
const selectedMonitorCount = computed(() => normalizeSelectedIds(selectedMonitorIds.value).length)

// Page head management — shareable status pages need useful social/OpenGraph metadata
const siteTitle = computed(() => statusPage.value?.title ? `${statusPage.value.title} - ${t('Status')}` : t('Status'))
const siteDescription = computed(() => statusPage.value?.description || t('Live service status and incident updates'))
const appUrl = useRuntimeConfig().public.appUrl
const shareUrl = computed(() => `${appUrl}/status/${slug.value}`)
useHead({
  title: siteTitle,
  meta: [
    { name: 'description', content: siteDescription },
    { property: 'og:title', content: siteTitle },
    { property: 'og:description', content: siteDescription },
    { property: 'og:type', content: 'website' },
    { property: 'og:url', content: shareUrl },
    { name: 'twitter:card', content: 'summary' },
    ...(statusPage.value?.noIndex ? [{ name: 'robots', content: 'noindex, nofollow' }] : []),
  ],
})

function maintenanceWindow(maintenance: any) {
  const slot = maintenance.timeslotList?.[0]
  const start = slot?.startDate || maintenance.startDate
  const end = slot?.endDate || maintenance.endDate
  if (!start && !end) return maintenance.strategy === 'manual' ? t('Scheduled') : t('Upcoming window')
  const fmt = (value?: string | null) => value && Number.isFinite(new Date(value).getTime())
    ? new Date(value).toLocaleString() : ''
  return `${fmt(start)} - ${fmt(end)}`.trim()
}

// Initialize on mount
onMounted(async () => {
  await init()
  // Set initial active group after loading (use groupTabs which always has all groups)
  if (groupTabs.value.length > 0 && !activeGroupId.value) {
    activeGroupId.value = groupTabs.value[0].id
  }
  // 網址帶 ?group=&page= 時還原到那一頁（P9-U7：重新整理、分享連結不跳回第 1 頁）
  const initialView = parseStatusPageQuery(route.query as any, groupTabIds())
  if (initialView.groupId != null && initialView.groupId !== activeGroupId.value) {
    await handleGroupTabClick(initialView.groupId)
  }
  if (initialView.page > 1 && pagination.value && initialView.page <= pagination.value.totalPages) {
    await handlePageChange(initialView.page)
  }
  // Apply custom CSS if present
  applyCustomCss()
})

// Cleanup on unmount
onUnmounted(() => {
  removeCustomCss()
})

// Watch for custom CSS changes
watch(() => statusPage.value?.customCSS, () => {
  applyCustomCss()
})

// Custom CSS management
function applyCustomCss() {
  removeCustomCss()
  if (statusPage.value?.customCSS) {
    const styleEl = document.createElement('style')
    styleEl.textContent = statusPage.value.customCSS
    styleEl.id = 'custom-status-page-css'
    document.head.appendChild(styleEl)
  }
}

function removeCustomCss() {
  const styleEl = document.getElementById('custom-status-page-css')
  if (styleEl) {
    styleEl.remove()
  }
}

// Calculate overall status from all monitors
const overallStatusConfig = computed(() => {
  const hasMonitors = publicGroupList.value.some(group => (group.monitorList || []).length > 0)
  if (!hasMonitors) {
    return { text: t('No monitors configured'), icon: 'ℹ', bgClass: 'bg-slate-500', textClass: 'text-white' }
  }
  if (overallStatusType.value === 'paused') {
    return { text: t('Monitoring paused'), icon: '⏸', bgClass: 'bg-slate-500', textClass: 'text-white' }
  }
  if (overallStatusType.value === 'unknown') {
    return { text: t('Waiting for first check'), icon: '◷', bgClass: 'bg-slate-500', textClass: 'text-white' }
  }
  switch (overallStatusType.value) {
    case 'operational':
      return { 
        text: t('All Systems Operational'), 
        icon: '✓',
        bgClass: 'bg-green-500',
        textClass: 'text-white'
      }
    case 'degraded-performance':
      return {
        text: t('Degraded Performance'),
        icon: '●',
        bgClass: 'bg-orange-500',
        textClass: 'text-white'
      }
    case 'partial-outage':
      return { 
        text: t('Partial System Outage'), 
        icon: '⚠',
        bgClass: 'bg-yellow-500',
        textClass: 'text-white'
      }
    case 'major-outage':
      return { 
        text: t('Major System Outage'), 
        icon: '✕',
        bgClass: 'bg-red-500',
        textClass: 'text-white'
      }
    case 'maintenance':
      return { 
        text: t('Scheduled Maintenance'), 
        icon: '🔧',
        bgClass: 'bg-blue-500',
        textClass: 'text-white'
      }
    default:
      return { 
        text: t('Status Unknown'), 
        icon: '?',
        bgClass: 'bg-gray-500',
        textClass: 'text-white'
      }
  }
})

// Active group (for tab navigation) - uses activeGroupId
// Summary of the monitors currently visible (one group/page).
const visibleMonitors = computed(() => publicGroupList.value.flatMap(group => group.monitorList || []))
const groupSummaries = computed(() => publicGroupList.value.map(group => {
  const rows = group.monitorList || []
  const up = rows.filter(row => row.heartbeats?.at(-1)?.status === 1).length
  const down = rows.filter(row => row.heartbeats?.at(-1)?.status === 0).length
  const average = (field: 'uptime24' | 'uptime7' | 'uptime30') => {
    const values = rows.map(row => (row as any)[field]).filter((value): value is number => typeof value === 'number')
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
  }
  return { id: group.id, name: group.name, total: rows.length, up, down,
    avgUptime: average('uptime24'), avgUptime7: average('uptime7'), avgUptime30: average('uptime30') }
}))

// 頁首摘要卡：整個狀態頁的 monitor_states 彙總（見 utils/status-page-summary.ts）
const pageSummary = computed(() => statusPageSummary(groupTabs.value, publicGroupList.value.flatMap(group => group.monitorList || [])))

const activeGroup = computed(() => {
  if (groupSource.value.length === 0) return null
  if (!activeGroupId.value) return groupSource.value[0]
  return groupSource.value.find(g => g.id === activeGroupId.value) || groupSource.value[0]
})

// Show all groups or just active group based on layout
const showAllGroups = computed(() => {
  // In edit mode always show all groups to match legacy UX
  if (editMode.value) return true
  // Show all if only one group, otherwise use tabs
  return groupTabs.value.length <= 1
})

// Displayed groups - when tabs are used, API returns only the active group
const displayedGroups = computed(() => {
  if (showAllGroups.value) return groupSource.value
  // With pagination, API returns only the active group in groups
  // So we can just return groupSource.value directly (which is already filtered by API)
  return groupSource.value
})

// Visible page numbers for pagination (shows current page and nearby pages)
const visiblePageNumbers = computed(() => {
  if (!pagination.value) return []
  
  const totalPages = pagination.value.totalPages
  const currentPage = pagination.value.currentPage
  const maxVisible = 5 // Maximum number of page buttons to show
  
  if (totalPages <= maxVisible) {
    // Show all pages if total is small
    return Array.from({ length: totalPages }, (_, i) => i + 1)
  }
  
  const pages: (number | string)[] = []
  const halfVisible = Math.floor(maxVisible / 2)
  
  let startPage = Math.max(1, currentPage - halfVisible)
  let endPage = Math.min(totalPages, currentPage + halfVisible)
  
  // Adjust if we're near the start or end
  if (currentPage <= halfVisible) {
    endPage = maxVisible
  } else if (currentPage > totalPages - halfVisible) {
    startPage = totalPages - maxVisible + 1
  }
  
  // Add first page and ellipsis if needed
  if (startPage > 1) {
    pages.push(1)
    if (startPage > 2) {
      pages.push('...')
    }
  }
  
  // Add visible pages
  for (let i = startPage; i <= endPage; i++) {
    pages.push(i)
  }
  
  // Add ellipsis and last page if needed
  if (endPage < totalPages) {
    if (endPage < totalPages - 1) {
      pages.push('...')
    }
    pages.push(totalPages)
  }
  
  return pages
})

// Edit mode handlers
async function toggleEditMode() {
  if (!editMode.value) {
    // Load full, unpaginated data before entering edit mode so all groups/monitors are available
    await loadData({ noPagination: true })

    enableEditMode()

    // Don't auto-create group - user should click "Add Group" button
    showEditSidebar.value = true

    // Ensure monitor options are ready and a default group is selected
    if (allMonitors.value.length === 0) {
      await loadAllMonitors()
    }
    if (draftGroups.value.length > 0) {
      selectedGroupForMonitor.value = draftGroups.value[0].id
    }
  } else {
    // Just hide sidebar when switching to view mode, keep edit mode active
    showEditSidebar.value = !showEditSidebar.value
  }
}

function exitEditMode() {
  if (unsavedChanges.value) {
    // Prompt to save or discard
    if (confirm(t('You have unsaved changes. Discard them?'))) {
      disableEditMode()
      showEditSidebar.value = false
      // Reload data with pagination
      loadData()
    }
  } else {
    disableEditMode()
    showEditSidebar.value = false
  }
}

async function saveStatusPage(config?: any) {
  if (!canEdit.value) return
  
  // If config is passed from sidebar, update draft first
  if (config) {
    updateDraftConfig(config)
  }
  
  const result = await saveStatusPageApi()
  if (result.success) {
    console.log('Status page saved successfully')
    // Exit edit mode and close sidebar after successful save
    disableEditMode()
    showEditSidebar.value = false
    // Reload data with pagination (show first group)
    activeGroupId.value = null
    await loadData()
    // Set activeGroupId to first group after reload
    if (groupTabs.value.length > 0) {
      activeGroupId.value = groupTabs.value[0].id
    }
  } else {
    console.error('Failed to save status page:', result.error)
    alert(t('Failed to save: {error}', { error: result.error || t('Unknown error') }))
  }
}

async function handleDelete() {
  const result = await deleteStatusPage()
  if (result.success) {
    router.push('/status-pages')
  } else {
    console.error('Failed to delete status page:', result.error)
  }
}

// Incident handlers
async function handleIncidentPost(incidentData: any) {
  const result = await postIncident(incidentData)
  if (!result.success) {
    console.error('Failed to post incident:', result.error)
  }
}

async function handleIncidentUpdate(payload: { status: string; message: string }): Promise<boolean> {
  if (!incident.value?.id) return false
  try {
    await $fetch(`/api/v1/status-pages/${slug.value}/incidents/${incident.value.id}/updates`, {
      method: 'POST',
      body: payload,
    })
    await loadData()
    return true
  } catch (error: any) {
    console.error('Failed to post incident update:', error?.data?.message || error)
    return false
  }
}

async function handleUnpinIncident() {
  const result = await unpinIncident()
  if (!result.success) {
    console.error('Failed to unpin incident:', result.error)
  }
}

// Group handlers
function handleGroupUpdate(groups: any[]) {
  // Update group order in draft
  if (editMode.value) {
    reorderGroups(groups)
  }
}

// Add group handler
function handleAddGroup() {
  addGroup()
  // Auto-select the new group
  if (draftGroups.value.length > 0) {
    selectedGroupForMonitor.value = draftGroups.value[draftGroups.value.length - 1].id
  }
}

// 把一批 monitor 加進目前選的群組（P9-U4：多選、依標籤、全部加入共用）
function addMonitorIdsToGroup(ids: number[]): number {
  const groupId = Number(selectedGroupForMonitor.value ?? displayedGroups.value[0]?.id)
  if (Number.isNaN(groupId) || !ids.length) return 0
  let added = 0
  for (const monitorId of ids) {
    const monitor = allMonitors.value.find(m => Number(m.id) === monitorId)
    if (!monitor) continue
    addMonitorToGroup(groupId, monitor)
    added += 1
  }
  return added
}

function handleAddMonitorToGroup() {
  addMonitorIdsToGroup(normalizeSelectedIds(selectedMonitorIds.value))
  selectedMonitorIds.value = []
}

function handleAddByTag() {
  if (selectedTagToAdd.value == null) return
  addMonitorIdsToGroup(idsForTag(availableMonitorOptions.value, Number(selectedTagToAdd.value)))
  selectedTagToAdd.value = null
}

function handleAddAll() {
  addMonitorIdsToGroup(availableMonitorOptions.value.map(option => option.value))
  selectedMonitorIds.value = []
}

// Remove group handler
function handleRemoveGroup(groupIndex: number) {
  // Can receive groupIndex from both main content and sidebar
  const group = draftGroups.value[groupIndex]
  if (group) {
    removeGroup(group.id)
  }
}

// Rename group handler - supports both (group, name) and (groupId, name) signatures
function handleRenameGroup(groupOrId: any, name: string) {
  if (!name) return
  
  // Check if first argument is a group object or a groupId
  const groupId = typeof groupOrId === 'object' ? groupOrId.id : groupOrId
  if (!groupId) return
  
  updateGroupName(groupId, name)
}

// Remove monitor from group handler
function handleRemoveMonitor(groupIndex: number, monitorIndex: number) {
  const group = draftGroups.value[groupIndex]
  if (group) {
    const monitor = group.monitorList[monitorIndex]
    if (monitor) {
      removeMonitorFromGroup(group.id, monitor.id)
    }
  }
}

// Monitor reorder handler (drag-drop)
function handleReorderMonitors(group: any) {
  if (!group) return
  unsavedChanges.value = true
}

function groupTabIds(): number[] {
  return groupTabs.value.map((group: any) => Number(group.id))
}

// P9-U12：事件歷史依月分頁；月份寫進網址 ?incidents=YYYY-MM 可分享
interface IncidentHistory { month: string; older: string | null; newer: string | null; months: Array<{ month: string; count: number }>; incidents: any[] }
const history = ref<IncidentHistory | null>(null)
const historyLoading = ref(false)
// 頂部已經顯示的那則釘選事件不在歷史裡重複
const historyItems = computed(() => (history.value?.incidents || []).filter(item => item.id !== incident.value?.id))
function monthLabel(month: string) {
  const range = parseMonth(month)
  if (!range) return month
  try {
    return new Intl.DateTimeFormat(locale.value || 'en', { year: 'numeric', month: 'long', timeZone: 'UTC' }).format(range.start)
  } catch {
    return month
  }
}
async function loadIncidentHistory(month?: string) {
  historyLoading.value = true
  try {
    const response: any = await $fetch(`/api/v1/status-pages/${slug.value}/incidents/history`, { query: month ? { month } : {} })
    history.value = response?.data || null
    if (month) {
      const next: Record<string, any> = { ...route.query, incidents: month }
      void router.replace({ query: next })
    }
  } catch {
    // 歷史載不到不影響狀態頁本身（例如密碼頁、網路錯誤）
  } finally {
    historyLoading.value = false
  }
}
onMounted(() => {
  const initial = typeof route.query.incidents === 'string' && parseMonth(route.query.incidents) ? route.query.incidents : undefined
  void loadIncidentHistory(initial)
})

// P9-U10：版面密度（標準／精簡），訪客個人偏好存瀏覽器；掛載後才讀，避免 SSR 不一致
const density = ref<StatusDensity>('comfortable')
onMounted(() => { density.value = readDensity() })
function toggleDensity() {
  density.value = density.value === 'compact' ? 'comfortable' : 'compact'
  writeDensity(density.value)
}

// P9-U8：切換「只看異常」時寫回網址，連結可分享
watch(problemsOnly, () => syncViewToUrl())

// 把目前的群組／頁碼寫回網址（replace，不塞瀏覽紀錄）
function syncViewToUrl() {
  const next = buildStatusPageQuery(route.query as any, { groupId: activeGroupId.value ?? null, page: pagination.value?.currentPage ?? 1, problems: problemsOnly.value, perPage: perPage.value }, groupTabIds())
  if (!sameQuery(route.query as any, next)) void router.replace({ query: next as any })
}

// Page change handler for pagination
async function handlePageChange(newPage: number) {
  if (editMode.value) return
  
  changePage(newPage)
  await loadDataForGroup(activeGroupId.value)
  
  // Load heartbeat for the new page's monitors
  const monitorIds = publicGroupList.value.flatMap(g => g.monitorList.map(m => m.id))
  if (monitorIds.length) {
    await loadHeartbeat(monitorIds)
  }
  syncViewToUrl()
}

// 每頁筆數：選回狀態頁設定的預設值就不寫進網址
const pageSizeOptions = computed(() => [...new Set<number>([...STATUS_PAGE_SIZES, Number(statusPage.value?.perPage) || 5])].sort((a, b) => a - b))
async function handlePerPageChange(size: number) {
  if (editMode.value || !Number.isSafeInteger(size)) return
  setPerPage(size === (Number(statusPage.value?.perPage) || 5) ? null : size)
  await loadDataForGroup(activeGroupId.value)
  const monitorIds = publicGroupList.value.flatMap(g => g.monitorList.map(m => m.id))
  if (monitorIds.length) await loadHeartbeat(monitorIds)
  syncViewToUrl()
}

// Group tab click handler
async function handleGroupTabClick(groupId: number) {
  if (editMode.value) return
  
  // Set active group ID and reset to page 1
  activeGroupId.value = groupId
  changePage(1)
  
  // Load data for the selected group with pagination
  await loadDataForGroup(groupId)
  
  // Load heartbeat for this group's monitors
  const group = publicGroupList.value.find(g => g.id === groupId)
  if (group?.monitorList?.length) {
    await loadHeartbeat(group.monitorList.map(m => m.id))
  }
  syncViewToUrl()
}

// Load data for a specific group with pagination
async function loadDataForGroup(groupId: number | null) {
  await loadData({ groupId: groupId ?? undefined })
}

// Logo upload handler
async function handleLogoUpload(dataUrl: string) {
  if (editMode.value) {
    // In edit mode, just update the draft - save will upload
    currentLogoUrl.value = dataUrl
    unsavedChanges.value = true
  } else {
    // Direct upload (shouldn't happen, but fallback)
    await uploadLogo(dataUrl)
  }
}

// Load all monitors for the selector
async function loadAllMonitors() {
  try {
    // 依 cursor 取完全部（API 每頁最多 200；舊版只取第一頁 100 筆，之後的監控選不到）
    allMonitors.value = await fetchAllMonitors(cursor =>
      $fetch<any>('/api/v1/monitors', { query: { limit: 200, ...(cursor ? { cursor } : {}) } }))
  } catch (e) {
    console.error('Failed to load monitors:', e)
  }
}

// Watch edit mode to load monitors when entering edit mode
watch(editMode, async (newValue) => {
  if (newValue && allMonitors.value.length === 0) {
    await loadAllMonitors()
  }
  // Auto-select first group
  if (newValue && displayedGroups.value.length > 0) {
    selectedGroupForMonitor.value = displayedGroups.value[0].id
  }
})

// Format helpers
function formatLastUpdated(date: Date | null) {
  if (!date) return ''
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}
</script>

<template>
  <UApp>
    <div 
      class="min-h-screen status-page"
      :class="[
        statusPage?.theme === 'dark' ? 'status-page-dark' : 
        statusPage?.theme === 'light' ? 'status-page-light' : 
        'status-page-auto'
      ]"
    >
      <!-- Loading State：只在第一次載入顯示全頁轉圈。之後切群組、換頁、搜尋、只看異常都會重新載入，
           若每次都換成全頁轉圈，整頁會被卸載：搜尋框每打一個字就失焦、捲動位置跳回頂端、摘要卡重播淡入動畫。 -->
      <div v-if="loading && !statusPage" class="flex items-center justify-center min-h-screen">
        <div class="text-center">
          <div class="w-12 h-12 border-4 border-primary-500 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p class="text-gray-500 dark:text-gray-400">{{ $t('Loading status page...') }}</p>
        </div>
      </div>

      <!-- Error State -->
      <div v-else-if="error" class="flex items-center justify-center min-h-screen">
        <div class="text-center px-4">
          <h1 class="text-6xl font-bold text-gray-300 dark:text-gray-700 mb-4">404</h1>
          <p class="text-xl text-gray-500 dark:text-gray-400 mb-8">{{ error }}</p>
          <NuxtLink 
            to="/" 
            class="inline-flex items-center px-4 py-2 bg-primary-500 text-white rounded-lg hover:bg-primary-600 transition-colors"
          >
            {{ $t('Go Home') }}
          </NuxtLink>
        </div>
      </div>

      <!-- Password gate -->
      <div v-else-if="passwordRequired" class="flex items-center justify-center min-h-screen px-4">
        <form class="w-full max-w-sm rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-6 shadow-lg" @submit.prevent="submitPassword">
          <h1 class="text-xl font-semibold text-gray-900 dark:text-white mb-2">{{ $t('Password required') }}</h1>
          <p class="text-sm text-gray-600 dark:text-gray-400 mb-4">{{ $t('This status page is protected. Enter the password to view it.') }}</p>
          <input
            v-model="statusPassword"
            type="password"
            autocomplete="current-password"
            :aria-label="$t('Status page password')"
            :placeholder="$t('Password')"
            required
            class="w-full rounded border border-gray-300 dark:border-gray-600 bg-transparent px-3 py-2 text-gray-900 dark:text-white mb-3"
          />
          <p v-if="passwordError" role="alert" class="text-sm text-red-500 mb-3">{{ passwordError }}</p>
          <button type="submit" :disabled="unlocking" class="w-full rounded bg-emerald-500 px-4 py-2 font-medium text-white hover:bg-emerald-600 disabled:opacity-60">
            {{ unlocking ? $t('Checking…') : $t('View status page') }}
          </button>
        </form>
      </div>

      <!-- Main Status Page Content -->
      <div v-else class="status-page-content" :aria-busy="loading" data-testid="status-page-content">
      <!-- Edit Mode Toggle (for authenticated users) -->
      <div 
        v-if="canEdit" 
        class="fixed top-4 right-4 z-50 flex gap-2"
      >
        <button
          v-if="editMode"
          @click="exitEditMode"
          class="px-4 py-2 bg-gray-500 text-white rounded-lg shadow-lg hover:bg-gray-600 transition-colors flex items-center gap-2"
        >
          <span>✕ {{ $t('Exit Edit') }}</span>
        </button>
        <button
          @click="toggleEditMode"
          class="px-4 py-2 bg-white dark:bg-gray-800 rounded-lg shadow-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors flex items-center gap-2"
        >
          <span v-if="editMode && showEditSidebar">👁️ {{ $t('Hide Sidebar') }}</span>
          <span v-else-if="editMode">⚙️ {{ $t('Show Sidebar') }}</span>
          <span v-else>✏️ {{ $t('Edit Mode') }}</span>
        </button>
      </div>

      <!-- Container - shifts right when sidebar is open -->
      <div 
        class="mx-auto px-4 py-12 transition-all duration-300"
        :class="{
          'max-w-4xl': !showEditSidebar,
          'ml-[340px] max-w-[calc(100%-360px)]': showEditSidebar && editMode
        }"
      >
        <!-- Header -->
        <header class="text-center mb-12 status-page-header">
          <!-- Logo with upload support in edit mode -->
          <StatusPageLogoUploader
            v-model="currentLogoUrl"
            :edit-mode="editMode"
            class="mx-auto mb-4"
            @crop-success="handleLogoUpload"
          />
          <h1 class="text-4xl font-bold mb-3 status-page-title">
            {{ statusPage?.title || $t('Status') }}
          </h1>
          <!-- Description with Markdown support -->
          <div 
            v-if="statusPage?.description" 
            class="text-lg text-gray-600 dark:text-gray-400 status-page-description max-w-2xl mx-auto prose dark:prose-invert"
            v-html="descriptionHtml"
          />
          
          <!-- Real-time indicator -->
          <div class="mt-6 flex items-center justify-center gap-4 text-sm text-gray-500 dark:text-gray-400">
            <div class="flex items-center gap-2">
              <span class="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
              <span>{{ $t('Auto-refresh') }}</span>
            </div>
            <template v-if="lastUpdated">
              <span class="text-gray-300 dark:text-gray-600">•</span>
              <span>{{ $t('Updated: {time}', { time: formatLastUpdated(lastUpdated) }) }}</span>
            </template>
          </div>
        </header>

        <!-- Overall Status Banner -->
        <div
          :class="[
            'rounded-xl px-4 py-3 mb-6 text-center shadow-md',
            overallStatusConfig.bgClass,
            overallStatusConfig.textClass
          ]"
        >
          <div class="flex items-center justify-center gap-2 text-lg font-semibold">
            <span class="text-xl">{{ overallStatusConfig.icon }}</span>
            <span>{{ overallStatusConfig.text }}</span>
          </div>
        </div>

        <!-- At-a-glance summary (Uptime Kuma style) -->
        <div v-if="!editMode && (visibleMonitors.length || pageSummary.total)" class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          <div class="stat-card">
            <div class="stat-label">{{ $t('Monitors') }}</div>
            <div class="stat-value" data-testid="summary-total">{{ pageSummary.total }}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">{{ $t('Up now') }}</div>
            <div class="stat-value text-emerald-500" data-testid="summary-up">{{ pageSummary.up }}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">{{ $t('Down now') }}</div>
            <div class="stat-value" :class="pageSummary.down ? 'text-red-500' : ''" data-testid="summary-down">{{ pageSummary.down }}</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">{{ $t('24h uptime (avg)') }}</div>
            <div class="stat-value">
              {{ (() => { const vals = groupSummaries.map(g => g.avgUptime).filter((v): v is number => v !== null); return vals.length ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2) + '%' : '—' })() }}
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-label">{{ $t('7d uptime (avg)') }}</div>
            <div class="stat-value">
              {{ (() => { const vals = groupSummaries.map(g => g.avgUptime7).filter((v): v is number => v !== null); return vals.length ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2) + '%' : '—' })() }}
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-label">{{ $t('30d uptime (avg)') }}</div>
            <div class="stat-value">
              {{ (() => { const vals = groupSummaries.map(g => g.avgUptime30).filter((v): v is number => v !== null); return vals.length ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2) + '%' : '—' })() }}
            </div>
          </div>
        </div>

        <!-- Maintenance Banner -->
        <div
          v-for="maintenance in maintenanceList"
          :key="maintenance.id"
          class="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4 mb-4"
        >
          <div class="flex items-start gap-3">
            <span class="text-blue-500 text-xl">🔧</span>
            <div>
              <h3 class="font-semibold text-blue-800 dark:text-blue-200">
                {{ maintenance.title }}
              </h3>
              <p class="text-sm text-blue-600 dark:text-blue-300 mt-1">
                {{ maintenance.description }}
              </p>
              <p class="text-xs text-blue-500 dark:text-blue-400 mt-2">
                {{ maintenanceWindow(maintenance) }}
              </p>
            </div>
          </div>
        </div>

        <!-- Pinned Incidents -->
        <div v-if="editMode || incidents.length > 0" class="mb-8">
          <StatusPageIncidentEditor
            :incident="incident"
            :edit-mode="editMode"
            @post="handleIncidentPost"
            @unpin="handleUnpinIncident"
            :submit-update="handleIncidentUpdate"
          />
        </div>

        <!-- Incident history：依月分頁（P9-U12，參考 UptimeRobot），含已取消釘選的事件 -->
        <section v-if="!editMode && history && history.months.length" class="mb-8" data-testid="incident-history" :aria-busy="historyLoading">
          <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
            <h2 class="text-lg font-semibold text-gray-900 dark:text-gray-100">{{ $t('Incident history') }}</h2>
            <div class="flex items-center gap-2 text-sm">
              <button
                type="button"
                class="history-nav"
                :disabled="!history.older || historyLoading"
                :aria-label="$t('Older incidents')"
                data-testid="incident-history-older"
                @click="history.older && loadIncidentHistory(history.older)"
              >‹</button>
              <span class="min-w-[8rem] text-center font-medium text-gray-700 dark:text-gray-200" data-testid="incident-history-month">{{ monthLabel(history.month) }}</span>
              <button
                type="button"
                class="history-nav"
                :disabled="!history.newer || historyLoading"
                :aria-label="$t('Newer incidents')"
                data-testid="incident-history-newer"
                @click="history.newer && loadIncidentHistory(history.newer)"
              >›</button>
              <a
                :href="`/api/status/${slug}/rss`"
                class="ml-2 text-xs text-primary-600 dark:text-primary-400 hover:underline"
                rel="noopener"
              >{{ $t('Subscribe via RSS') }}</a>
            </div>
          </div>
          <p v-if="!historyItems.length" class="text-sm text-gray-500 dark:text-gray-400" data-testid="incident-history-empty">
            {{ $t('No incidents reported this month') }}
          </p>
          <div v-else class="space-y-3">
            <article
              v-for="item in historyItems"
              :id="`incident-${item.id}`"
              :key="item.id"
              class="rounded-lg border border-default bg-white dark:bg-gray-900 p-4 shadow-sm"
              data-testid="incident-history-item"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="font-medium text-gray-900 dark:text-gray-100">{{ item.title }}</h3>
                <span v-if="item.impact && item.impact !== 'none'" class="text-xs px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300">{{ $t(impactLabel(item.impact)) }}</span>
                <span class="text-xs text-gray-500">{{ incidentDate(item) }}</span>
              </div>
              <div
                v-if="incidentContentHtml(item)"
                class="incident-history-content text-sm text-gray-600 dark:text-gray-400 mt-2 prose dark:prose-invert prose-sm max-w-none"
                v-html="incidentContentHtml(item)"
              />
              <StatusIncidentUpdates v-if="item.updates?.length" :updates="item.updates" compact />
            </article>
          </div>
        </section>

        <!-- Edit Mode Controls -->
        <div v-if="editMode" class="mb-8 edit-mode-controls">
          <div class="flex flex-wrap items-center gap-4">
            <!-- Add Group Button - Primary action button -->
            <button
              type="button"
              class="btn-add-group"
              @click="handleAddGroup"
            >
              <UIcon name="i-heroicons-plus-circle" class="w-5 h-5" />
              <span>{{ $t('Add Group') }}</span>
            </button>
          </div>

          <!-- Add Monitor Selector - Full Width Below -->
          <div v-if="allMonitors.length > 0" class="add-monitor-section mt-4">
            <label class="block text-sm font-medium mb-2 edit-mode-label">
              {{ $t('Add a monitor:') }}
            </label>
            <CommonAppSelect
              v-model="selectedMonitorIds"
              :items="availableMonitorOptions"
              :placeholder="$t('Search and select monitors...')"
              searchable
              multiple
              class="monitor-select"
              value-key="value"
              :search-placeholder="$t('Search monitors…')"
              :ui="{ content: 'max-h-80' }"
              :virtualize="pickerShouldVirtualize(availableMonitorOptions.length) ? { estimateSize: 36, overscan: 8 } : false"
              data-testid="status-monitor-picker"
            >
              <template #item="{ item }">
                <div class="flex items-center gap-2 py-1 min-w-0 w-full">
                  <span class="inline-block w-2 h-2 rounded-full flex-shrink-0" :class="statusDotClass(item.viewStatus)" :title="item.viewStatus" />
                  <span class="truncate">{{ item.label }}</span>
                  <span class="ml-auto flex items-center gap-1 flex-shrink-0">
                    <span
                      v-for="tag in item.tags"
                      :key="tag.id"
                      class="inline-block px-1.5 py-0.5 text-xs rounded"
                      :style="{ backgroundColor: tag.color || '#6b7280', color: '#fff' }"
                    >
                      {{ tag.name }}
                    </span>
                    <span class="text-xs uppercase text-gray-500 dark:text-gray-400">{{ item.type }}</span>
                  </span>
                </div>
              </template>
            </CommonAppSelect>

            <!-- 批次加入：依標籤或全部（參考 UptimeRobot） -->
            <div class="flex flex-wrap items-center gap-2 mt-2">
              <CommonAppSelect
                v-if="availableTagOptions.length"
                v-model="selectedTagToAdd"
                :items="availableTagOptions"
                value-key="value"
                :placeholder="$t('Add by tag…')"
                class="w-56"
                data-testid="status-monitor-tag-picker"
              >
                <template #item="{ item }">
                  <span class="flex items-center gap-2 w-full">
                    <span class="inline-block w-2 h-2 rounded-full" :style="{ backgroundColor: item.color || '#6b7280' }" />
                    <span class="truncate">{{ item.label }}</span>
                    <span class="ml-auto text-xs text-gray-500">{{ item.count }}</span>
                  </span>
                </template>
              </CommonAppSelect>
              <button v-if="selectedTagToAdd != null" type="button" class="btn btn-secondary btn-sm" @click="handleAddByTag">
                {{ $t("Add tag's monitors") }}
              </button>
              <button
                v-if="availableMonitorOptions.length"
                type="button"
                class="btn btn-secondary btn-sm"
                data-testid="status-add-all-monitors"
                @click="handleAddAll"
              >
                {{ $t('Add all ({count})', { count: availableMonitorOptions.length }) }}
              </button>
            </div>

            <!-- Add to Group Button Row -->
            <div v-if="selectedMonitorCount" class="flex items-center gap-2 mt-2">
              <span class="text-sm edit-mode-label">{{ $t('Add to:') }}</span>
              <CommonAppNativeSelect
                v-model="selectedGroupForMonitor"
                class="form-select flex-shrink-0"
              >
                <option v-for="group in displayedGroups" :key="group.id" :value="group.id">
                  {{ group.name }}
                </option>
              </CommonAppNativeSelect>
              <button
                type="button"
                class="btn btn-primary btn-sm"
                :disabled="!selectedGroupForMonitor"
                @click="handleAddMonitorToGroup"
              >
                <UIcon name="i-heroicons-plus" class="w-4 h-4 mr-1" />
                {{ $t('Add {count}', { count: selectedMonitorCount }) }}
              </button>
            </div>
          </div>

          <!-- No monitors available message -->
          <div v-if="allMonitors.length === 0" class="mt-4 text-center text-gray-500 dark:text-gray-400">
            {{ $t('No monitors available.') }}
            <NuxtLink to="/monitors/add" class="text-primary-500 hover:underline">{{ $t('Add one') }}</NuxtLink>
          </div>
        </div>

        <!-- Search (view mode only) -->
        <div v-if="!editMode && publicGroupList.length" class="mb-4 flex flex-wrap items-center gap-2">
          <label class="relative block max-w-sm flex-1 min-w-[12rem]">
            <span class="sr-only">{{ $t('Search monitors') }}</span>
            <UIcon name="i-heroicons-magnifying-glass" class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" aria-hidden="true" />
            <input
              v-model="search"
              type="search"
              :placeholder="$t('Search monitors…')"
              :aria-label="$t('Search monitors')"
              maxlength="200"
              class="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 pl-9 pr-3 py-2 text-sm text-gray-800 dark:text-gray-100 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </label>
          <!-- P9-U8：只看異常（網址 ?problems=1 可分享） -->
          <button
            type="button"
            class="problems-toggle"
            :class="{ 'problems-toggle-on': problemsOnly }"
            :aria-pressed="problemsOnly"
            data-testid="problems-only-toggle"
            @click="problemsOnly = !problemsOnly"
          >
            <span class="inline-block w-2 h-2 rounded-full bg-red-500" aria-hidden="true" />
            {{ $t('Only problems') }}
          </button>
          <button
            type="button"
            class="problems-toggle"
            :aria-pressed="density === 'compact'"
            :title="$t('Compact layout')"
            data-testid="density-toggle"
            @click="toggleDensity"
          >
            <UIcon :name="density === 'compact' ? 'i-heroicons-bars-4' : 'i-heroicons-bars-3'" class="w-4 h-4" aria-hidden="true" />
            {{ density === 'compact' ? $t('Comfortable layout') : $t('Compact layout') }}
          </button>
        </div>
        <p v-if="!editMode && problemsOnly && !loading && !publicGroupList.some(group => (group.monitorList || []).length)" class="mb-4 text-sm text-emerald-600 dark:text-emerald-400" data-testid="problems-empty">
          {{ $t('No problems right now') }}
        </p>

        <!-- Group Tabs (if multiple groups) -->
        <div 
          v-if="!editMode && groupTabs.length > 1" 
          class="mb-6"
        >
          <div class="flex gap-2 overflow-x-auto pb-2 border-b border-gray-200 dark:border-gray-700">
            <button
              v-for="tab in groupTabs"
              :key="tab.id"
              @click="handleGroupTabClick(tab.id)"
              :class="[
                'px-4 py-2 rounded-t-lg text-sm font-medium transition-colors whitespace-nowrap',
                activeGroupId === tab.id
                  ? 'bg-white dark:bg-gray-800 text-primary-600 border-b-2 border-primary-500'
                  : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
              ]"
            >
              <span
                class="mr-1.5 inline-block w-2 h-2 rounded-full align-middle"
                :class="tab.status === 'down' ? 'bg-red-500' : tab.status === 'maintenance' ? 'bg-blue-500' : tab.status === 'up' ? 'bg-emerald-500' : tab.status === 'pending' ? 'bg-amber-500' : 'bg-gray-400'"
                :title="$t('Group status: {status}', { status: tab.status || $t('unknown') })"
              ></span>
              {{ tab.name }}
              <span class="ml-2 text-xs text-gray-400">
                ({{ tab.count || 0 }})
              </span>
              <span v-if="tab.down" class="ml-1.5 group-health-badge group-health-down" data-testid="group-down-count">{{ $t('{count} down', { count: tab.down }) }}</span>
              <span v-if="tab.maintenance" class="ml-1.5 group-health-badge group-health-maintenance" data-testid="group-maintenance-count">{{ $t('{count} in maintenance', { count: tab.maintenance }) }}</span>
            </button>
          </div>
        </div>

        <!-- Monitor Groups -->
        <StatusPublicGroupList
          :groups="editMode ? draftGroups : displayedGroups"
          :edit-mode="editMode"
          :show-certificate-expiry="statusPage?.showCertificateExpiry"
          :compact="!editMode && density === 'compact'"
          :storage-key="slug"
          @update:groups="handleGroupUpdate"
          @removeGroup="handleRemoveGroup"
          @removeMonitor="handleRemoveMonitor"
          @monitorSettings="unsavedChanges = true"
          @renameGroup="handleRenameGroup"
          @reorderMonitors="handleReorderMonitors"
        />

        <!-- Pagination (only in view mode when viewing a single group with many monitors) -->
        <!-- 每頁筆數：狀態頁設定的預設值（編輯側欄 Items Per Page）；訪客可改，寫進網址 ?per= -->
        <div
          v-if="!editMode && pagination && pagination.total > STATUS_PAGE_SIZES[0]"
          class="mt-8 flex flex-col items-center gap-3"
          data-testid="status-pagination"
        >
          <div class="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm text-gray-500 dark:text-gray-400">
            <p data-testid="status-pagination-range">
              {{ (pagination.currentPage - 1) * pagination.perPage + 1 }}–{{ Math.min(pagination.currentPage * pagination.perPage, pagination.total) }} / {{ pagination.total }}
              <span v-if="pagination.totalPages > 1"> · {{ $t('Page {page} of {pages}', { page: pagination.currentPage, pages: pagination.totalPages }) }}</span>
            </p>
            <label class="inline-flex items-center gap-2">
              <span>{{ $t('Per page') }}</span>
              <select
                class="status-page-size"
                data-testid="status-page-size"
                :value="pagination.perPage"
                @change="(event) => handlePerPageChange(Number((event.target as HTMLSelectElement).value))"
              >
                <option v-for="size in pageSizeOptions" :key="size" :value="size">{{ size }}</option>
              </select>
            </label>
          </div>
          <div v-if="pagination.totalPages > 1" class="inline-flex items-center gap-1">
            <!-- First page button -->
            <button
              class="pagination-btn"
              :class="{ 'pagination-btn-disabled': !pagination.hasPrevPage }"
              :disabled="!pagination.hasPrevPage"
              @click="handlePageChange(1)"
              :title="$t('First page')"
            >
              «
            </button>
            
            <!-- Previous page button -->
            <button
              class="pagination-btn"
              :class="{ 'pagination-btn-disabled': !pagination.hasPrevPage }"
              :disabled="!pagination.hasPrevPage"
              @click="handlePageChange(page - 1)"
              :title="$t('Previous page')"
            >
              ‹
            </button>
            
            <!-- Page number buttons -->
            <template v-for="pageNum in visiblePageNumbers" :key="pageNum">
              <span v-if="pageNum === '...'" class="px-2 py-2 text-sm text-gray-400 dark:text-gray-500">...</span>
              <button
                v-else
                class="pagination-btn pagination-btn-number"
                :class="{ 'pagination-btn-active': pageNum === pagination.currentPage }"
                @click="handlePageChange(pageNum as number)"
              >
                {{ pageNum }}
              </button>
            </template>
            
            <!-- Next page button -->
            <button
              class="pagination-btn"
              :class="{ 'pagination-btn-disabled': !pagination.hasNextPage }"
              :disabled="!pagination.hasNextPage"
              @click="handlePageChange(page + 1)"
              :title="$t('Next page')"
            >
              ›
            </button>
            
            <!-- Last page button -->
            <button
              class="pagination-btn"
              :class="{ 'pagination-btn-disabled': !pagination.hasNextPage }"
              :disabled="!pagination.hasNextPage"
              @click="handlePageChange(pagination.totalPages)"
              :title="$t('Last page')"
            >
              »
            </button>
          </div>
        </div>

        <!-- Countdown timer (always show in view mode) -->
        <div 
          v-if="!editMode && countdown" 
          class="mt-6 flex justify-center"
        >
          <div class="text-sm text-gray-500 dark:text-gray-400 flex items-center gap-2">
            <span class="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span>
            <span>{{ $t('Auto refresh in {countdown}', { countdown }) }}</span>
          </div>
        </div>

        <!-- Empty State (only show in non-edit mode when no monitors) -->
        <div 
          v-if="!editMode && publicGroupList.length === 0 && hasLoaded"
          class="empty-state-card"
        >
          <div class="mx-auto mb-4 w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center">
            <UIcon name="i-heroicons-chart-bar" class="w-7 h-7 text-primary" aria-hidden="true" />
          </div>
          <h3 class="text-xl font-medium mb-2 empty-state-title">
            {{ $t('No monitors configured') }}
          </h3>
          <p class="empty-state-text">
            {{ $t("This status page doesn't have any monitors yet. Once monitors are added, their live status and uptime will appear here.") }}
          </p>
        </div>

        <!-- Email subscribers (Checkly/Supercheck style: visitors subscribe to updates) -->
        <div v-if="!editMode" class="card card-body mb-8">
          <h2 class="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-2">{{ $t('Subscribe to updates') }}</h2>
          <p class="text-sm text-gray-500 mb-3">{{ $t('Get an email when an incident is opened, updated or resolved.') }}</p>
          <form class="flex flex-wrap gap-2" @submit.prevent="subscribe">
            <label aria-hidden="true" class="absolute -left-[9999px]" tabindex="-1">Website
              <input v-model="subscribeWebsite" type="text" tabindex="-1" autocomplete="off" maxlength="200" />
            </label>
            <input v-model="subscribeEmail" type="email" required maxlength="320" :aria-label="$t('Subscriber email')"
              placeholder="you@example.com" class="input-field max-w-sm flex-1" />
            <button type="submit" class="btn btn-primary" :disabled="subscribing || !subscribeEmail">
              {{ subscribing ? $t('Submitting…') : $t('Subscribe') }}
            </button>
          </form>
          <p v-if="subscribeMessage" role="status" class="text-sm text-gray-500 mt-2">{{ subscribeMessage }}</p>
        </div>

        <!-- Footer -->
        <footer class="text-center mt-16 text-sm text-gray-500 dark:text-gray-400 status-page-footer">
          <!-- Footer with Markdown support -->
          <div 
            v-if="statusPage?.footerText" 
            class="mb-3 text-gray-600 dark:text-gray-300 prose dark:prose-invert prose-sm mx-auto"
            v-html="footerHtml"
          />
          <p v-if="statusPage?.showPoweredBy !== false" class="flex items-center justify-center gap-1">
            {{ $t('Powered by') }}
            <a 
              href="https://github.com/markku636/uptime-kuma-nuxt" 
              target="_blank" 
              rel="noopener noreferrer"
              class="text-primary-500 hover:text-primary-600 hover:underline inline-flex items-center gap-1"
            >
              SealWatch
              <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/>
              </svg>
            </a>
          </p>
        </footer>
      </div>
    </div>

    <!-- Edit Sidebar (only rendered while an authorized editor is in edit mode) -->
    <StatusPageEditSidebar
      v-if="canEdit && editMode && showEditSidebar"
      v-model="showEditSidebar"
      :config="draftConfig"
      :groups="draftGroups"
      :saving="saving"
      @save="saveStatusPage"
      @discard="exitEditMode"
      @delete="showDeleteConfirm = true"
      @addGroup="handleAddGroup"
      @removeGroup="handleRemoveGroup"
      @renameGroup="handleRenameGroup"
      @removeMonitor="handleRemoveMonitor"
    />

    <!-- Delete Confirmation Dialog -->
    <UModal 
      :open="showDeleteConfirm"
      @update:open="showDeleteConfirm = $event"
      :title="$t('Delete Status Page')"
      :description="$t('Are you sure you want to delete this status page? This action cannot be undone.')"
      :ui="{ footer: 'justify-end' }"
    >
      <template #default>
        <span class="hidden"></span>
      </template>
      
      <template #footer="{ close }">
        <UButton variant="ghost" @click="close">
          {{ $t('Cancel') }}
        </UButton>
        <UButton color="error" @click="handleDelete">
          {{ $t('Delete') }}
        </UButton>
      </template>
    </UModal>

    <!-- No overlay - sidebar and main content are both visible -->

    <!-- Google Analytics -->
    <ClientOnly>
      <component 
        v-if="statusPage?.googleAnalyticsId" 
        :is="'script'" 
        async 
        :src="`https://www.googletagmanager.com/gtag/js?id=${statusPage.googleAnalyticsId}`"
      />
    </ClientOnly>
    </div>
  </UApp>
</template>

<style scoped>
/* Fade animation for overlay */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

/* Status page theme variants */
.status-page-light {
  background-color: #f7f9fc;
  color: #0f172a;
}

.status-page-dark {
  background-color: #0d1117;
  color: #e5e7eb;
}

.status-page-auto {
  background-color: #f7f9fc;
  color: #0f172a;
}

.dark .status-page-auto {
  background-color: #0d1117;
  color: #e5e7eb;
}

/* Light mode text overrides for status page */
.status-page-light .text-gray-600,
.status-page-auto .text-gray-600 {
  color: #475569 !important;
}

.status-page-light .text-gray-500,
.status-page-auto .text-gray-500 {
  color: #64748b !important;
}

.status-page-light .text-gray-400,
.status-page-auto .text-gray-400 {
  color: #94a3b8 !important;
}

/* Edit mode controls light styling */
.status-page-light .bg-white,
.status-page-auto .bg-white {
  background-color: #ffffff !important;
  border: 1px solid #d6deea;
}

.status-page-light .border-gray-200,
.status-page-auto .border-gray-200 {
  border-color: #d6deea !important;
}

/* Form select styling for light mode */
.status-page-light .form-select,
.status-page-auto .form-select {
  background-color: #ffffff;
  border: 1px solid #cbd5e1;
  color: #0f172a;
}

.status-page-light .form-select:focus,
.status-page-auto .form-select:focus {
  border-color: #12b06a;
  outline: none;
  box-shadow: 0 0 0 2px rgba(18, 176, 106, 0.25);
}

/* Custom scrollbar for sidebar */
.overflow-y-auto::-webkit-scrollbar {
  width: 6px;
}

.overflow-y-auto::-webkit-scrollbar-track {
  background: transparent;
}

.overflow-y-auto::-webkit-scrollbar-thumb {
  background: #cbd5e1;
  border-radius: 3px;
}

.dark .overflow-y-auto::-webkit-scrollbar-thumb {
  background: #475569;
}

/* Edit mode controls styling */
.edit-mode-controls {
  background-color: #ffffff;
  border-radius: 0.5rem;
  padding: 1.5rem;
  border: 1px solid #d6deea;
  box-shadow: 0 4px 12px -4px rgba(15, 23, 42, 0.08);
}

.dark .edit-mode-controls {
  background-color: #1f2937;
  border-color: #374151;
}

.edit-mode-label {
  color: #1f2937;
}

.dark .edit-mode-label {
  color: #d1d5db;
}

/* Empty state card */
.empty-state-card {
  background-color: #ffffff;
  border-radius: 0.5rem;
  padding: 3rem;
  text-align: center;
  border: 1px solid #d6deea;
  box-shadow: 0 4px 12px -4px rgba(15, 23, 42, 0.08);
}

.dark .empty-state-card {
  background-color: #1f2937;
  border-color: #374151;
}

.empty-state-title {
  color: #334155;
}

.dark .empty-state-title {
  color: #d1d5db;
}

.empty-state-text {
  color: #64748b;
}

.dark .empty-state-text {
  color: #9ca3af;
}

/* Add monitor section styling */
.add-monitor-section {
  padding: 1rem;
  background-color: #f8fafc;
  border-radius: 0.5rem;
  border: 1px solid #e2e8f0;
}

.dark .add-monitor-section {
  background-color: #1f2937;
  border-color: #374151;
}

.monitor-select :deep(.select-button) {
  min-height: 42px;
}

/* Button styling */
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0.5rem 1rem;
  font-size: 0.875rem;
  font-weight: 500;
  border-radius: 0.5rem;
  transition: all 0.2s ease;
  cursor: pointer;
  border: none;
}

.btn-sm {
  padding: 0.375rem 0.75rem;
  font-size: 0.8125rem;
}

.btn-primary {
  background-color: var(--uk-primary);
  color: var(--uk-on-primary);
}

.btn-primary:hover {
  background-color: var(--uk-primary-hover);
}

.btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* Add Group Button - prominent action button */
.btn-add-group {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.625rem 1.25rem;
  font-size: 0.9375rem;
  font-weight: 600;
  color: #ffffff;
  background: linear-gradient(135deg, #22c55e 0%, #16a34a 100%);
  border: none;
  border-radius: 0.5rem;
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(34, 197, 94, 0.35);
  transition: all 0.2s ease;
}

.btn-add-group:hover {
  background: linear-gradient(135deg, #16a34a 0%, #15803d 100%);
  box-shadow: 0 4px 12px rgba(34, 197, 94, 0.45);
  transform: translateY(-1px);
}

.btn-add-group:active {
  transform: translateY(0);
  box-shadow: 0 2px 6px rgba(34, 197, 94, 0.3);
}

/* Form select styling */
.form-select {
  padding: 0.5rem 2rem 0.5rem 0.75rem;
  font-size: 0.875rem;
  border-radius: 0.5rem;
  background-color: #ffffff;
  border: 1px solid #cbd5e1;
  color: #0f172a;
  background-image: url("data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3e%3cpath stroke='%236b7280' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='M6 8l4 4 4-4'/%3e%3c/svg%3e");
  background-position: right 0.5rem center;
  background-repeat: no-repeat;
  background-size: 1.5em 1.5em;
  appearance: none;
}

.dark .form-select {
  background-color: #374151;
  border-color: #4b5563;
  color: #e5e7eb;
  background-image: url("data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3e%3cpath stroke='%239ca3af' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='M6 8l4 4 4-4'/%3e%3c/svg%3e");
}

.form-select:focus {
  border-color: #22c55e;
  outline: none;
  box-shadow: 0 0 0 2px rgba(34, 197, 94, 0.25);
}

/* Pagination - SealWatch style */
.status-page-size {
  height: 32px;
  padding: 0 1.75rem 0 0.625rem;
  font-size: 0.875rem;
  color: #374151;
  background-color: #ffffff;
  border: 1px solid #d1d5db;
  border-radius: 0.375rem;
  cursor: pointer;
}

.status-page-size:focus-visible {
  outline: none;
  border-color: #22c55e;
  box-shadow: 0 0 0 2px rgba(34, 197, 94, 0.25);
}

.dark .status-page-size {
  color: #d1d5db;
  background-color: #0d1117;
  border-color: #1d2634;
}

.pagination-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 36px;
  height: 36px;
  padding: 0 0.75rem;
  font-size: 0.875rem;
  font-weight: 500;
  color: #374151;
  background-color: #ffffff;
  border: 1px solid #d1d5db;
  border-radius: 0.375rem;
  cursor: pointer;
  transition: all 0.15s ease;
}

.pagination-btn:hover:not(:disabled) {
  background-color: #f3f4f6;
  border-color: #9ca3af;
}

.pagination-btn-number {
  min-width: 40px;
}

/* Active page - SealWatch green (#5cdd8b) */
.pagination-btn-active {
  color: #ffffff;
  background-color: #5cdd8b;
  border-color: #5cdd8b;
}

.pagination-btn-active:hover:not(:disabled) {
  background-color: #7ce8a4;
  border-color: #7ce8a4;
}

/* Disabled state */
.pagination-btn-disabled {
  color: #9ca3af;
  background-color: #f9fafb;
  border-color: #e5e7eb;
  cursor: not-allowed;
}

/* Dark mode */
.dark .pagination-btn {
  color: #d1d5db;
  background-color: #0d1117;
  border-color: #1d2634;
}

.dark .pagination-btn:hover:not(:disabled) {
  background-color: #161b22;
  border-color: #30363d;
}

.dark .pagination-btn-active {
  color: #020b05;
  background-color: #5cdd8b;
  border-color: #5cdd8b;
}

.dark .pagination-btn-active:hover:not(:disabled) {
  background-color: #7ce8a4;
  border-color: #7ce8a4;
}

.dark .pagination-btn-disabled {
  color: #484f58;
  background-color: #0d1117;
  border-color: #1d2634;
}
.history-nav { width: 2rem; height: 2rem; border-radius: 0.5rem; border: 1px solid var(--border-color, #e5e7eb); font-size: 1.1rem; line-height: 1; }
.history-nav:disabled { opacity: 0.35; cursor: not-allowed; }
.history-nav:not(:disabled):hover { background: rgba(0, 0, 0, 0.04); }
.problems-toggle { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.45rem 0.8rem; border-radius: 0.5rem; border: 1px solid var(--border-color, #e5e7eb); font-size: 0.875rem; color: inherit; background: transparent; }
.problems-toggle:hover { background: rgba(239, 68, 68, 0.06); }
.problems-toggle-on { border-color: #ef4444; background: rgba(239, 68, 68, 0.1); color: #b91c1c; font-weight: 600; }
:root.dark .problems-toggle-on, .dark .problems-toggle-on { color: #fca5a5; }
.group-health-badge { display: inline-block; padding: 0 0.4rem; border-radius: 999px; font-size: 0.7rem; font-weight: 600; line-height: 1.1rem; }
.group-health-down { background: rgba(225, 29, 72, 0.12); color: #e11d48; }
.group-health-maintenance { background: rgba(37, 99, 235, 0.12); color: #2563eb; }
</style>

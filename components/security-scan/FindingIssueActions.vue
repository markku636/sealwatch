<script setup lang="ts">
/** S11：單一發現的「複製成 issue」與「開 GitHub／GitLab issue」。專案網址只存在這個瀏覽器。 */
import { findingIssue, issueTrackerUrl, type IssueFinding } from '~/utils/finding-issue'

const props = defineProps<{ finding: IssueFinding; target?: string; repoUrl: string }>()
const emit = defineEmits<{ 'need-repo': [] }>()
const { t } = (useI18n as any)()
const copied = ref(false)

const issue = computed(() => findingIssue(props.finding, {
  severity: t('Severity'), category: t('Category'), location: t('Location'), detail: t('Details'), fix: t('Fix'),
  evidence: t('Evidence'), references: t('References'), footer: t('Reported by SealWatch security scan'),
}, props.target))
const trackerUrl = computed(() => props.repoUrl ? issueTrackerUrl(props.repoUrl, issue.value) : null)

async function copy(): Promise<void> {
  try { await navigator.clipboard.writeText(`# ${issue.value.title}\n\n${issue.value.body}`); copied.value = true; setTimeout(() => { copied.value = false }, 2000) } catch { copied.value = false }
}
function open(): void {
  if (!trackerUrl.value) { emit('need-repo'); return }
  window.open(trackerUrl.value, '_blank', 'noopener,noreferrer')
}
</script>

<template>
  <div class="flex flex-wrap gap-2 pt-1">
    <button type="button" class="btn btn-secondary small-btn" data-testid="finding-copy-issue" @click="copy">{{ copied ? t('Copied') : t('Copy as issue') }}</button>
    <button type="button" class="btn btn-secondary small-btn" data-testid="finding-open-issue" :title="trackerUrl ? '' : t('Set your GitHub or GitLab project URL first')" @click="open">{{ t('Open issue') }}</button>
  </div>
</template>

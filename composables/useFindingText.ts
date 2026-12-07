// 安全發現的顯示文字：掃描器寫的是繁中；非中文語系改用內建規則的英文版本（shared/security-finding-text.ts）。
// 動態規則（exposure.*、使用者的 vuln.*）與找不到對照的規則一律顯示原文。
import { FINDING_TEXT } from '~/shared/security-finding-text'

interface FindingLike { rule?: string; title?: string; detail?: string; recommendation?: string; location?: { url?: string } }

export function useFindingText() {
  const { locale } = (useI18n as any)()
  const english = computed(() => !String(locale.value || '').toLowerCase().startsWith('zh'))
  const { t } = (useI18n as any)()
  const pathOf = (finding: FindingLike) => { try { return new URL(finding.location?.url || '').pathname } catch { return '' } }
  const pick = (finding: FindingLike, field: 'title' | 'detail' | 'recommendation'): string => {
    if (english.value && finding.rule?.startsWith('exposure.')) {
      // 主動探測的檔案曝露：標題／建議依路徑組出英文
      const path = pathOf(finding)
      if (field === 'title') return t('Sensitive file may be exposed: {path}', { path })
      if (field === 'recommendation') return t('Block public access to {path} on the web server and check whether its contents ever leaked.', { path })
    }
    if (english.value && finding.rule?.startsWith('template.') && field === 'recommendation') {
      return t('Follow the template description to confirm and fix the issue; if it does not apply, mark it as a false positive in the finding lifecycle.')
    }
    const text = english.value && finding.rule ? FINDING_TEXT[finding.rule]?.[field] : undefined
    return text || finding[field] || ''
  }
  return {
    findingTitle: (finding: FindingLike) => pick(finding, 'title'),
    findingDetail: (finding: FindingLike) => pick(finding, 'detail'),
    findingRecommendation: (finding: FindingLike) => pick(finding, 'recommendation'),
  }
}

// 安全發現的顯示文字：掃描器寫的是繁中；非中文語系改用內建規則的英文版本（shared/security-finding-text.ts）。
// 動態規則（exposure.*、使用者的 vuln.*）與找不到對照的規則一律顯示原文。
import { FINDING_TEXT } from '~/shared/security-finding-text'

interface FindingLike { rule?: string; title?: string; detail?: string; recommendation?: string }

export function useFindingText() {
  const { locale } = (useI18n as any)()
  const english = computed(() => !String(locale.value || '').toLowerCase().startsWith('zh'))
  const pick = (finding: FindingLike, field: 'title' | 'detail' | 'recommendation'): string => {
    const text = english.value && finding.rule ? FINDING_TEXT[finding.rule]?.[field] : undefined
    return text || finding[field] || ''
  }
  return {
    findingTitle: (finding: FindingLike) => pick(finding, 'title'),
    findingDetail: (finding: FindingLike) => pick(finding, 'detail'),
    findingRecommendation: (finding: FindingLike) => pick(finding, 'recommendation'),
  }
}

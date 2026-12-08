// server/utils/browser-flow-config.ts — browser-flow 設定的驗證與預設值。
// 為避免動共用 prisma schema，流程設定存放在 monitor.body（JSON 字串）。
import { z } from 'zod'
import type { BrowserFlowConfig } from '../../shared/types/browser-flow'
import { validateBrowserFlowUrl } from '../../utils/browser-flow-editor'

const stepSchema = z.object({
  action: z.enum(['goto', 'click', 'fill', 'selectOption', 'check', 'uncheck', 'waitFor', 'assertVisible', 'assertText', 'assertValue', 'assertChecked', 'assertCount', 'assertUrl', 'assertTitle', 'assertHidden', 'press', 'waitForTimeout']),
  selector: z.string().min(1).max(512).optional(),
  value: z.string().max(4096).optional(),
  // 0 在 Playwright 代表「不逾時」，會讓 trial 永久佔住 slot，故禁止。
  timeoutMs: z.number().int().min(1).max(30000).optional(),
  // D13：主要 selector 找不到元素時依序改試；只給有 selector、且「找不到」不是預期結果的動作
  fallbackSelectors: z.array(z.string().trim().min(1).max(512)).max(3).optional(),
}).strict().superRefine((step, ctx) => {
  if (step.fallbackSelectors?.length) {
    if (!step.selector || ['assertHidden', 'assertCount'].includes(step.action)) ctx.addIssue({ code: 'custom', message: 'fallback selectors need a selector step (not assertHidden or assertCount)', path: ['fallbackSelectors'] })
    if (new Set(step.fallbackSelectors).size !== step.fallbackSelectors.length || step.fallbackSelectors.includes(step.selector ?? '')) ctx.addIssue({ code: 'custom', message: 'fallback selectors must be different from each other and from the selector', path: ['fallbackSelectors'] })
  }
  const selectorOptional = ['goto', 'assertUrl', 'assertTitle', 'press', 'waitForTimeout'].includes(step.action)
  if (!selectorOptional && !step.selector) ctx.addIssue({ code: 'custom', message: 'selector is required', path: ['selector'] })
  if (step.selector !== undefined && !step.selector.trim()) ctx.addIssue({ code: 'custom', message: 'selector must not be blank', path: ['selector'] })
  const needsValue = ['fill', 'selectOption', 'assertText', 'assertValue', 'assertCount', 'assertUrl', 'assertTitle', 'press', 'waitForTimeout'].includes(step.action)
  if (needsValue && !step.value) ctx.addIssue({ code: 'custom', message: 'value is required', path: ['value'] })
  if (step.action === 'assertCount' && step.value !== undefined && !/^\d{1,5}$/.test(step.value)) {
    ctx.addIssue({ code: 'custom', message: 'count must be a non-negative integer', path: ['value'] })
  }
  if (step.action === 'waitForTimeout' && step.value !== undefined && (!/^\d{1,5}$/.test(step.value) || Number(step.value) > 30000)) {
    ctx.addIssue({ code: 'custom', message: 'wait must be 0–30000 ms', path: ['value'] })
  }
  if (['goto', 'assertUrl'].includes(step.action) && step.value) {
    const problem = validateBrowserFlowUrl(step.value, 'value')
    if (problem) ctx.addIssue({ code: 'custom', message: problem, path: ['value'] })
  }
  if (step.action === 'goto' && step.selector) ctx.addIssue({ code: 'custom', message: 'goto does not use a selector', path: ['selector'] })
})

export const browserFlowConfigSchema = z.object({
  // 變數在 worker 解析（resolveMonitorConfig），執行期才由 assertPublicUrl 做完整 URL/SSRF 檢查。
  startUrl: z.string().max(8192).superRefine((value, ctx) => {
    const problem = validateBrowserFlowUrl(value, 'Start URL')
    if (problem) ctx.addIssue({ code: 'custom', message: problem })
  }).optional(),
  steps: z.array(stepSchema).min(1).max(20),
  viewport: z.object({ width: z.number().int().min(320).max(3840), height: z.number().int().min(400).max(4320) }).strict().default({ width: 1440, height: 900 }),
  waitTimeoutMs: z.number().int().min(100).max(30000).default(5000),
  ignoreTls: z.boolean().default(false),
}).strict()

export const DEFAULT_BROWSER_FLOW_CONFIG: BrowserFlowConfig = {
  startUrl: undefined,
  steps: [{ action: 'goto' }],
  viewport: { width: 1440, height: 900 },
  waitTimeoutMs: 5000,
  ignoreTls: false,
}

/** monitor.body 可能是 undefined／JSON 字串／物件；未知欄位與非法動作一律拒絕。 */
export function parseBrowserFlowConfig(raw: unknown): BrowserFlowConfig {
  if (raw === undefined || raw === null || raw === '') return structuredClone(DEFAULT_BROWSER_FLOW_CONFIG)
  let value: unknown = raw
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { throw new Error('Browser flow config must be valid JSON') }
  }
  return browserFlowConfigSchema.parse(value) as BrowserFlowConfig
}

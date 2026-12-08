// utils/browser-flow-editor.ts — 把 Browser flows 表單轉成 monitor payload 的純函式。
// 抽出來是為了能被 unit test 直接驗證，避免 UI 再次漏掉 value 或其他欄位。

export interface BrowserFlowEditorStep {
  action: string
  selector: string
  value: string
  timeoutMs: number | null
  /** D13：備援 selector，一行一個（最多 3 個） */
  fallbackSelectors?: string
}

/** 可以有備援 selector 的動作：有 selector，且「找不到」不是預期結果 */
export const usesFallbacks = (action: string): boolean => !SELECTOR_OPTIONAL.has(action) && !['assertHidden', 'assertCount'].includes(action)
export const parseFallbackSelectors = (raw: string | undefined): string[] => (raw || '').split('\n').map(line => line.trim()).filter(Boolean)

export interface BrowserFlowEditorInput {
  name: string
  url: string
  steps: BrowserFlowEditorStep[]
  interval: number
  viewport?: { width: number; height: number }
  waitTimeoutMs?: number
  ignoreTls?: boolean
}

export const BROWSER_FLOW_ACTIONS = [
  'goto', 'click', 'fill', 'selectOption', 'check', 'uncheck', 'waitFor',
  'assertVisible', 'assertText', 'assertValue', 'assertChecked', 'assertCount',
  'assertUrl', 'assertTitle', 'assertHidden', 'press', 'waitForTimeout',
] as const

const VALUE_ACTIONS = new Set<string>([
  'goto', 'fill', 'selectOption', 'assertText', 'assertValue', 'assertCount',
  'assertUrl', 'assertTitle', 'press', 'waitForTimeout',
])
const REQUIRED_VALUE_ACTIONS = new Set<string>([
  'fill', 'selectOption', 'assertText', 'assertValue', 'assertCount',
  'assertUrl', 'assertTitle', 'press', 'waitForTimeout',
])
const SELECTOR_OPTIONAL = new Set<string>(['goto', 'assertUrl', 'assertTitle', 'press', 'waitForTimeout'])

export const usesValue = (action: string): boolean => VALUE_ACTIONS.has(action)
export const usesSelector = (action: string): boolean => !SELECTOR_OPTIONAL.has(action)

export interface CleanStep {
  action: string
  selector?: string
  value?: string
  timeoutMs?: number
  fallbackSelectors?: string[]
}

/**
 * 表單欄位可含 workspace 變數（例如 {{baseUrl}}），這類值在 worker 才會解析。
 * 真正的 http(s) / 內網 / metadata 檢查在執行期由 assertPublicUrl 重新做一次，
 * 所以此處只擋「明顯不是 http(s)」與語法錯誤的模板，不放寬安全邊界。
 */
function hasVariable(raw: string): boolean {
  const valid = /\{\{\s*[A-Za-z_][A-Za-z0-9_.-]*\s*\}\}/g
  const stripped = raw.replace(valid, '')
  return stripped.length !== raw.length && !/\{\{|\}\}/.test(stripped)
}

export function validateBrowserFlowUrl(value: string, label: string): string | null {
  const raw = value.trim()
  if (!raw) return `${label} is required`
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https?:/i.test(raw)) return `${label} must be http/https`
  if (hasVariable(raw)) return null
  try {
    const parsed = new URL(raw)
    if (!['http:', 'https:'].includes(parsed.protocol)) return `${label} must be http/https`
    if (parsed.username || parsed.password) return `${label} must not contain credentials`
  } catch {
    return `${label} invalid`
  }
  return null
}

/** 回傳乾淨步驟，非法設定直接丟出可讀訊息（不靜默丟欄位）。 */
export function cleanBrowserFlowSteps(steps: BrowserFlowEditorStep[]): CleanStep[] {
  if (!steps.length) throw new Error('至少需要一個步驟')
  if (steps.length > 20) throw new Error('最多 20 個步驟')
  return steps.map((step, index) => {
    const n = index + 1
    if (!(BROWSER_FLOW_ACTIONS as readonly string[]).includes(step.action)) throw new Error(`Step ${n}: unsupported action`)
    const clean: CleanStep = { action: step.action }
    const rawSelector = (step.selector || '').trim()
    if (!SELECTOR_OPTIONAL.has(step.action)) {
      if (!rawSelector) throw new Error(`Step ${n}: selector is required`)
      if (rawSelector.length > 512) throw new Error(`Step ${n}: selector too long`)
      clean.selector = rawSelector
    } else if (step.action === 'press' && rawSelector) {
      // press 可以只對某個元素送按鍵；其他動作的 selector 是切換 action 後的殘值，忽略即可。
      if (rawSelector.length > 512) throw new Error(`Step ${n}: selector too long`)
      clean.selector = rawSelector
    }

    const value = step.value ?? ''
    if (REQUIRED_VALUE_ACTIONS.has(step.action) && !value) throw new Error(`Step ${n}: value is required`)
    if (value && value.length > 4096) throw new Error(`Step ${n}: value too long`)
    if (['goto', 'assertUrl'].includes(step.action) && value) {
      const problem = validateBrowserFlowUrl(value, `Step ${n}: ${step.action} URL`)
      if (problem) throw new Error(problem)
    }
    if (step.action === 'assertCount' && value && !/^\d{1,5}$/.test(value)) throw new Error(`Step ${n}: count must be a non-negative integer`)
    if (step.action === 'waitForTimeout' && value && (!/^\d{1,5}$/.test(value) || Number(value) > 30000)) throw new Error(`Step ${n}: wait must be 0–30000 ms`)
    if (step.action === 'press' && value.length > 100) throw new Error(`Step ${n}: key too long`)
    if (VALUE_ACTIONS.has(step.action) && value) clean.value = value
    const fallbacks = parseFallbackSelectors(step.fallbackSelectors)
    if (fallbacks.length && usesFallbacks(step.action)) {
      if (fallbacks.length > 3) throw new Error(`Step ${n}: at most 3 fallback selectors`)
      if (fallbacks.some(item => item.length > 512)) throw new Error(`Step ${n}: fallback selector too long`)
      if (new Set(fallbacks).size !== fallbacks.length || fallbacks.includes(rawSelector)) throw new Error(`Step ${n}: fallback selectors must differ from each other and from the selector`)
      clean.fallbackSelectors = fallbacks
    }
    if (step.timeoutMs !== null && step.timeoutMs !== undefined) {
      const timeout = Number(step.timeoutMs)
      if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 30000) throw new Error(`Step ${n}: timeout must be 1–30000 ms`)
      clean.timeoutMs = timeout
    }
    return clean
  })
}

/** 單一步驟的 inline 驗證；直接重用 cleanBrowserFlowSteps 的規則，避免兩邊漂移。 */
export function validateBrowserFlowStep(step: BrowserFlowEditorStep, index = 0): string | null {
  try {
    cleanBrowserFlowSteps([step])
    return null
  } catch (error: any) {
    return String(error?.message || error).replace(/^Step 1:/, `Step ${index + 1}:`)
  }
}

/** 把 checker 的機器碼轉成使用者看得懂的失敗原因；未知碼原樣保留。 */
export function describeFlowCode(code?: string | null): string {
  if (!code) return 'Unknown result'
  if (code === 'FLOW_OK') return 'All steps passed'
  if (code === 'FLOW_FALLBACK_USED') return 'All steps passed, but a step needed a fallback selector'
  if (code === 'FALLBACK_USED') return 'Passed with a fallback selector — consider updating the selector'
  if (code === 'FLOW_STEP_FAILED') return 'A step failed'
  if (code === 'FLOW_ERROR') return 'Browser could not start or the flow crashed'
  if (code === 'CONFIG_ERROR') return 'Flow configuration is invalid'
  if (code === 'DESTINATION_DENIED') return 'Destination blocked (private or metadata address)'
  if (code === 'ABORTED') return 'Check stopped before completion'
  if (code === 'INVALID_URL') return 'Step URL is invalid'
  if (/^HTTP_\d{3}$/.test(code)) return `Page returned HTTP ${code.slice(5)}`
  if (/^COUNT_MISMATCH:/.test(code)) return `Element count was ${code.split(':')[1]}, not the expected value`
  const known: Record<string, string> = {
    TEXT_MISMATCH: 'Element text did not contain the expected text',
    VALUE_MISMATCH: 'Input value did not match the expected value',
    URL_MISMATCH: 'Page URL did not contain the expected fragment',
    TITLE_MISMATCH: 'Page title did not contain the expected text',
    ELEMENT_NOT_FOUND: 'Element was not found on the page',
    ELEMENT_HIDDEN: 'Element exists but is not visible',
    ELEMENT_VISIBLE: 'Element should be hidden but is visible',
    NOT_CHECKED: 'Checkbox was not checked',
    INVALID_COUNT: 'Expected count is not a valid integer',
    INVALID_WAIT: 'Wait time is outside 0–30000 ms',
    UNSUPPORTED_ACTION: 'Step action is not supported',
  }
  return known[code] || code
}

export interface BrowserFlowTemplate {
  id: string
  label: string
  description: string
  name: string
  url: string
  steps: BrowserFlowEditorStep[]
}

/** 宣告式範本：只含固定 action 與有界 selector/value，不含任何 JavaScript。 */
export const BROWSER_FLOW_TEMPLATES: BrowserFlowTemplate[] = [
  {
    id: 'smoke', label: 'Smoke check', description: 'Load the home page and assert the heading and title.',
    name: 'Homepage smoke check', url: 'https://example.com',
    steps: [
      { action: 'goto', selector: '', value: '', timeoutMs: null },
      { action: 'assertVisible', selector: 'h1', value: '', timeoutMs: null },
      { action: 'assertTitle', selector: '', value: 'Example', timeoutMs: null },
    ],
  },
  {
    id: 'login', label: 'Login journey', description: 'Fill credentials, submit the form, and verify the dashboard.',
    name: 'Login journey', url: 'https://example.com/login',
    steps: [
      { action: 'goto', selector: '', value: '', timeoutMs: null },
      { action: 'fill', selector: '#email', value: 'demo@example.com', timeoutMs: null },
      { action: 'fill', selector: '#password', value: 'demo-password', timeoutMs: null },
      { action: 'click', selector: '#submit', value: '', timeoutMs: null },
      { action: 'waitFor', selector: '#dashboard', value: '', timeoutMs: null },
      { action: 'assertVisible', selector: '#dashboard', value: '', timeoutMs: null },
      { action: 'assertUrl', selector: '', value: 'https://example.com/dashboard', timeoutMs: null },
    ],
  },
  {
    id: 'cart', label: 'Cart & checkout', description: 'Add a product, verify the cart count, and open checkout.',
    name: 'Cart and checkout', url: 'https://example.com/products',
    steps: [
      { action: 'goto', selector: '', value: '', timeoutMs: null },
      { action: 'click', selector: '.product:first-child .add-to-cart', value: '', timeoutMs: null },
      { action: 'assertVisible', selector: '#cart-count', value: '', timeoutMs: null },
      { action: 'assertText', selector: '#cart-count', value: '1', timeoutMs: null },
      { action: 'click', selector: '#checkout', value: '', timeoutMs: null },
      { action: 'assertUrl', selector: '', value: 'https://example.com/checkout', timeoutMs: null },
    ],
  },
  {
    id: 'search', label: 'Search results', description: 'Search for a term and assert the results list is visible.',
    name: 'Search results', url: 'https://example.com',
    steps: [
      { action: 'goto', selector: '', value: '', timeoutMs: null },
      { action: 'fill', selector: 'input[name="q"]', value: 'sealwatch', timeoutMs: null },
      { action: 'press', selector: 'input[name="q"]', value: 'Enter', timeoutMs: null },
      { action: 'waitFor', selector: '.results', value: '', timeoutMs: null },
      { action: 'assertCount', selector: '.results .result', value: '1', timeoutMs: null },
    ],
  },
]

/** 取出範本的可變副本，避免 UI 直接改到共用常數。 */
export function getBrowserFlowTemplate(id: string): Pick<BrowserFlowTemplate, 'name' | 'url' | 'steps'> | null {
  const template = BROWSER_FLOW_TEMPLATES.find(item => item.id === id)
  if (!template) return null
  return { name: template.name, url: template.url, steps: template.steps.map(step => ({ ...step })) }
}

export function buildBrowserFlowPayload(input: BrowserFlowEditorInput): Record<string, unknown> {
  const name = input.name.trim()
  const url = input.url.trim()
  if (!name) throw new Error('Flow name is required')
  const urlProblem = validateBrowserFlowUrl(url, 'Start URL')
  if (urlProblem) throw new Error(urlProblem)
  const interval = Number(input.interval)
  if (![60, 300, 900, 3600].includes(interval)) throw new Error('Invalid run interval')

  const steps = cleanBrowserFlowSteps(input.steps)
  return {
    name, type: 'browser-flow', url,
    body: JSON.stringify({
      startUrl: url, steps,
      viewport: input.viewport || { width: 1280, height: 800 },
      waitTimeoutMs: input.waitTimeoutMs || 8000,
      ignoreTls: input.ignoreTls || false,
    }),
    interval, timeout: 30, method: 'GET', active: true,
  }
}

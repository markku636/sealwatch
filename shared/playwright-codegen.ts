/**
 * D11：把 Playwright codegen（JS／TS）錄出的腳本轉成瀏覽器流程的宣告式步驟。
 *
 * 只「讀」腳本，不執行任何程式碼：自己寫的小型剖析器只認 codegen 會產生的形狀
 * （`await page.…`、`await expect(…).…`），字串、數字、布林與物件字面值以外的東西一律不接受。
 * getByRole／getByText 等定位器轉成 Playwright 內建的選擇器語法（`internal:role=…`），
 * 與 Playwright 自己把 locator 轉成選擇器字串的寫法一致，所以 checker 的 `page.click(selector)` 能直接用。
 * 轉不了的行不猜，列在 skipped 裡說明原因。
 * 也接受 Python 版 codegen（`page.get_by_role("button", name="Sign in").click()`）：snake_case 方法名、
 * 關鍵字參數、True／False、`re.compile(r"…")` 轉成同一套表示。
 */
import type { BrowserFlowAction, BrowserFlowStep } from './types/browser-flow'

export const CODEGEN_MAX_STEPS = 20
export const CODEGEN_MAX_SELECTOR = 512
export const CODEGEN_MAX_SOURCE = 200_000

export interface CodegenSkip { line: number; code: string; reason: string }
export interface CodegenResult {
  steps: BrowserFlowStep[]
  /** 第一個 goto 的網址（當作監控網址）；沒有 goto 時為 null */
  startUrl: string | null
  skipped: CodegenSkip[]
  /** 超過 20 步被截掉的步數 */
  truncated: number
}

// ── 詞法 ───────────────────────────────────────────────────────────────
type Token = { kind: 'ident' | 'string' | 'number' | 'punct' | 'regex'; value: string }

class CodegenError extends Error {}

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  const prevAllowsRegex = () => {
    const prev = tokens[tokens.length - 1]
    return !prev || (prev.kind === 'punct' && '(,:{['.includes(prev.value))
  }
  while (i < source.length) {
    const ch = source[i]
    if (/\s/.test(ch)) { i++; continue }
    // Python raw string：r"..."（re.compile 的正規表示式），不處理跳脫
    if ((ch === 'r' || ch === 'R') && (source[i + 1] === '"' || source[i + 1] === "'") && !/[\w$]/.test(source[i - 1] ?? '')) {
      const quote = source[i + 1]!
      const end = source.indexOf(quote, i + 2)
      if (end < 0) throw new CodegenError('unterminated string')
      tokens.push({ kind: 'string', value: source.slice(i + 2, end) }); i = end + 1; continue
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1
      while (j < source.length && /[\w$]/.test(source[j])) j++
      tokens.push({ kind: 'ident', value: source.slice(i, j) }); i = j; continue
    }
    if (/\d/.test(ch) || (ch === '-' && /\d/.test(source[i + 1] ?? '') && prevAllowsRegex())) {
      let j = i + 1
      while (j < source.length && /[\d.]/.test(source[j])) j++
      tokens.push({ kind: 'number', value: source.slice(i, j) }); i = j; continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1, out = ''
      while (j < source.length && source[j] !== ch) {
        if (ch === '`' && source[j] === '$' && source[j + 1] === '{') throw new CodegenError('template expressions are not supported')
        if (source[j] === '\\') {
          const next = source[j + 1]
          const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', '0': '\0', b: '\b', f: '\f', v: '\v' }
          if (next === 'u') {
            const hex = source.slice(j + 2, j + 6)
            if (!/^[\da-fA-F]{4}$/.test(hex)) throw new CodegenError('bad escape')
            out += String.fromCharCode(parseInt(hex, 16)); j += 6; continue
          }
          if (next === 'x') {
            const hex = source.slice(j + 2, j + 4)
            if (!/^[\da-fA-F]{2}$/.test(hex)) throw new CodegenError('bad escape')
            out += String.fromCharCode(parseInt(hex, 16)); j += 4; continue
          }
          out += map[next] ?? next; j += 2; continue
        }
        out += source[j]; j++
      }
      if (j >= source.length) throw new CodegenError('unterminated string')
      tokens.push({ kind: 'string', value: out }); i = j + 1; continue
    }
    if (ch === '/' && prevAllowsRegex()) {
      // codegen 在 filter({ hasText: /^…$/ }) 會用正規表示式：保留原文，交給 Playwright 的選擇器語法（在瀏覽器裡比對）
      let j = i + 1, inClass = false
      while (j < source.length && (source[j] !== '/' || inClass)) {
        if (source[j] === '\\') j++
        else if (source[j] === '[') inClass = true
        else if (source[j] === ']') inClass = false
        else if (source[j] === '\n') throw new CodegenError('unterminated regular expression')
        j++
      }
      if (j >= source.length) throw new CodegenError('unterminated regular expression')
      let k = j + 1
      while (k < source.length && /[a-z]/.test(source[k])) k++
      const literal = source.slice(i, k)
      if (!/^[imsu]*$/.test(source.slice(j + 1, k))) throw new CodegenError('unsupported regular expression flags')
      if (literal.length > 200) throw new CodegenError('regular expression longer than 200 characters')
      tokens.push({ kind: 'regex', value: literal }); i = k
      continue
    }
    if ('.(),{}:;[]!='.includes(ch)) { tokens.push({ kind: 'punct', value: ch }); i++; continue }
    throw new CodegenError(`unexpected "${ch}"`)
  }
  return tokens
}

// ── 語法：expr := primary ( .name | .name(args) )* ────────────────────────
type Value = { type: 'string' | 'number' | 'bool'; value: string } | { type: 'object'; entries: Record<string, Value> } | { type: 'chain'; root: Root; links: Link[] } | { type: 'regex'; value: string }
type Root = { kind: 'ident'; name: string } | { kind: 'expect'; arg: Value }
type Link = { name: string; call: boolean; args: Value[] }

class Parser {
  private index = 0
  constructor(private tokens: Token[]) {}
  peek(offset = 0) { return this.tokens[this.index + offset] }
  done() { return this.index >= this.tokens.length }
  take(kind?: Token['kind'], value?: string): Token {
    const token = this.tokens[this.index]
    if (!token || (kind && token.kind !== kind) || (value !== undefined && token.value !== value)) {
      throw new CodegenError(`expected ${value ?? kind ?? 'token'}${token ? ` near "${token.value}"` : ''}`)
    }
    this.index++
    return token
  }
  isPunct(value: string) { const token = this.peek(); return token?.kind === 'punct' && token.value === value }
  value(): Value {
    const token = this.peek()
    if (!token) throw new CodegenError('unexpected end')
    if (token.kind === 'string') { this.index++; return { type: 'string', value: token.value } }
    if (token.kind === 'number') { this.index++; return { type: 'number', value: token.value } }
    if (token.kind === 'regex') { this.index++; return { type: 'regex', value: token.value } }
    if (token.kind === 'ident' && ['true', 'false', 'True', 'False'].includes(token.value)) { this.index++; return { type: 'bool', value: token.value.toLowerCase() } }
    if (this.isPunct('{')) {
      this.take('punct', '{')
      const entries: Record<string, Value> = {}
      while (!this.isPunct('}')) {
        const key = this.peek()?.kind === 'string' ? this.take('string').value : this.take('ident').value
        this.take('punct', ':')
        entries[key] = this.value()
        if (!this.isPunct('}')) this.take('punct', ',')
      }
      this.take('punct', '}')
      return { type: 'object', entries }
    }
    return this.chain()
  }
  args(): Value[] {
    this.take('punct', '(')
    const out: Value[] = []
    // Python 關鍵字參數（name="Sign in", exact=True）收成最後一個物件，與 JS 的 { name, exact } 同形
    const keywords: Record<string, Value> = {}
    while (!this.isPunct(')')) {
      if (this.peek()?.kind === 'ident' && this.peek(1)?.kind === 'punct' && this.peek(1)?.value === '=') {
        const key = camelCase(this.take('ident').value)
        this.take('punct', '=')
        keywords[key] = this.value()
      } else {
        if (Object.keys(keywords).length) throw new CodegenError('positional argument after keyword argument')
        out.push(this.value())
      }
      if (!this.isPunct(')')) this.take('punct', ',')
    }
    this.take('punct', ')')
    if (Object.keys(keywords).length) out.push({ type: 'object', entries: keywords })
    return out
  }
  chain(): Value {
    const head = this.take('ident').value
    let root: Root
    if (head === 'expect' && this.isPunct('(')) {
      const args = this.args()
      if (args.length !== 1) throw new CodegenError('expect() takes one argument')
      root = { kind: 'expect', arg: args[0] }
    } else root = { kind: 'ident', name: head }
    const links: Link[] = []
    while (this.isPunct('.')) {
      this.take('punct', '.')
      let name = this.take('ident').value
      // Python：expect(...).not_to_be_visible() → .not.toBeVisible()
      if (name.startsWith('not_to_')) { links.push({ name: 'not', call: false, args: [] }); name = name.slice(4) }
      name = camelCase(name)
      if (this.isPunct('(')) links.push({ name, call: true, args: this.args() })
      else links.push({ name, call: false, args: [] })
    }
    // Python：re.compile(r"^Plan$"[, re.IGNORECASE]) → 正規表示式字面值
    if (root.kind === 'ident' && root.name === 're' && links.length === 1 && links[0]!.name === 'compile' && links[0]!.call) {
      const [pattern, flags] = links[0]!.args
      if (pattern?.type !== 'string') throw new CodegenError('re.compile() needs a string')
      const flag = flags === undefined ? '' : flags.type === 'chain' && flags.root.kind === 'ident' && flags.root.name === 're' && flags.links.length === 1 && ['IGNORECASE', 'I'].includes(flags.links[0]!.name) ? 'i' : null
      if (flag === null) throw new CodegenError('only re.IGNORECASE is supported')
      const literal = `/${pattern.value.replace(/(^|[^\\])\//g, '$1\\/')}/${flag}`
      if (literal.length > 200) throw new CodegenError('regular expression longer than 200 characters')
      return { type: 'regex', value: literal }
    }
    return { type: 'chain', root, links }
  }
}

/** Python 的 snake_case → Playwright JS 的 camelCase（to_have_url 是 toHaveURL） */
function camelCase(name: string): string {
  if (!name.includes('_') || name.startsWith('_')) return name
  if (name === 'to_have_url') return 'toHaveURL'
  return name.replace(/_([a-z0-9])/g, (_, ch: string) => ch.toUpperCase())
}

// ── 選擇器 ─────────────────────────────────────────────────────────────
const quoteText = (text: string, exact: boolean) => `${JSON.stringify(text)}${exact ? 's' : 'i'}`
// 與 Playwright escapeRegexForSelector 相同：引號跳脫、>> 不能出現在選擇器字串裡
const quoteRegex = (literal: string) => literal.replace(/(^|[^\\])(\\\\)*(["'`])/g, '$1$2\\$3').replace(/>>/g, '\\>\\>')
/** 字串或 codegen 的正規表示式 → 選擇器裡的文字比對 */
function textMatcher(value: Value | undefined, what: string, exact: boolean, attr: boolean): string {
  if (value?.type === 'regex') return quoteRegex(value.value)
  return attr ? quoteAttr(str(value, what), exact) : quoteText(str(value, what), exact)
}
const quoteAttr = (text: string, exact: boolean) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"${exact ? 's' : 'i'}`

function str(value: Value | undefined, what: string): string {
  if (value?.type === 'regex') throw new CodegenError(`${what}: regular expressions are not supported`)
  if (value?.type !== 'string') throw new CodegenError(`${what} must be a string`)
  return value.value
}
function opts(value: Value | undefined): Record<string, Value> {
  if (value === undefined) return {}
  if (value.type !== 'object') throw new CodegenError('options must be an object')
  return value.entries
}
function exactOf(options: Record<string, Value>): boolean {
  const exact = options.exact
  if (exact === undefined) return false
  if (exact.type !== 'bool') throw new CodegenError('exact must be true or false')
  return exact.value === 'true'
}

const ROLE_FLAGS = ['checked', 'disabled', 'expanded', 'includeHidden', 'level', 'pressed', 'selected']

/** 一個定位器方法 → 選擇器片段；不是定位器方法回 null */
function locatorPart(link: Link): string | null {
  // Python 的 .first／.last 是屬性
  if (!link.call) return link.name === 'first' ? 'nth=0' : link.name === 'last' ? 'nth=-1' : null
  const [first, second] = link.args
  switch (link.name) {
    case 'locator': {
      if (second !== undefined) throw new CodegenError('locator() options are not supported')
      return str(first, 'locator()')
    }
    case 'getByRole': {
      const role = str(first, 'getByRole()')
      if (!/^[a-z]+$/.test(role)) throw new CodegenError('unknown role')
      const options = opts(second)
      let selector = `internal:role=${role}`
      for (const [key, value] of Object.entries(options)) {
        if (key === 'name') selector += `[name=${textMatcher(value, 'name', exactOf(options), true)}]`
        else if (key === 'exact') continue
        else if (ROLE_FLAGS.includes(key) && (value.type === 'bool' || (key === 'level' && value.type === 'number'))) {
          selector += `[${key === 'includeHidden' ? 'include-hidden' : key}=${value.value}]`
        } else throw new CodegenError(`getByRole option "${key}" is not supported`)
      }
      return selector
    }
    case 'getByText': return `internal:text=${textMatcher(first, 'getByText()', exactOf(opts(second)), false)}`
    case 'getByLabel': return `internal:label=${quoteText(str(first, 'getByLabel()'), exactOf(opts(second)))}`
    case 'getByPlaceholder': return `internal:attr=[placeholder=${quoteAttr(str(first, 'getByPlaceholder()'), exactOf(opts(second)))}]`
    case 'getByAltText': return `internal:attr=[alt=${quoteAttr(str(first, 'getByAltText()'), exactOf(opts(second)))}]`
    case 'getByTitle': return `internal:attr=[title=${quoteAttr(str(first, 'getByTitle()'), exactOf(opts(second)))}]`
    case 'getByTestId': return `internal:testid=[data-testid=${quoteAttr(str(first, 'getByTestId()'), true)}]`
    case 'first': return 'nth=0'
    case 'last': return 'nth=-1'
    case 'nth': {
      if (first?.type !== 'number' || !/^-?\d+$/.test(first.value)) throw new CodegenError('nth() needs an integer')
      return `nth=${first.value}`
    }
    case 'filter': {
      const options = opts(first)
      const keys = Object.keys(options)
      if (keys.length !== 1 || !['hasText', 'hasNotText'].includes(keys[0])) throw new CodegenError('filter() supports only hasText or hasNotText')
      const engine = keys[0] === 'hasText' ? 'internal:has-text' : 'internal:has-not-text'
      return `${engine}=${textMatcher(options[keys[0]], keys[0], false, false)}`
    }
    default: return null
  }
}

/** page.<定位器鏈> → 選擇器；回傳剩下（非定位器）的 links */
function resolveLocator(value: Value): { selector: string | null; rest: Link[] } {
  if (value.type === 'chain' && value.root.kind === 'ident' && value.root.name === 'expect') throw new CodegenError(`expect.${value.links[0]?.name ?? ''} is not supported`)
  if (value.type !== 'chain' || value.root.kind !== 'ident' || value.root.name !== 'page') {
    throw new CodegenError(value.type === 'chain' && value.root.kind === 'ident' ? `only "page" is supported (popups and other pages are not)` : 'expected page.…')
  }
  const parts: string[] = []
  let index = 0
  for (; index < value.links.length; index++) {
    const part = locatorPart(value.links[index])
    if (part === null) break
    parts.push(part)
  }
  const selector = parts.length ? parts.join(' >> ') : null
  if (selector && selector.length > CODEGEN_MAX_SELECTOR) throw new CodegenError(`selector longer than ${CODEGEN_MAX_SELECTOR} characters`)
  return { selector, rest: value.links.slice(index) }
}

function step(action: BrowserFlowAction, selector?: string | null, value?: string): BrowserFlowStep {
  return { action, ...(selector ? { selector } : {}), ...(value !== undefined ? { value } : {}) }
}

const PAGE_ACTIONS: Record<string, BrowserFlowAction> = { click: 'click', fill: 'fill', selectOption: 'selectOption', check: 'check', uncheck: 'uncheck', press: 'press', waitFor: 'waitFor' }

function convertStatement(expr: Value): BrowserFlowStep {
  if (expr.type !== 'chain') throw new CodegenError('not a statement')
  if (expr.root.kind === 'expect') {
    const links = [...expr.links]
    let negated = false
    if (links[0] && !links[0].call && links[0].name === 'not') { negated = true; links.shift() }
    if (links[0]?.name === 'soft') throw new CodegenError('expect.soft is not supported')
    if (links.length !== 1 || !links[0].call) throw new CodegenError('unsupported assertion')
    const [{ name, args }] = links
    const target = expr.root.arg
    // expect(page)
    if (target.type === 'chain' && target.root.kind === 'ident' && target.root.name === 'page' && target.links.length === 0) {
      if (negated) throw new CodegenError('negated page assertions are not supported')
      if (name === 'toHaveURL') return step('assertUrl', null, str(args[0], 'toHaveURL()'))
      if (name === 'toHaveTitle') return step('assertTitle', null, str(args[0], 'toHaveTitle()'))
      throw new CodegenError(`expect(page).${name}() is not supported`)
    }
    const { selector, rest } = resolveLocator(target)
    if (!selector || rest.length) throw new CodegenError('expect() needs a locator')
    if (negated) {
      if (name === 'toBeVisible') return step('assertHidden', selector)
      if (name === 'toBeHidden') return step('assertVisible', selector)
      throw new CodegenError(`not.${name}() is not supported`)
    }
    switch (name) {
      case 'toBeVisible': return step('assertVisible', selector)
      case 'toBeHidden': return step('assertHidden', selector)
      case 'toBeChecked': {
        const checked = opts(args[0]).checked
        if (checked && !(checked.type === 'bool' && checked.value === 'true')) throw new CodegenError('toBeChecked({checked:false}) is not supported')
        return step('assertChecked', selector)
      }
      case 'toContainText': case 'toHaveText': return step('assertText', selector, str(args[0], `${name}()`))
      case 'toHaveValue': return step('assertValue', selector, str(args[0], 'toHaveValue()'))
      case 'toHaveCount': {
        if (args[0]?.type !== 'number' || !/^\d{1,5}$/.test(args[0].value)) throw new CodegenError('toHaveCount() needs a non-negative integer')
        return step('assertCount', selector, args[0].value)
      }
      default: throw new CodegenError(`${name}() is not supported`)
    }
  }
  if (expr.root.kind === 'ident' && expr.root.name === 'page') {
    const [first, second, ...extra] = expr.links
    if (first?.call && first.name === 'goto') return step('goto', null, str(first.args[0], 'goto()'))
    if (first?.call && first.name === 'waitForTimeout') {
      const ms = first.args[0]
      if (ms?.type !== 'number' || !/^\d{1,5}$/.test(ms.value) || Number(ms.value) > 30000) throw new CodegenError('waitForTimeout() must be 0–30000 ms')
      return step('waitForTimeout', null, ms.value)
    }
    if (first && !first.call && first.name === 'keyboard' && second?.call && second.name === 'press' && !extra.length) {
      return step('press', null, str(second.args[0], 'keyboard.press()'))
    }
  }
  const { selector, rest } = resolveLocator(expr)
  if (!selector) throw new CodegenError(`page.${expr.links[0]?.name ?? ''}() is not supported`)
  if (rest.length !== 1 || !rest[0].call) throw new CodegenError('expected an action such as click() or fill()')
  const [{ name, args }] = rest
  const action = PAGE_ACTIONS[name]
  if (!action) throw new CodegenError(`${name}() is not supported`)
  if (action === 'fill' || action === 'selectOption' || action === 'press') {
    const value = args[0]
    if (action === 'selectOption' && value?.type === 'object') {
      const option = value.entries.value ?? value.entries.label
      return step(action, selector, str(option, 'selectOption()'))
    }
    return step(action, selector, str(value, `${name}()`))
  }
  return step(action, selector)
}

// 不轉成步驟、也不必提醒的樣板行
const BOILERPLATE = [
  /^import\s/, /^const\s*\{.*\}\s*=\s*require\(/, /^(test|it)(\.\w+)?\(.*(async\s*)?\(\s*\{[^}]*\}\s*\)\s*=>\s*\{$/,
  /^\}\)\s*;?$/, /^\}\s*\)\s*\(\s*\)\s*;?$/, /^\(async\s*\(\)\s*=>\s*\{$/, /^\/\//, /^\/?\*/, /^\}$/, /^['"]use strict['"];?$/,
  /^const\s+browser\s*=\s*await\s+\w+\.launch\(/, /^const\s+context\s*=\s*await\s+browser\.newContext\(/, /^const\s+page\s*=\s*await\s+context\.newPage\(\)/,
  /^await\s+(page|context|browser)\.close\(\)\s*;?$/, /^\w+\.use\(/, /^[)}\];,\s]*$/,
  // Python 版 codegen 的樣板
  /^#/, /^from\s+\S+\s+import\s/, /^(async\s+)?def\s+\w+\(.*\).*:$/, /^(async\s+)?with\s+(sync|async)_playwright\(\)/,
  /^(browser|context|page)\s*=\s*(await\s+)?(playwright|browser|context)\./,
  /^(await\s+)?(page|context|browser)\.close\(\)$/, /^(await\s+)?run\(playwright\)$/, /^asyncio\.run\(main\(\)\)$/,
]

/** 把多行的 await 陳述式（例如 codegen 斷行的長參數）併成一句 */
function statements(source: string): Array<{ line: number; code: string }> {
  const out: Array<{ line: number; code: string }> = []
  let current: { line: number; code: string } | null = null, depth = 0
  source.split(/\r?\n/).forEach((raw, index) => {
    const text = raw.trim()
    if (!current && !text) return
    if (!current) current = { line: index + 1, code: text }
    else current.code += ' ' + text
    for (const ch of text.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '')) {
      if ('({['.includes(ch)) depth++
      else if (')}]'.includes(ch)) depth--
    }
    const opensBlock = /\{$/.test(text) && /=>\s*\{$|^\(async/.test(current.code)
    if (depth <= 0 || opensBlock) { out.push(current); current = null; depth = 0 }
  })
  if (current) out.push(current)
  return out
}

export function convertPlaywrightCodegen(source: string): CodegenResult {
  if (source.length > CODEGEN_MAX_SOURCE) throw new Error(`Script is longer than ${CODEGEN_MAX_SOURCE} characters`)
  const steps: BrowserFlowStep[] = [], skipped: CodegenSkip[] = []
  let truncated = 0
  for (const { line, code } of statements(source)) {
    if (BOILERPLATE.some(pattern => pattern.test(code))) continue
    const short = code.length > 160 ? `${code.slice(0, 157)}…` : code
    // JS：await page.…；Python（同步 API）：page.… 或 expect(…)
    const awaited = code.match(/^await\s+([\s\S]*?);?\s*$/) ?? code.match(/^((?:page|expect)\b[\s\S]*?);?\s*$/)
    if (/waitForEvent\(\s*['"](popup|download)|expect_(popup|download)|\bpage\d+(_\w+)?\b/.test(code)) { skipped.push({ line, code: short, reason: 'Popups, downloads and other pages are not supported' }); continue }
    if (!awaited) { skipped.push({ line, code: short, reason: 'Only page actions and expect(…) checks are converted' }); continue }
    try {
      const parser = new Parser(tokenize(awaited[1]))
      const expr = parser.chain()
      if (!parser.done()) throw new CodegenError('unexpected trailing code')
      const converted = convertStatement(expr)
      if (steps.length >= CODEGEN_MAX_STEPS) { truncated++; continue }
      steps.push(converted)
    } catch (error) {
      if (!(error instanceof CodegenError)) throw error
      skipped.push({ line, code: short, reason: error.message })
    }
  }
  const startUrl = steps.find(item => item.action === 'goto')?.value ?? null
  return { steps, startUrl, skipped, truncated }
}

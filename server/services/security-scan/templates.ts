// S6：Nuclei 相容的「安全子集」模板（參考 projectdiscovery/nuclei-templates 的 http 模板格式）。
// 只支援：GET／HEAD、{{BaseURL}}／{{RootURL}} 後面接固定路徑、status／word／regex 比對、and／or、negative。
// 不支援（匯入時直接拒絕）：payload／fuzz、raw request、DSL、extractors 以外的變數、其他主機、POST 等會改狀態的方法。
// 只在 active_light（已驗證擁有權）時執行，與固定路徑探測共用 exposure 類別；每次掃描最多 30 個請求。
import { createContext, runInContext } from 'node:vm'
import { parse } from 'yaml'
import type { AuditFetcher } from '../site-audit/audit'
import type { SecurityFinding, SecurityScanSeverity } from '../../../shared/types/security-scan'

export const TEMPLATE_MAX_SOURCE = 20_000
export const TEMPLATE_MAX_REQUESTS_PER_SCAN = 30
const SEVERITIES = ['info', 'low', 'medium', 'high', 'critical'] as const

export type TemplateMatcher =
  | { type: 'status'; status: number[]; negative?: boolean }
  | { type: 'word'; part: 'body' | 'header' | 'all'; words: string[]; condition: 'and' | 'or'; negative?: boolean; caseInsensitive?: boolean }
  | { type: 'regex'; part: 'body' | 'header' | 'all'; regex: string[]; condition: 'and' | 'or'; negative?: boolean }

export interface CompiledTemplate {
  id: string
  name: string
  severity: SecurityScanSeverity
  description: string
  references: string[]
  tags: string[]
  requests: Array<{ method: 'GET' | 'HEAD'; paths: string[]; condition: 'and' | 'or'; matchers: TemplateMatcher[] }>
}

export class TemplateError extends Error {}
const fail = (message: string): never => { throw new TemplateError(message) }

const asList = (value: unknown): unknown[] => Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]
const text = (value: unknown, max: number, field: string): string => {
  if (typeof value !== 'string' || !value.trim()) fail(`${field} is required`)
  if ((value as string).length > max) fail(`${field} is too long`)
  return (value as string).trim()
}

/**
 * 擋下明顯可能造成災難性回溯的 regex；Nuclei 用 RE2（線性時間），JS 沒有這個保證，所以兩道防線：
 * 1) 匯入時拒絕：被量詞修飾的群組裡有量詞或 |（`(a+)+`、`(a|aa)+`、`(\w|\d)+` 都是指數回溯的典型）、反向參照、lookaround；
 * 2) 執行時每個 pattern 在 vm 裡跑、50 ms 逾時就當作沒比對到（V8 的 regex 回溯會響應中斷）。
 */
export function safeRegex(source: string): RegExp {
  if (source.length > 200) fail('regex is longer than 200 characters')
  const shape = source.replace(/\\./g, 'x').replace(/\[[^\]]*\]/g, 'x').replace(/\(\?:/g, '(')
  if (/\([^)]*[+*?{|][^)]*\)\s*[+*?{]/.test(shape) || /\\[1-9]|\\k</.test(source) || /\(\?[<=!]/.test(source)) {
    fail('regex uses quantified groups with inner quantifiers or alternation, backreferences or lookarounds')
  }
  try { return new RegExp(source, 'i') } catch { return fail(`invalid regex: ${source.slice(0, 40)}`) }
}

const REGEX_TIMEOUT_MS = 50
const REGEX_SAMPLE = 65_536
const regexContext = createContext({ re: null as RegExp | null, subject: '' })
/** 有時間上限的 regex 測試：逾時（疑似回溯爆炸）回 null，由呼叫端當作沒比對到並記警告。 */
export function boundedRegexTest(pattern: RegExp, subject: string): boolean | null {
  regexContext.re = pattern; regexContext.subject = subject.slice(0, REGEX_SAMPLE)
  try { return runInContext('re.test(subject)', regexContext, { timeout: REGEX_TIMEOUT_MS }) === true }
  catch { return null }
  finally { regexContext.re = null; regexContext.subject = '' }
}

function compilePath(raw: unknown): string {
  const value = text(raw, 300, 'path')
  const match = /^\{\{(BaseURL|RootURL)\}\}(\/[^\s{}]*)?$/.exec(value)
  if (!match) fail('paths must be {{BaseURL}} or {{RootURL}} followed by a fixed path (no other hosts or variables)')
  const path = match![2] || '/'
  if (path.includes('..') || path.length > 256) fail('path is not allowed')
  return `${match![1] === 'RootURL' ? 'root:' : 'base:'}${path}`
}

function compileMatcher(raw: any): TemplateMatcher {
  if (!raw || typeof raw !== 'object') fail('matcher must be an object')
  const negative = raw.negative === true ? { negative: true } : {}
  const part = raw.part === undefined ? 'body' : raw.part === 'header' ? 'header' : raw.part === 'all' ? 'all' : raw.part === 'body' ? 'body' : fail(`unsupported matcher part: ${raw.part}`)
  const condition = raw.condition === 'and' ? 'and' : 'or'
  if (raw.type === 'status') {
    const status = asList(raw.status).map(Number)
    if (!status.length || status.length > 10 || status.some(code => !Number.isInteger(code) || code < 100 || code > 599)) fail('status matcher needs 1–10 HTTP status codes')
    return { type: 'status', status, ...negative }
  }
  if (raw.type === 'word') {
    const words = asList(raw.words).map(word => text(word, 200, 'word'))
    if (!words.length || words.length > 20) fail('word matcher needs 1–20 words')
    return { type: 'word', part: part as any, words, condition, ...negative, ...(raw['case-insensitive'] === true ? { caseInsensitive: true } : {}) }
  }
  if (raw.type === 'regex') {
    const regex = asList(raw.regex).map(item => text(item, 200, 'regex'))
    if (!regex.length || regex.length > 10) fail('regex matcher needs 1–10 patterns')
    regex.forEach(safeRegex)
    return { type: 'regex', part: part as any, regex, condition, ...negative }
  }
  return fail(`unsupported matcher type: ${raw.type}`)
}

/** YAML → 正規化的模板；任何不在子集裡的功能都丟 TemplateError（訊息可直接給使用者看）。 */
export function compileTemplate(source: string): CompiledTemplate {
  if (source.length > TEMPLATE_MAX_SOURCE) fail('template is larger than 20 KB')
  let doc: any
  try { doc = parse(source, { maxAliasCount: 10 }) } catch (error) { fail(`invalid YAML: ${(error as Error).message.split('\n')[0]}`) }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) fail('template must be a YAML object')
  const id = text(doc.id, 100, 'id')
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(id)) fail('id may only contain letters, digits, dot, dash and underscore')
  const info = doc.info || {}
  const severity = String(info.severity || '').toLowerCase()
  if (!(SEVERITIES as readonly string[]).includes(severity)) fail('info.severity must be info, low, medium, high or critical')
  for (const key of ['tcp', 'dns', 'file', 'network', 'headless', 'ssl', 'websocket', 'whois', 'code', 'javascript', 'flow', 'workflows', 'variables']) {
    if (doc[key] !== undefined) fail(`"${key}" templates are not supported (HTTP only)`)
  }
  const blocks = asList(doc.http ?? doc.requests)
  if (!blocks.length || blocks.length > 2) fail('template needs 1–2 http requests')
  const requests = blocks.map((block: any) => {
    if (!block || typeof block !== 'object') fail('http request must be an object')
    for (const key of ['raw', 'payloads', 'fuzzing', 'body', 'race', 'pipeline', 'unsafe', 'attack', 'threads', 'headers', 'cookie-reuse']) {
      if (block[key] !== undefined) fail(`"${key}" is not supported in the safe subset`)
    }
    const method = String(block.method || 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'HEAD') fail('only GET and HEAD requests are allowed')
    const paths = asList(block.path).map(compilePath)
    if (!paths.length || paths.length > 3) fail('each request needs 1–3 paths')
    const matchers = asList(block.matchers).map(compileMatcher)
    if (!matchers.length || matchers.length > 10) fail('each request needs 1–10 matchers')
    if (method === 'HEAD' && matchers.some(matcher => matcher.type !== 'status' && matcher.part !== 'header')) fail('HEAD requests can only match status or headers')
    return { method: method as 'GET' | 'HEAD', paths, condition: block['matchers-condition'] === 'and' ? 'and' as const : 'or' as const, matchers }
  })
  return {
    id, severity: severity as SecurityScanSeverity,
    name: text(info.name || id, 200, 'info.name'),
    description: typeof info.description === 'string' ? info.description.trim().slice(0, 1000) : '',
    references: asList(info.reference).filter((ref): ref is string => typeof ref === 'string' && /^https?:\/\//.test(ref)).slice(0, 5).map(ref => ref.slice(0, 300)),
    tags: (Array.isArray(info.tags) ? info.tags : String(info.tags || '').split(',')).map((tag: unknown) => String(tag).trim()).filter(Boolean).slice(0, 10),
    requests,
  }
}

function matches(matcher: TemplateMatcher, response: { status: number; headers: Record<string, string>; body: string }, onTimeout: () => void = () => {}): boolean {
  let ok: boolean
  if (matcher.type === 'status') ok = matcher.status.includes(response.status)
  else {
    const headerText = Object.entries(response.headers).map(([key, value]) => `${key}: ${value}`).join('\n')
    const haystack = matcher.part === 'header' ? headerText : matcher.part === 'all' ? `${headerText}\n\n${response.body}` : response.body
    if (matcher.type === 'word') {
      const subject = matcher.caseInsensitive ? haystack.toLowerCase() : haystack
      const test = (word: string) => subject.includes(matcher.caseInsensitive ? word.toLowerCase() : word)
      ok = matcher.condition === 'and' ? matcher.words.every(test) : matcher.words.some(test)
    } else {
      const test = (pattern: string) => { const result = boundedRegexTest(safeRegex(pattern), haystack); if (result === null) onTimeout(); return result === true }
      ok = matcher.condition === 'and' ? matcher.regex.every(test) : matcher.regex.some(test)
    }
  }
  return matcher.negative ? !ok : ok
}

type FindingInput = Omit<SecurityFinding, 'key'>

/** 依序跑模板；超過請求預算就停並回警告。只回比對成功的發現。 */
export async function runTemplates(target: URL, templates: CompiledTemplate[], fetcher: AuditFetcher, budget = TEMPLATE_MAX_REQUESTS_PER_SCAN): Promise<{ findings: FindingInput[]; requests: number; warnings: string[] }> {
  const findings: FindingInput[] = []
  const warnings: string[] = []
  let requests = 0
  outer: for (const template of templates) {
    for (const request of template.requests) {
      for (const path of request.paths) {
        if (requests >= budget) { warnings.push(`TEMPLATE_BUDGET: stopped after ${budget} template requests`); break outer }
        const [kind, rest] = [path.slice(0, path.indexOf(':')), path.slice(path.indexOf(':') + 1)]
        // {{BaseURL}} 是目標的 origin＋path（不含 query／hash）
        const base = kind === 'root' ? target.origin : `${target.origin}${target.pathname}`.replace(/\/$/, '')
        let url: URL
        try { url = new URL(`${base}${rest}`) } catch { continue }
        if (url.origin !== target.origin) continue
        requests++
        try {
          const response = await fetcher(url.href, request.method)
          // 被轉址到別的 origin：那是別人的內容，不能算在目標頭上
          let finalOrigin = url.origin
          try { finalOrigin = new URL(response.finalUrl || url.href).origin } catch { /* 保留原 origin */ }
          if (finalOrigin !== target.origin) { warnings.push(`TEMPLATE_REDIRECT ${template.id}: response came from another origin`); continue }
          const results = request.matchers.map(matcher => matches(matcher, { status: response.status, headers: response.headers, body: request.method === 'HEAD' ? '' : String(response.body || '') },
            () => warnings.push(`TEMPLATE_REGEX_TIMEOUT ${template.id}: a regex took too long and was treated as no match`)))
          const hit = request.condition === 'and' ? results.every(Boolean) : results.some(Boolean)
          if (!hit) continue
          findings.push({
            rule: `template.${template.id}`, category: 'exposure', severity: template.severity,
            title: template.name, detail: template.description || `Template ${template.id} matched ${url.pathname}.`,
            recommendation: '依模板說明確認並修正；確認是誤報時可在發現生命週期標記。',
            location: { url: url.href }, evidence: { status: response.status, template: template.id, path: url.pathname },
            cwe: [], refs: template.references, tags: ['active_light', 'template', ...template.tags],
          })
          continue outer
        } catch (error) {
          warnings.push(`TEMPLATE_FAILED ${template.id}: ${(error as Error)?.message?.slice(0, 60) || 'ERROR'}`)
        }
      }
    }
  }
  return { findings, requests, warnings }
}

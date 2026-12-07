// CSP 品質評估（參考 Google CSP Evaluator、Mozilla Observatory）。
// 只看回應標頭，不送請求。比照瀏覽器實際行為：
//   - script 的有效來源 = script-src，沒有就退回 default-src
//   - 有 nonce／hash（CSP2+）時，瀏覽器會忽略 'unsafe-inline'，不算問題
//   - 有 'strict-dynamic' 時，主機白名單與 http:／https: 也會被忽略
// 嚴重度刻意偏低（low／info）：既有排程掃描的分數只會小幅變動。
import type { SecurityScanSeverity } from '../../../shared/types/security-scan'

export interface CspIssue {
  rule: string
  severity: SecurityScanSeverity
  title: string
  detail: string
  recommendation: string
  cwe: string[]
  evidence: Record<string, string | number | boolean | null>
}

/** 已知可被當成 CSP 繞過跳板的公開主機（JSONP 端點或舊版 AngularJS），取自 CSP Evaluator 的清單精簡版。 */
const BYPASS_HOSTS = [
  'ajax.googleapis.com', 'cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'unpkg.com', 'www.google.com', 'www.gstatic.com',
  'accounts.google.com', 'apis.google.com', 'maps.googleapis.com', 'www.googleapis.com', 'code.angularjs.org',
  'cse.google.com', 'translate.googleapis.com', 'api.twitter.com', 'graph.facebook.com', 'www.youtube.com',
]

export function parseCsp(policy: string): Map<string, string[]> {
  const directives = new Map<string, string[]>()
  for (const part of policy.split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean)
    if (!tokens.length) continue
    const name = tokens[0]!.toLowerCase()
    // 重複的指令只有第一個有效（CSP 規範）
    if (!directives.has(name)) directives.set(name, tokens.slice(1).map(token => token.toLowerCase().startsWith("'") ? token.toLowerCase() : token))
  }
  return directives
}

function hostOf(source: string): string | null {
  const cleaned = source.replace(/^https?:\/\//i, '').replace(/^\*\./, '').split(/[/:]/)[0]!.toLowerCase()
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(cleaned) ? cleaned : null
}

/** enforced：Content-Security-Policy；reportOnly：Content-Security-Policy-Report-Only。 */
export function evaluateCsp(enforced: string | null | undefined, reportOnly?: string | null): CspIssue[] {
  const issues: CspIssue[] = []
  if (!enforced) {
    if (reportOnly) issues.push({
      rule: 'headers.csp.report_only', severity: 'low', title: 'CSP 只有 Report-Only，沒有實際生效',
      detail: '回應只有 Content-Security-Policy-Report-Only：瀏覽器只回報違規，不會阻擋。',
      recommendation: '確認回報沒有誤擋後，把同一份政策改用 Content-Security-Policy 送出。',
      cwe: ['CWE-693'], evidence: { reportOnly: reportOnly.slice(0, 240) },
    })
    return issues
  }
  const csp = parseCsp(enforced)
  const scriptDirective = csp.has('script-src') ? 'script-src' : csp.has('default-src') ? 'default-src' : null
  const script = scriptDirective ? csp.get(scriptDirective)! : null
  const hasNonceOrHash = !!script?.some(source => /^'(nonce-|sha(256|384|512)-)/.test(source))
  const strictDynamic = !!script?.includes("'strict-dynamic'")
  const evidence = { csp: enforced.slice(0, 240), directive: scriptDirective }

  if (!script) {
    issues.push({
      rule: 'headers.csp.script_unrestricted', severity: 'low', title: 'CSP 沒有限制 script 來源',
      detail: '政策裡沒有 script-src，也沒有 default-src 可退回：任何來源的指令碼都能執行。',
      recommendation: "加上 default-src 'self'，或以 nonce 為基礎的 script-src 'nonce-…' 'strict-dynamic'。",
      cwe: ['CWE-79'], evidence,
    })
  } else {
    if (script.includes("'unsafe-inline'") && !hasNonceOrHash) issues.push({
      rule: 'headers.csp.unsafe_inline', severity: 'low', title: 'CSP script-src 允許 unsafe-inline',
      detail: `${scriptDirective} 含 'unsafe-inline' 且沒有 nonce／hash：注入的內嵌指令碼會被執行，CSP 擋不住 XSS。`,
      recommendation: "改用 nonce 或 hash；有 nonce／hash 時瀏覽器會自動忽略 'unsafe-inline'（可保留給舊瀏覽器）。",
      cwe: ['CWE-79'], evidence,
    })
    if (script.includes("'unsafe-eval'")) issues.push({
      rule: 'headers.csp.unsafe_eval', severity: 'low', title: "CSP script-src 允許 'unsafe-eval'",
      detail: "允許 eval()／new Function()，字串型的程式注入也能執行。",
      recommendation: "移除 'unsafe-eval'；若框架需要，改用 'wasm-unsafe-eval' 或更新框架的建置設定。",
      cwe: ['CWE-95'], evidence,
    })
    const wide = strictDynamic ? [] : script.filter(source => source === '*' || /^(https?|data|blob):$/i.test(source))
    if (wide.length) issues.push({
      rule: 'headers.csp.wildcard_source', severity: 'low', title: 'CSP script 來源過寬',
      detail: `${scriptDirective} 含 ${wide.join(' ')}：等於允許大部分網域（或 data: URL）的指令碼。`,
      recommendation: "列出實際用到的來源，或改用 nonce＋'strict-dynamic'。",
      cwe: ['CWE-79'], evidence: { ...evidence, sources: wide.join(' ') },
    })
    const bypass = strictDynamic ? [] : script.map(hostOf).filter((host): host is string => !!host && BYPASS_HOSTS.includes(host))
    if (bypass.length) issues.push({
      rule: 'headers.csp.bypass_host', severity: 'low', title: 'CSP 白名單含可被利用的公開主機',
      detail: `${[...new Set(bypass)].join('、')} 上有 JSONP 端點或舊版 AngularJS，攻擊者可借它們繞過白名單式 CSP。`,
      recommendation: "改用 nonce＋'strict-dynamic'，或只允許到檔案層級的完整路徑。",
      cwe: ['CWE-79'], evidence: { ...evidence, hosts: [...new Set(bypass)].join(' ') },
    })
  }
  const objectSrc = csp.get('object-src') ?? (csp.get('default-src') && !csp.has('object-src') ? csp.get('default-src')! : null)
  if (!objectSrc || !(objectSrc.length === 1 && objectSrc[0] === "'none'")) issues.push({
    rule: 'headers.csp.object_src', severity: 'low', title: "CSP 沒有 object-src 'none'",
    detail: csp.has('object-src') || csp.has('default-src') ? 'object-src（或退回的 default-src）不是 \'none\'：可載入外掛內容。' : '沒有 object-src 也沒有 default-src：<object>／<embed> 不受限制。',
    recommendation: "加上 object-src 'none'。",
    cwe: ['CWE-693'], evidence: { csp: enforced.slice(0, 240) },
  })
  if (!csp.has('base-uri')) issues.push({
    rule: 'headers.csp.base_uri', severity: 'info', title: 'CSP 沒有 base-uri',
    detail: '沒有 base-uri 時，注入的 <base> 標籤可以改寫所有相對路徑的指令碼來源（常用來繞過 nonce 型 CSP）。',
    recommendation: "加上 base-uri 'none'（或 'self'）。",
    cwe: ['CWE-693'], evidence: { csp: enforced.slice(0, 240) },
  })
  return issues
}

/** CSP 有 frame-ancestors 就等同 X-Frame-Options（新瀏覽器以 frame-ancestors 為準）。 */
export function cspHasFrameAncestors(enforced: string | null | undefined): boolean {
  return !!enforced && parseCsp(enforced).has('frame-ancestors')
}

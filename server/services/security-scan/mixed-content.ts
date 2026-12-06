// server/services/security-scan/mixed-content.ts
// Mixed content（P7-S1 先行的單頁部分）：https 頁面用 http:// 載入資源。
// 只解析已抓到的首頁 HTML，不多送請求。主動內容（script、iframe、stylesheet、object/embed、表單送出）
// 會被瀏覽器擋下或可被竄改整頁 → high；被動內容（圖片、影音）→ low。
// CSP 有 upgrade-insecure-requests 時瀏覽器會自動升級，不報。
import type { SecurityFinding } from '../../../shared/types/security-scan'

type FindingInput = Omit<SecurityFinding, 'key'>

const LIMIT = 524288
const ACTIVE = [
  { tag: 'script', attr: 'src' }, { tag: 'iframe', attr: 'src' }, { tag: 'frame', attr: 'src' },
  { tag: 'object', attr: 'data' }, { tag: 'embed', attr: 'src' }, { tag: 'form', attr: 'action' },
] as const
const PASSIVE = [
  { tag: 'img', attr: 'src' }, { tag: 'audio', attr: 'src' }, { tag: 'video', attr: 'src' }, { tag: 'source', attr: 'src' }, { tag: 'video', attr: 'poster' },
] as const

function insecureUrls(html: string, tag: string, attr: string): string[] {
  const pattern = new RegExp(`<${tag}\\b[^>]{0,2000}?\\s${attr}\\s*=\\s*["']\\s*(http://[^"'\\s>]{1,2000})`, 'gi')
  const out: string[] = []
  let match: RegExpExecArray | null
  while ((match = pattern.exec(html)) && out.length < 200) out.push(match[1]!)
  return out
}

function stylesheets(html: string): string[] {
  const out: string[] = []
  for (const tag of html.match(/<link\b[^>]{0,2000}>/gi) || []) {
    if (!/\brel\s*=\s*["'][^"']*stylesheet/i.test(tag)) continue
    const href = /\bhref\s*=\s*["']\s*(http:\/\/[^"'\s>]{1,2000})/i.exec(tag)?.[1]
    if (href) out.push(href)
    if (out.length >= 200) break
  }
  return out
}

export function mixedContentFindings(body: string, isHttps: boolean, url: string, csp?: string | null): FindingInput[] {
  if (!isHttps || !body) return []
  if (csp && /upgrade-insecure-requests/i.test(csp)) return []
  const html = body.slice(0, LIMIT).replace(/<!--[\s\S]*?-->/g, '')
  const active = [...new Set([...ACTIVE.flatMap(({ tag, attr }) => insecureUrls(html, tag, attr)), ...stylesheets(html)])]
  const passive = [...new Set(PASSIVE.flatMap(({ tag, attr }) => insecureUrls(html, tag, attr)))].filter(item => !active.includes(item))
  const out: FindingInput[] = []
  const evidence = (urls: string[]) => ({ count: urls.length, examples: urls.slice(0, 5).join(' ') })
  if (active.length) out.push({
    rule: 'tls.mixed_content.active', category: 'tls', severity: 'high',
    title: 'HTTPS 頁面以 HTTP 載入腳本／框架／樣式',
    detail: `${active.length} 個主動內容用 http:// 載入，瀏覽器會擋下，或在被攔截時讓攻擊者竄改整頁。`,
    recommendation: '改成 https://（或相對網址），或在 CSP 加 upgrade-insecure-requests。',
    location: { url }, evidence: evidence(active), cwe: ['CWE-319'],
    refs: ['https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content'], tags: ['passive', 'mixed-content'],
  })
  if (passive.length) out.push({
    rule: 'tls.mixed_content.passive', category: 'tls', severity: 'low',
    title: 'HTTPS 頁面以 HTTP 載入圖片／影音',
    detail: `${passive.length} 個圖片或影音用 http:// 載入，可被竊聽或替換，瀏覽器也會顯示不安全提示。`,
    recommendation: '改成 https://（或相對網址），或在 CSP 加 upgrade-insecure-requests。',
    location: { url }, evidence: evidence(passive), cwe: ['CWE-319'],
    refs: ['https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content'], tags: ['passive', 'mixed-content'],
  })
  return out
}

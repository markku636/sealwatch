// S5：攻擊面摘要（參考 Detectify Surface Monitoring／ZAP 的被動規則）。
// 只用掃描已經拿到的資料（首頁與爬到的頁面 HTML、回應標頭、憑證 SAN），不多送任何請求：
//   - 相關主機：同站子網域（連結、表單、資源、CSP、憑證 SAN）與第三方網域（依用途分類）
//   - 入口點：表單（方法、送往哪裡、是否含密碼／檔案上傳欄位）
//   - 供應鏈：跨網域 <script> 缺少 Subresource Integrity → 被動發現 content.sri.missing（low）
import type { AttackSurface, SurfaceUse } from '../../../shared/types/security-scan'

const MAX_HTML = 262_144
const MAX_HOSTS = 50
const MAX_FORMS = 20
const TWO_LEVEL = /\.(co|com|net|org|gov|edu|ac|or|ne|go)\.[a-z]{2}$/i

/** 粗略的可註冊網域：最後兩段，遇到 co.uk／com.tw 這類取三段。 */
export function siteOf(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, '').split('.')
  return parts.slice(TWO_LEVEL.test(host) ? -3 : -2).join('.')
}

function attr(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : null
}

function resolve(value: string | null, base: string): URL | null {
  if (!value) return null
  try { const url = new URL(value.trim(), base); return url.protocol === 'http:' || url.protocol === 'https:' ? url : null } catch { return null }
}

const TAGS: Array<{ pattern: RegExp; attr: string; use: SurfaceUse }> = [
  { pattern: /<script\b[^>]*>/gi, attr: 'src', use: 'script' },
  { pattern: /<link\b[^>]*rel\s*=\s*["']?[^"'>]*stylesheet[^>]*>/gi, attr: 'href', use: 'style' },
  { pattern: /<i?frame\b[^>]*>/gi, attr: 'src', use: 'frame' },
  { pattern: /<form\b[^>]*>/gi, attr: 'action', use: 'form' },
  { pattern: /<a\b[^>]*>/gi, attr: 'href', use: 'link' },
  { pattern: /<(?:img|video|audio|source)\b[^>]*>/gi, attr: 'src', use: 'media' },
]

export interface SurfacePage { url: string; html: string }

export function buildAttackSurface(pages: SurfacePage[], options: { csp?: string | null; certificateNames?: string[] } = {}): AttackSurface {
  const start = pages[0] ? new URL(pages[0].url) : null
  const ownHost = start?.hostname.toLowerCase() ?? ''
  const ownSite = siteOf(ownHost)
  const sameSite = new Set<string>()
  const thirdParty = new Map<string, Set<SurfaceUse>>()
  const forms: AttackSurface['forms'] = []
  const withoutIntegrity = new Set<string>()
  let external = 0, crossOrigin = 0
  const note = (url: URL, use: SurfaceUse) => {
    const host = url.hostname.toLowerCase()
    if (host === ownHost) return
    if (siteOf(host) === ownSite) { if (sameSite.size < MAX_HOSTS) sameSite.add(host); return }
    if (!thirdParty.has(host) && thirdParty.size >= MAX_HOSTS) return
    const uses = thirdParty.get(host) ?? new Set<SurfaceUse>()
    uses.add(use); thirdParty.set(host, uses)
  }
  for (const page of pages) {
    const html = page.html.slice(0, MAX_HTML)
    for (const { pattern, attr: name, use } of TAGS) {
      for (const match of html.matchAll(pattern)) {
        const tag = match[0]
        const url = resolve(attr(tag, name), page.url)
        if (use === 'script' && url) {
          external++
          if (url.origin !== new URL(page.url).origin) {
            crossOrigin++
            if (!attr(tag, 'integrity') && withoutIntegrity.size < MAX_HOSTS) withoutIntegrity.add(`${url.origin}${url.pathname}`.slice(0, 300))
          }
        }
        if (use === 'form' && forms.length < MAX_FORMS) {
          const end = html.indexOf('</form>', match.index ?? 0)
          const body = html.slice(match.index ?? 0, end > 0 ? end : (match.index ?? 0) + 20_000)
          const target = url ?? new URL(page.url)
          forms.push({
            page: page.url.slice(0, 300), action: `${target.origin}${target.pathname}`.slice(0, 300),
            method: (attr(tag, 'method') || 'get').toLowerCase().slice(0, 10),
            password: /<input\b[^>]*type\s*=\s*["']?password/i.test(body), fileUpload: /<input\b[^>]*type\s*=\s*["']?file/i.test(body),
            crossSite: siteOf(target.hostname) !== ownSite,
          })
        }
        if (url) note(url, use)
      }
    }
  }
  for (const source of String(options.csp || '').split(/[\s;]+/)) {
    if (!/^(https?:\/\/|\*\.|[a-z0-9-]+\.[a-z])/i.test(source)) continue
    const url = resolve(/^https?:/i.test(source) ? source : `https://${source.replace(/^\*\./, 'wildcard.')}`, 'https://x.invalid/')
    if (url && !url.hostname.startsWith('wildcard.')) note(url, 'csp')
  }
  const mentioned = new Set([ownHost, ...sameSite])
  const certificateOnlyNames = [...new Set((options.certificateNames || []).map(name => name.toLowerCase()))]
    .filter(name => !mentioned.has(name))
    .slice(0, MAX_HOSTS)
  return {
    pagesAnalyzed: pages.length,
    sameSiteHosts: [...sameSite].sort(),
    certificateOnlyNames,
    thirdParty: [...thirdParty].map(([host, uses]) => ({ host, uses: [...uses].sort() })).sort((a, b) => a.host.localeCompare(b.host)),
    forms,
    scripts: { external, crossOrigin, withoutIntegrity: [...withoutIntegrity] },
  }
}

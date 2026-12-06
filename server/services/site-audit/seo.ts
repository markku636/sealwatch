// server/services/site-audit/seo.ts
// 網站比較 SEO 列（P8-C6）：只解析網站健檢已抓到的 HTML，不多送請求。
// 正則有長度上限、只看前 256 KB，避免病態輸入拖慢。

export interface SeoSummary {
  titleLength: number | null
  descriptionLength: number | null
  canonical: string | null
  openGraph: { title: boolean; description: boolean; image: boolean }
  twitterCard: string | null
  jsonLdTypes: string[]
  h1Count: number
  hreflangCount: number
  imagesMissingAlt: number
  imageCount: number
  robots: { noindex: boolean; nofollow: boolean }
  /** `<html lang>`；行動版與搜尋語言判斷用。 */
  lang?: string | null
  /** 有 `<meta name="viewport">`（行動友善）。 */
  viewport?: boolean
  /** 有 `<link rel="icon">`／`shortcut icon`／`apple-touch-icon`。 */
  favicon?: boolean
}

const LIMIT = 262144

function metaContent(html: string, attr: 'name' | 'property', key: string): string | null {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const forward = new RegExp(`<meta[^>]{0,400}?${attr}=["']${escaped}["'][^>]{0,400}?content=["']([^"']{0,1000})["']`, 'i').exec(html)
  if (forward) return forward[1]!.trim()
  const reverse = new RegExp(`<meta[^>]{0,400}?content=["']([^"']{0,1000})["'][^>]{0,400}?${attr}=["']${escaped}["']`, 'i').exec(html)
  return reverse ? reverse[1]!.trim() : null
}

function jsonLdTypes(html: string): string[] {
  const types = new Set<string>()
  const pattern = /<script[^>]{0,200}type=["']application\/ld\+json["'][^>]{0,200}>([\s\S]{0,20000}?)<\/script>/gi
  let match: RegExpExecArray | null
  let blocks = 0
  while ((match = pattern.exec(html)) && blocks++ < 20) {
    try {
      const collect = (node: unknown): void => {
        if (Array.isArray(node)) { node.forEach(collect); return }
        if (!node || typeof node !== 'object') return
        const record = node as Record<string, unknown>
        const type = record['@type']
        if (typeof type === 'string') types.add(type)
        else if (Array.isArray(type)) type.forEach(t => typeof t === 'string' && types.add(t))
        if (Array.isArray(record['@graph'])) collect(record['@graph'])
      }
      collect(JSON.parse(match[1]!))
    } catch { /* 無效 JSON-LD 略過 */ }
  }
  return [...types].slice(0, 10)
}

export function parseSeo(rawHtml: string): SeoSummary {
  const html = rawHtml.slice(0, LIMIT)
  const title = /<title[^>]*>([\s\S]{0,500}?)<\/title>/i.exec(html)?.[1]?.replace(/<[^>]+>/g, '').trim() ?? null
  const description = metaContent(html, 'name', 'description')
  const canonical = /<link[^>]{0,300}?rel=["']canonical["'][^>]{0,300}?href=["']([^"']{1,2000})["']/i.exec(html)?.[1]
    ?? /<link[^>]{0,300}?href=["']([^"']{1,2000})["'][^>]{0,300}?rel=["']canonical["']/i.exec(html)?.[1] ?? null
  const robots = (metaContent(html, 'name', 'robots') || '').toLowerCase()
  const images = html.match(/<img\b[^>]{0,2000}>/gi) || []
  return {
    titleLength: title == null ? null : title.length,
    descriptionLength: description == null ? null : description.length,
    canonical,
    openGraph: {
      title: !!metaContent(html, 'property', 'og:title'),
      description: !!metaContent(html, 'property', 'og:description'),
      image: !!metaContent(html, 'property', 'og:image'),
    },
    twitterCard: metaContent(html, 'name', 'twitter:card'),
    jsonLdTypes: jsonLdTypes(html),
    h1Count: (html.match(/<h1[\s>]/gi) || []).length,
    hreflangCount: (html.match(/<link[^>]{0,300}?hreflang=["'][^"']{1,20}["']/gi) || []).length,
    imagesMissingAlt: images.filter(tag => !/\balt\s*=\s*["'][^"']*\S[^"']*["']/i.test(tag) && !/\brole=["']presentation["']/i.test(tag) && !/\baria-hidden=["']true["']/i.test(tag)).length,
    imageCount: images.length,
    robots: { noindex: robots.includes('noindex'), nofollow: robots.includes('nofollow') },
    lang: /<html\b[^>]{0,500}?\blang=["']([A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3})["']/i.exec(html)?.[1] ?? null,
    viewport: !!metaContent(html, 'name', 'viewport'),
    favicon: /<link[^>]{0,300}?rel=["'](?:shortcut )?icon["']|<link[^>]{0,300}?rel=["']apple-touch-icon(?:-precomposed)?["']/i.test(html),
  }
}

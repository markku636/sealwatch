// 網站健檢檢查摘要的在地化：伺服器產生的摘要有中有英（歷史原因，報告也已存進資料庫），
// 這裡把已知的格式轉成翻譯 key＋參數；不認得的原樣顯示。
type Translate = (key: string, params?: Record<string, unknown>) => string

const PATTERNS: Array<[RegExp, string, (match: RegExpExecArray) => Record<string, unknown>]> = [
  [/^All (\d+) checks present$/, 'All {count} checks present', m => ({ count: m[1] })],
  [/^Missing (\d+): (.+)$/, 'Missing {count}: {items}', m => ({ count: m[1], items: m[2] })],
  [/^Disabled in this audit$/, 'Disabled in this audit', () => ({})],
  [/^HTTP (\d+) \(expected (\d+)\) · (\d+) ms$/, 'HTTP {status} (expected {expected}) · {ms} ms', m => ({ status: m[1], expected: m[2], ms: m[3] })],
  [/^連線失敗：(.+)$/, 'Connection failed: {error}', m => ({ error: m[1] })],
  [/^(.+) · (-?\d+) days remaining$/, '{issuer} · {days} days remaining', m => ({ issuer: m[1], days: m[2] })],
  [/^未能取得憑證資訊$/, 'Could not read the certificate', () => ({})],
  [/^目標非 HTTPS，不適用$/, 'Not HTTPS, not applicable', () => ({})],
  [/^(\d+) address\(es\)$/, '{count} address(es)', m => ({ count: m[1] })],
  [/^解析失敗：(.+)$/, 'DNS lookup failed: {error}', m => ({ error: m[1] })],
  [/^無法讀取回應標頭$/, 'Could not read the response headers', () => ({})],
  [/^Missing\/issue: (.+)$/, 'Missing or invalid: {items}', m => ({ items: m[1] })],
  [/^title \/ description \/ viewport \/ lang present$/, 'Title, description, viewport and lang are present', () => ({})],
  [/^非 HTML 內容，不適用$/, 'Not HTML, not applicable', () => ({})],
  [/^沒有可檢查的同站連結$/, 'No same-site links to check', () => ({})],
  [/^(\d+) checked · (\d+) broken · (\d+) mixed-content$/, '{checked} checked · {broken} broken · {mixed} mixed content', m => ({ checked: m[1], broken: m[2], mixed: m[3] })],
  [/^Found "(.*)"$/, 'Found “{keyword}”', m => ({ keyword: m[1] })],
  [/^Not found "(.*)"$/, 'Not found: “{keyword}”', m => ({ keyword: m[1] })],
  [/^未指定關鍵字$/, 'No keyword specified', () => ({})],
  [/^首頁無回應，未檢查$/, 'The page did not respond, not checked', () => ({})],
  [/^缺少 (.+)$/, 'Missing {item}', m => ({ item: m[1] })],
  // 證據行（detail）
  [/^缺少或異常：(.+)$/, 'Missing or invalid: {items}', m => ({ items: m[1] })],
  [/^重新導向至 (.+)$/, 'Redirected to {url}', m => ({ url: m[1] })],
  [/^到期：(.+)$/, 'Expires: {date}', m => ({ date: m[1] })],
  [/^憑證 SAN 不含 (.+)$/, 'Certificate SAN does not include {host}', m => ({ host: m[1] })],
  [/^憑證未被信任或 hostname 不符$/, 'Certificate is not trusted or the hostname does not match', () => ({})],
  [/^robots\.txt 回的是 HTML/, 'robots.txt returns HTML (usually an SPA soft 404), so crawlers treat it as having no rules', () => ({})],
  [/^robots\.txt：(\d+) 條 Disallow、(\d+) 條 Allow/, 'robots.txt: {disallow} Disallow and {allow} Allow rules (User-agent: *)', m => ({ disallow: m[1], allow: m[2] })],
  [/^robots\.txt 禁止爬取 (.+)——/, 'robots.txt disallows {path}; search engines will not index this page', m => ({ path: m[1] })],
  [/^沒有 robots\.txt/, 'No robots.txt (everything is allowed)', () => ({})],
  [/^robots\.txt 回 HTTP (\d+)：/, 'robots.txt returns HTTP {status}; Google pauses crawling the whole site during 5xx errors', m => ({ status: m[1] })],
  [/^robots\.txt 回 HTTP (\d+)$/, 'robots.txt returns HTTP {status}', m => ({ status: m[1] })],
  [/^robots\.txt 無法取得：(.+)$/, 'robots.txt could not be fetched: {error}', m => ({ error: m[1] })],
  [/^sitemap 索引：(\d+) 份子 sitemap（(.+)）$/, 'Sitemap index: {count} child sitemaps ({url})', m => ({ count: m[1], url: m[2] })],
  [/^sitemap：(\d+) 個網址（(.+)）$/, 'Sitemap: {count} URLs ({url})', m => ({ count: m[1], url: m[2] })],
  [/^sitemap 是空的$/, 'sitemap is empty', () => ({})],
  [/^(\S+) 不是 sitemap XML（回的是 HTML）$/, '{url} is not sitemap XML (it returns HTML)', m => ({ url: m[1] })],
  [/^(\S+) 不是 sitemap XML/, '{url} is not sitemap XML (no <urlset> or <sitemapindex>)', m => ({ url: m[1] })],
  [/^robots\.txt 宣告的 sitemap 回 HTTP (\d+)$/, 'The sitemap declared in robots.txt returns HTTP {status}', m => ({ status: m[1] })],
  [/^找不到 sitemap/, 'No sitemap found (/sitemap.xml, and none declared in robots.txt)', () => ({})],
  [/^sitemap 超過 1 MB，未逐筆解析（(.+)）$/, 'Sitemap is over 1 MB and was not parsed ({url})', m => ({ url: m[1] })],
  [/^sitemap 無法取得：(.+)$/, 'sitemap could not be fetched: {error}', m => ({ error: m[1] })],
]
// robots.txt／sitemap 摘要是以 · 串起來的片段
const CRAWL_PARTS: Record<string, string> = {
  'robots.txt returns HTML': 'robots.txt returns HTML',
  'robots.txt blocks this page': 'robots.txt blocks this page',
  'robots.txt unreachable': 'robots.txt unreachable',
  'sitemap is empty': 'sitemap is empty',
  'sitemap is not XML': 'sitemap is not XML',
  'sitemap unreachable': 'sitemap unreachable',
  'robots.txt OK': 'robots.txt OK',
  'robots.txt absent': 'robots.txt absent',
  'sitemap found (>1 MB)': 'sitemap found (over 1 MB)',
}

export function localizeAuditSummary(summary: string | null | undefined, t: Translate): string {
  const text = String(summary ?? '')
  if (!text) return ''
  for (const [pattern, key, params] of PATTERNS) {
    const match = pattern.exec(text)
    if (match) return t(key, params(match))
  }
  const parts = text.split(' · ')
  if (parts.length > 1 || CRAWL_PARTS[text]) {
    let changed = false
    const localized = parts.map(part => {
      if (CRAWL_PARTS[part]) { changed = true; return t(CRAWL_PARTS[part]!) }
      const index = /^sitemap index \((\d+)\)$/.exec(part)
      if (index) { changed = true; return t('sitemap index ({count})', { count: index[1] }) }
      const urls = /^sitemap (\d+) URLs$/.exec(part)
      if (urls) { changed = true; return t('sitemap: {count} URLs', { count: urls[1] }) }
      return part
    })
    if (changed) return localized.join(' · ')
  }
  return text
}

/** 網站比較表格子的顯示文字：健檢列是「狀態 · 摘要」兩段分別翻譯，其他有翻譯 key 的就翻。 */
export function localizeCompareCell(section: string, text: string, t: Translate, te: (key: string) => boolean): string {
  if (section === 'audit') {
    const match = /^(pass|warn|fail|skip) · ([\s\S]*)$/.exec(text)
    if (match) return `${({ pass: t('PASS'), warn: t('WARN'), fail: t('FAIL'), skip: t('N/A') } as Record<string, string>)[match[1]!]} · ${localizeAuditSummary(match[2], t)}`
  }
  return te(text) ? t(text) : text
}

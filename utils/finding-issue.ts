// S11：把一個安全發現轉成工單（參考 Intruder／Detectify 的「建立 issue」）。
// 不需要儲存任何 token：產生 Markdown 讓使用者複製，或開 GitHub／GitLab 的「新 issue」頁面（預填標題與內容，使用者自己送出）。

export interface IssueFinding {
  title: string
  detail: string
  recommendation?: string
  severity: string
  category: string
  location: { url?: string; host?: string; param?: string }
  cwe: string[]
  refs: string[]
  evidence?: Record<string, unknown>
  key?: string
}
export interface IssueLabels {
  severity: string; category: string; location: string; detail: string; fix: string; evidence: string; references: string; footer: string
}

const MAX_BODY = 6000
const MAX_URL = 7000  // GitHub／GitLab 的新 issue 網址約 8 KB 就會 414；CJK 字元編碼後一個佔 9 字元

/** 掃描到的文字可能來自目標網站：跳脫 Markdown 控制字元，避免插入圖片、連結、@提及或吃掉後文的 fence。 */
export function escapeMarkdown(value: string): string {
  return value.replace(/([\\`*_{}\[\]()#+!<>|~@])/g, '\\$1')
}

/** Markdown 內文；證據截斷、反引號跳脫，避免把工單內容弄壞。 */
export function findingIssue(finding: IssueFinding, labels: IssueLabels, target?: string): { title: string; body: string } {
  const location = `${finding.location.url || finding.location.host || target || '—'}${finding.location.param ? ` #${finding.location.param}` : ''}`
  const title = `[${finding.severity.toUpperCase()}] ${finding.title.replace(/[\r\n]+/g, ' ')}${finding.location.host ? ` — ${finding.location.host}` : ''}`.slice(0, 250)
  const lines = [
    `**${labels.severity}:** ${finding.severity}　**${labels.category}:** ${finding.category}${finding.cwe.length ? `　**CWE:** ${finding.cwe.join(', ')}` : ''}`,
    `**${labels.location}:** \`${location.replace(/`/g, "'")}\``,
    '', `### ${labels.detail}`, escapeMarkdown(finding.detail),
  ]
  if (finding.recommendation) lines.push('', `### ${labels.fix}`, escapeMarkdown(finding.recommendation))
  const evidence = finding.evidence && Object.keys(finding.evidence).length ? JSON.stringify(finding.evidence) : ''
  if (evidence) lines.push('', `### ${labels.evidence}`, '```json', (evidence.length > 1200 ? `${evidence.slice(0, 1200)}…` : evidence).replace(/```/g, "'''"), '```')
  if (finding.refs.length) lines.push('', `### ${labels.references}`, ...finding.refs.slice(0, 10).map(ref => `- ${/^https?:\/\/[^\s<>()\[\]`]+$/.test(ref) ? ref : escapeMarkdown(ref)}`))
  lines.push('', `<sub>${labels.footer}${finding.key ? ` · \`${finding.key.replace(/`/g, "'")}\`` : ''}</sub>`)
  const body = lines.join('\n')
  return { title, body: body.length > MAX_BODY ? `${body.slice(0, MAX_BODY)}…` : body }
}

/** 只接受 https 的專案網址；github.com 用 GitHub 格式，其他（含自架）用 GitLab 格式。不合法回 null。 */
export function issueTrackerUrl(repoUrl: string, issue: { title: string; body: string }): string | null {
  let url: URL
  try { url = new URL(repoUrl.trim()) } catch { return null }
  if (url.protocol !== 'https:' || url.username || url.password) return null
  const path = url.pathname.replace(/\/+$/, '').replace(/\.git$/, '').replace(/\/-\/issues.*$/, '').replace(/\/issues.*$/, '')
  if (path.split('/').filter(Boolean).length < 2) return null
  const base = `${url.origin}${path}`
  const build = (body: string): string => url.hostname === 'github.com'
    ? `${base}/issues/new?${new URLSearchParams({ title: issue.title, body })}`
    : `${base}/-/issues/new?${new URLSearchParams({ 'issue[title]': issue.title, 'issue[description]': body })}`
  // 網址太長就截短內文（完整內容請用「複製成 issue」）
  let body = issue.body, result = build(body)
  while (result.length > MAX_URL && body.length > 200) {
    body = `${body.slice(0, Math.floor(body.length * 0.8))}…\n\n(truncated)`
    result = build(body)
  }
  return result.length > MAX_URL ? build('') : result
}

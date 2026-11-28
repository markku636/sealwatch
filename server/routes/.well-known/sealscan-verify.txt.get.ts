// server/routes/.well-known/sealscan-verify.txt.get.ts
// 讓本站能驗證「本站自己」的擁有權，以便用 well-known 方式執行 active_light 自我掃描。
// 只對設定檔宣告的本站 hostname 回傳驗證碼；其他 Host header 一律 404。
// 驗證碼仍只有 editor 能透過 API 取得，且 90 天後失效。

import { prisma } from '../../utils/prisma'
import { prismaTokenStore, VERIFY_TTL_MS } from '../../services/security-scan/verify'

const cleanHost = (value: string): string => value.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '')

function configuredHosts(value: string | undefined | null, into: Set<string>): void {
  if (!value) return
  try { into.add(cleanHost(new URL(value).hostname)) } catch { /* ignore malformed config */ }
}

export default defineEventHandler(async event => {
  const hosts = new Set<string>()
  configuredHosts(process.env.NUXT_PUBLIC_APP_URL, hosts)
  configuredHosts(process.env.APP_URL, hosts)
  const setting = await prisma.setting.findUnique({ where: { key: 'primaryBaseUrl' }, select: { value: true } }).catch(() => null)
  configuredHosts(setting?.value, hosts)
  if (!hosts.size) throw createError({ statusCode: 404, statusMessage: 'Not found' })

  const requested = cleanHost(getRequestURL(event).hostname)
  if (!hosts.has(requested)) throw createError({ statusCode: 404, statusMessage: 'Not found' })

  const now = Date.now()
  const entry = (await prismaTokenStore.read()).find(row => row.host === requested && now - row.createdAt < VERIFY_TTL_MS)
  if (!entry) throw createError({ statusCode: 404, statusMessage: 'Not found' })

  setResponseHeader(event, 'content-type', 'text/plain; charset=utf-8')
  setResponseHeader(event, 'cache-control', 'no-store')
  return entry.token
})

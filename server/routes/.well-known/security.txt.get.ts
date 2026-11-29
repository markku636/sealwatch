// server/routes/.well-known/security.txt.get.ts
// RFC 9116 弱點回報指引。Contact 指向 repo 的私人安全通報頁，不暴露未確認的 email。

const EXPIRES = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString()

export default defineEventHandler(event => {
  setResponseHeader(event, 'content-type', 'text/plain; charset=utf-8')
  setResponseHeader(event, 'cache-control', 'public, max-age=86400')
  return [
    'Contact: https://github.com/markku636/uptime-kuma-nuxt/security/advisories/new',
    'Expires: ' + EXPIRES,
    'Preferred-Languages: zh-TW, en',
    'Canonical: https://uptime.markkulab.net/.well-known/security.txt',
    'Policy: https://github.com/markku636/uptime-kuma-nuxt/blob/main/SECURITY.md',
  ].join('\n') + '\n'
})

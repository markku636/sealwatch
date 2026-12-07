// 語系前綴保持：使用者選了非英文語系（例如 zh-TW）後，任何站內導覽——NuxtLink 沒包 localePath、
// navigateTo('/settings/...')、router.push——都會導到沒有前綴的英文路由，畫面就跳回英文。
// 這裡統一補回前綴：目標沒有語系前綴、而 i18n cookie 記的是非預設語系時，改導到帶前綴的同一路徑。
// 切換語系時官方 setLocale 會先寫 cookie 再導覽，所以選回英文不會被拉回中文。
const DEFAULT_LOCALE = 'en'
const COOKIE = 'i18n_redirected'

export default defineNuxtRouteMiddleware((to) => {
  const nuxtApp = useNuxtApp() as any
  const codes: string[] = nuxtApp.$i18n?.localeCodes?.value || []
  const saved = useCookie<string | null>(COOKIE).value
  if (!saved || saved === DEFAULT_LOCALE || !codes.includes(saved)) return
  const first = to.path.split('/')[1] || ''
  if (codes.includes(first)) return
  return navigateTo({ path: `/${saved}${to.path === '/' ? '' : to.path}`, query: to.query, hash: to.hash }, { replace: true })
})

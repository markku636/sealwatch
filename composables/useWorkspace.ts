export interface WorkspaceOption { id: number; name: string; role: 'owner'|'editor'|'viewer'; environments: { id: number; name: string }[] }
export function useWorkspace() {
  const workspaces = useState<WorkspaceOption[]>('workspaces', () => [])
  const workspaceCookie = useCookie<string | null>('workspace_id', { sameSite: 'lax', maxAge: 31536000 })
  const environmentCookie = useCookie<string | null>('environment_id', { sameSite: 'lax', maxAge: 31536000 })
  const current = computed(() => workspaces.value.find(w => w.id === Number(workspaceCookie.value)) || workspaces.value[0])
  const environment = computed(() => current.value?.environments.find(e => e.id === Number(environmentCookie.value)) || current.value?.environments[0])
  const canEdit = computed(() => !!current.value && current.value.role !== 'viewer')
  const canManage = computed(() => current.value?.role === 'owner')
  async function load() {
    const response = await $fetch<{ ok: boolean; data: WorkspaceOption[] }>('/api/v1/workspaces')
    workspaces.value = response.data
    if (current.value) workspaceCookie.value = String(current.value.id)
    if (environment.value) environmentCookie.value = String(environment.value.id)
  }
  function change(workspaceId: number, environmentId?: number) {
    const workspace = workspaces.value.find(w => w.id === workspaceId)
    if (!workspace) return
    const envId = environmentId || workspace.environments[0]?.id
    workspaceCookie.value = String(workspaceId)
    if (envId) environmentCookie.value = String(envId)
    if (import.meta.client) {
      // 用 SPA 路由切換 workspace：網址帶 ?ws=（與 ?env=），可分享、不整頁刷新。
      // middleware/workspace-route.global.ts 會把 URL 同步回 cookie。
      useNuxtApp().$socket?.disconnect()
      const route = useRoute()
      const router = useRouter()
      const query: Record<string, string> = {}
      for (const [key, val] of Object.entries(route.query)) if (typeof val === 'string') query[key] = val
      query.ws = String(workspaceId)
      if (envId) query.env = String(envId)
      void router.push({ path: route.path, query })
    }
  }
  /** 把目前 workspace 寫進網址（供既有頁面在未切換時也能取得可分享 URL）。 */
  function syncRouteWithWorkspace() {
    if (!import.meta.client || !current.value) return
    const route = useRoute()
    if (route.query.ws === String(current.value.id)) return
    const router = useRouter()
    const query: Record<string, string> = {}
    for (const [key, val] of Object.entries(route.query)) if (typeof val === 'string') query[key] = val
    query.ws = String(current.value.id)
    if (environment.value) query.env = String(environment.value.id)
    void router.replace({ path: route.path, query })
  }
  return { workspaces, current, environment, canEdit, canManage, load, change, syncRouteWithWorkspace }
}

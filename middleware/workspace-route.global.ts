/**
 * Workspace 路由化：把目前 workspace／environment 放進網址 (?ws= / ?env=)，
 * 讓不同 workspace 的頁面有不同網址、可分享與 bookmark。
 * middleware 只負責「URL → cookie」單向同步；cookie 仍是 API scope 的來源，
 * 避免改動 49 個頁面與所有 API 的授權邏輯。
 */
export default defineNuxtRouteMiddleware(to => {
  const ws = to.query.ws
  const env = to.query.env
  const workspaceId = typeof ws === 'string' && /^\d+$/.test(ws) ? ws : null
  const environmentId = typeof env === 'string' && /^\d+$/.test(env) ? env : null
  if (workspaceId) useCookie('workspace_id', { sameSite: 'lax', maxAge: 31536000 }).value = workspaceId
  if (environmentId) useCookie('environment_id', { sameSite: 'lax', maxAge: 31536000 }).value = environmentId
})

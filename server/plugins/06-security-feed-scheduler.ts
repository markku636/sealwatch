import { runtimeState } from '../services/monitor/runtime'
import { pollSecurityFeedAutoUpdate } from '../services/security-scan/auto-update'

export default defineNitroPlugin(() => {
  const timer = setInterval(async () => {
    if (!runtimeState.ready || runtimeState.draining) return
    try { await pollSecurityFeedAutoUpdate() } catch { /* scheduler must never crash the app */ }
  }, 60_000)
  timer.unref()
})

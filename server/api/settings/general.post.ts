// server/api/settings/general.post.ts
import { z } from 'zod'
import { prisma } from '~/server/utils/prisma'
import { clearTraceSettingsCache } from '~/server/utils/trace-settings'
import { validTraceUrlTemplate } from '../../../shared/trace-context'

const timezone = z.string().max(100).refine(value => {
  if (value === 'auto') return true
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return true } catch { return false }
}, 'Invalid IANA timezone')

const schema = z.object({
  displayTimezone: timezone.optional(),
  serverTimezone: timezone.optional(),
  searchEngineIndex: z.boolean().optional(),
  entryPage: z.enum(['dashboard', 'status', 'statusPage']).optional(),
  statusPageSlug: z.string().max(200).optional(),
  primaryBaseUrl: z.string().optional(),
  steamApiKey: z.string().optional(),
  chromePath: z.string().optional(),
  dnsServers: z.string().optional(),
  trustProxy: z.boolean().optional(),
  nscd: z.boolean().optional(),
  keepDataPeriodDays: z.number().min(1).optional(),
  checkUpdate: z.boolean().optional(),
  checkBeta: z.boolean().optional(),
  showRuntimeHints: z.boolean().optional(),
  alertDelayMinutes: z.number().int().min(0).max(1440).optional(),
  autoIncidentOnDown: z.boolean().optional(),
  usageMode: z.enum(['personal', 'company']).optional(),
  tracePropagation: z.boolean().optional(),
  traceUrlTemplate: z.string().max(500).refine(value => value === '' || validTraceUrlTemplate(value), 'Trace URL template must be an http(s) URL containing {traceId}').optional()
})

export default defineEventHandler(async (event) => {
  const session = await requireRequestSession(event)
  const body = await readValidatedBody(event, schema.parse)
  // trace 設定影響所有 workspace 的對外請求，只限平台管理員
  if (body.tracePropagation !== undefined || body.traceUrlTemplate !== undefined) await requirePlatformAdmin(event)

  // Upsert each setting
  const settingsToUpdate = Object.entries(body).filter(([_, value]) => value !== undefined)

  for (const [key, value] of settingsToUpdate) {
    let type = 'string'
    if (typeof value === 'boolean') type = 'boolean'
    else if (typeof value === 'number') type = 'number'
    
    const stringValue = String(value)

    await prisma.setting.upsert({
      where: { key },
      update: { value: stringValue, type },
      create: { key, value: stringValue, type }
    })
  }

  clearTraceSettingsCache()
  return { success: true, message: 'General settings saved' }
})

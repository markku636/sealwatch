// server/services/notification/providers/webhook.ts
import type { NotificationMessage } from '../sender'
import { notificationFetch } from '../transport'

export interface WebhookConfig {
  url: string
  method?: 'GET' | 'POST' | 'PUT'
  headers?: Record<string, string>
  body?: string
  /** SealWatch 監控詳情頁前綴；搭配 monitorId 產生安全連結，不帶目標站網址。 */
  monitorUrlBase?: string
}

function monitorLink(base: unknown, id?: number): string | undefined {
  if (typeof base !== 'string' || typeof id !== 'number') return undefined
  const value = base.trim()
  if (!value || value.length > 2048) return undefined
  try {
    const parsed = new URL(value)
    if (!['http:', 'https:'].includes(parsed.protocol)) return undefined
  } catch {
    return undefined
  }
  return `${value.replace(/\/+$/, '')}/${id}`
}

/** 純函式：組 webhook body，方便單元測試驗證 eventType 與佔位符。 */
export function buildWebhookBody(config: WebhookConfig, message: NotificationMessage) {
  const eventType = message.eventType || 'status'
  const monitorUrl = monitorLink(config.monitorUrlBase, message.monitorId) || message.monitorUrl || ''
  if (config.body) {
    return config.body
      .replace(/\{\{title\}\}/g, message.title)
      .replace(/\{\{body\}\}/g, message.body)
      .replace(/\{\{monitorName\}\}/g, message.monitorName)
      .replace(/\{\{monitorUrl\}\}/g, monitorUrl)
      .replace(/\{\{status\}\}/g, message.status)
      .replace(/\{\{ping\}\}/g, String(message.ping))
      .replace(/\{\{time\}\}/g, message.time)
      .replace(/\{\{eventType\}\}/g, eventType)
  }
  return {
    title: message.title,
    body: message.body,
    monitor: {
      name: message.monitorName,
      url: monitorUrl || undefined
    },
    status: message.status,
    ping: message.ping,
    time: message.time,
    eventType
  }
}

export const webhookProvider = {
  async send(config: WebhookConfig, message: NotificationMessage, options: { signal?: AbortSignal } = {}) {
    if (!config.url) {
      throw new Error('Webhook URL is required')
    }

    const method = config.method || 'POST'
    const headers = config.headers || {}
    const body = buildWebhookBody(config, message)

    await notificationFetch(config.url, {
      method,
      signal: options.signal,
      headers: {
        'Content-Type': 'application/json',
        ...headers
      },
      body: method !== 'GET' ? body : undefined
    })
  }
}

// server/services/notification/providers/webhook.ts
import type { NotificationMessage } from '../sender'
import { notificationFetch } from '../transport'

export interface WebhookConfig {
  url: string
  method?: 'GET' | 'POST' | 'PUT'
  headers?: Record<string, string>
  body?: string
}

/** 純函式：組 webhook body，方便單元測試驗證 eventType 與佔位符。 */
export function buildWebhookBody(config: WebhookConfig, message: NotificationMessage) {
  const eventType = message.eventType || 'status'
  if (config.body) {
    return config.body
      .replace(/\{\{title\}\}/g, message.title)
      .replace(/\{\{body\}\}/g, message.body)
      .replace(/\{\{monitorName\}\}/g, message.monitorName)
      .replace(/\{\{monitorUrl\}\}/g, message.monitorUrl || '')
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
      url: message.monitorUrl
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

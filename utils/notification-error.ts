// Delivery log 的錯誤碼是人類可讀的下一步指引，而不是原始工程字串。
export interface DeliveryErrorInfo { label: string; hint: string; retryable: boolean }

const KNOWN: Record<string, DeliveryErrorInfo> = {
  UNSUPPORTED_PROVIDER: { label: 'Provider unavailable', hint: 'Ask the operator to configure the SMTP relay (SMTP_HOST / SMTP_FROM) or use a supported channel.', retryable: false },
  WEBHOOK_FAILED: { label: 'Webhook rejected', hint: 'Check that the endpoint returns 2xx and accepts POST JSON.', retryable: true },
  PROVIDER_FAILED: { label: 'Delivery failed', hint: 'The provider rejected the message; inspect its logs and retry after fixing it.', retryable: true },
  MAX_ATTEMPTS: { label: 'Retries exhausted', hint: 'Automatic retries stopped. Use “Retry failed” once the endpoint is healthy again.', retryable: true },
  CHANNEL_UNAVAILABLE: { label: 'Channel unavailable', hint: 'The channel was deleted or disabled. Re-enable it or create a new one.', retryable: false },
  DESTINATION_DENIED: { label: 'Destination blocked', hint: 'Use a public http(s) endpoint; private and metadata addresses are refused.', retryable: false },
  TIMEOUT: { label: 'Timed out', hint: 'The provider did not answer in time; check endpoint latency.', retryable: true },
  CONNECTION_FAILED: { label: 'Connection failed', hint: 'Check DNS, TLS and firewall rules for the destination.', retryable: true },
  TEST_DOWN: { label: 'Test DOWN event', hint: 'A test alert was delivered successfully.', retryable: false },
}

export function deliveryErrorInfo(code: string | null | undefined): DeliveryErrorInfo | null {
  if (!code || !/^[A-Z0-9_]{1,64}$/.test(code)) return null
  return KNOWN[code] || { label: code, hint: 'No specific guidance for this code; retry or contact the operator.', retryable: true }
}

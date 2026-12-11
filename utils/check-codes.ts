/**
 * 檢查碼的白話說明。心跳只存固定訊息＋檢查碼（不存 checker 的自由文字，避免外洩），
 * 所以畫面要靠這張表把 `SCAN_NEW_SEVERE` 之類的碼翻成人話。說明是英文 i18n 鍵，zh-TW 在 locales。
 */
export const CHECK_CODE_DESCRIPTIONS: Readonly<Record<string, string>> = {
  // 一般
  CHECK_OK: 'Check passed',
  CHECK_COMPLETE: 'Check completed',
  CHECK_ERROR: 'The check could not run',
  CONFIG_ERROR: 'Invalid or unsupported monitor configuration',
  TIMEOUT: 'Request deadline exceeded',
  ABORTED: 'Check was cancelled',
  RUN_DEADLINE: 'Check ran past its time limit',
  SHUTDOWN: 'Check stopped because the worker was shutting down',
  LEASE_LOST: 'Another worker took over this check',
  LEASE_EXPIRED: 'The worker lease expired before the check finished',
  LEASE_EXPIRED_DURING_COMPLETION: 'The worker lease expired while saving the result',
  CONFIG_CHANGED: 'Settings changed while the check was running',
  MAINTENANCE: 'In a maintenance window',
  PUSH_MISSED: 'No push received in time',
  STILL_DOWN: 'Still down (reminder)',
  SLOW_RESPONSE: 'Response time above the alert threshold',
  TLS_EXPIRY: 'TLS certificate expires soon',
  // HTTP
  HTTP_STATUS: 'HTTP status was not accepted',
  NETWORK_ERROR: 'Network request failed',
  DESTINATION_DENIED: 'Destination is not permitted',
  REDIRECT_LIMIT: 'Redirect limit exceeded',
  RESPONSE_TOO_LARGE: 'Response exceeds the byte limit',
  REQUEST_TOO_LARGE: 'Request exceeds the byte limit',
  INVALID_RESPONSE: 'Invalid HTTP response',
  INVALID_JSON: 'Response is not valid bounded JSON',
  AUTH_ERROR: 'Authentication request failed',
  ASSERTIONS_FAILED: 'Response assertions failed',
  KEYWORD_MISMATCH: 'Keyword condition failed',
  JSON_QUERY_MISMATCH: 'JSON query condition failed',
  // TCP
  TCP_REFUSED: 'Connection refused by the host',
  TCP_UNREACHABLE: 'Host or network unreachable',
  DNS_ERROR: 'DNS lookup failed',
  DNS_NO_RECORDS: 'No DNS records of this type',
  DNS_MISMATCH: 'DNS records did not include the expected values',
  // gRPC
  GRPC_NOT_SERVING: 'gRPC health check reports NOT_SERVING',
  GRPC_SERVICE_UNKNOWN: 'gRPC health check does not know this service name',
  GRPC_UNIMPLEMENTED: 'Server does not implement the gRPC health check',
  GRPC_UNAVAILABLE: 'gRPC server unavailable (connection or TLS failed)',
  GRPC_ERROR: 'gRPC call failed',
  GRPC_SERVING: 'gRPC service is serving (inverted check)',
  // WebSocket
  WS_REFUSED: 'WebSocket connection refused by the host',
  WS_UNREACHABLE: 'WebSocket host or network unreachable',
  WS_HANDSHAKE_FAILED: 'Server did not accept the WebSocket upgrade',
  WS_CLOSED: 'Server closed the WebSocket before replying',
  WS_KEYWORD_MISSING: 'WebSocket reply did not contain the expected text',
  TLS_ERROR: 'TLS handshake failed',
  DNS_RESOLVED: 'DNS records exist but the check expects none',
  PORT_OPEN: 'Port is open but the check expects it closed',
  // 健檢／比較／掃描
  AUDIT_OK: 'Audit score at or above the minimum',
  AUDIT_LOW: 'Audit score below the minimum',
  AUDIT_ERROR: 'Audit could not run',
  COMPARE_OK: 'Both sites reached the minimum score',
  COMPARE_LOW: 'A compared site scored below the minimum',
  COMPARE_BEHIND: 'Your site fell behind the compared site by more than the allowed margin',
  COMPARE_ERROR: 'Comparison could not run',
  COMPARE_CONFIG: 'Invalid comparison settings',
  SCAN_OK: 'Security scan passed',
  SCAN_LOW: 'Security score below the minimum',
  SCAN_ERROR: 'Security scan could not run',
  SCAN_BLOCKING_FINDINGS: 'Findings at or above the severity threshold',
  SCAN_NEW_SEVERE: 'New high or critical finding since the previous scan',
  // 瀏覽器流程／視覺
  FLOW_OK: 'Browser flow passed',
  FLOW_FALLBACK_USED: 'Browser flow passed using a fallback selector',
  FLOW_ERROR: 'Browser flow could not run',
  FLOW_STEP_FAILED: 'A browser flow step failed',
  VISUAL_OK: 'Layout matches the baseline',
  VISUAL_DIFF: 'Layout differs from the baseline',
  LAYOUT_RULE: 'A layout rule failed',
  BASELINE_STALE: 'The baseline is out of date and needs review',
  // 組合
  COMPOSITE_RULE_FAILED: 'Combined monitors did not meet the rule',
  // Bruno 測試套件（多步）
  SUITE_PASSED: 'Every Bruno collection passed',
  SUITE_FAILED: 'A Bruno collection failed',
  SUITE_TIMEOUT: 'The check ran out of time before every collection finished',
  SUITE_BUSY: 'A collection was already running; it will be checked again next interval',
}

export function describeCheckCode(code: string | null | undefined): string | null {
  if (!code) return null
  return CHECK_CODE_DESCRIPTIONS[code] ?? null
}

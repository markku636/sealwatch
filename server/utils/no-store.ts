import type { H3Event } from 'h3'

/** Reports, evidence, subscriber lists and declarative exports must never be cached by proxies. */
export function noStore(event: H3Event): void {
  setHeader(event, 'cache-control', 'no-store, max-age=0')
  setHeader(event, 'pragma', 'no-cache')
}

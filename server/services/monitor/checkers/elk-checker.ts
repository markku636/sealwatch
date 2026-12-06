// ELK / Elasticsearch monitor type.
//
// 單純複用 checkHttp：使用者提供 Elasticsearch/ELK 端點（例如
// http://elasticsearch:9200/_cluster/health 或 .../_search），共用 HTTP auth、
// TLS、timeout、accepted status codes，以及共用斷言引擎（assertions）
// （source=status/json/header/text/... + operator=equals/gte/contains/...），
// 與 `bruno` / `http` / `json-query` 的「像 Bruno 一樣下斷言」行為一致；失敗走既有 notification。
import { checkHttp, type HttpCheckResult } from './http-checker'
import type { CheckResult } from '../checker'

export async function checkElk(monitor: any, start: number, signal?: AbortSignal): Promise<CheckResult> {
  const result: HttpCheckResult = await checkHttp({ ...monitor, type: 'elk' }, start, signal)
  return result
}

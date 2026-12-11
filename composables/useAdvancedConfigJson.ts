// 進階設定 JSON（form.body）的解析：根必須是物件。供 browser-flow／兩站比較區塊的 validate／serialize 用。
export interface AdvancedConfigResult {
  config: Record<string, any> | null
  /** 已翻譯的錯誤訊息（'Invalid JSON config: …'）；沒錯誤就是空字串 */
  error: string
}

export function parseAdvancedConfigBody(body: unknown, t: (key: string, params?: Record<string, unknown>) => string): AdvancedConfigResult {
  try {
    const config = JSON.parse(typeof body === 'string' && body ? body : '{}')
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error(t('root must be an object'))
    return { config, error: '' }
  } catch (error: any) {
    return { config: null, error: t('Invalid JSON config: {error}', { error: error?.message || String(error) }) }
  }
}

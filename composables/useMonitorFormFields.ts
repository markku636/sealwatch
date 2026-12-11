// 監控表單區塊用：把外殼的 form（reactive）包成「讀＝即時讀 props、寫＝emit」的代理。
// 區塊的 template 可以照舊寫 v-model="f.method"，但不會直接改 props；寫入由外殼的 update:field 處理。
// 區塊的 props 與介面見 shared/monitor-form-types.ts 的 MonitorFormSectionProps。
export type MonitorFormFields = Record<string, any>

export function useMonitorFormFields(
  getForm: () => MonitorFormFields | undefined,
  patch: (key: string, value: unknown) => void,
): MonitorFormFields {
  return new Proxy({} as MonitorFormFields, {
    get: (_target, key) => (typeof key === 'string' ? getForm()?.[key] : undefined),
    set: (_target, key, value) => {
      if (typeof key === 'string') patch(key, value)
      return true
    },
  })
}

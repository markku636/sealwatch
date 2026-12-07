/**
 * S10／C11：只印報告本身（存成 PDF 用）。在 <html> 加 print-report，CSS（main.css）在列印時隱藏
 * 導覽、表單與按鈕；列印前展開報告內所有 <details>，afterprint 時復原。
 */
export function usePrintReport() {
  function printReport(root: HTMLElement | null | undefined): void {
    if (typeof window === 'undefined') return
    const html = document.documentElement
    const opened: HTMLDetailsElement[] = []
    root?.querySelectorAll('details').forEach(element => { if (!element.open) { element.open = true; opened.push(element) } })
    html.classList.add('print-report')
    const restore = (): void => { html.classList.remove('print-report'); opened.forEach(element => { element.open = false }); window.removeEventListener('afterprint', restore) }
    window.addEventListener('afterprint', restore)
    window.print()
  }
  return { printReport }
}

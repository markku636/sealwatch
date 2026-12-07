// C8：從排程比較的心跳訊息（「Compare A 70/B 95 · Δ25 …」，site-audit-checker 產生）取出兩站分數。
export interface ComparePoint { time: string; a: number; b: number }

const PATTERN = /^Compare A (\d{1,3})\/B (\d{1,3})\b/

/** 心跳（新到舊或舊到新皆可）→ 依時間由舊到新的分數點；不是比較結果的心跳（錯誤、設定問題）略過。 */
export function parseCompareTrend(beats: Array<{ time: string; msg: string | null | undefined }>): ComparePoint[] {
  const points: ComparePoint[] = []
  for (const beat of beats) {
    const match = PATTERN.exec(String(beat.msg || ''))
    if (!match || Number.isNaN(Date.parse(beat.time))) continue
    const a = Number(match[1]), b = Number(match[2])
    if (a > 100 || b > 100) continue
    points.push({ time: beat.time, a, b })
  }
  return points.sort((left, right) => Date.parse(left.time) - Date.parse(right.time))
}

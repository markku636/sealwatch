import type { BrunoFile } from '../shared/types/bruno'

/** A tiny two-request collection that works on the current deployment. */
export function brunoTestExample() {
  const origin = typeof window === 'undefined' ? '' : window.location.origin
  const files: BrunoFile[] = [1, 2].map(seq => ({
    path: `${seq === 1 ? '01' : '02'}-health.bru`,
    content: `meta {\n  name: ${seq === 1 ? 'Health live' : 'Health ready'}\n  type: http\n  seq: ${seq}\n}\n\nget {\n  url: ${origin}/api/health/${seq === 1 ? 'live' : 'ready'}\n  body: none\n  auth: none\n}\n\nassert {\n  res.status: in [200,503]\n}\n`,
  }))
  return { collectionId: 'quickstart', name: 'Quickstart · health checks', files }
}

export interface BruFileSummary {
  path: string
  name: string
  method: string
  type: string
}

const BRU_METHODS = /^\s*(get|post|put|patch|delete|head|options|trace)\s*\{/im

/** Best-effort, client-side preview of a .bru file. Never executes the request. */
export function summarizeBruFile(file: { path: string; content: string }): BruFileSummary {
  const head = String(file.content || '').slice(0, 8192)
  const meta = /meta\s*\{([\s\S]*?)\}/i.exec(head)?.[1] || ''
  const field = (key: string) => {
    const match = new RegExp(`^\\s*${key}\\s*:\\s*(.+?)\\s*$`, 'im').exec(meta)
    return match?.[1]?.trim() || ''
  }
  return {
    path: file.path,
    name: field('name') || file.path.replace(/\.bru$/i, ''),
    method: BRU_METHODS.exec(head)?.[1]?.toUpperCase() || '—',
    type: field('type') || '—',
  }
}

/** Surfaces collisions before preview so the run order stays predictable. */
export function findDuplicateBruPaths(files: Array<{ path: string }>): string[] {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const file of files) {
    const path = String(file.path || '').trim()
    if (!path) continue
    if (seen.has(path)) duplicates.add(path)
    seen.add(path)
  }
  return [...duplicates]
}

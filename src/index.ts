export type ToolCall = {
  toolName: string
  input?: unknown
}

export type LedgerVerdict = {
  repeats: number
  worstOffender?: string
}

export type LedgerOptions = {
  window?: number
}

export function canonicalise(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value.trim().toLowerCase())
  if (Array.isArray(value)) return `[${value.map(canonicalise).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k.toLowerCase()}:${canonicalise(v)}`)
      .join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

export function fingerprint(call: ToolCall): string {
  return `${call.toolName.toLowerCase()}(${canonicalise(call.input)})`
}

export function inspectLedger(
  calls: readonly ToolCall[],
  { window = 10 }: LedgerOptions = {},
): LedgerVerdict {
  const counts = new Map<string, number>()
  for (const call of calls.slice(-window)) {
    const key = fingerprint(call)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  let repeats = 0
  let worstOffender: string | undefined
  for (const [key, count] of counts) {
    if (count > repeats) {
      repeats = count
      worstOffender = key
    }
  }
  return { repeats, worstOffender }
}

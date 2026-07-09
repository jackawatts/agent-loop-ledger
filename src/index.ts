export type ToolCall = {
  toolName: string
  input?: unknown
  /** What the tool returned, when known. Undefined means not recorded. */
  output?: unknown
  /** The failure the tool raised, when known. Undefined means it did not fail. */
  error?: unknown
}

export type LedgerVerdict = {
  /** Highest count of an identical normalised call in the window. */
  repeats: number
  worstOffender?: string
  /** Highest count of distinct calls in the window returning an identical (tool, output) result. */
  staleResults: number
  staleResultTool?: string
  /** Length of the trailing run of same-class errors. */
  consecutiveErrors: number
  errorClass?: string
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
  try {
    // JSON.stringify throws on BigInt; detection must never crash the loop.
    return JSON.stringify(value ?? null) ?? String(value)
  } catch {
    return String(value)
  }
}

export function fingerprint(call: ToolCall): string {
  return `${call.toolName.toLowerCase()}(${canonicalise(call.input)})`
}

export function resultFingerprint(call: ToolCall): string {
  return `${call.toolName.toLowerCase()}=>${canonicalise(call.output)}`
}

export function classifyError(error: unknown): string {
  if (error instanceof Error) return error.name.toLowerCase()
  if (typeof error === 'string') return error.trim().toLowerCase()
  if (error !== null && typeof error === 'object') {
    const { code, status, name } = error as { code?: unknown; status?: unknown; name?: unknown }
    const label = code ?? status ?? name
    if (label !== undefined && label !== null) return String(label).trim().toLowerCase()
  }
  return canonicalise(error)
}

function maxEntry(counts: Map<string, number>): [count: number, key?: string] {
  let max = 0
  let maxKey: string | undefined
  for (const [key, count] of counts) {
    if (count > max) {
      max = count
      maxKey = key
    }
  }
  return [max, maxKey]
}

export function inspectLedger(
  calls: readonly ToolCall[],
  { window = 10 }: LedgerOptions = {},
): LedgerVerdict {
  const recent = window > 0 ? calls.slice(-window) : []

  const callCounts = new Map<string, number>()
  const resultSources = new Map<string, Set<string>>()
  const resultTools = new Map<string, string>()
  for (const call of recent) {
    const key = fingerprint(call)
    callCounts.set(key, (callCounts.get(key) ?? 0) + 1)
    if (call.output !== undefined) {
      const resultKey = resultFingerprint(call)
      const sources = resultSources.get(resultKey) ?? new Set<string>()
      sources.add(key)
      resultSources.set(resultKey, sources)
      if (!resultTools.has(resultKey)) resultTools.set(resultKey, call.toolName)
    }
  }
  const [repeats, worstOffender] = maxEntry(callCounts)
  const distinctSources = new Map<string, number>()
  for (const [resultKey, sources] of resultSources) {
    distinctSources.set(resultKey, sources.size)
  }
  const [staleResults, staleResultKey] = maxEntry(distinctSources)

  let consecutiveErrors = 0
  let errorClass: string | undefined
  for (let i = recent.length - 1; i >= 0; i--) {
    const error = recent[i].error
    if (error === undefined) break
    const cls = classifyError(error)
    if (errorClass === undefined) errorClass = cls
    else if (cls !== errorClass) break
    consecutiveErrors += 1
  }

  return {
    repeats,
    worstOffender,
    staleResults,
    staleResultTool: staleResultKey === undefined ? undefined : resultTools.get(staleResultKey),
    consecutiveErrors,
    errorClass,
  }
}

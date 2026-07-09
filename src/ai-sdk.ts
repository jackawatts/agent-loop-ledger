import type { StepResult, StopCondition, ToolSet } from 'ai'
import { inspectLedger, type LedgerOptions, type LedgerVerdict, type ToolCall } from './index.js'

export function stepToolCalls<TOOLS extends ToolSet>(
  steps: ReadonlyArray<StepResult<TOOLS>>,
): ToolCall[] {
  return steps.flatMap(step => {
    const outputs = new Map<string, unknown>()
    for (const result of step.toolResults ?? []) {
      outputs.set(result.toolCallId, result.output)
    }
    const errors = new Map<string, unknown>()
    for (const part of step.content ?? []) {
      if (part.type === 'tool-error') errors.set(part.toolCallId, part.error)
    }
    return (step.toolCalls ?? []).map(call => ({
      toolName: call.toolName,
      input: call.input,
      // A void tool's recorded undefined output must still count as a result.
      output: outputs.has(call.toolCallId) ? (outputs.get(call.toolCallId) ?? null) : undefined,
      error: errors.get(call.toolCallId),
    }))
  })
}

export function inspectSteps<TOOLS extends ToolSet>(
  steps: ReadonlyArray<StepResult<TOOLS>>,
  options?: LedgerOptions,
): LedgerVerdict {
  return inspectLedger(stepToolCalls(steps), options)
}

/** Stop when any identical normalised call has been made `maxRepeats` times. */
export function repeatedToolCall(maxRepeats: number, options?: LedgerOptions): StopCondition<ToolSet> {
  return ({ steps }) => inspectSteps(steps, options).repeats >= maxRepeats
}

/** Stop when a tool has returned an identical result `maxRepeats` times, even from differing calls. */
export function repeatedToolResult(maxRepeats: number, options?: LedgerOptions): StopCondition<ToolSet> {
  return ({ steps }) => inspectSteps(steps, options).staleResults >= maxRepeats
}

/** Stop after `maxErrors` consecutive tool failures of the same class. */
export function repeatedToolError(maxErrors: number, options?: LedgerOptions): StopCondition<ToolSet> {
  return ({ steps }) => inspectSteps(steps, options).consecutiveErrors >= maxErrors
}

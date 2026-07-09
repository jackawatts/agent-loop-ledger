import type { StepResult, StopCondition, ToolSet } from 'ai'
import { inspectLedger, type LedgerOptions, type LedgerVerdict } from './index.js'

export function inspectSteps<TOOLS extends ToolSet>(
  steps: ReadonlyArray<StepResult<TOOLS>>,
  options?: LedgerOptions,
): LedgerVerdict {
  return inspectLedger(
    steps.flatMap(step => step.toolCalls ?? []),
    options,
  )
}

export function repeatedToolCall(maxRepeats: number, options?: LedgerOptions): StopCondition<ToolSet> {
  return ({ steps }) => inspectSteps(steps, options).repeats >= maxRepeats
}

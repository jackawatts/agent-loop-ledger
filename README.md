# agent-loop-ledger

Detect dead-end loops in agentic tool-calling workflows.

An agent that stops making progress does not always repeat itself verbatim. This library keeps a ledger of tool calls and their outcomes and reports three deterministic signals over a sliding window:

- **Call repeats**: the same tool called with the same normalised arguments. Catches retry loops, including cosmetic variations (casing, whitespace, key order, empty parameters).
- **Result repeats**: a tool returning the identical normalised result to differing calls. Catches thrashing, where the agent varies its arguments but no new information enters the context (query after query returning `[]`).
- **Error runs**: consecutive failures of the same class (same error name, code or HTTP status). Catches an agent hammering a broken call path even when every call looks different.

The core is dependency free. An optional adapter plugs it into the [Vercel AI SDK](https://ai-sdk.dev) (v7) as `stopWhen` conditions. A Python port lives at [agent-loop-ledger-py](https://github.com/jackawatts/agent-loop-ledger-py).

## Install

```bash
npm install github:jackawatts/agent-loop-ledger
```

## Use

Framework agnostic: feed it calls, optionally with what came back.

```typescript
import { inspectLedger } from 'agent-loop-ledger'

inspectLedger([
  { toolName: 'runSql', input: { query: 'select name from contacts' }, output: [] },
  { toolName: 'runSql', input: { query: 'select middle_name from contacts' }, output: [] },
  { toolName: 'runSql', input: { query: 'select * from custom_fields' }, output: [] },
])
// {
//   repeats: 1,                     // every call was different...
//   staleResults: 3,                // ...but nothing new came back three times
//   staleResultTool: 'runSql',
//   consecutiveErrors: 0,
//   ...
// }
```

With the Vercel AI SDK, stop the loop on any tripped signal and warn the model one repeat earlier:

```typescript
import { ToolLoopAgent, isStepCount } from 'ai'
import {
  inspectSteps,
  repeatedToolCall,
  repeatedToolError,
  repeatedToolResult,
} from 'agent-loop-ledger/ai-sdk'

const agent = new ToolLoopAgent({
  model: 'anthropic/claude-sonnet-4.5',
  tools,
  stopWhen: [isStepCount(15), repeatedToolCall(3), repeatedToolResult(3), repeatedToolError(3)],
  prepareStep: ({ steps }) => {
    const { repeats, worstOffender, staleResults, staleResultTool } = inspectSteps(steps)
    if (repeats === 2 || staleResults === 2) {
      const symptom =
        repeats === 2
          ? `You have already called ${worstOffender} and seen its result.`
          : `Your recent ${staleResultTool} calls keep returning the same result, so you are learning nothing new.`
      return {
        instructions: `${symptom} Do not repeat it. Use the results you have, try a different approach, or explain what is blocking you.`,
      }
    }
    return {}
  },
})
```

The adapter joins each step's `toolCalls` with its `toolResults` and `tool-error` parts by `toolCallId`, so outputs and errors are tracked without any extra bookkeeping in your tools.

Normalisation rules: tool names and string values are lowercased and trimmed, object keys are sorted, and parameters that are `undefined`, `null` or `''` are dropped. Error classes are derived from `Error#name`, an object's `code`, `status` or `name`, or the normalised value itself.

## Tuning

Three numbers do different jobs; keep them distinct:

- **The step budget** (`isStepCount`, or your loop's equivalent) is the framework's total-work cap. It bounds every run, stuck or not. The ledger complements it; always keep both.
- **The window** (default 10, pass `{ window }`) is how far back the ledger looks: the last N tool calls, across steps.
- **The threshold** passed to each stop condition is how many occurrences within the window trip it. 3 is a sensible default; 2 when tools are expensive or have side effects.

Coverage follows from window and threshold. A repeating cycle of length k appears about `ceil(window / k)` times in the window, so the defaults stop any cycle up to length 4 and warn (at 2 occurrences) up to length 9. Counting is per fingerprint, not per sequence, so interleaved noise and reordered laps do not evade it. For longer exact cycles, widen the window; two-lap sequence detection is tracked in [#2](https://github.com/jackawatts/agent-loop-ledger/issues/2). A legitimate re-read much later in a long run stays unpunished because it falls outside the window.

Detection is the safety net, not the fix. If an agent loops, the tool results usually gave it nothing to act on (empty arrays, bare errors). Make tool results say what to try next. And when a signal trips, log the run: every tripped ledger is a regression case for your evals.

## Develop

```bash
npm install
npm run build
npm run typecheck
npm test
```

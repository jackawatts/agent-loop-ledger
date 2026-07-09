# agent-loop-ledger

Detect dead-end loops in agentic tool-calling workflows.

An agent that stops making progress usually shows the same symptom: it calls the same tool with the same arguments again and again, often with cosmetic variations (different casing, extra whitespace, reordered or empty parameters). This library fingerprints every tool call in a normalised form, counts repeats over a sliding window, and tells you when the agent is stuck.

The core is dependency free. An optional adapter plugs it into the [Vercel AI SDK](https://ai-sdk.dev) (v7) as a `stopWhen` condition. A Python port lives at [agent-loop-ledger-py](https://github.com/jackawatts/agent-loop-ledger-py).

## Install

```bash
npm install github:jackawatts/agent-loop-ledger
```

## Use

Framework agnostic:

```typescript
import { inspectLedger } from 'agent-loop-ledger'

const verdict = inspectLedger([
  { toolName: 'runSql', input: { query: 'SELECT 1' } },
  { toolName: 'RunSQL', input: { query: ' select 1 ' } },
])
// { repeats: 2, worstOffender: 'runsql({query:"select 1"})' }
```

With the Vercel AI SDK, stop the loop on the third identical call and warn the model after the second:

```typescript
import { ToolLoopAgent, isStepCount } from 'ai'
import { inspectSteps, repeatedToolCall } from 'agent-loop-ledger/ai-sdk'

const agent = new ToolLoopAgent({
  model: 'anthropic/claude-sonnet-4.5',
  tools,
  stopWhen: [isStepCount(15), repeatedToolCall(3)],
  prepareStep: ({ steps }) => {
    const { repeats, worstOffender } = inspectSteps(steps)
    if (repeats === 2) {
      return {
        instructions: `You have already called ${worstOffender} and seen its result. Do not repeat it. Use the results you have or explain what is blocking you.`,
      }
    }
    return {}
  },
})
```

Normalisation rules: tool names and string values are lowercased and trimmed, object keys are sorted, and parameters that are `undefined`, `null` or `''` are dropped. Two calls that differ only in those ways count as the same call.

Tune `repeatedToolCall(maxRepeats, { window })` per use case: 3 repeats is a sensible default (2 if tools are expensive or have side effects), and the window (default 10) bounds how far back repeats are counted so a legitimate re-read much later in a long run is not punished.

Detection is the safety net, not the fix. If an agent loops, the tool results usually gave it nothing to act on (empty arrays, bare errors). Make tool results say what to try next.

## Develop

```bash
npm install
npm test
npm run typecheck
```

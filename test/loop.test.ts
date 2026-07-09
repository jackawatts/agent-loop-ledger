import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ToolLoopAgent, isStepCount, tool, type ToolSet } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { z } from 'zod'
import { inspectSteps, repeatedToolError, repeatedToolResult } from '../dist/ai-sdk.js'

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
}

function modelCallingSql(queries: string[]): MockLanguageModelV4 {
  let call = 0
  return new MockLanguageModelV4({
    doGenerate: async () => {
      const query = queries[call] ?? `select ${call} from nowhere`
      call += 1
      return {
        content: [
          {
            type: 'tool-call' as const,
            toolCallId: `call-${call}`,
            toolName: 'runSql',
            input: JSON.stringify({ query }),
          },
        ],
        finishReason: { unified: 'tool-calls' as const, raw: undefined },
        usage,
        warnings: [],
      }
    },
  })
}

test('a live loop varying its queries but learning nothing stops on the result signal', async () => {
  const nudges: string[] = []
  const agent = new ToolLoopAgent({
    model: modelCallingSql([
      'select name from contacts',
      'select middle_name from contacts',
      'select * from custom_fields',
    ]),
    tools: {
      runSql: tool({
        description: 'Run a read-only SQL query',
        inputSchema: z.object({ query: z.string() }),
        execute: async () => ({ rows: [] }),
      }),
    } satisfies ToolSet,
    stopWhen: [isStepCount(10), repeatedToolResult(3)],
    prepareStep: async ({ steps }) => {
      const { staleResults, staleResultTool } = inspectSteps(steps)
      if (staleResults === 2) {
        const nudge = `Your recent ${staleResultTool} calls keep returning the same result.`
        nudges.push(nudge)
        return { instructions: nudge }
      }
      return {}
    },
  })

  const result = await agent.generate({ prompt: 'what is leia\'s middle name?' })

  assert.equal(result.steps.length, 3, 'ledger stopped the loop, not the step budget')
  assert.equal(inspectSteps(result.steps).staleResults, 3)
  assert.equal(nudges.length, 1, 'the model was warned once before the loop was cut')
})

test('a live loop hammering a failing tool stops on the error-run signal', async () => {
  const agent = new ToolLoopAgent({
    model: modelCallingSql([]),
    tools: {
      runSql: tool({
        description: 'Run a read-only SQL query',
        inputSchema: z.object({ query: z.string() }),
        execute: async (): Promise<{ rows: unknown[] }> => {
          throw new RangeError('table does not exist')
        },
      }),
    } satisfies ToolSet,
    stopWhen: [isStepCount(10), repeatedToolError(2)],
  })

  const result = await agent.generate({ prompt: 'count the contacts' })

  assert.equal(result.steps.length, 2, 'two same-class failures ended the loop')
  const verdict = inspectSteps(result.steps)
  assert.equal(verdict.consecutiveErrors, 2)
  assert.equal(verdict.errorClass, 'rangeerror')
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { StepResult, ToolSet } from 'ai'
import { inspectLedger } from '../dist/index.js'
import { inspectSteps, repeatedToolError, repeatedToolResult, stepToolCalls } from '../dist/ai-sdk.js'

function step(parts: {
  calls: Array<{ id: string; toolName: string; input: unknown }>
  results?: Array<{ id: string; output: unknown }>
  errors?: Array<{ id: string; error: unknown }>
}): StepResult<ToolSet> {
  return {
    toolCalls: parts.calls.map(c => ({ toolCallId: c.id, toolName: c.toolName, input: c.input })),
    toolResults: (parts.results ?? []).map(r => ({ toolCallId: r.id, output: r.output })),
    content: (parts.errors ?? []).map(e => ({ type: 'tool-error', toolCallId: e.id, error: e.error })),
  } as unknown as StepResult<ToolSet>
}

test('stepToolCalls joins calls with their outputs and errors by toolCallId', () => {
  const calls = stepToolCalls([
    step({
      calls: [
        { id: '1', toolName: 'runSql', input: { query: 'select 1' } },
        { id: '2', toolName: 'runSql', input: { query: 'select 2' } },
      ],
      results: [{ id: '1', output: [] }],
      errors: [{ id: '2', error: { status: 500 } }],
    }),
  ])
  assert.deepEqual(calls, [
    { toolName: 'runSql', input: { query: 'select 1' }, output: [], error: undefined },
    { toolName: 'runSql', input: { query: 'select 2' }, output: undefined, error: { status: 500 } },
  ])
})

test('the incident shape trips repeatedToolResult but not call repeats', async () => {
  const steps = [
    step({
      calls: [{ id: '1', toolName: 'runSql', input: { query: 'select name from contacts' } }],
      results: [{ id: '1', output: { rows: [] } }],
    }),
    step({
      calls: [{ id: '2', toolName: 'runSql', input: { query: 'select middle_name from contacts' } }],
      results: [{ id: '2', output: { rows: [] } }],
    }),
    step({
      calls: [{ id: '3', toolName: 'runSql', input: { query: 'select * from custom_fields' } }],
      results: [{ id: '3', output: { rows: [] } }],
    }),
  ]
  const verdict = inspectSteps(steps)
  assert.equal(verdict.repeats, 1)
  assert.equal(verdict.staleResults, 3)
  assert.equal(await repeatedToolResult(3)({ steps }), true)
  assert.equal(await repeatedToolResult(4)({ steps }), false)
})

test('a void tool result still counts as a recorded output', () => {
  const calls = stepToolCalls([
    step({
      calls: [
        { id: '1', toolName: 'notify', input: { msg: 'a' } },
        { id: '2', toolName: 'notify', input: { msg: 'b' } },
      ],
      results: [
        { id: '1', output: undefined },
        { id: '2', output: undefined },
      ],
    }),
  ])
  assert.deepEqual(
    calls.map(c => c.output),
    [null, null],
  )
  assert.equal(inspectLedger(calls).staleResults, 2)
})

test('repeatedToolError trips on a trailing run of same-class failures', async () => {
  const steps = [
    step({
      calls: [
        { id: '1', toolName: 'saveReport', input: { id: 'r1' } },
        { id: '2', toolName: 'saveReport', input: { id: 'r2' } },
        { id: '3', toolName: 'saveReport', input: { id: 'r3' } },
      ],
      errors: [
        { id: '1', error: { code: 'VALIDATION' } },
        { id: '2', error: { code: 'VALIDATION' } },
        { id: '3', error: { code: 'VALIDATION' } },
      ],
    }),
  ]
  assert.equal(await repeatedToolError(3)({ steps }), true)
  assert.equal(inspectSteps(steps).errorClass, 'validation')
})

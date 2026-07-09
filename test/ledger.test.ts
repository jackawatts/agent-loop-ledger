import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fingerprint, inspectLedger } from '../src/index.ts'

test('fingerprint is case, whitespace and key-order agnostic', () => {
  const a = fingerprint({ toolName: 'runSql', input: { query: 'SELECT * FROM Contacts', limit: 10 } })
  const b = fingerprint({ toolName: 'RUNSQL', input: { limit: 10, query: '  select * from contacts ' } })
  assert.equal(a, b)
})

test('fingerprint drops empty parameters', () => {
  const a = fingerprint({ toolName: 't', input: { q: 'x', filter: '', sort: null, page: undefined } })
  const b = fingerprint({ toolName: 't', input: { q: 'x' } })
  assert.equal(a, b)
})

test('fingerprint distinguishes different arguments', () => {
  const a = fingerprint({ toolName: 't', input: { q: 'select 1' } })
  const b = fingerprint({ toolName: 't', input: { q: 'select 2' } })
  assert.notEqual(a, b)
})

test('fingerprint handles nested arrays and objects', () => {
  const a = fingerprint({ toolName: 't', input: { ids: [1, 2], meta: { A: 'X' } } })
  const b = fingerprint({ toolName: 't', input: { meta: { a: ' x ' }, ids: [1, 2] } })
  assert.equal(a, b)
})

test('fingerprint handles missing input', () => {
  assert.equal(fingerprint({ toolName: 'ping' }), 'ping(null)')
})

test('inspectLedger counts normalised repeats and names the worst offender', () => {
  const verdict = inspectLedger([
    { toolName: 'runSql', input: { query: 'select 1' } },
    { toolName: 'saveReport', input: { id: 'r1' } },
    { toolName: 'RunSql', input: { query: ' SELECT 1 ' } },
    { toolName: 'runSql', input: { query: 'select 1' } },
  ])
  assert.equal(verdict.repeats, 3)
  assert.equal(verdict.worstOffender, 'runsql({query:"select 1"})')
})

test('inspectLedger only looks at the sliding window', () => {
  const calls = [
    { toolName: 'a', input: {} },
    { toolName: 'a', input: {} },
    ...Array.from({ length: 10 }, (_, i) => ({ toolName: 'b', input: { i } })),
  ]
  assert.equal(inspectLedger(calls, { window: 10 }).repeats, 1)
  assert.equal(inspectLedger(calls, { window: 12 }).repeats, 2)
})

test('inspectLedger on no calls reports zero repeats', () => {
  assert.deepEqual(inspectLedger([]), { repeats: 0, worstOffender: undefined })
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classifyError, fingerprint, inspectLedger } from '../dist/index.js'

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

test('inspectLedger on no calls reports zero signals', () => {
  assert.deepEqual(inspectLedger([]), {
    repeats: 0,
    worstOffender: undefined,
    staleResults: 0,
    staleResultTool: undefined,
    consecutiveErrors: 0,
    errorClass: undefined,
  })
})

test('identical repeated calls do not inflate the result signal', () => {
  const call = { toolName: 'runSql', input: { query: 'select 1' }, output: [] }
  const verdict = inspectLedger([call, call, call])
  assert.equal(verdict.repeats, 3)
  assert.equal(verdict.staleResults, 1)
})

test('window zero or below inspects nothing', () => {
  const call = { toolName: 't', input: {}, output: [] }
  assert.equal(inspectLedger([call, call], { window: 0 }).repeats, 0)
  assert.equal(inspectLedger([call, call], { window: -1 }).repeats, 0)
})

test('canonicalise survives values JSON.stringify rejects', () => {
  const a = fingerprint({ toolName: 't', input: { n: 10n } })
  const b = fingerprint({ toolName: 't', input: { n: 10n } })
  assert.equal(a, b)
})

test('varied calls returning the identical result are counted as stale results', () => {
  const verdict = inspectLedger([
    { toolName: 'runSql', input: { query: 'select name from contacts' }, output: [] },
    { toolName: 'runSql', input: { query: 'select middle_name from contacts' }, output: [] },
    { toolName: 'runSql', input: { query: 'select * from custom_fields' }, output: [] },
  ])
  assert.equal(verdict.repeats, 1)
  assert.equal(verdict.staleResults, 3)
  assert.equal(verdict.staleResultTool, 'runSql')
})

test('stale results are normalised and scoped per tool', () => {
  const verdict = inspectLedger([
    { toolName: 'search', input: { q: 'a' }, output: { rows: ' NONE ' } },
    { toolName: 'Search', input: { q: 'b' }, output: { rows: 'none' } },
    { toolName: 'fetchDoc', input: { id: 1 }, output: { rows: 'none' } },
  ])
  assert.equal(verdict.staleResults, 2)
  assert.equal(verdict.staleResultTool, 'search')
})

test('changing results are not stale and unrecorded outputs are ignored', () => {
  const verdict = inspectLedger([
    { toolName: 't', input: { i: 1 }, output: { page: 1 } },
    { toolName: 't', input: { i: 2 }, output: { page: 2 } },
    { toolName: 't', input: { i: 3 } },
  ])
  assert.equal(verdict.staleResults, 1)
})

test('trailing same-class errors are counted as a consecutive run', () => {
  const verdict = inspectLedger([
    { toolName: 't', input: { i: 1 }, output: 'ok' },
    { toolName: 't', input: { i: 2 }, error: new RangeError('bad limit') },
    { toolName: 't', input: { i: 3 }, error: new RangeError('bad offset') },
    { toolName: 't', input: { i: 4 }, error: 'RangeError' },
  ])
  assert.equal(verdict.consecutiveErrors, 3)
  assert.equal(verdict.errorClass, 'rangeerror')
})

test('a success or a different error class breaks the error run', () => {
  const byClassChange = inspectLedger([
    { toolName: 't', input: { i: 1 }, error: { status: 500 } },
    { toolName: 't', input: { i: 2 }, error: { status: 429 } },
    { toolName: 't', input: { i: 3 }, error: { status: 429 } },
  ])
  assert.equal(byClassChange.consecutiveErrors, 2)
  assert.equal(byClassChange.errorClass, '429')

  const bySuccess = inspectLedger([
    { toolName: 't', input: { i: 1 }, error: { status: 429 } },
    { toolName: 't', input: { i: 2 }, output: 'ok' },
  ])
  assert.equal(bySuccess.consecutiveErrors, 0)
  assert.equal(bySuccess.errorClass, undefined)
})

test('classifyError picks the most specific stable label', () => {
  assert.equal(classifyError(new TypeError('x is not a function')), 'typeerror')
  assert.equal(classifyError({ code: 'ETIMEDOUT', message: 'took 30s' }), 'etimedout')
  assert.equal(classifyError({ status: 404, body: 'varies' }), '404')
  assert.equal(classifyError('  Rate Limited '), 'rate limited')
})

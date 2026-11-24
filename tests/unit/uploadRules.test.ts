import { describe, expect, it } from 'vitest'
import { clean, isPermanent, planRequests, type CrudLike } from '@/powersync/uploadRules'

describe('which upload errors are given up on (set aside) vs retried', () => {
  it('retries when not signed in — never drops a change for that', () => {
    expect(isPermanent({ status: 401, code: '42501', message: 'permission denied' })).toBe(false)
    expect(isPermanent({ status: 401, code: 'PGRST301', message: 'JWT expired' })).toBe(false)
  })
  it('retries network / server hiccups', () => {
    expect(isPermanent({ message: 'Failed to fetch' })).toBe(false)
    expect(isPermanent({ status: 503, code: '', message: 'Service Unavailable' })).toBe(false)
    expect(isPermanent({ status: 500, code: '57014', message: 'statement timeout' })).toBe(false)
    expect(isPermanent({ status: 503, code: '53300', message: 'too many connections' })).toBe(false)
  })
  it('retries Supabase request errors, as PowerSync\'s connector does (e.g. the schema cache lagging a migration)', () => {
    expect(isPermanent({ status: 400, code: 'PGRST204', message: "Could not find the 'x' column in the schema cache" })).toBe(false)
    expect(isPermanent({ status: 404, code: 'PGRST205', message: 'Could not find the table in the schema cache' })).toBe(false)
  })
  it('sets aside changes the server will never accept', () => {
    expect(isPermanent({ status: 403, code: '42501', message: 'row-level security' })).toBe(true) // e.g. removed from company
    expect(isPermanent({ status: 409, code: '23503', message: 'foreign key' })).toBe(true) // parent was deleted
    expect(isPermanent({ status: 400, code: '23502', message: 'not null' })).toBe(true)
    expect(isPermanent({ status: 400, code: '23514', message: 'check constraint' })).toBe(true)
    expect(isPermanent({ status: 400, code: '22P02', message: 'invalid input syntax' })).toBe(true)
  })
})

describe('clean', () => {
  it('turns empty strings into null and keeps everything else', () => {
    expect(clean({ a: '', b: 'x', c: 0, d: null, e: '0' })).toEqual({ a: null, b: 'x', c: 0, d: null, e: '0' })
    expect(clean(undefined)).toEqual({})
  })
})

describe('planRequests (merging consecutive changes into one request)', () => {
  const put = (table: string, id: string): CrudLike => ({ op: 'PUT', table, id, opData: { x: 1 } })
  const patch = (table: string, id: string): CrudLike => ({ op: 'PATCH', table, id, opData: { x: 2 } })
  const del = (table: string, id: string): CrudLike => ({ op: 'DELETE', table, id })

  it('starting a calibration: 1 calibration + 40 lines -> 2 requests', () => {
    const crud = [put('calibrations', 'k'), ...Array.from({ length: 40 }, (_, i) => put('calibration_points', `p${i}`))]
    const r = planRequests(crud)
    expect(r.map((x) => [x.kind, x.table, x.ops.length])).toEqual([['upsert', 'calibrations', 1], ['upsert', 'calibration_points', 40]])
  })
  it('keeps the original order and never merges across tables or operation types', () => {
    const r = planRequests([put('a', '1'), put('a', '2'), del('a', '3'), del('a', '4'), put('b', '5'), put('a', '6')])
    expect(r.map((x) => [x.kind, x.table, x.ops.map((o) => o.id).join('')])).toEqual([
      ['upsert', 'a', '12'], ['delete', 'a', '34'], ['upsert', 'b', '5'], ['upsert', 'a', '6']
    ])
  })
  it('sends each PATCH on its own (each one changes different columns)', () => {
    const r = planRequests([patch('a', '1'), patch('a', '2')])
    expect(r.map((x) => [x.kind, x.ops.length])).toEqual([['update', 1], ['update', 1]])
  })
  it('respects the batch limit', () => {
    const r = planRequests(Array.from({ length: 250 }, (_, i) => put('t', String(i))), 100)
    expect(r.map((x) => x.ops.length)).toEqual([100, 100, 50])
  })
  it('flattening the plan gives back every change exactly once, in order', () => {
    const crud = [put('a', '1'), patch('a', '2'), put('a', '3'), del('b', '4'), del('b', '5')]
    expect(planRequests(crud).flatMap((r) => r.ops)).toEqual(crud)
  })
})

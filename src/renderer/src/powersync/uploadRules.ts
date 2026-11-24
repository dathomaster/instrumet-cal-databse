// Pure rules used by the upload connector — kept free of Supabase/PowerSync
// imports so they can be unit-tested (tests/unit/uploadRules.test.ts).
// Follows PowerSync's "Supabase: PostgREST Route" guide and "Write Path Concepts".

export type OpError = { code?: string; message: string; status?: number }

/**
 * Changes Supabase will never accept, so retrying would block the upload queue
 * forever ("rejected writes"): class 22 data exceptions, class 23 constraint
 * violations and 42501 insufficient privilege (RLS / missing grant).
 * Everything else is retried, as in PowerSync's Supabase connector — including
 * PGRST204 "column not found", which also happens for a few seconds after a
 * database migration while Supabase refreshes its schema cache.
 */
export function isPermanent(error: OpError): boolean {
  // 401 = not (or no longer) signed in. Never drop a change for that — it
  // succeeds once the technician's session is back.
  if (error.status === 401) return false
  const code = error.code ?? ''
  return /^(22|23)/.test(code) || code === '42501'
}

/** SQLite/forms give '' for empty fields; Postgres numeric/date columns need null. */
export function clean(data: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(data ?? {})) out[k] = v === '' ? null : v
  return out
}

/** The parts of a PowerSync CrudEntry the planner needs ('PUT' | 'PATCH' | 'DELETE'). */
export interface CrudLike {
  op: string
  table: string
  id: string
  opData?: Record<string, unknown>
}

export type UploadRequest<T extends CrudLike = CrudLike> =
  | { kind: 'upsert'; table: string; ops: T[] }
  | { kind: 'update'; table: string; ops: [T] }
  | { kind: 'delete'; table: string; ops: T[] }

/** Most PUTs or DELETEs merged into one Supabase request. */
export const MERGE_BATCH_LIMIT = 100

/**
 * PowerSync's "Improve Supabase Connector" sequential merge: consecutive PUTs
 * (or DELETEs) to the same table become one request, in the original order.
 * PATCHes stay separate (each changes different columns). E.g. starting a
 * calibration (1 calibration + 40 sheet lines) uploads in 2 requests, not 41.
 */
export function planRequests<T extends CrudLike>(crud: readonly T[], limit = MERGE_BATCH_LIMIT): UploadRequest<T>[] {
  const out: UploadRequest<T>[] = []
  for (const op of crud) {
    const last = out[out.length - 1]
    if (op.op === 'PATCH') {
      out.push({ kind: 'update', table: op.table, ops: [op] })
      continue
    }
    const kind = op.op === 'PUT' ? 'upsert' : 'delete'
    if (last && last.kind === kind && last.table === op.table && last.ops.length < limit) last.ops.push(op)
    else out.push({ kind, table: op.table, ops: [op] })
  }
  return out
}

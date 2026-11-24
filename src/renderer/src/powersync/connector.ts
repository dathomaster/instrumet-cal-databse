import type { AbstractPowerSyncDatabase, CrudEntry, PowerSyncBackendConnector, PowerSyncCredentials } from '@powersync/web'
import { supabase } from '@/lib/supabase'
import { config } from '@/lib/config'
import { clean, isPermanent, planRequests, type OpError, type UploadRequest } from './uploadRules'

/**
 * Write path: PowerSync's "Supabase: PostgREST Route". Each queued change goes
 * to Supabase's Data API as the signed-in user; grants + RLS authorize it.
 * See docs.powersync.com/handling-writes/write-path/supabase-postgrest
 */

async function send(r: UploadRequest<CrudEntry>): Promise<OpError | null> {
  const table = supabase.from(r.table)
  let res
  if (r.kind === 'upsert') {
    // defaultToNull: false — in a merged request a column missing from one row
    // takes its database default instead of being set to null.
    res = await table.upsert(r.ops.map((op) => ({ ...clean(op.opData), id: op.id })), { defaultToNull: false })
  } else if (r.kind === 'update') {
    res = await table.update(clean(r.ops[0].opData)).eq('id', r.ops[0].id)
  } else {
    res = await table.delete().in('id', r.ops.map((op) => op.id))
  }
  return res.error ? { code: res.error.code, message: res.error.message, status: res.status } : null
}

/** Rejected writes are kept in a local-only table and shown in Settings. */
async function recordRejected(db: AbstractPowerSyncDatabase, failed: UploadRequest<CrudEntry>, rest: CrudEntry[], error: OpError): Promise<void> {
  const now = new Date().toISOString()
  const first = failed.ops[0]
  const n = failed.ops.length
  await db.execute(
    `INSERT INTO upload_errors (id, table_name, row_id, op, message, data, created_at) VALUES (uuid(), ?, ?, ?, ?, ?, ?)`,
    [failed.table, first.id, first.op, `${error.code ?? ''} ${error.message}`.trim() + (n > 1 ? ` (${n} rows)` : ''), JSON.stringify(n > 1 ? failed.ops.map((o) => o.opData ?? null) : first.opData ?? null), now]
  )
  if (rest.length) {
    const counts: Record<string, number> = {}
    for (const op of rest) counts[op.table] = (counts[op.table] ?? 0) + 1
    await db.execute(
      `INSERT INTO upload_errors (id, table_name, row_id, op, message, data, created_at) VALUES (uuid(), ?, ?, ?, ?, ?, ?)`,
      ['(rest of the same save)', rest[0].id, 'SKIPPED', `${rest.length} later change(s) in the same save were not sent because the change above was rejected`, JSON.stringify(counts), now]
    )
  }
}

export class SupabaseConnector implements PowerSyncBackendConnector {
  async fetchCredentials(): Promise<PowerSyncCredentials> {
    // Always fetch a fresh session; supabase-js refreshes the token if needed.
    // Throwing here (e.g. offline) makes PowerSync retry later with backoff.
    const { data, error } = await supabase.auth.getSession()
    if (error || !data.session) throw error ?? new Error('Not signed in')
    return {
      endpoint: config.powersyncUrl,
      token: data.session.access_token,
      expiresAt: data.session.expires_at ? new Date(data.session.expires_at * 1000) : undefined
    }
  }

  async uploadData(database: AbstractPowerSyncDatabase): Promise<void> {
    // Without a signed-in session every write would be refused as "anonymous"
    // and wrongly treated as rejected. Wait (PowerSync retries) instead.
    const { data } = await supabase.auth.getSession()
    if (!data.session) throw new Error('Waiting for sign-in before uploading')

    const transaction = await database.getNextCrudTransaction()
    if (!transaction) return

    const requests = planRequests(transaction.crud)
    for (let i = 0; i < requests.length; i++) {
      const error = await send(requests[i])
      if (!error) continue
      // Retryable (network, server, schema cache): throw so PowerSync retries the
      // whole transaction later. Every write here is safe to repeat (upsert /
      // update / delete by id).
      if (!isPermanent(error)) throw new Error(error.code ? `${error.code}: ${error.message}` : error.message)
      // Rejected: like PowerSync's Supabase connector, drop this change and the
      // rest of the same save, so a save is never left half-applied. Unlike its
      // example (which only logs), record them so the technician sees them.
      console.error('Upload rejected by server', requests[i], error)
      await recordRejected(database, requests[i], requests.slice(i + 1).flatMap((r) => r.ops), error)
      break
    }
    await transaction.complete() // REQUIRED, otherwise the queue stalls
  }
}
